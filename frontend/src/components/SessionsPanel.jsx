import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { auth } from "../lib/api.js";
import { useAuth } from "../lib/session.jsx";
import InfoPanel from "./InfoPanel.jsx";

/** "Sign out of all devices": ends every session of this account (asks once to confirm). */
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
    <InfoPanel title="Signed-in devices" hint="Sign out everywhere">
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
    </InfoPanel>
  );
}
