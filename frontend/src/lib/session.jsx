import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { auth } from "./api.js";

const AuthContext = createContext(null);

/**
 * Who is signed in, from GET /auth/check (the session cookie is httpOnly, so the app can't read
 * it). `user` is undefined while loading, null when signed out, else the profile.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined);

  const refresh = useCallback(async () => {
    try {
      setUser(await auth.check());
    } catch {
      setUser(null);
    }
  }, []);

  const signOut = useCallback(async () => {
    await auth.logout().catch(() => {});
    setUser(null);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({
      user,
      loading: user === undefined,
      // A Google sign-in counts as fully signed in once a phone number is verified.
      signedIn: Boolean(user?.hasPhone),
      needsPhone: Boolean(user && !user.hasPhone),
      isAdmin: Boolean(user?.isAdmin),
      refresh,
      signOut,
    }),
    [user, refresh, signOut]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
