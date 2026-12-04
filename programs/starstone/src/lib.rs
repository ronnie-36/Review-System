//! Starstone: tamper-evident reviews.
//!
//! Every review is an account the program never modifies or deletes. Content lives on IPFS (one
//! JSON document per review, referenced by CID). The rating, content CID, time and authorship
//! links live here.
//!
//! Writes are signed by an `admin` key (the Starstone backend wallet) that is recorded in a
//! `Config` account. Only the program's upgrade authority can create that config, and only the
//! current admin can hand the role to another key.
use anchor_lang::prelude::*;

declare_id!("9uhrARiH4dD8xjqhZKMLBtppcrqNvQ5Qgv1VdUoda7Fy");

/// Pseudonymous org/user ids from the backend: base64url HMACs, always 32 chars (the PDA seed max).
pub const MAX_ID_LEN: usize = 32;
/// CIDv0 is 46 chars and CIDv1 base32 is ~59; 64 leaves headroom.
pub const MAX_CID_LEN: usize = 64;
/// One current review per person per organization: a new review for the same organization is
/// accepted only this long after the person's previous one, and then becomes their current one.
pub const REVIEW_COOLDOWN_SECS: i64 = 30 * 24 * 60 * 60;

#[program]
pub mod starstone {
    use super::*;

    /// One-time setup: records who may write. Callable only by the program's upgrade authority.
    pub fn initialize(ctx: Context<Initialize>, admin: Pubkey) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.admin = admin;
        config.bump = ctx.bumps.config;
        Ok(())
    }

    /// Hands the admin role to a new key (for example, when rotating the backend wallet).
    pub fn set_admin(ctx: Context<SetAdmin>, new_admin: Pubkey) -> Result<()> {
        ctx.accounts.config.admin = new_admin;
        Ok(())
    }

    pub fn create_organization(ctx: Context<CreateOrganization>, org_id: String) -> Result<()> {
        validate_id(&org_id)?;
        let org = &mut ctx.accounts.organization;
        org.review_count = 0;
        org.bump = ctx.bumps.organization;
        Ok(())
    }

    pub fn create_user(ctx: Context<CreateUser>, user_id: String) -> Result<()> {
        validate_id(&user_id)?;
        let user = &mut ctx.accounts.user;
        user.review_count = 0;
        user.bump = ctx.bumps.user;
        Ok(())
    }

    pub fn create_review(
        ctx: Context<CreateReview>,
        org_id: String,
        user_id: String,
        rating: u8,
        content_cid: String,
    ) -> Result<()> {
        // The ids are also checked implicitly by the seeds constraints; validate for clear errors.
        validate_id(&org_id)?;
        validate_id(&user_id)?;
        require!((1..=5).contains(&rating), StarstoneError::InvalidRating);
        require!(
            !content_cid.is_empty() && content_cid.len() <= MAX_CID_LEN && content_cid.is_ascii(),
            StarstoneError::InvalidContent
        );

        let now = Clock::get()?.unix_timestamp;
        let user_org = &mut ctx.accounts.user_org;
        let previous_review = if user_org.review_count > 0 {
            require!(
                now >= user_org.last_review_at.checked_add(REVIEW_COOLDOWN_SECS).ok_or(StarstoneError::Overflow)?,
                StarstoneError::ReviewTooSoon
            );
            Some(user_org.latest_review)
        } else {
            None
        };

        let organization = &mut ctx.accounts.organization;
        let user = &mut ctx.accounts.user;
        let org_index = organization.review_count;
        let user_index = user.review_count;

        let review = &mut ctx.accounts.review;
        review.organization = organization.key();
        review.user = user.key();
        review.rating = rating;
        review.content_cid = content_cid;
        review.created_at = now;
        review.org_index = org_index;
        review.bump = ctx.bumps.review;

        let user_review = &mut ctx.accounts.user_review;
        user_review.review = review.key();
        user_review.bump = ctx.bumps.user_review;

        organization.review_count = org_index.checked_add(1).ok_or(StarstoneError::Overflow)?;
        user.review_count = user_index.checked_add(1).ok_or(StarstoneError::Overflow)?;

        // This review is now the person's current review of this organization.
        user_org.latest_review = review.key();
        user_org.last_review_at = now;
        user_org.review_count = user_org.review_count.checked_add(1).ok_or(StarstoneError::Overflow)?;
        user_org.bump = ctx.bumps.user_org;

        emit!(ReviewCreated {
            review: review.key(),
            organization: review.organization,
            user: review.user,
            rating,
            created_at: review.created_at,
            previous_review,
        });
        Ok(())
    }
}

fn validate_id(id: &str) -> Result<()> {
    require!(!id.is_empty() && id.len() <= MAX_ID_LEN, StarstoneError::InvalidId);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Instruction accounts
// ---------------------------------------------------------------------------------------------

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(init, payer = authority, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()))]
    pub program: Program<'info, crate::program::Starstone>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(authority.key())
            @ StarstoneError::Unauthorized
    )]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetAdmin<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = admin @ StarstoneError::Unauthorized)]
    pub config: Account<'info, Config>,
    pub admin: Signer<'info>,
}

#[derive(Accounts)]
#[instruction(org_id: String)]
pub struct CreateOrganization<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = admin @ StarstoneError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = admin,
        space = 8 + Organization::INIT_SPACE,
        seeds = [b"organization", org_id.as_bytes()],
        bump
    )]
    pub organization: Account<'info, Organization>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(user_id: String)]
pub struct CreateUser<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = admin @ StarstoneError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = admin,
        space = 8 + User::INIT_SPACE,
        seeds = [b"user", user_id.as_bytes()],
        bump
    )]
    pub user: Account<'info, User>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(org_id: String, user_id: String)]
pub struct CreateReview<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = admin @ StarstoneError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"organization", org_id.as_bytes()], bump = organization.bump)]
    pub organization: Account<'info, Organization>,
    #[account(mut, seeds = [b"user", user_id.as_bytes()], bump = user.bump)]
    pub user: Account<'info, User>,
    #[account(
        init,
        payer = admin,
        space = 8 + Review::INIT_SPACE,
        seeds = [b"review", organization.key().as_ref(), &organization.review_count.to_le_bytes()],
        bump
    )]
    pub review: Account<'info, Review>,
    #[account(
        init,
        payer = admin,
        space = 8 + UserReview::INIT_SPACE,
        seeds = [b"user_review", user.key().as_ref(), &user.review_count.to_le_bytes()],
        bump
    )]
    pub user_review: Account<'info, UserReview>,
    /// The person's current review of this organization and when they posted it (enforces the
    /// cooldown). Created with their first review of the organization.
    #[account(
        init_if_needed,
        payer = admin,
        space = 8 + UserOrg::INIT_SPACE,
        seeds = [b"user_org", user.key().as_ref(), organization.key().as_ref()],
        bump
    )]
    pub user_org: Account<'info, UserOrg>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Organization {
    pub review_count: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct User {
    pub review_count: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Review {
    /// The organization account this review is about.
    pub organization: Pubkey,
    /// The (pseudonymous) user account that wrote it.
    pub user: Pubkey,
    /// 1-5 stars.
    pub rating: u8,
    /// IPFS CID of the review document (text, media, captions).
    #[max_len(MAX_CID_LEN)]
    pub content_cid: String,
    /// Cluster time when the review was written; not supplied by the client.
    pub created_at: i64,
    /// Position in the organization's review list (also part of this account's address).
    pub org_index: u64,
    pub bump: u8,
}

/// Index entry so a user's reviews can be listed: user_review/<user>/<n> -> review address.
#[account]
#[derive(InitSpace)]
pub struct UserReview {
    pub review: Pubkey,
    pub bump: u8,
}

/// One per (user, organization): which review is the person's current one. Earlier reviews stay
/// on-chain and visible; only `latest_review` counts toward the organization's rating.
#[account]
#[derive(InitSpace)]
pub struct UserOrg {
    pub latest_review: Pubkey,
    pub last_review_at: i64,
    pub review_count: u32,
    pub bump: u8,
}

#[event]
pub struct ReviewCreated {
    pub review: Pubkey,
    pub organization: Pubkey,
    pub user: Pubkey,
    pub rating: u8,
    pub created_at: i64,
    /// The person's previous current review of this organization, now superseded.
    pub previous_review: Option<Pubkey>,
}

#[error_code]
pub enum StarstoneError {
    #[msg("Only the Starstone admin can do this")]
    Unauthorized,
    #[msg("Rating must be between 1 and 5")]
    InvalidRating,
    #[msg("Review content must be a valid IPFS CID of at most 64 characters")]
    InvalidContent,
    #[msg("Ids must be 1-32 characters")]
    InvalidId,
    #[msg("Review counter overflow")]
    Overflow,
    #[msg("You can post a new review of this organization 30 days after your previous one")]
    ReviewTooSoon,
}
