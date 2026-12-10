export type Theme = "light" | "dark";

const KEY = "theme";

export function getInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // storage unavailable: fall back to the system preference
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function applyTheme(theme: Theme, persist: boolean) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  if (!persist) return;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // ignore: the choice just won't persist
  }
}
