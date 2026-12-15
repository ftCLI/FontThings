/** The colour theme: the one of the system, or light or dark whatever the system says. */
export type ThemeMode = "system" | "light" | "dark"

const KEY = "fontthings.theme"
const query = window.matchMedia("(prefers-color-scheme: dark)")

export function themeMode(): ThemeMode {
  const mode = localStorage.getItem(KEY)
  return mode === "light" || mode === "dark" ? mode : "system"
}

function apply(mode: ThemeMode) {
  const dark = mode === "dark" || (mode === "system" && query.matches)
  document.documentElement.classList.toggle("dark", dark)
  document.documentElement.classList.toggle("light", !dark)
}

export function setThemeMode(mode: ThemeMode) {
  localStorage.setItem(KEY, mode)
  apply(mode)
}

/** Applies the saved theme, and follows the system while the mode is "system". */
export function initTheme() {
  apply(themeMode())
  query.addEventListener("change", () => apply(themeMode()))
}
