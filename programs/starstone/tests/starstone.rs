//! Integration tests: run the compiled program (target/deploy/starstone.so) in LiteSVM.
//! Run with `anchor build && anchor test` (or `cargo test -p starstone --features test-sbf`).
#![cfg(feature = "test-sbf")]

use anchor_lang::{
    prelude::Pubkey, solana_program::instruction::Instruction, system_program, AccountDeserialize,
    InstructionData, ToAccountMetas,
};
use litesvm::LiteSVM;
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;
use starstone::{Config, Organization, Review, User, UserReview};

const CID: &str = "QmUNLLsPACCz1vLxQVkXqqLX5R1X345qqfHbsf67hvA3Nn";
const ORG: &str = "org-aaaaaaaaaaaaaaaaaaaaaaaaaaaa"; // 32 chars, like a real chain id
const USER: &str = "usr-bbbbbbbbbbbbbbbbbbbbbbbbbbbb";

// Anchor custom errors start at 6000, in declaration order.
const ERR_UNAUTHORIZED: u32 = 6000;
const ERR_INVALID_RATING: u32 = 6001;
const ERR_INVALID_CONTENT: u32 = 6002;
const ERR_INVALID_ID: u32 = 6003;
const ERR_REVIEW_TOO_SOON: u32 = 6005;
const DAY: i64 = 24 * 60 * 60;

struct Env {
    svm: LiteSVM,
    /// Upgrade authority of the deployed program.
    authority: Keypair,
    /// Backend wallet allowed to write.
    admin: Keypair,
}

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &starstone::ID).0
}
fn config_pda() -> Pubkey {
    pda(&[b"config"])
}
fn org_pda(id: &str) -> Pubkey {
    pda(&[b"organization", id.as_bytes()])
}
fn user_pda(id: &str) -> Pubkey {
    pda(&[b"user", id.as_bytes()])
}
fn review_pda(org: &Pubkey, index: u64) -> Pubkey {
    pda(&[b"review", org.as_ref(), &index.to_le_bytes()])
}
fn user_org_pda(user: &Pubkey, org: &Pubkey) -> Pubkey {
    pda(&[b"user_org", user.as_ref(), org.as_ref()])
}
fn user_review_pda(user: &Pubkey, index: u64) -> Pubkey {
    pda(&[b"user_review", user.as_ref(), &index.to_le_bytes()])
}
fn program_data_pda() -> Pubkey {
    Pubkey::find_program_address(
        &[starstone::ID.as_ref()],
        &anchor_lang::solana_program::bpf_loader_upgradeable::ID,
    )
    .0
}

impl Env {
    fn new() -> Self {
        let mut svm = LiteSVM::new();
        let so = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/starstone.so");
        let bytes = std::fs::read(so).expect("build the program first: `anchor build`");
        svm.add_program(starstone::ID, &bytes).unwrap();

        // LiteSVM deploys with no upgrade authority; set one, as a real deploy would.
        let authority = Keypair::new();
        let pd_key = program_data_pda();
        let mut pd = svm.get_account(&pd_key).unwrap();
        // ProgramData metadata: u32 enum tag, u64 slot, Option<Pubkey> (1-byte tag + 32 bytes).
        pd.data[12] = 1;
        pd.data[13..45].copy_from_slice(authority.pubkey().as_ref());
        svm.set_account(pd_key, pd).unwrap();

        let admin = Keypair::new();
        svm.airdrop(&authority.pubkey(), 10_000_000_000).unwrap();
        svm.airdrop(&admin.pubkey(), 10_000_000_000).unwrap();
        Env { svm, authority, admin }
    }

    fn send(&mut self, ix: Instruction, signer: &Keypair) -> Result<(), u32> {
        let tx = Transaction::new_signed_with_payer(
            &[ix],
            Some(&signer.pubkey()),
            &[signer],
            self.svm.latest_blockhash(),
        );
        let result = self.svm.send_transaction(tx);
        self.svm.expire_blockhash();
        result.map(|_| ()).map_err(|failed| match failed.err {
            solana_transaction_error::TransactionError::InstructionError(
                _,
                solana_instruction_error::InstructionError::Custom(code),
            ) => code,
            other => panic!("unexpected failure: {other:?}\nlogs: {:#?}", failed.meta.logs),
        })
    }

    fn fetch<T: AccountDeserialize>(&self, key: &Pubkey) -> T {
        let account = self.svm.get_account(key).expect("account exists");
        T::try_deserialize(&mut account.data.as_slice()).unwrap()
    }

    fn initialize(&mut self, signer: &Keypair, admin: Pubkey) -> Result<(), u32> {
        let ix = Instruction {
            program_id: starstone::ID,
            accounts: starstone::accounts::Initialize {
                config: config_pda(),
                authority: signer.pubkey(),
                program: starstone::ID,
                program_data: program_data_pda(),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: starstone::instruction::Initialize { admin }.data(),
        };
        self.send(ix, signer)
    }

    fn setup(&mut self) {
        let (authority, admin) = (self.authority.insecure_clone(), self.admin.pubkey());
        self.initialize(&authority, admin).unwrap();
    }

    fn create_org(&mut self, signer: &Keypair, id: &str) -> Result<(), u32> {
        let ix = Instruction {
            program_id: starstone::ID,
            accounts: starstone::accounts::CreateOrganization {
                config: config_pda(),
                organization: org_pda(id),
                admin: signer.pubkey(),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: starstone::instruction::CreateOrganization { org_id: id.into() }.data(),
        };
        self.send(ix, signer)
    }

    fn create_user(&mut self, signer: &Keypair, id: &str) -> Result<(), u32> {
        let ix = Instruction {
            program_id: starstone::ID,
            accounts: starstone::accounts::CreateUser {
                config: config_pda(),
                user: user_pda(id),
                admin: signer.pubkey(),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: starstone::instruction::CreateUser { user_id: id.into() }.data(),
        };
        self.send(ix, signer)
    }

    fn create_review(&mut self, signer: &Keypair, rating: u8, cid: &str) -> Result<Pubkey, u32> {
        self.create_review_as(signer, ORG, USER, rating, cid)
    }

    /// Moves the cluster clock forward.
    fn warp(&mut self, seconds: i64) {
        let mut clock: anchor_lang::prelude::Clock = self.svm.get_sysvar();
        clock.unix_timestamp += seconds;
        self.svm.set_sysvar(&clock);
    }

    fn create_review_as(
        &mut self,
        signer: &Keypair,
        org_id: &str,
        user_id: &str,
        rating: u8,
        cid: &str,
    ) -> Result<Pubkey, u32> {
        let (org, user) = (org_pda(org_id), user_pda(user_id));
        let org_index = self.fetch::<Organization>(&org).review_count;
        let user_index = self.fetch::<User>(&user).review_count;
        let review = review_pda(&org, org_index);
        let ix = Instruction {
            program_id: starstone::ID,
            accounts: starstone::accounts::CreateReview {
                config: config_pda(),
                organization: org,
                user,
                review,
                user_review: user_review_pda(&user, user_index),
                user_org: user_org_pda(&user, &org),
                admin: signer.pubkey(),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: starstone::instruction::CreateReview {
                org_id: org_id.into(),
                user_id: user_id.into(),
                rating,
                content_cid: cid.into(),
            }
            .data(),
        };
        self.send(ix, signer).map(|_| review)
    }

    fn with_org_and_user(mut self) -> Self {
        self.setup();
        let admin = self.admin.insecure_clone();
        self.create_org(&admin, ORG).unwrap();
        self.create_user(&admin, USER).unwrap();
        self
    }
}

#[test]
fn only_the_upgrade_authority_can_initialize() {
    let mut env = Env::new();
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    assert_eq!(env.initialize(&stranger, stranger.pubkey()), Err(ERR_UNAUTHORIZED));

    env.setup();
    let config: Config = env.fetch(&config_pda());
    assert_eq!(config.admin, env.admin.pubkey());

    // Can't be re-initialized to take over the admin role.
    let authority = env.authority.insecure_clone();
    assert!(env.initialize(&authority, stranger.pubkey()).is_err());
}

#[test]
fn only_the_admin_can_create_orgs_and_users() {
    let mut env = Env::new();
    env.setup();
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();

    assert_eq!(env.create_org(&stranger, ORG), Err(ERR_UNAUTHORIZED));
    assert_eq!(env.create_user(&stranger, USER), Err(ERR_UNAUTHORIZED));

    let admin = env.admin.insecure_clone();
    env.create_org(&admin, ORG).unwrap();
    env.create_user(&admin, USER).unwrap();
    assert_eq!(env.fetch::<Organization>(&org_pda(ORG)).review_count, 0);

    assert_eq!(env.create_org(&admin, ""), Err(ERR_INVALID_ID));
}

#[test]
fn writes_a_review_with_cluster_time_and_links() {
    let mut env = Env::new().with_org_and_user();
    let admin = env.admin.insecure_clone();

    let address = env.create_review(&admin, 4, CID).unwrap();
    let review: Review = env.fetch(&address);
    assert_eq!(review.rating, 4);
    assert_eq!(review.content_cid, CID);
    assert_eq!(review.organization, org_pda(ORG));
    assert_eq!(review.user, user_pda(USER));
    assert_eq!(review.org_index, 0);
    let clock: anchor_lang::prelude::Clock = env.svm.get_sysvar();
    assert_eq!(review.created_at, clock.unix_timestamp);

    assert_eq!(env.fetch::<Organization>(&org_pda(ORG)).review_count, 1);
    assert_eq!(env.fetch::<User>(&user_pda(USER)).review_count, 1);
    let pointer: UserReview = env.fetch(&user_review_pda(&user_pda(USER), 0));
    assert_eq!(pointer.review, address);

    env.warp(30 * DAY); // the same person may post again after the cooldown
    let second = env.create_review(&admin, 5, CID).unwrap();
    assert_eq!(second, review_pda(&org_pda(ORG), 1));
}

#[test]
fn rejects_bad_reviews_and_non_admins() {
    let mut env = Env::new().with_org_and_user();
    let admin = env.admin.insecure_clone();
    assert_eq!(env.create_review(&admin, 0, CID), Err(ERR_INVALID_RATING));
    assert_eq!(env.create_review(&admin, 6, CID), Err(ERR_INVALID_RATING));
    assert_eq!(env.create_review(&admin, 3, ""), Err(ERR_INVALID_CONTENT));
    assert_eq!(env.create_review(&admin, 3, &"Q".repeat(65)), Err(ERR_INVALID_CONTENT));

    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    assert_eq!(env.create_review(&stranger, 5, CID), Err(ERR_UNAUTHORIZED));
    assert_eq!(env.fetch::<Organization>(&org_pda(ORG)).review_count, 0);
}

#[test]
fn review_index_does_not_wrap_at_256() {
    let mut env = Env::new().with_org_and_user();
    // Jump the org's counter past the old u8 limit (bytes 8..16 after the discriminator).
    let key = org_pda(ORG);
    let mut account = env.svm.get_account(&key).unwrap();
    account.data[8..16].copy_from_slice(&300u64.to_le_bytes());
    env.svm.set_account(key, account).unwrap();

    let admin = env.admin.insecure_clone();
    let address = env.create_review(&admin, 5, CID).unwrap();
    assert_eq!(address, review_pda(&key, 300));
    assert_eq!(env.fetch::<Review>(&address).org_index, 300);
    assert_eq!(env.fetch::<Organization>(&key).review_count, 301);
}

#[test]
fn admin_role_can_be_handed_over() {
    let mut env = Env::new().with_org_and_user();
    let (old_admin, new_admin) = (env.admin.insecure_clone(), Keypair::new());
    env.svm.airdrop(&new_admin.pubkey(), 1_000_000_000).unwrap();

    let set_admin = |signer: &Keypair, to: Pubkey| Instruction {
        program_id: starstone::ID,
        accounts: starstone::accounts::SetAdmin { config: config_pda(), admin: signer.pubkey() }
            .to_account_metas(None),
        data: starstone::instruction::SetAdmin { new_admin: to }.data(),
    };
    // A non-admin can't take the role.
    assert_eq!(env.send(set_admin(&new_admin, new_admin.pubkey()), &new_admin), Err(ERR_UNAUTHORIZED));

    env.send(set_admin(&old_admin, new_admin.pubkey()), &old_admin).unwrap();
    assert_eq!(env.create_review(&old_admin, 5, CID), Err(ERR_UNAUTHORIZED));
    env.create_review(&new_admin, 5, CID).unwrap();
}

#[test]
fn one_current_review_per_person_per_org() {
    let mut env = Env::new().with_org_and_user();
    let admin = env.admin.insecure_clone();
    let (org, user) = (org_pda(ORG), user_pda(USER));

    let first = env.create_review(&admin, 2, CID).unwrap();
    let record: starstone::UserOrg = env.fetch(&user_org_pda(&user, &org));
    assert_eq!(record.latest_review, first);
    assert_eq!(record.review_count, 1);

    // A second review straight away, or a day short of 30, is refused.
    assert_eq!(env.create_review(&admin, 5, CID), Err(ERR_REVIEW_TOO_SOON));
    env.warp(29 * DAY);
    assert_eq!(env.create_review(&admin, 5, CID), Err(ERR_REVIEW_TOO_SOON));
    assert_eq!(env.fetch::<Organization>(&org).review_count, 1);

    // After 30 days it's accepted and becomes the person's current review.
    env.warp(DAY);
    let second = env.create_review(&admin, 5, CID).unwrap();
    let record: starstone::UserOrg = env.fetch(&user_org_pda(&user, &org));
    assert_eq!(record.latest_review, second);
    assert_eq!(record.review_count, 2);
    // The earlier review is still there, unchanged.
    assert_eq!(env.fetch::<Review>(&first).rating, 2);
    assert_eq!(env.fetch::<Organization>(&org).review_count, 2);

    // And the clock restarts from the new review.
    assert_eq!(env.create_review(&admin, 4, CID), Err(ERR_REVIEW_TOO_SOON));
}

#[test]
fn cooldown_is_per_person_and_per_organization() {
    const ORG2: &str = "org-bbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const USER2: &str = "usr-cccccccccccccccccccccccccccc";
    let mut env = Env::new().with_org_and_user();
    let admin = env.admin.insecure_clone();
    env.create_org(&admin, ORG2).unwrap();
    env.create_user(&admin, USER2).unwrap();

    env.create_review_as(&admin, ORG, USER, 3, CID).unwrap();
    // Same person, another organization: fine.
    env.create_review_as(&admin, ORG2, USER, 4, CID).unwrap();
    // Another person, same organization: fine.
    env.create_review_as(&admin, ORG, USER2, 5, CID).unwrap();
    // But each pair is now on its own cooldown.
    assert_eq!(env.create_review_as(&admin, ORG2, USER, 1, CID), Err(ERR_REVIEW_TOO_SOON));
    assert_eq!(env.create_review_as(&admin, ORG, USER2, 1, CID), Err(ERR_REVIEW_TOO_SOON));
}
