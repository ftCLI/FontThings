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
/** Hinting: a command, for all the static fonts or for the PostScript ones (`group`); `cli`: those of ftcli. */
export type HintingCommand = { id: string; group: string; title: string; cli: string; summary: string; description: string[]; scope: string[]; params: FixParam[] }
/** `zones`: a PostScript font has the zones its hints line up with; `restricted`: its license asks for a permission. */
export type HintingRead = { zones: boolean; restricted: boolean }
export type HintingState = {
  catalog: HintingCommand[]
  params: Record<string, Record<string, unknown>>
  /** By font id. */
  fonts: Record<string, HintingRead>
  job: Job | null
  report: OutlinesReport | null
  undo: string | null
  redo: string | null
  /** Fonts with edits that wait for Write. */
  waiting: number
}
export type PixelImage = { src: string; w: number; h: number }
/** A text pixel by pixel, at each size asked for; `own`: false when the font has none of its characters and others are drawn. */
export type HintingPixels = { own: boolean; messages: string[]; now: PixelImage[]; after: PixelImage[] }
/** The zones and the stems, now and measured; `name` is empty for a zone that is not measured, `after` null when it goes. */
export type HintingZones = {
  letters: { d: string; x: number }[]
  width: number
  upm: number
  rows: { name: string; now: [number, number] | null; after: [number, number] | null }[]
  stems: { name: string; field: string; now: number | null; after: number }[]
  same: boolean
}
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
/** The glyph view: the glyphs of a font, [name, code points, width, block, kind] by index. */
export type GlyphEntry = [name: string, codes: number[], width: number, block: string, kind: string]
export type GlyphAxis = { tag: string; name: string; min: number; default: number; max: number }
export type GlyphList = {
  glyphs: GlyphEntry[]
  upm: number
  ascent: number
  descent: number
  lines: [label: string, y: number][]
  axes: GlyphAxis[]
  instances: { name: string; at: Record<string, number> }[]
  truetype: boolean
}
export type GlyphFilter = "composites" | "empty" | "unreachable" | "overlaps"
/** A glyph as the file has it: `contours` are [x, y, on-curve]. */
export type GlyphData = {
  gid: number
  names: [code: number, name: string][]
  d: string
  contours: [number, number, 0 | 1][][]
  /** `contours`: those the component draws, where it draws them. */
  components: { name: string; gid: number; at: number[]; d: string; contours: [number, number, 0 | 1][][] }[]
  width: number
  bounds: [number, number, number, number] | null
  anchors: { x: number; y: number; name: string }[]
  features: [tag: string, from: string][]
  used_by: [gid: number, name: string][]
  stems: { h: [number, number][]; v: [number, number][] } | null
  zones: [number, number][]
}
/** The scan of a folder being opened: `total` is 0 while its files are being listed. */
export type Opening = { name: string; done: number; total: number; current: string }
export type CollectionFile = { id: number; file: string; format: "TTC" | "OTC"; family: string; styles: string[]; count: number; glyphs: number; upm: number }
export type Folder = {
  path: string
  name: string
  recursive: boolean
  fonts: FontFile[]
  /** The font collections (TTC, OTC), which only the Converter takes: ids below 0. */
  collections: CollectionFile[]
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
  /** The usual values, which the arrow keys go to (units per em). */
  steps: number[]
  /** How much the arrow keys move a number, when it has no usual values. */
  increment: number | null
  /** A list of values (a list of names, typed separated by spaces). */
  multiple: boolean
  /** How the page names it, when its name alone does not say it. */
  label?: string
}
/** `description`: paragraphs; the items of a list start with "• ". */
export type Fix = { id: string; name: string; title: string; summary: string; description: string[]; scope: string[]; params: FixParam[]; /** The values alone tell it, before the check. */ values: boolean; /** Nothing to run: the right value is typed in its page. */ by_hand: boolean }
/** What the values of the files say is wrong, by font id and by the fix that puts it right. */
export type FixProblems = Record<string, Record<string, { messages: string[]; keys: string[] }>>
/** `hand`: a problem that no fix puts right in this font: a value to type, or one the fix leaves as it is. */
export type FixStatus = "needed" | "ok" | "n/a" | "error" | "hand"
export type FixResult = { status: FixStatus; reason?: string; messages: string[] }
export type Job = { kind: "check" | "apply"; done: number; total: number; running: boolean; cancelled: boolean; paused: boolean; current: string; step: string }
export type FixReport = {
  saved: number
  unchanged: number
  failed: number
  cancelled: boolean
  /** Saved over the fonts (one step of Undo), not as copies. */
  overwrite: boolean
  fonts: { file: string; status: "saved" | "unchanged" | "failed"; messages: string[]; out_file: string }[]
}
export type FixState = {
  catalog: Fix[]
  params: Record<string, Record<string, unknown>>
  /** By font id, then by fix id; null before the first check. */
  results: Record<string, Record<string, FixResult>> | null
  /** The parameters changed after the last check. */
  stale: boolean
  /** Fonts that another tool wrote after the last check: they have no results. */
  unchecked: number[]
  job: Job | null
  report: FixReport | null
  /** The fonts with edits that wait for Write. */
  waiting: number
  /** The last write over the fonts that Undo takes back, whichever tool made it, and the one Redo makes again. */
  undo: string | null
  redo: string | null
}
/** Outlines and glyphs: a command of the catalog, with the group of the list it is in. */
export type OutlinesCommand = {
  id: string
  group: string
  title: string
  /** The command line: "font correct-contours". */
  cli: string
  /** What an item of the check is: "glyph" (drawn), "mapping", "subtable", "name", "font". */
  unit: string
  summary: string
  description: string[]
  scope: string[]
  params: FixParam[]
}
/** "missing": the command needs a value (`reason`) before it can run. */
export type OutlinesResult = { status: "needed" | "ok" | "n/a" | "missing" | "error"; reason?: string; messages: string[]; items: string[] }
export type OutlinesReport = FixReport & { total: number }
export type OutlinesState = {
  catalog: OutlinesCommand[]
  params: Record<string, Record<string, unknown>>
  /** The last check of each command on each font (by font id, then command id): what is missing was not checked. */
  results: Record<string, Record<string, OutlinesResult>>
  /** The commands whose parameters changed after their check. */
  changed: string[]
  job: Job | null
  report: OutlinesReport | null
  /** What Undo and Redo take back, or null. */
  undo: string | null
  redo: string | null
  /** Fonts with edits waiting in Fonts. */
  waiting: number
}
export type GlyphDrawing = { d: string; pts: [number, number, number][]; adv: number }
export type GlyphDrawings = { glyph: string; before: GlyphDrawing | null; after: GlyphDrawing | null; upm: number }
/** Fonts › Features: a feature of a font, of GSUB or GPOS; `auto`: an application applies it by itself. */
export type ViewedFeature = { tag: string; name: string; tables: ("GSUB" | "GPOS")[]; auto: boolean }
export type TextLanguage = { key: string; script: string; code: string }
export type FeatureView = { features: ViewedFeature[]; languages: TextLanguage[] }
/** A text a feature changes, without and with it; `wider`: by how many units; `language`: the one it needs. */
export type FeatureExample = { text: string; language: TextLanguage | null; wider: number; before: TextDrawing; after: TextDrawing }
/** `count`: the texts it changes; `uncoded`: the glyphs it takes that no character gives. */
export type FeatureExamples = { tag: string; count: number; uncoded: number; languages: TextLanguage[]; items: FeatureExample[] }
/** A text with some features on, and each feature that changes it, without and with that one. */
export type FeatureText = { drawn: TextDrawing; names: string[]; changes: Record<string, { before: TextDrawing; after: TextDrawing }> }
/** Features: a substitution feature of a font. */
export type FontFeature = { tag: string; /** The name the font gives it ("Alternate a"), or nothing. */ name: string }
/** `taken`: the stylistic sets of GPOS, which are not free either. `error`: why the features can't be read. */
export type FontFeatures = { features: FontFeature[]; taken: string[]; languages: FeatureLanguage[]; error: string }
/** A language without some of the features its script has by default: "latn/ESP", with the codes its names in words come from ("Latn", "es"). */
export type FeatureLanguage = { key: string; script: string; code: string; missing: string[] }
/** A copy of some features (`old`) under a new tag, with the name to show; only in the fonts with all those it `needs`. */
export type FeatureCopy = { old: string[]; new: string; name: string; needs: string[] }
export type FeaturesState = {
  /** By font id. */
  fonts: Record<string, FontFeatures>
  job: Job | null
  report: OutlinesReport | null
  undo: string | null
  redo: string | null
  /** Fonts with edits that wait for Write. */
  waiting: number
}
/**
 * How the fonts of a family differ in a feature: those without it (or, `only`, the few with it), those where it leaves
 * some `texts` as they are, those with another `name` than the `usual` one. `slope`: it tells the upright fonts from the
 * italic ones.
 */
export type FeatureDifference = {
  id: string
  kind: "feature" | "characters" | "name"
  tag: string
  slope: boolean
  only: boolean
  usual: string
  fonts: { id: number; texts: string[]; name: string }[]
}
/** `left`: the fonts still to read, of the `total`: ask again. `families`: those with some difference. */
export type FeaturesComparison = { left: number; total: number; families: Record<string, FeatureDifference[]> }
/** What some features change in a font (`count` characters or combinations), or a text typed, line by line; `language`: the one a line is in (ROM), when only it changes. */
export type FeaturesPreview = { count: number; more: boolean; lines: { language: string; before: TextDrawing; after: TextDrawing }[] }
export type TextDrawing = { glyphs: [d: string, x: number, y: number][]; ids: number[]; width: number; upm: number }
/** Font info: a value of a table, shown in a column. */
export type InfoColumn = {
  key: string
  /** A short plain title. */
  name: string
  /** The field of the table that holds the value. */
  field: string
  /** A flag shown as a letter. */
  letter: string
  /** ``text``: a short code (the vendor ID); ``string``: a name, in a wider column. */
  kind: "int" | "float" | "text" | "string" | "flag" | "choice" | "bits"
  /** The width of the column in pixels; 0: by its kind. */
  width: number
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
  /** Where the value is changed, in a page that only shows it. */
  note?: string
  /** The value can be removed from the font (a name of CFF, its unique ID): emptied, it is deleted. */
  deletable: boolean
}
/** Columns shown together; ``flags``: the flags as letters; ``menu``: a value and the flags after it, in one cell. */
export type InfoGroup = { id: string; title: string; button: string; kind: "columns" | "flags" | "menu"; columns: string[] }
export type InfoValue = number | string | boolean | null
/** An option of an ftcli command, as a dialog asks for it. */
export type InfoParam = {
  name: string
  label: string
  /** ``list``: several integers (``-n 1 -n 2``); ``choice``: one of ``choices``. */
  kind: "float" | "int" | "text" | "bool" | "list" | "choice"
  default: number | string | boolean | null
  /** What an empty value means (the command's default). */
  empty: string
  required: boolean
  choices: [number, string][]
  min: number | null
  max: number | null
  flag: string
  help: string
}
/** An entry of a menu (Recalculate, Delete, Build…), with the options of its ftcli command. */
/** A command of a menu; one with a ``preset`` runs with it, without asking for options. */
export type InfoOp = { id: string; title: string; command: string; params: InfoParam[]; preset?: Record<string, InfoValue> }
export type InfoRecalc = InfoOp
/** A record of the name table of a font: the string now and after the edits. */
export type NameRecord = {
  key: string
  name_id: number
  /** The plain name of the name ID. */
  name: string
  platform: string
  language: string
  /** Null for a record that the edits add. */
  string: string | null
  /** Null for a record that the edits delete. */
  after: string | null
  status: "" | "changed" | "added" | "deleted"
  /** The options of ``name set-name`` for the record; null if ftcli can't set it. */
  set: Record<string, InfoValue> | null
  /** The options of ``name del-names`` for the record. */
  remove: Record<string, InfoValue | number[]> | null
}
export type NameMenus = {
  delete: InfoOp[]
  build: InfoOp[]
  /** Add a name, Find and replace, Strip spaces, by operation id. */
  others: Record<string, InfoOp>
  /** The plain names of the name IDs. */
  name_ids: Record<string, string>
}
/** A step of Undo and Redo: the edit it takes back or makes again, and in how many fonts. */
export type InfoStep = {
  /** write: a write over the fonts, taken back when no edit is left to (its title says what it was). */
  kind: "set" | "back" | "recalc" | "command" | "reset" | "drop" | "write"
  /** The value, for set and back. */
  key?: string
  title?: string
  /** For drop: the kind of the edit that was taken back. */
  change?: InfoChange["kind"]
  fonts: number
}
/** An edit that waits for Write, with the fonts that have it. */
export type InfoChange = {
  id: string
  kind: "set" | "recalc" | "command"
  title: string
  /** The value set by hand, and what it is set to (null: not the same in every font). */
  key?: string
  value?: InfoValue
  /** The values that a recalculation computes, or the main names that a command sets or deletes. */
  keys?: string[]
  fonts: number[]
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
  /** In the name tab: how many records the edits add, change or delete. */
  changes?: number
  /** In the name tab: the main names of the font, by name ID. */
  names?: Record<string, InfoName>
  /** Writing changes the font, in any table. */
  modified: boolean
  /** The values that what waits in Line height and Build names changes, as they are after it and after the edits. */
  built?: Record<string, InfoValue>
  /** Those of `built` that come from Line height. */
  from_line?: string[]
  /** The values with an edit of their own (set by hand or recalculated): they can be taken back one by one. */
  own?: string[]
}
/** A main name of a font: its string now and after the edits, and the options of set-name that write it (null: it can't be set). */
/** Something wrong in a font, told from its values: the values it is about and the fixes of a click. */
export type InfoProblem = { id: string; title: string; text: string; values: string; keys: string[]; fixes: { id: string; label: string; recalc: boolean }[] }
export type InfoName = { string: string | null; after: string | null; set: Record<string, unknown> | null }
export type InfoJob = { kind: "recalc" | "write"; done: number; total: number; running: boolean; cancelled: boolean; current?: string }
export type InfoState = {
  tab: string
  tabs: { id: string; built: boolean; command: string }[]
  groups: InfoGroup[]
  columns: InfoColumn[]
  recalcs: InfoRecalc[]
  rows: InfoRow[]
  /** In the name tab: the font whose records are shown, and its records. */
  focus: number | null
  records: NameRecord[] | null
  /** The commands of the toolbar: ftcli name in the name tab, ftcli cff in the CFF one. */
  menus: NameMenus | null
  /** What Undo and Redo would do, or null when there is nothing to take back or to make again. */
  undo: InfoStep | null
  redo: InfoStep | null
  /** How many fonts writing changes. */
  edited: number
  /** How many fonts have edits, also those that change nothing (Reset drops them). */
  pending: number
  job: InfoJob | null
  /** How the last job went: a write, or a recalculation (how many of its fonts it changes). */
  report: { saved: number; unchanged: number; failed: number; cancelled: boolean; overwrite: boolean } | { title: string; changed: number; total: number; failed: number } | null
  /** The last write of this folder: its numbers, when it ended (seconds since 1970) and the folder of the copies, if it wrote copies. */
  last_write: InfoLastWrite | null
  /** After a name or CFF command: how many of the fonts it was given to it changes. */
  outcome?: { changed: number; total: number; /** Of the slope: fonts without an H to measure, and upright ones with Italic on. */ failed?: number; upright?: number } | null
}
/** What a write does, by part: the values changed by hand, the names built, the line height. */
export type PendingPart = "edits" | "names" | "line" | "instances" | "stems"
/** A change of any page, or the last write over the fonts (`write`). */
/** Variable fonts: a value of an axis with its name, from STAT and the changes that wait. */
export type VariableValue = { value: number; name: string; elidable: boolean; cls: number | null; linked: number | null; change: "" | "new" | "renamed" | "changed" | "removed"; was: string | null }
export type VariableRole = "weight" | "width" | "optical" | "slope" | "other" | "none"
export type VariableAxis = { tag: string; name: string; min: number; default: number; max: number; role: VariableRole; order: number | null; role_changed: boolean; values: VariableValue[] }
export type VariableInstanceFont = { id: number; has: boolean; style: string | null; postscript: string | null; fresh_style: string; fresh_postscript: string }
export type VariableInstance = {
  key: string
  at: Record<string, number>
  /** ``fvar``: a named instance of the fonts; ``added``: one that waits for Write. */
  origin: "fvar" | "added"
  change: "" | "add" | "remove" | "rename"
  style: string | null
  postscript: string | null
  /** The names the axis names give it. */
  fresh_style: string
  fresh_postscript: string
  missing: { tag: string; value: number }[]
  problems: string[]
  fonts: VariableInstanceFont[]
}
export type VariableFamily = {
  /** The name of the group: its family, with its axes when other fonts of the family have others. */
  family: string
  /** The family alone. */
  title: string
  /** One file worked on alone, and the group it is in otherwise. */
  alone: boolean
  design: string
  /** The families of the group, its first one first. */ families: string[]; tags: string[]; fonts: number[]; axes: VariableAxis[]; order: string[]; instances: VariableInstance[]; waiting: number[] }
export type VariableState = { families: VariableFamily[] }
/** A value with its name, the class of OS/2 of a custom axis, or both. */
export type ValueName = { tag: string; value: number; name?: string; cls?: number }
export type VariableChange =
  | { kind: "name"; tag: string; value: number; name: string }
  | { kind: "names"; names: ValueName[] }
  | { kind: "elidable" | "removed"; tag: string; value: number; on: boolean }
  | { kind: "class"; tag: string; value: number; cls: number | null }
  | { kind: "role"; tag: string; role: VariableRole }
  | { kind: "move"; tag: string; by: -1 | 1 }
  | { kind: "add"; at: Record<string, number>[]; names?: ValueName[] }
  | { kind: "instance"; at: Record<string, number>; fvar: "remove" | "rename" | null }
  | { kind: "rename"; at: Record<string, number>[] }
  | { kind: "place"; at: Record<string, number>; to: Record<string, number> }

/** A static font to make: its names and its file. */
export type StaticOutput = {
  /** The variable font it comes from. */
  id: number
  file: string
  family: string
  style: string
  family_id1: string
  style_id2: string
  full: string
  postscript: string
  weight_class: number | null
  width_class: number | null
  path: string
  /** A file with this name is there: it is replaced. */
  exists: boolean
  /** Another static font has the same name. */
  clash: boolean
  /** The characters of the names that the PostScript name, and so the file, is written without. */
  dropped: string
}
export type StaticInstance = {
  key: string
  at: Record<string, number>
  /** ``fvar``: a named instance of the fonts; ``waiting``: one that waits for Write; ``added``: only exported. */
  origin: "fvar" | "waiting" | "added"
  export: boolean
  missing: { tag: string; value: number }[]
  problems: string[]
  outputs: StaticOutput[]
}
export type StaticGroup = VariableFamily & { static: { family: string; family_name: string; super_family: boolean; instances: StaticInstance[] } }
export type StaticJob = {
  job: ConvertState["job"]
  report: ConvertReport | null
}
export type StaticState = StaticJob & { groups: StaticGroup[]; options: { overlaps: "keep" | "remove" } }
export type StaticChange =
  | { kind: "export"; at: Record<string, number>[]; on: boolean }
  | { kind: "add" | "remove"; at: Record<string, number>[] }
  | { kind: "place"; at: Record<string, number>; to: Record<string, number> }
  | { kind: "family_name"; name: string }
  | { kind: "super_family"; on: boolean }
  /** Of the variable fonts: what is kept of an axis (null: all of it), and their family. */
  | { kind: "limit"; tag: string; limit: null | { at: number } | AxisLimit }
  | { kind: "limited_name"; name: string }

/** What a limited variable font keeps of an axis; one value when min and max are the same. */
export type AxisLimit = { min: number; default: number; max: number }
export type LimitedOutput = {
  id: number
  file: string
  path: string
  exists: boolean
  /** Something changes of its axes: it can be exported. */
  changed: boolean
  family: string
  /** The style of the new default, when it moves; null: the font keeps its names. */
  style: string | null
  /** The new default. */
  at: Record<string, number>
  axes: { tag: string; min: number; max: number; changed: boolean }[]
  missing: { tag: string; value: number }[]
  problems: string[]
  instances: { style: string; kept: boolean }[]
}
export type LimitedGroup = VariableFamily & { limited: { family_name: string; limits: Record<string, AxisLimit>; outputs: LimitedOutput[] } }
export type LimitedState = StaticJob & { groups: LimitedGroup[] }

export type PendingStep = { kind: string; title?: string; key?: string; name?: string | null; fonts?: number; /** Of an edit taken back: what it was. */ change?: string }
export type Pending = {
  /** The fonts a write changes, and whether something was changed there. */
  parts: Record<PendingPart, { fonts: number[]; touched: boolean }>
  collisions: string[]
  /** The fonts whose zones and stems can't be written, and why. */
  stems_wrong: { id: number; text: string }[]
  /** The names Word on Windows shows for several fonts, with their files: they can be written. */
  similar: string[]
  /** Every font is measured: `line` is known. */
  measured: boolean
  undo: PendingStep | null
  redo: PendingStep | null
  job: InfoJob | null
  report: InfoState["report"]
  last_write: InfoLastWrite | null
}
export type PendingReview = { id: number; file: string; lines: { part: PendingPart; label: string; old: unknown; new: unknown }[] }
export type InfoLastWrite = { saved: number; unchanged: number; failed: number; cancelled: boolean; at: number; copies: string | null }
export type Details = {
  file: string
  error?: string
  title?: string
  format?: string
  sections?: { title: string; lines: [string, string][] }[]
  tables?: string[]
  features?: string[]
}
export type ConvertOption = {
  name: string
  label: string
  type: "bool" | "float" | "int" | "choice"
  default: unknown
  flag: string
  help: string
  min: number | null
  max: number | null
  /** An int that can be left empty: as the font. */
  optional: boolean
  choices: Record<string, string>
  /** The option counts only when the others have one of these values. */
  only: Record<string, unknown[]>
  /** The usual values of a number: the arrow keys go from one to the next; another is out of the standard. */
  steps: number[]
  /** What the arrow keys add or take away, for a number without usual values. */
  increment: number | null
  /** In thousandths of the em: the panel says how many units it is in the font shown. */
  per_em: boolean
  /** A multiple of this other option. */
  multiple_of: string
  /** A few whole numbers, chosen from a segmented control; `labels` names some of them. */
  segmented: boolean
  labels: Record<string, string>
  experimental: boolean
  /** What to know when the option is on, said as a warning. */
  attention: string
}
export type ConvertTarget = { id: string; title: string; command: string; summary: string; options: ConvertOption[] }
/** What a font becomes: its files (two for the web in both formats), those there already (`taken`, the CSS file too), the CSS file written with them. */
export type ConvertPlan = { status: "ok"; out_file: string; out_files: string[]; exists: boolean; taken: string[]; css_file: string } | { status: "n/a"; reason: string }
export type ConvertResult = { id: number; file: string; status: "converted" | "failed" | "skipped"; messages: string[]; out_file: string; out_files: string[]; /** Of Variable fonts: the bytes of the font it comes from, and its own. */ sizes?: [number, number] }
/** `replaced`: how many files that were there already it wrote over (Undo puts them back). */
export type ConvertReport = { target: string; converted: number; failed: number; total: number; cancelled: boolean; fonts: ConvertResult[]; css_files: string[]; replaced: number }
export type ConvertState = {
  targets: ConvertTarget[]
  options: Record<string, Record<string, unknown>>
  /** Why the options of a target, together, can't convert anything ("Choose WOFF2, WOFF or both"). */
  problems: Record<string, string | null>
  /** The ftcli commands of each target with their options, each on the files of the one before (wf2ft, then ttf2otf). */
  commands: Record<string, string[]>
  job: { kind: "convert"; done: number; total: number; running: boolean; cancelled: boolean; paused: boolean; current: string; step: string } | null
  report: ConvertReport | null
  /** The write over the fonts that Undo takes back and Redo makes again, of any tool. */
  undo: string | null
  redo: string | null
}
export type MetricsValues = {
  typo_ascender: number
  typo_descender: number
  typo_line_gap: number
  hhea_ascender: number
  hhea_descender: number
  hhea_line_gap: number
  win_ascent: number
  win_descent: number
}
/** Where an extreme of a family was measured: the glyph, its file and, in a variable font, its instance or location. */
export type MetricsSource = { glyph: string; file: string; instance: string; location: Record<string, number> | null }
export type MetricsNote = { level: "info" | "warning"; text: string; family: boolean }
/** What writing gives a font: its values now and after, its line height (a multiple of the em) and the notes of ftcli. */
export type MetricsFont =
  | {
      status: "change" | "ok"
      family: string
      upm: number
      current: MetricsValues
      metrics: MetricsValues
      line_height: number | null
      line_height_before: number | null
      use_typo_metrics: boolean
      /** The OS/2 version, when writing upgrades it to 4. */
      os2_version: number | null
      notes: MetricsNote[]
    }
  | { status: "error"; error: string; family: string | null }
export type MetricsFamily = {
  key: string
  name: string
  fonts: number[]
  /** The values chosen by hand for the family. */
  manual: Partial<Record<"ascender" | "descender" | "line_gap", number>>
  /** The extremes of the family, as fractions of the em. */
  y_max: number
  y_min: number
  ascender: number | null
  descender: number | null
  sources: Record<"ascender" | "descender" | "top" | "bottom", MetricsSource | null>
}
export type MetricsGlyphs = { upm: number; glyphs: { name: string; advance: number; path: string }[] }
export type FilesOptions = { rename: boolean; source: number; folders: boolean; manufacturer: boolean; revision: boolean; extension: boolean; delete_empty: boolean }
/** Where a font goes: "move", "same" (already there), "exists" (the name is taken: not moved). */
export type FilesMove = { to: string; status: "move" | "same" | "exists"; reason?: string; note?: string }
export type FilesDates = { modified_now: string; created_now: string | null; modified: string; created: string; status: "move" | "same" }
export type FilesReport = { mode: "names" | "dates"; changed: number; total: number; failed: number; what: string }
export type SpecimenState = {
  families: { name: string; fonts: number[] }[]
  sections: string[]
  /** Where Export saves by default: specimen in the open folder, as the CLI. */
  folder: string
  /** Typst and Hyperglot are there: the PDF and the languages. */
  pdf: boolean
  languages: boolean
  exporting: boolean
}

/** A specimen Export left in a folder; outdated when its fonts changed since. */
export type SpecimenExported = { name: string; family: string; per_font: boolean; fonts: number[]; outdated: boolean }
export type SpecimenExportOptions = {
  web: boolean
  pdf: boolean
  sections: string[]
  sample_text: string
  theme: "light" | "dark"
  glyph_view: boolean
  subset: boolean
  obfuscate_names: boolean
  /** One specimen per font, named after its file (ftcli --per-font). */
  per_font?: boolean
  zip: boolean
}

export type FilesState = {
  options: FilesOptions
  sources: { id: number; title: string; help: string }[]
  command: string
  /** Only Windows lets a file get its creation date. */
  windows: boolean
  plan: Record<string, FilesMove>
  dates: Record<string, FilesDates>
  /** Why nothing can be moved now. */
  blocked: string | null
  undo: string | null
  redo: string | null
  report: FilesReport | null
}
export type MetricsOptions = { method: string; min_line_height: number; single_family: boolean }
export type MetricsReport = FixReport & { total: number }
export type MetricsState = {
  options: MetricsOptions
  defaults: MetricsOptions
  methods: { id: string; title: string; help: string }[]
  /** How many fonts are measured as they are now. */
  measured: number
  /** Once every font is measured. */
  plan: { families: MetricsFamily[]; fonts: Record<string, MetricsFont> } | null
  /** The ftcli command with the options, for each family with values chosen by hand, and "*" for the others. */
  commands: Record<string, string>
  job: { kind: "measure" | "write"; done: number; total: number; running: boolean; cancelled: boolean; paused: boolean; current: string; step: string } | null
  report: MetricsReport | null
  /** The last write over the fonts that Undo takes back, whichever tool made it, and the one Redo makes again. */
  undo: string | null
  redo: string | null
}
export type LogEntry = { time: string; level: "info" | "warning" | "error"; text: string }
export type Snapshot = { version: string; folder: Folder | null; log: LogEntry[] }
/** What closing the folder loses or stops: the fonts with edits that wait for Write, and a write that runs. */
export type Unsaved = { fonts: number; writing: boolean }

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

/** A font the other apps can use now: `id` where it is a font of the open folder. */
export type ActiveFont = { path: string; file: string; folder: string; family: string; style: string; format: string; id: number | null }
/** Fonts asked for in several files, when one has to be chosen: the formats they have and, for each, the folders. */
export type ActiveDoubles = { count: number; formats: { value: string; count: number }[]; folders: Record<string, { value: string; count: number }[]> }
/** An activation that runs: how many fonts are done. */
export type ActiveProgress = { title: string; done: number; total: number }
export type ActiveState = { supported: boolean; fonts: ActiveFont[]; report: { text: string; error: boolean } | null; doubles: ActiveDoubles | null }

export const api = {
  activeState: () => call<ActiveState>("active_state"),
  activeProgress: () => call<ActiveProgress | null>("active_progress"),
  activeSet: (ids: number[], on: boolean, prefer?: { format: string; folder: string }) => call<ActiveState>("active_set", ids, on, prefer ?? null),
  /** Deactivate these files, of any folder; without them, every font. */
  activeDrop: (paths?: string[]) => call<ActiveState>("active_drop", paths ?? null),
  initial: () => call<Snapshot>("initial"),
  snapshot: () => call<Snapshot>("snapshot"),
  pickFolder: (recursive: boolean) => call<Snapshot | null>("pick_folder", recursive),
  /** Null when it was stopped (as reload). */
  open: (folder: string, recursive: boolean) => call<Snapshot | null>("open", folder, recursive),
  /** How far the folder being opened is; null when none is. */
  opening: () => call<Opening | null>("opening"),
  stopOpening: () => call<void>("stop_opening"),
  close: () => call<Snapshot>("close"),
  reload: () => call<Snapshot | null>("reload"),
  unsaved: () => call<Unsaved>("unsaved"),
  /** The window was asked to close and the page shows its question. */
  quitAsked: () => call<Unsaved>("quit_asked"),
  /** Close the window, whatever waits. */
  quit: () => call<null>("quit"),
  details: (id: number) => call<Details>("details", id),
  pickOutputFolder: () => call<string | null>("pick_output_folder"),
  fixState: () => call<FixState>("fix_state"),
  fixProblems: () => call<FixProblems>("fix_problems"),
  fixSetParam: (fix: string, name: string, value: unknown) => call<FixState>("fix_set_param", fix, name, value),
  fixResetParams: () => call<FixState>("fix_reset_params"),
  fixCheck: (fontIds?: number[]) => call<FixState>("fix_check", ...(fontIds ? [fontIds] : [])),
  fixApply: (fixes: string[], fontIds: number[], outputDir: string | null, reorderTables: boolean, stamp: boolean) =>
    call<FixState>("fix_apply", fixes, fontIds, outputDir, reorderTables, stamp),
  fixPause: (paused: boolean) => call<FixState>("fix_pause", paused),
  fixCancel: () => call<FixState>("fix_cancel"),
  hintingState: () => call<HintingState>("hinting_state"),
  hintingSetParam: (command: string, name: string, value: unknown) => call<HintingState>("hinting_set_param", command, name, value),
  /** Null when another preview was asked for meanwhile. */
  hintingPixels: (fontId: number, command: string, text: string, sizes: number[]) => call<HintingPixels | null>("hinting_pixels", fontId, command, text, sizes),
  hintingZones: (fontId: number) => call<HintingZones | null>("hinting_zones", fontId),
  hintingApply: (command: string, fontIds: number[], ignoreRestrictions: boolean, outputDir: string | null, reorderTables: boolean, stamp: boolean) =>
    call<HintingState>("hinting_apply", command, fontIds, ignoreRestrictions, outputDir, reorderTables, stamp),
  /** Null when another font was asked for meanwhile. */
  stemsState: (fontId: number, whole: boolean, curves: boolean) => call<StemsState | null>("stems_state", fontId, whole, curves),
  stemsChoose: (fontId: number, choice: StemsChoice, whole: boolean, curves: boolean) => call<StemsChosen>("stems_choose", fontId, choice, whole, curves),
  stemsPixels: (fontId: number, text: string, sizes: number[]) => call<HintingPixels | null>("stems_pixels", fontId, text, sizes),
  hintingUndo: () => call<HintingState>("hinting_undo"),
  hintingRedo: () => call<HintingState>("hinting_redo"),
  hintingPause: (paused: boolean) => call<HintingState>("hinting_pause", paused),
  hintingCancel: () => call<HintingState>("hinting_cancel"),
  outlinesState: () => call<OutlinesState>("outlines_state"),
  outlinesSetParam: (op: string, name: string, value: unknown) => call<OutlinesState>("outlines_set_param", op, name, value),
  outlinesResetParams: () => call<OutlinesState>("outlines_reset_params"),
  outlinesCheck: (ops: string[], fontIds: number[], again = false) => call<OutlinesState>("outlines_check", ops, fontIds, again),
  glyphsList: (fontId: number) => call<GlyphList>("glyphs_list", fontId),
  glyphsLine: (fontId: number, text: string, at: Record<string, number>) => call<{ glyphs: [d: string, x: number, y: number][]; width: number; upm: number }>("glyphs_line", fontId, text, at),
  glyphsPaths: (fontId: number, gids: number[], at: Record<string, number>) => call<Record<string, [d: string, width: number]>>("glyphs_paths", fontId, gids, at),
  glyphsGlyph: (fontId: number, gid: number, at: Record<string, number>) => call<GlyphData>("glyphs_glyph", fontId, gid, at),
  glyphsFilter: (fontId: number, kind: GlyphFilter) => call<number[]>("glyphs_filter", fontId, kind),
  featureView: (fontId: number) => call<FeatureView>("feature_view", fontId),
  featureExamples: (fontId: number, tags: string[], at: Record<string, number>, most: number) => call<FeatureExamples[]>("feature_examples", fontId, tags, at, most),
  featureText: (fontId: number, text: string, on: string[], language: string, at: Record<string, number>) => call<FeatureText>("feature_text", fontId, text, on, language, at),
  featuresState: () => call<FeaturesState>("features_state"),
  featuresDraw: (fontId: number, text: string, tags: string[]) => call<FeaturesPreview>("features_draw", fontId, text, tags),
  featuresDrawLanguage: (fontId: number, text: string, key: string) => call<FeaturesPreview>("features_draw_language", fontId, text, key),
  featuresCompare: () => call<FeaturesComparison>("features_compare"),
  featuresApply: (copies: FeatureCopy[], removeOld: boolean, fontIds: number[], outputDir: string | null, reorderTables: boolean, stamp: boolean) =>
    call<FeaturesState>("features_apply", copies, removeOld, fontIds, outputDir, reorderTables, stamp),
  featuresRename: (families: { names: Record<string, string>; fonts: number[] }[], outputDir: string | null, reorderTables: boolean, stamp: boolean) => call<FeaturesState>("features_rename", families, outputDir, reorderTables, stamp),
  featuresLanguages: (keys: string[], fontIds: number[], outputDir: string | null, reorderTables: boolean, stamp: boolean) => call<FeaturesState>("features_languages", keys, fontIds, outputDir, reorderTables, stamp),
  featuresUndo: () => call<FeaturesState>("features_undo"),
  featuresRedo: () => call<FeaturesState>("features_redo"),
  featuresPause: (paused: boolean) => call<FeaturesState>("features_pause", paused),
  featuresCancel: () => call<FeaturesState>("features_cancel"),
  outlinesGlyph: (fontId: number, op: string, glyph: string) => call<GlyphDrawings>("outlines_glyph", fontId, op, glyph),
  outlinesApply: (ops: string[], fontIds: number[], outputDir: string | null, reorderTables: boolean, stamp: boolean) =>
    call<OutlinesState>("outlines_apply", ops, fontIds, outputDir, reorderTables, stamp),
  fixUndo: () => call<FixState>("fix_undo"),
  fixRedo: () => call<FixState>("fix_redo"),
  outlinesUndo: () => call<OutlinesState>("outlines_undo"),
  outlinesRedo: () => call<OutlinesState>("outlines_redo"),
  outlinesPause: (paused: boolean) => call<OutlinesState>("outlines_pause", paused),
  outlinesCancel: () => call<OutlinesState>("outlines_cancel"),
  specimenState: () => call<SpecimenState>("specimen_state"),
  /** The address of the preview of a family: built when `build` (and again when its fonts change); without it only one built before and still current, else null. */
  specimenPreview: (family: string, build = true) => call<{ url: string | null }>("specimen_preview", family, build),
  specimenOpen: (url: string) => call<{ ok: boolean }>("specimen_open", url),
  /** A page of the documentation, in the browser of the system (in browser mode, a new tab). */
  openLink: (url: string) => (inBrowser() ? Promise.resolve(void window.open(url, "_blank", "noopener")) : call<{ ok: boolean }>("open_link", url).then(() => undefined)),
  specimenExport: (family: string, fontIds: number[], folder: string, options: SpecimenExportOptions) =>
    call<{ saved: string[]; folder: string }>("specimen_export", family, fontIds, folder, options),
  /** The specimens exported in a folder from the fonts of the open one. */
  specimenExported: (folder: string) => call<{ folder: string; specimens: SpecimenExported[] }>("specimen_exported", folder),
  /** Make again the specimens whose fonts changed (all, or those named), as they were exported. */
  specimenUpdate: (folder: string, names?: string[]) => call<{ updated: string[]; saved: string[]; outcome: string }>("specimen_update", folder, names ?? null),
  filesState: () => call<FilesState>("files_state"),
  filesSetOption: (name: string, value: unknown) => call<FilesState>("files_set_option", name, value),
  filesReset: () => call<FilesState>("files_reset"),
  filesApply: (mode: "names" | "dates", fontIds: number[]) => call<FilesState>("files_apply", mode, fontIds),
  filesUndo: () => call<FilesState>("files_undo"),
  filesRedo: () => call<FilesState>("files_redo"),
  metricsState: () => call<MetricsState>("metrics_state"),
  metricsMeasure: () => call<MetricsState>("metrics_measure"),
  metricsSetOption: (name: string, value: unknown) => call<MetricsState>("metrics_set_option", name, value),
  metricsSetManual: (family: string, name: string, value: number | null) => call<MetricsState>("metrics_set_manual", family, name, value),
  metricsReset: () => call<MetricsState>("metrics_reset"),
  /** The glyphs the preview of a font draws, as SVG paths in font units (y up). */
  metricsGlyphs: (fontId: number) => call<MetricsGlyphs>("metrics_glyphs", fontId),
  metricsPause: (paused: boolean) => call<MetricsState>("metrics_pause", paused),
  metricsCancel: () => call<MetricsState>("metrics_cancel"),
  convertState: () => call<ConvertState>("convert_state"),
  convertSetOption: (target: string, name: string, value: unknown) => call<ConvertState>("convert_set_option", target, name, value),
  convertResetOptions: (target: string) => call<ConvertState>("convert_reset_options", target),
  /** For each font, by id: why it can't be converted, or the file it becomes. */
  convertPlan: (target: string, outputDir: string | null, overwrite: boolean) => call<Record<string, ConvertPlan>>("convert_plan", target, outputDir, overwrite),
  convertRun: (target: string, fontIds: number[], outputDir: string | null, overwrite: boolean, reorderTables: boolean, stamp: boolean) =>
    call<ConvertState>("convert_run", target, fontIds, outputDir, overwrite, reorderTables, stamp),
  convertPause: (paused: boolean) => call<ConvertState>("convert_pause", paused),
  convertCancel: () => call<ConvertState>("convert_cancel"),
  convertUndo: () => call<ConvertState>("convert_undo"),
  convertRedo: () => call<ConvertState>("convert_redo"),
  /** With `alone` only the font `focus` is in the rows. */
  infoState: (tab: string, focus: number | null = null, alone = false) => call<InfoState>("info_state", tab, focus, alone),
  infoCommand: (tab: string, fontIds: number[], op: string, params: Record<string, unknown> = {}) => call<InfoState>("info_command", tab, fontIds, op, params),
  variableState: () => call<VariableState>("variable_state"),
  variableEdit: (family: string, change: VariableChange) => call<VariableState>("variable_edit", family, change),
  variableJoin: (family: string, other: string) => call<VariableState>("variable_join", family, other),
  /** Instances in the variable fonts at the next Write, or out of them: then still in the list, unless not `listed`. */
  variablePut: (family: string, at: Record<string, number>[], on: boolean, listed: boolean) => call<null>("variable_put", family, at, on, listed),
  /** Each file of a group in one of its own, and back. */
  variableAlone: (family: string) => call<VariableState>("variable_alone", family),
  variableTogether: (family: string) => call<VariableState>("variable_together", family),
  variableSeparate: (family: string) => call<VariableState>("variable_separate", family),
  /** The static fonts of the instances, in `outputDir` (`static` in the open folder). */
  instancerState: (outputDir: string | null, overwrite: boolean) => call<StaticState>("instancer_state", outputDir, overwrite),
  instancerJob: () => call<StaticJob>("instancer_job"),
  instancerEdit: (family: string, change: StaticChange) => call<null>("instancer_edit", family, change),
  instancerSetOption: (name: string, value: string) => call<null>("instancer_set_option", name, value),
  instancerRun: (outputDir: string | null, overwrite: boolean, reorderTables: boolean, stamp: boolean, families: string[] | null, only: Record<string, number> | null = null) =>
    call<StaticJob>("instancer_run", outputDir, overwrite, reorderTables, stamp, families, only),
  limitedState: (outputDir: string | null, overwrite: boolean) => call<LimitedState>("limited_state", outputDir, overwrite),
  limitedJob: () => call<StaticJob>("limited_job"),
  limitedRun: (ids: number[], outputDir: string | null, overwrite: boolean, reorderTables: boolean, stamp: boolean) =>
    call<StaticJob>("limited_run", ids, outputDir, overwrite, reorderTables, stamp),
  instancerTravel: (back: boolean) => call<StaticJob>("instancer_travel", back),
  pending: () => call<Pending>("pending"),
  pendingTravel: (back: boolean) => call<Pending>("pending_travel", back),
  pendingReview: () => call<PendingReview[]>("pending_review"),
  /** Write the parts chosen, in every font or only in some, each saved once. */
  pendingWrite: (parts: PendingPart[], fontIds: number[] | null, outputDir: string | null, reorderTables: boolean, stamp: boolean) =>
    call<Pending>("pending_write", parts, fontIds, outputDir, reorderTables, stamp),
  infoChanges: () => call<InfoChange[]>("info_changes"),
  infoDropChange: (tab: string, change: string, fontIds: number[] | null = null) => call<InfoState>("info_drop_change", tab, change, fontIds),
  infoNameIds: (fontIds: number[]) => call<Record<string, string>>("info_name_ids", fontIds),
  /** One of the four RIBBI styles: the name and, with it, the Bold, Italic and Regular flags. `flags`: the fonts whose flags change too. */
  infoStyle: (tab: string, fontIds: number[], style: string, record: Record<string, unknown> | null = null) =>
    call<InfoState & { flags: number }>("info_style", tab, fontIds, style, record),
  /** What looks wrong in the fonts, by font id, as they are after the edits that wait. */
  infoProblems: () => call<Record<string, InfoProblem[]>>("info_problems"),
  /** Fix a problem in the fonts that have it: edits that wait, or a recalculation that starts. */
  infoFix: (tab: string, fontIds: number[], fix: string) => call<InfoState>("info_fix", tab, fontIds, fix),
  /** `styles`: with a style flag (Bold, Italic, Regular), the fonts whose style name follows it. */
  infoEdit: (tab: string, fontIds: number[], key: string, value: InfoValue) => call<InfoState & { styles?: number }>("info_edit", tab, fontIds, key, value),
  infoRecalc: (tab: string, fontIds: number[], op: string, params: Record<string, InfoValue> = {}) => call<InfoState>("info_recalc", tab, fontIds, op, params),
  infoReset: (tab: string, fontIds: number[] | null) => call<InfoState>("info_reset", tab, fontIds),
  infoResetValue: (tab: string, fontIds: number[], key: string) => call<InfoState>("info_reset_value", tab, fontIds, key),
  infoCancel: (tab: string) => call<InfoState>("info_cancel", tab),
  log: () => call<LogEntry[]>("log"),
  clearLog: () => call<Snapshot>("clear_log"),
}
