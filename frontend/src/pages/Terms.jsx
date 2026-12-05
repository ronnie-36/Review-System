import { Link } from "react-router-dom";
import LegalPage from "../components/LegalPage.jsx";
import { NEVER } from "../lib/reports.js";
import { CONTACT_EMAIL, OPERATOR } from "../lib/site.js";

export default function Terms() {
  return (
    <LegalPage
      title="Terms of use"
      intro="The rules for using Starstone. By signing in or posting a review, you agree to them."
    >
      <h2>About Starstone</h2>
      <p>
        Starstone, run by {OPERATOR}, lets people review real places and records each review on a public blockchain so it can't be quietly edited or removed.
        It's an early version: reviews are currently recorded on Solana's public test network (devnet), and features may change.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>One person, one account, with a phone number you can receive codes on. Don't create accounts for other people or in bulk.</li>
        <li>You must be 18 or older.</li>
        <li>You're responsible for what's posted from your account.</li>
      </ul>

      <h2>Your reviews</h2>
      <ul>
        <li>Review places you've actually experienced, honestly. Negative reviews are welcome.</li>
        <li>Don't post reviews you were paid or rewarded for, or reviews of your own business, your employer or a competitor.</li>
        <li>
          Reviews must not contain (these are the only reasons a review can be hidden):
          <ul>
            <li>anyone's personal details, such as phone numbers, addresses or ID numbers;</li>
            <li>sexual content;</li>
            <li>hate, harassment or threats;</li>
            <li>illegal content;</li>
            <li>spam, adverts or anything not about the place.</li>
          </ul>
        </li>
        <li>Only upload photos, videos and audio you have the right to share, and don't show other people's faces or details without their permission.</li>
        <li>
          <strong>Reviews are permanent.</strong> Once posted, a review can't be edited or deleted. You can post an updated review of the same place 30 days after your last one; it becomes your current
          review and the earlier one stays visible, marked as earlier.
        </li>
      </ul>
      <p>
        You keep ownership of what you post. By posting, you allow Starstone to store, show and copy it, and you understand that, because it's on public networks, anyone else can too.
      </p>

      <h2>Moderation</h2>
      <p>
        Anyone signed in can report a review. A person checks each report. Reviews that break the rules above can be hidden on Starstone; in serious cases (someone's personal details or illegal
        content) we also delete our stored copies. Every decision is published in the <Link to="/moderation">moderation log</Link>. We may block accounts that keep breaking the rules.
      </p>
      <ul>
        {NEVER.map((r) => <li key={r}>{r}</li>)}
      </ul>

      <h2>Our responsibility</h2>
      <p>
        Reviews are the opinions of the people who wrote them, not of Starstone. We provide Starstone as it is, without guarantees that it will always be available or error-free, and we may change
        or stop it. To the extent the law allows, we aren't liable for losses arising from using Starstone or from what others post.
      </p>

      <h2>Privacy</h2>
      <p>
        How we handle your data is explained in the <Link to="/privacy">privacy policy</Link>.
      </p>

      <h2>Changes and contact</h2>
      <p>
        If these terms change, we'll update the date above; continuing to use Starstone means you accept the new terms. These terms are governed by the laws of India.
        Questions: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </LegalPage>
  );
}
