import { callOf, type HintingPixels, type Unsaved } from "@/lib/api"

/** A zone of the hints: two heights they bring to the same pixel. */
export type StemsZone = { low: number; high: number; kind: "baseline" | "top" | "bottom" }
/** What a write does to the hints of the glyphs. */
export type Hints = "keep" | "new" | "fix" | "remove"
/** The zones and the stems of a font, as chosen in the page. `hints` is empty until it is chosen (`StemsChosen` says what is done then); `fix_stems` goes with new hints, `tolerance` with the fixed ones. */
export type StemsChoice = { std_h: number | null; snap_h: number[]; std_v: number | null; snap_v: number[]; zones: StemsZone[]; hints: Hints | ""; fix_stems: boolean; tolerance: number; /** FamilyBlues and FamilyOtherBlues: only Recalculate changes them. */ family: number[]; family_other: number[] }
/** `stops`: it can't be written like this. */
export type StemsProblem = { about: "horizontal" | "vertical" | "zones"; text: string; stops: boolean }
export type StemsChosen = { choice: StemsChoice; hints: Hints; /** It waits for Write. */ changed: boolean; problems: StemsProblem[] }
/** A glyph measured: where it ends, and where each of its stems starts and ends (`v`: with the glyph made upright). */
export type StemsGlyph = { name: string; code: number | null; width: number; d: string; low: number; high: number; h: [number, number][]; v: [number, number][] }
export type StemsState = StemsChosen & {
  now: StemsChoice
  /** What ftcli would choose; null when it can't, and why. */
  found: StemsChoice | null
  why: string
  max_zone: number
  hinted: boolean
  upm: number
  angle: number
  glyphs: StemsGlyph[]
  total: number
  /** The whole glyph set was measured, not only the letters and the figures. */
  whole: boolean
}
/** A static PostScript font open in the window: `file` is its path in the folder of them all. */
export type StemhistFont = { id: number; file: string; family: string; /** Its weight and if it leans: its place in the family. */ place: [number, boolean]; /** The values it has, or those that wait for Write. */ values: StemsChoice; /** It has hints, and what a write does to them. */ hinted: boolean; hints: Hints }
/** Where the letters that name the zones end, at the bottom and at the top. */
export type Ends = Record<string, [number, number]>
/** What to recalculate, with the options of `ftcli otf recalc-zones` and `otf recalc-stems`. */
export type RecalculateOptions = {
  zones: boolean
  stems: boolean
  keep: boolean
  family: boolean
  single_family: boolean
  /** The zones typed: the flat edge and the overshoot. */
  by_hand: Record<string, [number, number]>
  curves: boolean
  max_h: number
  max_v: number
  /** Measure some letters, or every glyph. */
  samples: boolean
  letters: Record<"std_h" | "std_v" | "snap_h" | "snap_v", string>
  distance: number
  /** Null: the one of each font. */
  angle: number | null
}
export type Stemhist = {
  folder: string
  fonts: StemhistFont[]
  /** The files asked for that can't be open here. */
  skipped: string[]
  /** The fonts with something that waits for Write, and those that can't be written, with why. */
  changed: number[]
  wrong: { id: number; text: string }[]
  undo: string | null
  redo: string | null
  job: { kind: "write" | "recalculate" | "hints"; done: number; total: number; running: boolean; paused: boolean; current: string; step: string } | null
  report: ({ failed: string[]; cancelled: boolean } & ({ kind: "write"; saved: number; /** With no overlapping stems to fix. */ unchanged: number; overwrite: boolean } | { kind: "recalculate" | "hints"; changed: number; total: number })) | null
}
/** At the start, or asked by FontThings: the font to show and what to say, told once. */
export type StemhistStart = Stemhist & { show: number | null; notice: string | null }
export type StemhistReview = { id: number; file: string; lines: { label: string; old: string | number | null; new: string | number | null }[] }

const call = callOf("stemhist")

/** What OTF hinting calls: `StemhistApi` of stemhist.py. */
export const stemhist = {
  initial: () => call<StemhistStart>("initial"),
  state: () => call<Stemhist>("state"),
  open: (paths: string[]) => call<Stemhist>("open", paths),
  pickFonts: () => call<Stemhist | null>("pick_fonts"),
  pickFolder: () => call<Stemhist | null>("pick_folder"),
  /** Null when another font was asked for meanwhile. */
  stems: (fontId: number, whole: boolean, curves: boolean) => call<StemsState | null>("stems_state", fontId, whole, curves),
  choose: (fontId: number, choice: StemsChoice, whole: boolean, curves: boolean) => call<StemsChosen>("stems_choose", fontId, choice, whole, curves),
  pixels: (fontId: number, text: string, sizes: number[]) => call<HintingPixels | null>("stems_pixels", fontId, text, sizes),
  edges: (fontIds: number[]) => call<Record<string, { upm: number; ends: Ends }>>("edges", fontIds),
  recalculate: (fontIds: number[] | null, options: RecalculateOptions) => call<Stemhist>("recalculate", fontIds, options),
  changeHints: (fontIds: number[], hints: Hints, fixStems: boolean, tolerance: number, drop: boolean) => call<Stemhist>("change_hints", fontIds, hints, fixStems, tolerance, drop),
  travel: (back: boolean) => call<Stemhist>("travel", back),
  review: () => call<StemhistReview[]>("review"),
  write: (fontIds: number[] | null, outputDir: string | null, reorderTables: boolean, stamp: boolean) => call<Stemhist>("write", fontIds, outputDir, reorderTables, stamp),
  pause: (paused: boolean) => call<Stemhist>("pause", paused),
  cancel: () => call<Stemhist>("cancel"),
  unsaved: () => call<Unsaved>("unsaved"),
  quitAsked: () => call<Unsaved>("quit_asked"),
  quit: () => call<void>("quit"),
}
