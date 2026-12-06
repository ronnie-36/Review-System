import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import PhoneInput, { isValidPhoneNumber } from "react-phone-number-input";
import "react-phone-number-input/style.css";
import { toast } from "react-toastify";
import { LogoMark } from "../components/Logo.jsx";
import { LoadingPage } from "../components/Spinner.jsx";
import { EyeOffIcon, LockIcon, PasskeyIcon, PersonIcon } from "../components/Icons.jsx";
import { auth } from "../lib/api.js";
import { rememberNext, safeNext, takeRememberedNext } from "../lib/next.js";
import { addPasskey, cancelled, dismissOffer, offerDismissed, passkeysSupported, signInWithPasskey } from "../lib/passkeys.js";
import { useAuth } from "../lib/session.jsx";
import { useTitle } from "../lib/usePlaceSelection.js";

const RESEND_SECONDS = 30;

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/** Phone number, then the 6-digit code. Calls onDone() once signed in. */
function PhoneForm({ onDone, submitLabel, remember }) {
  const [phone, setPhone] = useState();
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function send(e) {
    e?.preventDefault();
    setError(null);
    if (!phone || !isValidPhoneNumber(phone)) return setError("Enter a valid phone number, with the country code.");
    setBusy(true);
    try {
      await auth.sendCode(phone);
      setSentTo(phone);
      setCode("");
      setWait(RESEND_SECONDS);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e) {
    e.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code from the text message.");
    setBusy(true);
    try {
      await auth.verifyCode(sentTo, code, remember || undefined);
      await onDone();
    } catch (err) {
      setError(
        err.message === "Wrong OTP"
          ? "That code isn't right. Check the message and try again."
          : err.message === "Phone number exists."
            ? "That number already belongs to another account. Sign in with that number instead."
            : err.message
      );
      setBusy(false);
    }
  }

  if (!sentTo) {
    return (
      <form onSubmit={send} className="field" style={{ gap: 14 }} noValidate>
        <label className="label" htmlFor="phone">Phone number</label>
        <PhoneInput id="phone" flagUrl="/flags/{XX}.svg" international defaultCountry="IN" value={phone} onChange={setPhone} autoComplete="tel" disabled={busy} />
        <span className="field-hint">We'll text you a 6-digit code. Standard message rates may apply.</span>
        {error && <span className="field-error" role="alert">{error}</span>}
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy ? "Sending…" : "Send code"}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={verify} className="field" style={{ gap: 14 }} noValidate>
      <label className="label" htmlFor="otp">Enter the code sent to {sentTo}</label>
      <input
        id="otp"
        className="input otp-input"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        autoFocus
        disabled={busy}
      />
      {error && <span className="field-error" role="alert">{error}</span>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
        {busy ? "Checking…" : submitLabel}
      </button>
      <div className="small" style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <button type="button" className="btn" style={{ minHeight: 32, padding: 0, color: "var(--teal)" }} onClick={() => { setSentTo(null); setError(null); }}>
          Change number
        </button>
        <button type="button" className="btn" style={{ minHeight: 32, padding: 0, color: "var(--teal)" }} disabled={wait > 0 || busy} onClick={send}>
          {wait > 0 ? `Resend code in ${wait} s` : "Resend code"}
        </button>
      </div>
    </form>
  );
}

/** After a phone sign-in: "Sign in faster next time?" Creates a passkey, or remembers "Not now". */
function PasskeyOffer({ onFinish }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      await addPasskey();
      toast.success("Passkey added. Next time, sign in with it instead of a code.");
      onFinish();
    } catch (err) {
      if (!cancelled(err)) setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <h2 style={{ fontSize: 20, margin: 0, display: "flex", gap: 8, alignItems: "center" }}><PasskeyIcon size={22} />Sign in faster next time?</h2>
      <p className="muted" style={{ margin: 0 }}>
        Add a passkey and sign in with your fingerprint, face or screen lock instead of waiting for a code. It's saved by your phone or password manager, never by us.
      </p>
      {error && <span className="field-error" role="alert">{error}</span>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={create}>{busy ? "Adding…" : "Add a passkey"}</button>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { dismissOffer(); onFinish(); }}>Not now</button>
      </div>
    </div>
  );
}

const POINTS = [
  [PersonIcon, "One person, one voice", "Every account is tied to a verified phone number, so reviews come from real people, not bots."],
  [EyeOffIcon, "Your identity stays private", "Reviews show no name or number. On-chain, you're a random-looking ID that can't be traced back to you."],
  [LockIcon, "Nothing to install", "No crypto wallet or fees. We record your review on-chain for you."],
];

export default function SignIn({ mode }) {
  const addPhone = mode === "addPhone";
  useTitle(addPhone ? "Add your phone" : "Sign in");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user, signedIn, needsPhone, loading, refresh } = useAuth();
  const next = safeNext(params.get("next"));
  const [remember, setRemember] = useState(false);
  const [offering, setOffering] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState(null);

  const goOn = () => navigate(next || takeRememberedNext() || "/", { replace: true });

  if (loading) return <LoadingPage label="Checking sign-in" />;
  if (offering) {
    return (
      <main className="signin-main" style={{ minHeight: "100dvh" }}>
        <div style={{ width: "100%", maxWidth: 460 }}>
          <PasskeyOffer onFinish={goOn} />
        </div>
      </main>
    );
  }
  if (signedIn) {
    const target = next || takeRememberedNext() || "/";
    return <Navigate to={target} replace />;
  }
  if (!addPhone && needsPhone) return <Navigate to={`/addphone${next ? `?next=${encodeURIComponent(next)}` : ""}`} replace />;
  if (addPhone && !user) return <Navigate to="/login" replace />;

  /** After a code: offer a passkey once per device (unless they have one already), then go on. */
  const done = async () => {
    let offer = passkeysSupported() && !offerDismissed();
    if (offer) offer = await auth.passkeys().then((r) => r.passkeys.length === 0, () => false);
    if (offer) setOffering(true);
    await refresh();
    toast.success(addPhone ? "Phone verified. You're all set." : "You're signed in.");
    if (!offer) goOn();
  };

  async function passkeySignIn() {
    setPasskeyBusy(true);
    setPasskeyError(null);
    try {
      await signInWithPasskey(remember);
      await refresh();
      toast.success("You're signed in.");
      goOn();
    } catch (err) {
      if (!cancelled(err)) setPasskeyError(err.message);
      setPasskeyBusy(false);
    }
  }

  return (
    <div className="split">
      <aside className="slab split-aside signin-aside">
        <Link to="/" className="brand" style={{ color: "var(--on-ink)" }}>
          <LogoMark size={34} onDark />
          Starstone
        </Link>
        <h2 style={{ fontSize: "clamp(26px, 3vw, 32px)" }}>Reviews that can't be bought, edited or erased.</h2>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 20 }}>
          {POINTS.map(([Icon, title, text]) => (
            <li key={title} style={{ display: "flex", gap: 14 }}>
              <Icon />
              <div>
                <strong>{title}</strong>
                <p style={{ margin: "4px 0 0", color: "var(--on-ink-muted)", fontSize: 15 }}>{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </aside>

      <main className="signin-main">
        <div style={{ width: "100%", maxWidth: 420, display: "flex", flexDirection: "column", gap: 22 }}>
          <Link to="/" className="brand signin-mobile-brand">
            <LogoMark size={30} />
            Starstone
          </Link>
          <div>
            <h1 style={{ fontSize: 32 }}>{addPhone ? "Add your phone" : "Sign in"}</h1>
            <p className="muted" style={{ margin: "8px 0 0" }}>
              {addPhone
                ? "One last step: verify a phone number so each person gets one voice. It's never shown with your reviews."
                : "Sign in to write reviews. Reading them needs no account."}
            </p>
          </div>

          {!addPhone && params.get("error") === "google" && (
            <div className="notice warn" role="alert">
              <span>Google sign-in didn't work. Please try again, or use your phone number.</span>
            </div>
          )}

          {!addPhone && (
            <>
              <label className="check">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                <span>Keep me signed in for 30 days <span className="muted">(only on your own device)</span></span>
              </label>
              <a href={auth.googleUrl(remember)} className="btn btn-outline btn-lg btn-block" onClick={() => rememberNext(next)}>
                <GoogleLogo />Continue with Google
              </a>
              {passkeysSupported() && (
                <button type="button" className="btn btn-outline btn-lg btn-block" disabled={passkeyBusy} onClick={passkeySignIn}>
                  <PasskeyIcon />{passkeyBusy ? "Waiting for your passkey…" : "Sign in with a passkey"}
                </button>
              )}
              {passkeyError && <span className="field-error" role="alert">{passkeyError}</span>}
              <div style={{ display: "flex", alignItems: "center", gap: 12, color: "var(--muted)", fontSize: 14 }}>
                <span style={{ flex: 1, height: 1, background: "var(--line)" }} />or use your phone<span style={{ flex: 1, height: 1, background: "var(--line)" }} />
              </div>
            </>
          )}

          <PhoneForm onDone={done} submitLabel={addPhone ? "Verify phone" : "Sign in"} remember={!addPhone && remember} />

          <p className="small muted" style={{ margin: 0 }}>
            By continuing, you agree to the <Link to="/terms">terms</Link> and <Link to="/privacy">privacy policy</Link>. Reviews you post are public and permanent.
          </p>

          {addPhone && (
            <p className="small muted" style={{ margin: 0 }}>
              Signed in as {user.email || user.firstName}.{" "}
              <button type="button" className="btn" style={{ minHeight: 0, padding: 0, color: "var(--teal)", display: "inline" }} onClick={async () => { await auth.logout().catch(() => {}); await refresh(); navigate("/login"); }}>
                Use a different account
              </button>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
