import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

// Light / dark theme. The choice is "light", "dark" or "system" (follow the device). index.html
// applies it before the first paint (same key), so pages don't flash white in dark mode.
const KEY = "starstone:theme";
const media = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

const readChoice = () => {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
};
const resolve = (choice) => (choice === "system" ? (media?.matches ? "dark" : "light") : choice);

function apply(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#0b1417" : "#122026");
}

const ThemeContext = createContext({ choice: "system", theme: "light", setChoice: () => {} });

export function ThemeProvider({ children }) {
  const [choice, setChoiceState] = useState(readChoice);
  const [systemDark, setSystemDark] = useState(() => Boolean(media?.matches));
  const theme = choice === "system" ? (systemDark ? "dark" : "light") : choice;

  useEffect(() => apply(theme), [theme]);
  useEffect(() => {
    if (!media) return;
    const onChange = (e) => setSystemDark(e.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const setChoice = useCallback((next) => {
    try {
      if (next === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {
      // private mode: the choice lasts for this visit
    }
    setChoiceState(next);
  }, []);

  const value = useMemo(() => ({ choice, theme, setChoice }), [choice, theme, setChoice]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
export { resolve as resolveTheme };
