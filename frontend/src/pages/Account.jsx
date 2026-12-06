import { Link, Navigate, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import SessionsPanel from "../components/SessionsPanel.jsx";
import TopBar from "../components/TopBar.jsx";
import { LoadingPage } from "../components/Spinner.jsx";
import { maskPhone } from "../lib/format.js";
import { useAuth } from "../lib/session.jsx";
import { useTitle } from "../lib/usePlaceSelection.js";

/** Account settings: who you're signed in as, passkeys, signing out. */
export default function Account() {
  useTitle("Account");
  const { user, loading, needsPhone, signOut } = useAuth();
  const navigate = useNavigate();

  if (loading) return <LoadingPage label="Checking sign-in" />;
  if (needsPhone) return <Navigate to="/addphone?next=/account" replace />;
  if (!user) return <Navigate to="/login?next=/account" replace />;

  return (
    <div className="page">
      <section className="slab">
        <TopBar brand />
        <div style={{ maxWidth: 720, width: "100%", margin: "0 auto", paddingTop: 8, display: "flex", flexDirection: "column", gap: 10 }}>
          <h1 style={{ fontSize: "clamp(30px, 4vw, 40px)" }}>Account</h1>
          <p className="lede">Signed in{user.phone ? ` with ${maskPhone(user.phone)}` : ""}{user.email ? ` · Google: ${user.email}` : ""}</p>
        </div>
      </section>

      <div className="account-content">
        <SessionsPanel />
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ fontSize: 20, margin: 0 }}>Public profile</h2>
          <p className="small" style={{ margin: 0, color: "var(--text-2)" }}>
            Your username and how your reviews appear to others are on <Link to="/me">My reviews</Link>.
          </p>
        </section>
        <button type="button" className="btn btn-outline" style={{ alignSelf: "flex-start" }} onClick={async () => { navigate("/"); await signOut(); toast.success("Signed out"); }}>
          Sign out
        </button>
      </div>
    </div>
  );
}
