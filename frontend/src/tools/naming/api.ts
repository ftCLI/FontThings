/**
 * The Naming tool on the Python side (font_things.naming.api.NamingApi), called through
 * ``Api.naming(method, args)``: the project of the open folder, as in Font Naming Assistant.
 */
import { call, isBrowserMode } from "@/lib/api"

export type FontRow = {
  id: number
  file: string
  path: string
  family: string
  width: number
  widthText: string
  weight: number
  weightText: string
  slope: "upright" | "italic" | "oblique"
  slopeText: string
  optical: string
  opticalText: string
  /** The words of each value, short and long. */
  words: Record<Field, [string, string]>
  /** The values that are not in the styles mapping: typed for this font only. */
  own: Field[]
  checked: boolean
  old: string
  new: string
  ps: string
  changed: boolean
  changes: string[]
  warnings: string[]
  collision: boolean
}
export type Choice = [string | number, string]
export type Field = "width" | "weight" | "slope" | "optical"
export type MappingKind = "weights" | "widths" | "slopes" | "optical"
export type MappingEntry = [string | number, string, string]
export type Options = {
  width_elidable: string
  weight_elidable: string
  optical_elidable: string
  keep_width_elidable: boolean
  keep_weight_elidable: boolean
  keep_optical_elidable: boolean
  linked_styles: [number, number] | null
  exclude_name_ids: number[]
  shorten_width: number[]
  shorten_weight: number[]
  shorten_slope: number[]
  shorten_optical: number[]
  super_family: boolean
  alt_uid: boolean
  oblique_not_italic: boolean
  auto_shorten: boolean
  cff: boolean
}
/** How far a write is: fonts done, fonts to write, the font being written. */
export type WriteProgress = { done: number; total: number; file: string }

export type WriteReport = {
  written: number
  unchanged: number
  failed: number
  missing: string[]
  fonts: { file: string; status: "saved" | "unchanged" | "failed"; out_file: string; warnings: string[]; error: string }[]
}
export type Preview = { lines: { label: string; old: string; new: string; changed: boolean; field?: string }[]; warnings: string[] }
/** `field`: where the value is in the font (OS/2.usWeightClass), for the tooltip of a label in words. */
export type DetailLine = { label: string; old: string; new: string; changed: boolean; other_platform: boolean; field: string }
export type Details = {
  file: string
  error?: string
  summary?: [string, string][]
  sections?: { title: string; note: string; compact: boolean; lines: DetailLine[] }[]
  warnings?: string[]
}
export type FamilySuggestion = {
  key: string
  old: string
  new: string
  rows: number[]
  reasons: string[]
  example: { file: string; before: string; after: string }
}
export type FamilyProposal = {
  key: string
  word: string
  kind: "weight" | "width" | "optical"
  value: number
  /** The long word the class has now; empty when it has none. */
  replaces: string
  families: string[]
  rows: number[]
}
/** Style words already in the family names (experimental): suggestions, never applied by themselves. */
export type FamilyNames = {
  dismissed: boolean
  suggestions: FamilySuggestion[]
  proposals: FamilyProposal[]
  kept: string[]
}
export type Snapshot = {
  folder: string
  source: string
  /** Saved since the folder was opened: Revert puts the files back. */
  revertable: boolean
  /** What Undo and Redo would take back or do again, or null. */
  undo: string | null
  redo: string | null
  /** Why the last automatic save failed. */
  save_error: string
  rows: FontRow[]
  collisions: string[]
  errors: string[]
  family_names: FamilyNames
  /** Some row has an optical size: the table has its column. */
  uses_optical: boolean
  /** How many fonts the Super family option gives other names; possible: some would, if all the names were written. */
  super_family: { fonts: number; possible: boolean }
  choices: Record<Field | "recalc", Choice[]>
  mapping: Record<MappingKind, MappingEntry[]>
  options: Options
  default_options: Options
  name_ids: Record<"all" | "shorten_width" | "shorten_weight" | "shorten_slope" | "shorten_optical", number[]>
}

const naming = <T>(method: string, ...args: unknown[]) => call<T>("naming", method, args)

export { isBrowserMode }

export const api = {
  snapshot: () => naming<Snapshot>("snapshot"),
  setChecked: (ids: number[], value: boolean) => naming<Snapshot>("set_checked", ids, value),
  edit: (ids: number[], field: Field | "family", value: string | number) => naming<Snapshot>("edit", ids, field, value),
  /** A value the styles mapping doesn't have, for these fonts only: a class or a slope (null for an optical size) and its words. */
  editWords: (ids: number[], field: Field, value: string | number | null, short: string, long: string) =>
    naming<Snapshot>("edit_words", ids, field, value, short, long),
  preview: (id: number) => naming<Preview>("preview", id),
  details: (id: number) => naming<Details>("details", id),
  recalc: (ids: number[], source: number) => naming<Snapshot>("recalc", ids, source),
  rebuild: () => naming<Snapshot>("rebuild"),
  revert: () => naming<Snapshot>("revert"),
  /** Undo (back) or Redo the last change to the rows, the styles mapping or the options. */
  travel: (back: boolean) => naming<Snapshot>("travel", back),
  setMapping: (kind: MappingKind, entries: MappingEntry[]) => naming<Snapshot>("set_mapping", kind, entries),
  resetMapping: (kind: MappingKind) => naming<Snapshot>("reset_mapping", kind),
  setOptions: (options: Options) => naming<Snapshot>("set_options", options),
  resetOptions: () => naming<Snapshot>("reset_options"),
  applyFamilyNames: (keys: string[]) => naming<Snapshot>("apply_family_names", keys),
  acceptFamilyProposals: (keys: string[]) => naming<Snapshot>("accept_family_proposals", keys),
  dismissFamilyNames: (value: boolean) => naming<Snapshot>("dismiss_family_names", value),
  /** The folder dialog of the app, shared by the tools. */
  pickOutputFolder: () => call<string | null>("pick_output_folder"),
  /** Without ids, every checked font that changes; with ids, only those among them. */
  write: (outputDir: string | null, ids: number[] | null = null, reorderTables = true, stamp = false) =>
    naming<{ report: WriteReport; snapshot: Snapshot }>("write", outputDir, ids, reorderTables, stamp),
  progress: () => naming<{ progress: WriteProgress | null }>("progress"),
}
