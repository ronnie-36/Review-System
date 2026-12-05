import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { useAuth } from "../lib/session.jsx";
import { LogoMark } from "./Logo.jsx";

/** The navigation row inside a dark slab. `brand` shows the logo (pages without the map). */
export default function TopBar({ brand = false }) {
  const { signedIn, needsPhone, signOut, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const next = encodeURIComponent(location.pathname + location.search);

  const onSignOut = async () => {
    navigate("/"); // first, so signed-in-only pages don't redirect to sign-in
    await signOut();
    toast.success("Signed out");
  };

  return (
    <header className="topbar">
      {brand && (
        <Link to="/" className="brand" aria-label="Starstone home">
          <LogoMark size={30} onDark />
          <span>Starstone</span>
        </Link>
      )}
      <span className="spacer" />
      <NavLink to="/" end className="navlink">Explore map</NavLink>
      {signedIn && <NavLink to="/me" className="navlink">My reviews</NavLink>}
      {!loading && !signedIn && (
        <Link to={needsPhone ? `/addphone?next=${next}` : `/login?next=${next}`} className="btn btn-outline-light">
          {needsPhone ? "Finish signing in" : "Sign in"}
        </Link>
      )}
      {signedIn && (
        <button type="button" className="btn btn-outline-light" onClick={onSignOut}>Sign out</button>
      )}
    </header>
  );
}
