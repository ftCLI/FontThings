import { callOf, type HintingPixels, type Unsaved } from "@/lib/api"

/** A zone of the hints: two heights they bring to the same pixel. */
export type StemsZone = { low: number; high: number; kind: "baseline" | "top" | "bottom" }
/** The zones and the stems of a font, as chosen in the page. `hint`: a write hints the glyphs again. */
export type StemsChoice = { std_h: number | null; snap_h: number[]; std_v: number | null; snap_v: number[]; zones: StemsZone[]; hint: boolean }
/** `stops`: it can't be written like this. */
export type StemsProblem = { about: "horizontal" | "vertical" | "zones"; text: string; stops: boolean }
export type StemsChosen = { choice: StemsChoice; /** It waits for Write. */ changed: boolean; problems: StemsProblem[] }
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
export type StemhistFont = { id: number; file: string; family: string }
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
  job: { done: number; total: number; running: boolean; current: string; step: string } | null
  report: { saved: number; failed: string[]; cancelled: boolean; overwrite: boolean } | null
}
/** At the start, or asked by FontThings: the font to show and what to say, told once. */
export type StemhistStart = Stemhist & { show: number | null; notice: string | null }
export type StemhistReview = { id: number; file: string; lines: { label: string; old: string | number | null; new: string | number | null }[] }

const call = callOf("stemhist")

/** What OTF Stemhist calls: `StemhistApi` of stemhist.py. */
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
  travel: (back: boolean) => call<Stemhist>("travel", back),
  review: () => call<StemhistReview[]>("review"),
  write: (fontIds: number[] | null, outputDir: string | null, reorderTables: boolean, stamp: boolean) => call<Stemhist>("write", fontIds, outputDir, reorderTables, stamp),
  cancel: () => call<Stemhist>("cancel"),
  unsaved: () => call<Unsaved>("unsaved"),
  quitAsked: () => call<Unsaved>("quit_asked"),
  quit: () => call<void>("quit"),
}
