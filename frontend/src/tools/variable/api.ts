import { callOf, type Unsaved } from "@/lib/api"

export type Axis = { tag: string; name: string; min: number; default: number; max: number; hidden: boolean }
/** A place of the design space: the value of each axis, by its tag. */
export type Place = Record<string, number>
export type Instance = { name: string; at: Place; added?: boolean }
/** A value of an axis with a name (STAT): left out of the names when elidable. */
export type Named = { value: number; name: string; elidable: boolean; /** The bold value STAT links to this one. */ linked?: number | null }
/** What an axis is in the names. Only the registered axes say it by themselves. */
export type Role = "weight" | "width" | "optical" | "slope" | "other" | "none"
/** What the page knows of a style and the font can't tell; what is null is left to the font. */
export type More = { bold?: boolean | null; italic?: boolean | null; weight?: number | null; width?: number | null }
/** What no table of a font keeps of a family: the window remembers it. */
export type KeptFamily = {
  roles?: Record<string, Role>
  /** The OS/2 class of the values of an axis of its own that is a weight or a width. */
  classes?: Record<string, { value: number; cls: number }[]>
  /** The instances only to export. */
  extra?: { at: Place; name?: string }[]
  /** The family of the static fonts, and whether the words of width, size and the others go in it. */
  family?: string; inFamily?: boolean
}
/** Fonts put together by hand (`joined`, by path) and those worked on alone. */
export type Groups = { joined: [string, string][]; apart: string[] }
export type Kept = { groups?: Groups; families?: Record<string, KeptFamily> }
export type Font = { id: number; /** Another one when the file changes. */ stamp: string; values: Record<string, Named[]>; order: string[]; italic: boolean; file: string; folder: string; desktop: string; family: string; axes: Axis[]; instances: Instance[]; sample: string }
export type Opened = { fonts: Font[]; show: number | null; problems: string[] }
/** At the start, or asked by FontThings: what to say, told once, and what is remembered. */
export type Started = Opened & { notice: string | null; kept: Kept }
export type Exported = { folder: string; /** Files of the same name are replaced; if not, the new ones get a number. */ replace: boolean }
/** What Write puts in the fonts: only what changed. `styles` is the name of an instance in each font, by its id. */
export type Changes = {
  values: Record<string, { value: number; name: string | null; elidable: boolean }[]>
  order: string[] | null
  instances: { kind: "add" | "remove" | "rename"; at: Place; styles: Record<number, string> }[]
}
export type StaticFont = { id: number; at: Place; family: string; style: string; more: More }
export type SmallerFont = { id: number; limits: Record<string, [number, number, number]>; was: string; family: string; style: string | null; more: More }
export type Planned = { file: string; problem: string | null; exists: boolean }
export type Job = { running: boolean; done: number; total: number; now: string; files: number; folder: string; problems: string[]; stopped: boolean; paused: boolean; replaced: number; sizes: [number, number] | null }

const call = callOf("variable")

/** What the window calls: `VariableApi` of variable/window.py. */
export const variable = {
  initial: () => call<Started>("initial"),
  open: (paths: string[]) => call<Opened>("open", paths),
  pickFonts: () => call<Opened | null>("pick_fonts"),
  pickFolder: () => call<Opened | null>("pick_folder"),
  /** Null when no file was changed by another window or program. */
  fresh: () => call<Opened | null>("fresh"),
  data: (id: number) => call<string>("data", id),
  keep: (name: keyof Kept, value: unknown) => call<void>("keep", name, value),
  waiting: (ids: number[]) => call<void>("waiting", ids),
  write: (ids: number[], names: string[], changes: Changes, outputDir: string | null, reorderTables: boolean, stamp: boolean) =>
    call<{ opened: Opened | null; write: number | null; files: string[] }>("write", ids, names, changes, outputDir, reorderTables, stamp),
  travel: (write: number, back: boolean) => call<Opened>("travel", write, back),
  planStatic: (fonts: StaticFont[], formats: string[], folder: string) => call<Planned[]>("plan_static", fonts, formats, folder),
  exportStatic: (fonts: StaticFont[], formats: string[], to: Exported, overlaps: string) => call<Job>("export_static", fonts, formats, to.folder, to.replace, overlaps),
  exportSmaller: (fonts: SmallerFont[], changes: Changes, formats: string[], to: Exported) => call<Job>("export_smaller", fonts, changes, formats, to.folder, to.replace),
  job: () => call<Job>("job"),
  stop: () => call<void>("stop"),
  pause: (on: boolean) => call<Job>("pause", on),
  putBack: () => call<Job>("put_back"),
  unsaved: () => call<Unsaved>("unsaved"),
  quitAsked: () => call<Unsaved>("quit_asked"),
  quit: () => call<void>("quit"),
}
