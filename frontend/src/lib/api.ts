/** The Python side (font_things.api.Api): pywebview's bridge in the app window, POST /api/<name> in browser mode. */
export type FontFile = {
  id: number
  /** Relative to the folder, with forward slashes. */
  file: string
  outlines: "TrueType" | "PostScript"
  flavor: "" | "woff" | "woff2"
  variable: boolean
  /** TTF, OTF, WOFF2…, with " VF" for a variable font. */
  format: string
  family: string
  style: string
  weight: number
  width: number
  version: string
  glyphs: number
  upm: number
  /** "ttfautohint", "TrueType", "PostScript", or "" when the font is not hinted. */
  hinting: string
}
export type Folder = { path: string; name: string; recursive: boolean; fonts: FontFile[]; families: number; errors: string[] }
export type Details = {
  file: string
  error?: string
  title?: string
  format?: string
  sections?: { title: string; lines: [string, string][] }[]
  tables?: string[]
  features?: string[]
}
export type LogEntry = { time: string; level: "info" | "warning" | "error"; text: string }
export type Snapshot = { version: string; folder: Folder | null; log: LogEntry[] }

declare global {
  interface Window {
    pywebview?: { api: Record<string, (...args: unknown[]) => Promise<unknown>> }
    FT_BROWSER?: number
  }
}

const inBrowser = () => Boolean(window.FT_BROWSER || import.meta.env.DEV)

async function call<T>(name: string, ...args: unknown[]): Promise<T> {
  if (!inBrowser()) return (await window.pywebview!.api[name](...args)) as T
  const response = await fetch(`/api/${name}`, { method: "POST", body: JSON.stringify(args) })
  const body = await response.json()
  if (!response.ok) throw new Error(body.error ?? response.statusText)
  return body as T
}

/** Resolves when the Python side can be called. */
export function ready(): Promise<void> {
  // pywebview creates window.pywebview.api empty, then fills it and fires "pywebviewready":
  // wait for the functions themselves, not for the object.
  const filled = () => typeof window.pywebview?.api?.initial === "function"
  if (inBrowser() || filled()) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      if (!filled()) return
      window.removeEventListener("pywebviewready", done)
      clearInterval(timer)
      resolve()
    }
    window.addEventListener("pywebviewready", done)
    const timer = setInterval(done, 50)
  })
}

export const isBrowserMode = inBrowser

export const api = {
  initial: () => call<Snapshot>("initial"),
  pickFolder: (recursive: boolean) => call<Snapshot | null>("pick_folder", recursive),
  open: (folder: string, recursive: boolean) => call<Snapshot>("open", folder, recursive),
  close: () => call<Snapshot>("close"),
  reload: () => call<Snapshot>("reload"),
  details: (id: number) => call<Details>("details", id),
  clearLog: () => call<Snapshot>("clear_log"),
}
