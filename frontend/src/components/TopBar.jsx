import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { maskPhone } from "../lib/format.js";
import { useAuth } from "../lib/session.jsx";
import { useTheme } from "../lib/theme.jsx";
import { CloseIcon } from "./Icons.jsx";
import { LogoMark } from "./Logo.jsx";

/** Where the account links point, and signing out. Shared by the top bar and the phone menu. */
function useNav() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const next = encodeURIComponent(location.pathname + location.search);
  const signInTo = auth.needsPhone ? `/addphone?next=${next}` : `/login?next=${next}`;
  const signOut = async () => {
    navigate("/"); // first, so signed-in-only pages don't redirect to sign-in
    await auth.signOut();
    toast.success("Signed out");
  };
  return { ...auth, signInTo, signOut, pathname: location.pathname };
}

const SunIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);
const MoonIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
  </svg>
);

/** One button: switches between light and dark (the device's setting until first used). */
export function ThemeToggle({ className = "theme-toggle" }) {
  const { theme, setChoice } = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" className={className} onClick={() => setChoice(next)} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      {theme === "dark" ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}

/** Light / Dark / Device: a segmented control for the phone menu. */
function ThemeChoice() {
  const { choice, setChoice } = useTheme();
  return (
    <div className="theme-choice" role="radiogroup" aria-label="Appearance">
      {[["light", "Light"], ["dark", "Dark"], ["system", "Device"]].map(([value, label]) => (
        <button key={value} type="button" role="radio" aria-checked={choice === value} onClick={() => setChoice(value)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export const MenuIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);

/** Phone navigation: a sheet that slides in from the right (a modal <dialog>). */
export function NavDrawer({ open, onClose }) {
  const ref = useRef(null);
  const panel = useRef(null);
  const { signedIn, needsPhone, loading, user, isAdmin, signInTo, signOut, pathname } = useNav();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal?.();
      // showModal focuses the first link (the brand), which draws a focus ring around it.
      // Focus the panel instead: keyboard users still Tab from the top, nothing looks selected.
      panel.current?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Close when the page changes (a link was followed).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    onClose();
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <dialog ref={ref} className="drawer" aria-label="Menu" onClose={onClose} onCancel={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer-panel" ref={panel} tabIndex={-1}>
        <div className="drawer-head">
          <Link to="/" className="brand" style={{ color: "var(--on-ink)" }} onClick={onClose}>
            <LogoMark size={30} onDark />
            Starstone
          </Link>
          <button type="button" className="drawer-close" aria-label="Close menu" onClick={onClose}>
            <CloseIcon size={20} />
          </button>
        </div>
        {signedIn && user?.phone && <p className="drawer-who">Signed in with {maskPhone(user.phone)}</p>}
        <nav className="drawer-links" aria-label="Main">
          <NavLink to="/" end onClick={onClose}>Explore map</NavLink>
          {signedIn && <NavLink to="/me" onClick={onClose}>My reviews</NavLink>}
          {signedIn && <NavLink to="/account" onClick={onClose}>Account</NavLink>}
          <NavLink to="/moderation" onClick={onClose}>Moderation log</NavLink>
          {isAdmin && <NavLink to="/admin" onClick={onClose}>Admin</NavLink>}
        </nav>
        <nav className="site-links drawer-site-links" aria-label="About">
          <Link to="/privacy" onClick={onClose}>Privacy</Link>
          <Link to="/terms" onClick={onClose}>Terms</Link>
        </nav>
        <div className="drawer-appearance">
          <span className="drawer-label">Appearance</span>
          <ThemeChoice />
        </div>
        <div className="drawer-foot">
          {!loading && !signedIn && (
            <Link to={signInTo} className="btn btn-bright btn-lg btn-block" onClick={onClose}>
              {needsPhone ? "Finish signing in" : "Sign in"}
            </Link>
          )}
          {signedIn && (
            <button type="button" className="btn btn-outline-light btn-lg btn-block" onClick={() => { onClose(); signOut(); }}>
              Sign out
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}

/** The menu button for phones; owns its drawer. `className` places it (map overlay or top bar). */
export function MenuButton({ className = "menu-button" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-label="Menu" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <MenuIcon />
      </button>
      <NavDrawer open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * The navigation row inside a dark slab. `brand` shows the logo (pages without the map). On phones
 * the links fold into a menu button; next to the map the whole row hides (the map has the button).
 */
export default function TopBar({ brand = false }) {
  const { signedIn, loading, needsPhone, isAdmin, signInTo, signOut } = useNav();
  return (
    <header className={`topbar${brand ? "" : " topbar-map"}`}>
      {brand && (
        <Link to="/" className="brand" aria-label="Starstone home">
          <LogoMark size={30} onDark />
          <span>Starstone</span>
        </Link>
      )}
      <span className="spacer" />
      <div className="topbar-links">
        <ThemeToggle />
        <NavLink to="/" end className="navlink">Explore map</NavLink>
        {signedIn && <NavLink to="/me" className="navlink">My reviews</NavLink>}
        {signedIn && <NavLink to="/account" className="navlink">Account</NavLink>}
        {isAdmin && <NavLink to="/admin" className="navlink">Admin</NavLink>}
        {!loading && !signedIn && (
          <Link to={signInTo} className="btn btn-outline-light">{needsPhone ? "Finish signing in" : "Sign in"}</Link>
        )}
        {signedIn && <button type="button" className="btn btn-outline-light" onClick={signOut}>Sign out</button>}
      </div>
      <MenuButton className="menu-button menu-button-dark" />
    </header>
  );
}
