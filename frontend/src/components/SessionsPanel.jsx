import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { auth } from "../lib/api.js";
import { addPasskey, cancelled, passkeysSupported } from "../lib/passkeys.js";
import { useAuth } from "../lib/session.jsx";
import { PasskeyIcon } from "./Icons.jsx";

const date = (value) => new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Passkeys on this account: list, add, remove. */
function Passkeys() {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    auth.passkeys().then((r) => setList(r.passkeys), () => setList([]));
  }, []);

  async function add() {
    setBusy(true);
    try {
      const passkey = await addPasskey();
      setList((l) => [...(l ?? []), { ...passkey, createdAt: new Date().toISOString(), lastUsedAt: null }]);
      toast.success("Passkey added");
    } catch (err) {
      if (!cancelled(err)) toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id) {
    setBusy(true);
    try {
      await auth.passkeyRemove(id);
      setList((l) => l.filter((p) => p.id !== id));
      toast.success("Passkey removed. Also delete it from your password manager if you like.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <strong style={{ display: "flex", gap: 8, alignItems: "center" }}><PasskeyIcon />Passkeys</strong>
      <p className="small" style={{ margin: 0, color: "var(--text-2)" }}>
        Sign in with your fingerprint, face or screen lock instead of a text message.
      </p>
      {list?.length > 0 && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {list.map((p) => (
            <li key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span className="small" style={{ minWidth: 0 }}>
                <strong>{p.name}</strong>
                <span className="muted"> · added {date(p.createdAt)}{p.lastUsedAt ? `, last used ${date(p.lastUsedAt)}` : ""}</span>
              </span>
              <button type="button" className="btn" style={{ minHeight: 32, padding: 0, color: "var(--teal)", flex: "none" }} disabled={busy} onClick={() => remove(p.id)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {passkeysSupported() ? (
        <button type="button" className="btn btn-outline" style={{ alignSelf: "flex-start" }} disabled={busy || list === null} onClick={add}>
          {busy ? "Waiting…" : list?.length ? "Add another passkey" : "Add a passkey"}
        </button>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>This browser doesn't support passkeys.</p>
      )}
    </div>
  );
}

/** Account page: passkeys, and "Sign out of all devices" (asks once to confirm). */
export default function SessionsPanel() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function signOutEverywhere() {
    setBusy(true);
    try {
      await auth.logoutAll();
      navigate("/");
      await refresh();
      toast.success("Signed out on all devices");
    } catch (err) {
      toast.error(err.message);
      setBusy(false);
    }
  }

  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }} aria-labelledby="security-title">
      <h2 id="security-title" style={{ fontSize: 20, margin: 0 }}>Sign-in and security</h2>
      <Passkeys />
      <div style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
        <p className="small" style={{ margin: 0, color: "var(--text-2)" }}>
          Lost a phone, or signed in on someone else's computer? This signs you out on every device, this one included.
        </p>
        {confirming ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={signOutEverywhere}>
              {busy ? "Signing out…" : "Yes, sign out everywhere"}
            </button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        ) : (
          <button type="button" className="btn btn-outline" style={{ alignSelf: "flex-start" }} onClick={() => setConfirming(true)}>
            Sign out of all devices
          </button>
        )}
      </div>
    </section>
  );
}
