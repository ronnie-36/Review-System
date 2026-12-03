// Google sign-in. Sessions are our own JWT cookie (middleware/auth.js), so passport is only
// used for the OAuth handshake.
import passport from "passport";
import GoogleStrategy from "passport-google-oauth2";
import { nanoid } from "nanoid";
import config from "../config/env.js";
import * as userService from "../services/userService.js";

passport.use(
  new GoogleStrategy(
    {
      clientID: config.GOOGLE_CLIENT_ID,
      clientSecret: config.GOOGLE_CLIENT_SECRET,
      callbackURL: `${config.DOMAIN_LINK}/auth/google/callback`,
      scope: ["profile", "email"],
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        const email = profile.emails?.find((e) => e.verified !== false)?.value?.toLowerCase();
        if (!email) return done(null, false); // no verified email: treat as a failed login

        const user =
          (await userService.findByEmail(email)) ??
          (await userService.create({
            id: nanoid(),
            email,
            firstName: profile.name?.givenName ?? null,
            lastName: profile.name?.familyName ?? null,
          }));
        done(null, user);
      } catch (err) {
        done(err);
      }
    }
  )
);

export default passport;
