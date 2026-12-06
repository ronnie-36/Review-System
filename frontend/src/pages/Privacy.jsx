import { Link } from "react-router-dom";
import LegalPage from "../components/LegalPage.jsx";
import { CONTACT_EMAIL, OPERATOR } from "../lib/site.js";

const Mail = () => <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

export default function Privacy() {
  return (
    <LegalPage
      title="Privacy policy"
      intro="What Starstone collects, what becomes public, who helps us run it, and what you can ask us to do. In short: your reviews are public and permanent; your name, phone number and email never are."
    >
      <h2>Who we are</h2>
      <p>
        Starstone is run by {OPERATOR}. For anything about your data, write to <Mail />.
      </p>

      <h2>What's public, and stays public</h2>
      <p>When you post a review, these become public:</p>
      <ul>
        <li>the place, your star rating, the text, any photos, videos or audio and their captions, and the date;</li>
        <li>
          your reviewer identity: a random-looking account address, shown as a generated name like "Swift Falcon 42", or the username you choose.
          It links your reviews together and to your <Link to="/me">profile page</Link>.
        </li>
      </ul>
      <p>
        Reviews are recorded on the Solana blockchain and stored on IPFS, a public file network. That's what makes them impossible to quietly edit or delete,
        and it also means <strong>a posted review can't be deleted, by you or by us</strong>. Anyone can copy it. Please don't put anything in a review you'd want removed later.
      </p>
      <p>
        Photos are re-encoded in your browser before upload, which removes hidden metadata such as GPS location. Video and audio files are uploaded as they are and
        may still contain metadata from your device.
      </p>

      <h2>What we keep private</h2>
      <ul>
        <li><strong>Phone number</strong> (required to post): to send sign-in codes and allow one account per person.</li>
        <li><strong>Email and name</strong>, if you sign in with Google. We don't show them anywhere.</li>
        <li>
          <strong>The link between you and your reviewer account.</strong> Your account address is derived from a secret key we hold, so other people can't connect
          your reviews to your phone or email. We can.
        </li>
        <li><strong>Reports you send</strong>: which review, the reason and your note. Reporters are never shown, not even on the moderation page.</li>
      </ul>

      <h2>Technical data</h2>
      <ul>
        <li>
          <strong>Cookies:</strong> one sign-in cookie that keeps you signed in for 7 days, or 30 days if you tick "Keep me signed in", and short-lived ones (10 minutes)
          that protect Google sign-in. No advertising or tracking cookies.
        </li>
        <li>
          <strong>Sign-in sessions:</strong> a record of each signed-in session (when it started and ends) so signing out really ends it, on one device or all of them
          (Account page). It's deleted when the session ends or expires.
        </li>
        <li>
          <strong>Passkeys</strong> (if you add one): the passkey's public key, which password manager holds it (for example Google Password Manager), and when you
          added and last used it. The private part never leaves your device or password manager. Remove a passkey any time on the Account page.
        </li>
        <li><strong>Browser storage:</strong> your light or dark mode choice, whether you closed the "Why trust these reviews" box, and where to return after signing in.</li>
        <li>
          <strong>Location:</strong> if you allow it, your browser's location only centres the map. We don't store it. The map area you're looking at is sent to our server to
          find rated places nearby.
        </li>
        <li>
          <strong>IP address and requests:</strong> used for rate limits (counters that expire within an hour) and kept in our server logs, including the pages and map areas
          requested, for up to 30 days to fix problems and stop abuse.
        </li>
      </ul>

      <h2>Who helps us run Starstone</h2>
      <p>These services process data on our behalf, some of them outside India (mainly Singapore and the USA):</p>
      <ul>
        <li><strong>Twilio</strong> sends the sign-in codes to your phone number.</li>
        <li><strong>Google</strong>: sign-in with Google; Maps and Places (the map, search and place details); Cloud Natural Language, which checks review text against our rules before posting (and Cloud Vision for photos and video frames, if we switch those checks on); and Google Cloud, which hosts our server.</li>
        <li><strong>Cloudflare</strong> hosts the website.</li>
        <li><strong>TiDB Cloud</strong> (our database: accounts and places) and <strong>Upstash</strong> (temporary data: rate limits, caches).</li>
        <li><strong>Pinata</strong> and <strong>Filebase</strong> store reviews and media on IPFS.</li>
        <li><strong>Solana</strong> and <strong>Helius</strong>: the public blockchain where reviews are recorded, and the service we connect to it through.</li>
      </ul>
      <p>We don't sell your data or use it for advertising.</p>

      <h2>Your choices and rights</h2>
      <ul>
        <li>You can set or remove your public username any time on <Link to="/me">My reviews</Link>.</li>
        <li>
          You can ask us at <Mail /> for a copy of the data we hold about you, to correct it, or to delete your account. Deleting your account removes your phone
          number, email, name and username from our database. Your reviews stay public, shown under a generated name, because they can't be removed.
        </li>
        <li>
          If a review shares your personal details, <Link to="/moderation">report it</Link> or email us. We can hide it on Starstone and delete our own copies, as explained in
          the moderation log, though copies others made elsewhere are out of our reach.
        </li>
      </ul>
      <p>We'll reply within 30 days. Starstone is for people aged 18 and over.</p>

      <h2>Changes</h2>
      <p>If this policy changes, we'll update the date above. For important changes, we'll say so on the site.</p>
    </LegalPage>
  );
}
