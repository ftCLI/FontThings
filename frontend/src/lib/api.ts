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
export type Folder = {
  path: string
  name: string
  recursive: boolean
  fonts: FontFile[]
  families: number
  errors: string[]
  /** How many fixes the last check of the Fix tool found needed; null before a check. */
  fixes_needed: number | null
}
export type FixParam = {
  name: string
  type: "bool" | "int" | "float" | "str"
  default: unknown
  choices: (string | number)[] | null
  /** What each value of a small integer range means ("1": "Only set the italic bits"). */
  choice_labels: Record<string, string>
  min: number | null
  max: number | null
  help: string
  /** The command line option (--mode). */
  flag: string
}
/** `description`: paragraphs; the items of a list start with "• ". */
export type Fix = { id: string; name: string; title: string; summary: string; description: string[]; scope: string[]; params: FixParam[] }
export type FixStatus = "needed" | "ok" | "n/a" | "error"
export type FixResult = { status: FixStatus; reason?: string; messages: string[] }
export type Job = { kind: "check" | "apply"; done: number; total: number; running: boolean; cancelled: boolean }
export type FixReport = {
  saved: number
  unchanged: number
  failed: number
  cancelled: boolean
  fonts: { file: string; status: "saved" | "unchanged" | "failed"; messages: string[]; out_file: string }[]
}
export type FixState = {
  catalog: Fix[]
  params: Record<string, Record<string, unknown>>
  /** By font id, then by fix id; null before the first check. */
  results: Record<string, Record<string, FixResult>> | null
  /** The parameters changed after the last check. */
  stale: boolean
  job: Job | null
  report: FixReport | null
}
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

export async function call<T>(name: string, ...args: unknown[]): Promise<T> {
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
  snapshot: () => call<Snapshot>("snapshot"),
  pickFolder: (recursive: boolean) => call<Snapshot | null>("pick_folder", recursive),
  open: (folder: string, recursive: boolean) => call<Snapshot>("open", folder, recursive),
  close: () => call<Snapshot>("close"),
  reload: () => call<Snapshot>("reload"),
  details: (id: number) => call<Details>("details", id),
  pickOutputFolder: () => call<string | null>("pick_output_folder"),
  fixState: () => call<FixState>("fix_state"),
  fixSetParam: (fix: string, name: string, value: unknown) => call<FixState>("fix_set_param", fix, name, value),
  fixResetParams: () => call<FixState>("fix_reset_params"),
  fixCheck: () => call<FixState>("fix_check"),
  fixApply: (fixes: string[], fontIds: number[], outputDir: string | null, reorderTables: boolean) =>
    call<FixState>("fix_apply", fixes, fontIds, outputDir, reorderTables),
  fixCancel: () => call<FixState>("fix_cancel"),
  clearLog: () => call<Snapshot>("clear_log"),
}
