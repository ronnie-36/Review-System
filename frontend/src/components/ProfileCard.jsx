import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { profiles } from "../lib/api.js";
import { displayName, pseudonym } from "../lib/identity.js";
import { useAuth } from "../lib/session.jsx";
import Avatar from "./Avatar.jsx";

/** "Your public profile": how others see you, and an optional username. */
export default function ProfileCard() {
  const { refresh } = useAuth();
  const [me, setMe] = useState(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    profiles.me().then((p) => {
      setMe(p);
      setValue(p.username ?? "");
    }).catch(() => {});
  }, []);

  if (!me) return null;

  async function save(username) {
    setBusy(true);
    setError(null);
    try {
      const updated = await profiles.setUsername(username);
      setMe(updated);
      setValue(updated.username ?? "");
      refresh();
      toast.success(updated.username ? `You're now ${updated.username} on your reviews.` : "Username removed.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const changed = value.trim().toLowerCase() !== (me.username ?? "");
  return (
    <section className="card profile-card" aria-labelledby="profile-card-title">
      <h2 id="profile-card-title" style={{ fontSize: 18 }}>Your public profile</h2>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Avatar address={me.address} size={48} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, overflowWrap: "anywhere" }}>{displayName(me.address, me.username)}</div>
          <Link to={`/u/${me.address}`} className="small">View your profile</Link>
        </div>
      </div>
      <form
        className="field"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) save(value.trim() || null);
        }}
      >
        <label className="label" htmlFor="username">Username <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></label>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            id="username"
            className="input"
            value={value}
            maxLength={20}
            autoComplete="off"
            spellCheck="false"
            placeholder={pseudonym(me.address).toLowerCase().replaceAll(" ", "_")}
            onChange={(e) => setValue(e.target.value)}
            disabled={busy}
          />
          <button type="submit" className="btn btn-primary" disabled={busy || !changed}>Save</button>
        </div>
        <span className="field-hint">
          Shown on your reviews instead of “{pseudonym(me.address)}”. Don't use your real name. 3–20 letters, numbers, dots or underscores.
        </span>
        {error && <span className="field-error" role="alert">{error}</span>}
        {me.username && (
          <button type="button" className="btn" style={{ alignSelf: "flex-start", minHeight: 32, padding: 0, color: "var(--teal)" }} disabled={busy} onClick={() => save(null)}>
            Remove username
          </button>
        )}
      </form>
    </section>
  );
}
