import { useEffect, useState } from "react";
import { Icon } from "./Icon";

// Dark or light, remembered in this browser. The first time, it follows the computer's setting.
type Theme = "dark" | "light";
const KEY = "groovy-theme";

export function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // no saved choice
  }
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#f6f5f1" : "#111116");
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme as Theme) || initialTheme());
  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // not remembered
    }
  }, [theme]);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button className="icon-btn theme-toggle" title={`Switch to ${next} mode`} aria-label={`Switch to ${next} mode`} onClick={() => setTheme(next)}>
      <Icon name={theme === "dark" ? "sun" : "moon"} />
    </button>
  );
}
