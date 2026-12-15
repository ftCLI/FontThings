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
/** Font info: a value of a table, shown in a column. */
export type InfoColumn = {
  key: string
  /** A short plain title. */
  name: string
  /** The field of the table that holds the value. */
  field: string
  /** A flag shown as a letter. */
  letter: string
  /** A flag that is rarely set: after a divider. */
  rare: boolean
  kind: "int" | "float" | "text" | "flag" | "choice"
  /** False for a value that is only recalculated, or only shown. */
  editable: boolean
  /** A flag that can only be set (Regular: setting Italic or Bold clears it). */
  set_only: boolean
  choices: [number, string][]
  min: number | null
  max: number | null
  help: string
  /** The recalculation that computes the value, if any. */
  recalc: string | null
}
/** Columns shown together; ``flags``: the flags as letters; ``menu``: a value and the flags after it, in one cell. */
export type InfoGroup = { id: string; title: string; button: string; kind: "columns" | "flags" | "menu"; columns: string[] }
export type InfoValue = number | string | boolean | null
/** A recalculation of the menu, with the options of its ftcli command (``-p``, ``-gn``). */
export type InfoRecalc = {
  id: string
  title: string
  params: { name: string; kind: "float" | "int" | "text"; default: number | string | null; min: number | null; max: number | null; flag: string; help: string }[]
}
export type InfoRow = {
  id: number
  file: string
  family: string
  /** The values of the font now, by column key. */
  values: Record<string, InfoValue>
  /** The values after writing the edits; null for a font without edits. */
  after: Record<string, InfoValue> | null
  messages: string[]
  error: string
}
export type InfoJob = { kind: "recalc" | "write"; done: number; total: number; running: boolean; cancelled: boolean }
export type InfoState = {
  tab: string
  tabs: { id: string; built: boolean; command: string }[]
  groups: InfoGroup[]
  columns: InfoColumn[]
  recalcs: InfoRecalc[]
  rows: InfoRow[]
  /** How many fonts have edits waiting to be written. */
  edited: number
  job: InfoJob | null
  report: { saved: number; unchanged: number; failed: number; cancelled: boolean } | null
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
  infoState: (tab: string) => call<InfoState>("info_state", tab),
  infoEdit: (tab: string, fontIds: number[], key: string, value: InfoValue) => call<InfoState>("info_edit", tab, fontIds, key, value),
  infoRecalc: (tab: string, fontIds: number[], op: string, params: Record<string, InfoValue> = {}) => call<InfoState>("info_recalc", tab, fontIds, op, params),
  infoReset: (tab: string, fontIds: number[] | null) => call<InfoState>("info_reset", tab, fontIds),
  infoWrite: (tab: string, outputDir: string | null) => call<InfoState>("info_write", tab, outputDir),
  infoCancel: (tab: string) => call<InfoState>("info_cancel", tab),
  clearLog: () => call<Snapshot>("clear_log"),
}
