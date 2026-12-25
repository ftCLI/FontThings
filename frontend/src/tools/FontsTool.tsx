import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import {
  AlertIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  KebabHorizontalIcon,
  PlusIcon,
  SearchIcon,
  SidebarCollapseIcon,
  SyncIcon,
  UndoIcon,
  XIcon,
  SquareCircleIcon,
  ListUnorderedIcon,
  ArrowLeftIcon,
  TrashIcon,
  PencilIcon,
  TriangleDownIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  ArrowRightIcon,
  EyeClosedIcon,
  EyeIcon,
  ArrowBothIcon,
  TableIcon,
  FilterIcon,
  FoldIcon,
  InfoIcon,
  UnfoldIcon,
} from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Counter } from "@/components/ui/badge"
import { gridColumns, HeaderCell, headerRowClass, useColumnWidths } from "@/components/ui/data-table"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogMessage, DialogTitle } from "@/components/ui/dialog"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { UnderlineNav, UnderlineNavItem } from "@/components/ui/underline-nav"
import { Input } from "@/components/ui/input"
import {
  ContextMenu,
  ContextMenuChoice,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuChoice,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  api,
  type Details,
  type Folder,
  type FontFile,
  type InfoChange,
  type InfoLastWrite,
  type InfoColumn,
  type InfoJob,
  type InfoOp,
  type InfoProblem,
  type InfoRow,
  type InfoState,
  type InfoStep,
  type InfoValue,
  type NameRecord,
} from "@/lib/api"
import { cn } from "@/lib/utils"
import { FormatMenu, isVariable, kindOf } from "@/components/format-menu"
import { useFontView } from "@/components/font-view"
import { UndoRedo } from "@/components/undo-redo"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { Cell, EditBox, EditMark, numeric, show } from "@/tools/info/Cell"
import { WriteDialog } from "@/components/write-dialog"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { BitsPanel, type BitsTopic } from "@/tools/info/BitsPanel"
import { actionOf, OpDialog } from "@/tools/info/OpDialog"

const TABS = ["OS/2", "hhea", "post", "head", "CFF"]
const tabOf = (key: string) => (key.startsWith("os2.") || key.startsWith("fix.") ? "OS/2" : key.startsWith("cff.") ? "CFF" : key.split(".")[0])

/** The topics of the fields: the same order in the "+" menu and in the panel. */
type Field = {
  key: string
  label?: string
  /** Seldom needed: behind "more values" in the panel, and hidden at first in the view of its topic. */
  more?: boolean
  /** A flag that is on in many fonts: on, it stays behind "more values". */
  usual?: boolean
}
type Topic = { id: string; title: string; fields: Field[]; open?: boolean; bits?: BitsTopic }
const TOPICS: Topic[] = [
  {
    id: "style",
    title: "Style",
    open: true,
    bits: "style",
    fields: [
      // One menu for the style name and the Regular, Bold and Italic flags: one choice of four; one by one the flags are in Bits.
      { key: "os2.ribbi", label: "RIBBI style" },
      { key: "os2.weight", label: "Weight class" },
      { key: "os2.width", label: "Width class" },
      { key: "post.italic-angle" },
      { key: "os2.oblique", more: true },
      { key: "post.fixed-pitch", label: "Monospaced", more: true },
      { key: "os2.wws", label: "WWS consistent", more: true, usual: true },
      { key: "hhea.rise", label: "Caret slope rise", more: true },
      { key: "hhea.run", label: "Caret slope run", more: true },
      { key: "hhea.offset", label: "Caret offset", more: true },
    ],
  },
  {
    id: "metrics",
    title: "Metrics",
    fields: [
      { key: "head.upm" },
      { key: "os2.x-height" },
      { key: "os2.cap-height" },
      { key: "hhea.ascent", label: "Ascender (hhea)" },
      { key: "hhea.descent", label: "Descender (hhea)" },
      { key: "hhea.line-gap", label: "Line gap (hhea)" },
      { key: "os2.typo-metrics", label: "Use typo metrics", more: true, usual: true },
      { key: "os2.avg-width", label: "Average width", more: true },
      { key: "post.underline-position", label: "Underline position", more: true },
      { key: "post.underline-thickness", label: "Underline thickness", more: true },
    ],
  },
  {
    id: "license",
    title: "Version and license",
    bits: "embedding",
    fields: [
      { key: "head.revision", label: "Font revision" },
      { key: "os2.vendor", label: "Vendor ID" },
      { key: "os2.embedding", label: "Embedding" },
      { key: "os2.no-subsetting", more: true },
      { key: "os2.bitmap-only", label: "Bitmap embedding only", more: true },
      { key: "head.created", more: true },
      { key: "head.modified", more: true },
    ],
  },
  {
    id: "cff",
    title: "CFF names",
    fields: [
      { key: "cff.font-name", label: "CFF PostScript name" },
      { key: "cff.full-name", label: "CFF full name" },
      { key: "cff.family-name", label: "CFF family name" },
      { key: "cff.weight", label: "CFF weight" },
      { key: "cff.version", label: "CFF version", more: true },
      { key: "cff.notice", label: "CFF notice", more: true },
      { key: "cff.copyright", label: "CFF copyright", more: true },
      { key: "cff.unique-id", label: "CFF unique ID", more: true },
    ],
  },
  {
    id: "technical",
    title: "Technical",
    bits: "technical",
    fields: [
      { key: "os2.unicode-ranges", label: "Unicode ranges" },
      { key: "os2.code-pages", label: "Code page ranges" },
      { key: "os2.version", label: "OS/2 table version" },
      { key: "post.format", label: "post table format" },
      { key: "os2.max-context", more: true },
      { key: "head.x-min", label: "Bounding box x min", more: true },
      { key: "head.y-min", label: "Bounding box y min", more: true },
      { key: "head.x-max", label: "Bounding box x max", more: true },
      { key: "head.y-max", label: "Bounding box y max", more: true },
      { key: "head.lowest-ppem", label: "Smallest readable size (ppem)", more: true },
      { key: "head.direction", label: "Font direction hint", more: true },
      { key: "hhea.angle", label: "Caret angle (from slope rise and run)", more: true },
    ],
  },
]
/** The words of the trade that a label can't avoid, said in a line under the value. */
const ABOUT: Record<string, string> = {
  "os2.ribbi": "Which of the four fonts of a family this one is, for the Bold and Italic buttons of apps. It sets the style name (name ID 2) and the Regular, Bold and Italic flags (OS/2 and head) together. The full style, as Light Italic, goes in OT style name.",
  "os2.wws": "On when weight, width and slope alone tell the fonts of the family apart (WWS): then the font needs no WWS names (IDs 21 and 22).",
  "os2.typo-metrics": "On: apps take the line height from the typographic ascender, descender and line gap of OS/2, not from the Windows ones.",
}
/** What "Bits" opens, by topic: its own flags, one by one. */
const BITS: Record<BitsTopic, string> = {
  style: "The style flags one by one, as the font stores them: the bits of fsSelection (OS/2) and macStyle (head)",
  embedding: "The embedding permissions one by one, as the font stores them: the bits of fsType (OS/2)",
  technical: "The flags of the head table one by one, as the font stores them",
}
/** The name IDs shown first in Names; the others under "All names". */
const MAIN_NAMES = [1, 16, 17, 4, 6]
/** The names that the fonts of a family share: the only ones typed for several fonts at once. */
const SHARED_NAMES = [1, 16]
const NAME_LABEL: Record<number, string> = { 1: "Family name", 2: "Style name", 4: "Full name", 6: "PostScript name", 16: "OT family name", 17: "OT style name" }
/** The main names as columns: their values are in the rows of the name table (`names`), and an edit is a set-name command. */
const nameKey = (id: number) => `name.${id}`
const nameIdOf = (key: string) => (key.startsWith("name.") ? Number(key.slice(5)) : null)
/** The style of the four linked fonts of a family: the only values name ID 2 should have, so it is chosen, not typed. */
const LINKED_STYLES = ["Regular", "Italic", "Bold", "Bold Italic"]
// The style name has no line of its own: it is part of the RIBBI style, but its edits are said with it.
const NAME_COLUMNS: InfoColumn[] = [...MAIN_NAMES, 2].map((id) => ({
  key: nameKey(id),
  name: NAME_LABEL[id],
  field: `ID ${id}`,
  letter: "",
  kind: "string",
  width: 0,
  editable: true,
  deletable: false,
  set_only: false,
  choices: [],
  min: null,
  max: null,
  help: "",
  recalc: null,
}))
/** The RIBBI style the flags say: Regular, Bold and Italic as one value, worked out here. Set, the flags and the style name go together. */
const RIBBI = "os2.ribbi"
const RIBBI_FLAGS = ["os2.regular", "os2.bold", "os2.italic"]
const RIBBI_COLUMN: InfoColumn = { ...NAME_COLUMNS[0], key: RIBBI, kind: "choice", name: "RIBBI style", field: "name ID 2, fsSelection bits 0, 5 and 6 (Italic, Bold, Regular)",
  // The values of a choice are numbers everywhere else; here they are the strings themselves.
  choices: LINKED_STYLES.map((v) => [v, v]) as unknown as InfoColumn["choices"],
}
const ribbiOf = (values: Record<string, InfoValue>): InfoValue => {
  if (values["os2.bold"] === null || values["os2.bold"] === undefined) return null
  // A style name that is none of the four is shown as it is: choosing one of the four puts it right.
  const name = values["name.2"]
  if (typeof name === "string" && name && !LINKED_STYLES.includes(name)) return name
  return `${values["os2.bold"] ? "Bold " : ""}${values["os2.italic"] ? "Italic" : ""}`.trim() || "Regular"
}
/** The columns that hold a value of the font: not the bits as numbers, nor the RIBBI style, which is the flags again. */
const ownValues = (data: Merged) => [...data.columns.values()].filter((c) => c.kind !== "bits" && c.key !== RIBBI)
/** The values that are of one font: with several selected, or in the row of a family, they are only shown. */
const single = (key: string) => key === RIBBI || (nameIdOf(key) !== null && !sharedName(key))
/** Why a main name can't be this string, or null: said under the field while it is typed, and before it is sent. */
const nameProblem = (nameId: number, value: string): string | null => {
  // The four names every font has; the others, emptied, are deleted.
  if (!value) return [1, 2, 4, 6].includes(nameId) ? "A font needs this name: it can't be empty" : null
  if (nameId !== 6) return null
  // What a PostScript name can't have: a font with one of these is refused by printers and by some apps.
  if (value.length > 63) return `63 characters at most: this has ${value.length}`
  if (!/^[\x21-\x7e]+$/.test(value)) return "No spaces and no accents: only letters, digits and marks"
  if (/[[\](){}<>/%]/.test(value)) return "It can't have [ ] ( ) { } < > / or %"
  return null
}
/** The name whose rules a typed value follows: a main name, or the name of CFF, which is a PostScript name too. */
const ruleOf = (key: string) => (key === "cff.font-name" ? 6 : nameIdOf(key))
/** The names of CFF that are typed: all but the unique ID, a number. A font can be without them, the PostScript name apart. */
const cffName = (key: string) => key.startsWith("cff.") && key !== "cff.unique-id"
/** Why a name of CFF can't be this: its names are ASCII, and ftcli refuses the others. */
const cffProblem = (value: string) => {
  const wrong = [...new Set([...value].filter((ch) => ch < " " || ch > "~"))]
  return wrong.length ? `Only letters without accents, digits and marks: not ${wrong.join(" ")}` : null
}
/** The check of a typed value that its column doesn't have (the numbers have their limits): the rules of the names. */
const checkOf = (key: string) => {
  const id = ruleOf(key)
  if (id !== null) return (text: string) => nameProblem(id, text)
  return cffName(key) ? cffProblem : undefined
}
/** What a typed value can be, when it has rules the column doesn't say. */
const hintOf = (key: string) =>
  ruleOf(key) === 6 ? "Letters, digits and marks, without spaces or accents, 63 at most" : cffName(key) ? "Without accents; empty to delete it" : undefined
/** The values that are typed (the others are a click: a flag, a menu): a wrong one is said in its field. */
const typedKind = (c: InfoColumn) => c.kind === "int" || c.kind === "float" || c.kind === "text" || c.kind === "string"
/** With several fonts, only the family names are typed for all of them. */
const sharedName = (key: string) => SHARED_NAMES.includes(nameIdOf(key) ?? -1)
const NAMES_TOPIC: Topic = { id: "names", title: "Names", fields: MAIN_NAMES.map((id) => ({ key: nameKey(id), label: NAME_LABEL[id] })) }
/** The topics of the views and of the "+" menu: the names first, as in the panel (which has its own Names section). */
const VIEW_TOPICS = [NAMES_TOPIC, ...TOPICS]
/** The views of the table: Base (the base columns and those added with "+"), then one per topic with its fields as columns. */
const VIEWS = [{ id: "base", title: "Base" }, ...VIEW_TOPICS.map((t) => ({ id: t.id, title: t.title }))]

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const stored = (key: string) => localStorage.getItem(`fontthings.fonts.${key}`)
const store = (key: string, value: string) => localStorage.setItem(`fontthings.fonts.${key}`, value)
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The width of the panel: dragged at its left edge, remembered. */

/** A title in the middle of a sentence: lower case, but for the names that keep their capital. */
const lower = (title: string) => (/^(Unicode|PostScript|Macintosh|OS\/2|CFF|ID)\b/.test(title) ? title : title.charAt(0).toLowerCase() + title.slice(1))
/** The title of a recalculation without the field (x-height, not x-height (sxHeight)). */
const plain = (title: string) => title.replace(/ \([a-z]+[A-Z]\w*\)$/, "")
const fieldOf = (title: string) => /\(([a-z]+[A-Z]\w*)\)$/.exec(title)?.[1]
/** The fix of the style flags: run as a recalculation, but offered where a problem asks for it (and in Fix), not among the values to recalculate. */
const STYLE_FLAGS = "fix.fs-selection"
/** The recalculation of the whole slope: edits made at once, not a job. */
const SLOPE = "post.recalc-slope"
/** The recalculations of the values of a topic: the same in the menus, one submenu per topic, and in the section of the panel. */
const recalcsOf = (data: Merged, topic: Topic) =>
  data.recalcs.filter((r) => r.id !== STYLE_FLAGS && topic.fields.some((f) => data.columns.get(f.key)?.recalc === r.id))
const recalcLabel = (op: InfoOp) => `${plain(op.title)}${op.params.length > 0 ? "…" : ""}`
/** A command in words, as the title of its dialog and in the message that says how it went. */
function commandTitle(op: InfoOp, tab: string, recalc: boolean): string {
  if (recalc) return `Recalculate ${lower(plain(op.title))}`
  if (op.id.includes(".del-")) return `Delete ${lower(op.title)}${tab === "CFF" ? " (CFF)" : ""}`
  if (op.id.startsWith("name.build")) return `Build ${lower(op.title)}`
  return tab === "CFF" ? `${op.title} (CFF names)` : op.title
}

/** An edit that waits for Write, in words: the value, the recalculation or the command. */
function changeTitle(c: Pick<InfoChange, "kind" | "title" | "key">, labelOf: (k: string) => string): string {
  if (c.kind === "recalc") return `Recalculate ${lower(plain(c.title))}`
  return c.kind === "set" && c.key && !c.key.includes(":") ? labelOf(c.key) : c.title
}

/** Every table's row of a font, merged: the values now and after writing, by column key. */
type Merged = { rows: Map<number, InfoRow>; columns: Map<string, InfoColumn>; recalcs: InfoOp[]; states: Record<string, InfoState> }

function merge(states: Record<string, InfoState>, names?: InfoState): Merged {
  const rows = new Map<number, InfoRow>()
  const columns = new Map<string, InfoColumn>()
  const recalcs: InfoOp[] = []
  for (const s of Object.values(states)) {
    s.columns.forEach((c) => columns.set(c.key, c))
    // The one of the style flags is of two tables: once.
    recalcs.push(...s.recalcs.filter((r) => !recalcs.some((x) => x.id === r.id)))
    for (const r of s.rows) {
      const m = rows.get(r.id) ?? { ...r, values: {}, after: null, messages: [], modified: false, own: [] }
      Object.assign(m.values, r.values)
      if (r.after) m.after = { ...(m.after ?? {}), ...r.after }
      m.modified ||= r.modified
      m.own = [...(m.own ?? []), ...(r.own ?? [])]
      m.messages = [...new Set([...m.messages, ...r.messages])]
      m.error ||= r.error
      rows.set(r.id, m)
    }
  }
  // The main names, as values like the others: read from the rows of the name table.
  if (names) {
    NAME_COLUMNS.forEach((c) => columns.set(c.key, c))
    for (const r of names.rows) {
      const m = rows.get(r.id)
      if (!m || !r.names) continue
      m.names = r.names
      const after: Record<string, InfoValue> = {}
      for (const [id, n] of Object.entries(r.names)) {
        m.values[`name.${id}`] = n.string
        after[`name.${id}`] = n.after
      }
      if (m.after || Object.entries(r.names).some(([, n]) => n.after !== n.string)) m.after = { ...(m.after ?? {}), ...after }
      m.messages = [...new Set([...m.messages, ...r.messages])]
      m.error ||= r.error
    }
  }
  // A font with edits in one table: the others are the same after writing.
  for (const m of rows.values()) if (m.after) m.after = { ...m.values, ...m.after }
  columns.set(RIBBI, RIBBI_COLUMN)
  for (const m of rows.values()) {
    m.values[RIBBI] = ribbiOf(m.values)
    if (m.after) m.after[RIBBI] = ribbiOf(m.after)
    if (RIBBI_FLAGS.some((k) => m.own?.includes(k)) || (m.after && m.after["name.2"] !== m.values["name.2"])) m.own = [...(m.own ?? []), RIBBI]
  }
  return { rows, columns, recalcs, states }
}

/** The base columns that are not a value of a table: only shown. */
const BASE: { id: keyof FontFile; title: string; width: number; numeric?: boolean }[] = [
  { id: "style", title: "Style", width: 120 },
  { id: "format", title: "Format", width: 84 },
  { id: "glyphs", title: "Glyphs", width: 80, numeric: true },
  { id: "hinting", title: "Hinting", width: 104 },
]
/**
 * The columns of Base as they come at first; the fields added with "+" come after them. Those with
 * the key of a field are that field, edited as in its topic: a value never has two columns.
 */
const BASE_COLUMNS = ["style", "format", "os2.weight", "os2.width", "head.revision", "glyphs", "hinting"]
/** The columns of before, by the field that has their value now: in what the user left. */
const FORMER: Record<string, string> = { weight: "os2.weight", width: "os2.width", version: "head.revision", "os2.regular": "os2.ribbi", "os2.bold": "os2.ribbi", "os2.italic": "os2.ribbi", "name.2": "os2.ribbi" }
/** The columns of a view as the user left them: the order of the ones moved, and the ones hidden. */
type Layout = { order: string[]; hidden: string[] }
const NO_LAYOUT: Layout = { order: [], hidden: [] }
/** A view as it comes at first: the values seldom needed wait in the menu of the columns. */
const firstLayout = (view: string): Layout => ({ order: [], hidden: VIEW_TOPICS.find((t) => t.id === view)?.fields.filter((f) => f.more).map((f) => f.key) ?? [] })
/** A value of a base column as the table shows it. */
const baseText = (f: FontFile, id: keyof FontFile) => (id === "hinting" ? f.hinting || "none" : String(f[id]))

/**
 * Fonts: every font of the folder, and every value of its tables (OS/2, hhea, post, head, CFF,
 * name), as GitHub Projects' table view. The table has a few columns, and more fields are added
 * with "+"; the panel shows the fonts clicked or selected, by topic, editable. An edit waits
 * until Write; the values show now and after writing, computed on a copy of the font.
 */
export function FontsTool(props: { folder: Folder; busy: boolean; onReload: () => void; onChanged: () => void; onShowLog: () => void }) {
  const { folder } = props
  const [data, setData] = useState<Merged | null>(null)
  const [names, setNames] = useState<InfoState | null>(null)
  // Shared with the other tools (FontViewProvider): the filter, the Format menu, the fonts selected and the one shown.
  const { filter, setFilter, kinds, setKinds, axes, setAxes, selected: everySelected, setSelected, focusId, setFocusId } = useFontView()
  // Only the fonts of the folder: the Converter also selects the collections, which have no values here.
  const selected = useMemo(() => {
    const known = new Set(folder.fonts.map((f) => f.id))
    return [...everySelected].every((id) => known.has(id)) ? everySelected : new Set([...everySelected].filter((id) => known.has(id)))
  }, [everySelected, folder.fonts])
  const [grouped, setGrouped] = useState(() => stored("grouped") !== "0")
  useEffect(() => {
    store("grouped", grouped ? "1" : "0")
  }, [grouped])
  const [panelOpen, setPanelOpen] = useState(() => stored("details") !== "0")
  useEffect(() => {
    store("details", panelOpen ? "1" : "0")
  }, [panelOpen])
  const [added, setAdded] = useState<string[]>(() => [...new Set((stored("fields") ?? "").split(",").map((k) => FORMER[k] ?? k))].filter((k) => k && !BASE_COLUMNS.includes(k)))
  useEffect(() => {
    store("fields", added.join(","))
  }, [added])
  const [view, setView] = useState(() => VIEWS.find((v) => v.id === stored("view"))?.id ?? "base")
  // The column to bring in sight, once it is drawn (showAsColumn).
  const [reveal, setReveal] = useState<{ key: string } | null>(null)
  useEffect(() => {
    if (!reveal) return
    // Its title is told by the field it shows, which every title of a field has as its tooltip.
    const path = fieldPath(data?.columns.get(reveal.key))
    const title = path ? [...document.querySelectorAll("[role=columnheader]")].find((h) => h.getAttribute("title") === path) : undefined
    title?.scrollIntoView({ block: "nearest", inline: "center" })
    // A moment of the hover fill tells which one it is.
    title?.classList.add("bg-accent")
    window.setTimeout(() => title?.classList.remove("bg-accent"), 1200)
  }, [reveal]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    store("view", view)
  }, [view])
  const [sortBy, setSortBy] = useState<{ id: string; desc: boolean }>({ id: "file", desc: false })
  // The columns of each view as the user left them: their order, and the ones hidden.
  const [layouts, setLayouts] = useState<Record<string, Layout>>(() => {
    try {
      const saved = stored("columns-2")
      if (saved) return JSON.parse(saved) as Record<string, Layout>
      // From when the topics were others: only Base is still the same.
      const { base } = JSON.parse(stored("columns") ?? "{}") as Record<string, Layout | undefined>
      const current = (ids: string[]) => [...new Set(ids.map((id) => FORMER[id] ?? id))]
      return base ? { base: { order: current(base.order), hidden: current(base.hidden) } } : ({} as Record<string, Layout>)
    } catch {
      return {}
    }
  })
  useEffect(() => {
    store("columns-2", JSON.stringify(layouts))
  }, [layouts])
  /** The column whose menu is open: its button and a right click on its title open the same one. */
  const [columnMenu, setColumnMenu] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ tab: string; op: InfoOp; ids: number[] } | null>(null)
  // The name IDs from 256 on of the fonts of the dialog, for the dialogs that take name IDs.
  const [fontIds, setFontIds] = useState<Record<string, string>>({})
  useEffect(() => {
    setFontIds({})
    if (!dialog || !dialog.op.params.some((p) => p.name.endsWith("name_ids") || p.name === "name_id")) return
    api
      .infoNameIds(dialog.ids)
      .then(setFontIds)
      .catch(() => {})
  }, [dialog])

  // The fonts that writing changes, and those whose names (or CFF names) it changes.
  const [modified, setModified] = useState<{ all: Set<number>; names: Set<number> }>({ all: new Set(), names: new Set() })
  const writable = modified.all.size
  const [onlyChanged, setOnlyChanged] = useState(false)
  // What looks wrong in the fonts, by font, as they are after the edits that wait; the footer shows only those fonts.
  const [problems, setProblems] = useState<Map<number, InfoProblem[]>>(new Map())
  const [onlyProblems, setOnlyProblems] = useState(false)
  // The quick filters of the Format menu: the kinds of file checked (none = all), and variable or static fonts only.
  const clearFilters = () => {
    setFilter("")
    setOnlyChanged(false)
    setOnlyProblems(false)
    setKinds(new Set())
    setAxes(null)
  }
  const [job, setJob] = useState<InfoJob | null>(null)
  const [writeOpen, setWriteOpen] = useState(false)
  const [report, setReport] = useState<ReportMessage | null>(null)
  const [reloadOpen, setReloadOpen] = useState(false)
  const [panelWidth, setPanelWidth] = usePanelWidth("fontthings.fonts.panel")
  // The table is scrolled sideways: the file column, which stays, gets a line on its right.
  const [scrolledX, setScrolledX] = useState(false)

  // What Undo and Redo would do; how many fonts have edits; the list of the edits (Changes).
  const [history, setHistory] = useState<{ undo: InfoStep | null; redo: InfoStep | null }>({ undo: null, redo: null })
  const [pending, setPending] = useState(0)
  const [lastWrite, setLastWrite] = useState<InfoLastWrite | null>(null)
  // The list that takes the place of Details: the edits that wait, or the problems found.
  const [sideList, setSideList] = useState<"changes" | "problems" | null>(null)
  const changesOpen = sideList === "changes"
  const [changes, setChanges] = useState<InfoChange[] | null>(null)
  const load = useCallback(async () => {
    const states = await Promise.all([...TABS, "name"].map((t) => api.infoState(t)))
    const nameState = states.find((s) => s.tab === "name")
    setData(merge(Object.fromEntries(states.filter((s) => s.tab !== "name").map((s) => [s.tab, s])), nameState))
    // The fonts that writing changes, whatever table their edits are in (names included).
    const ids = (s: InfoState) => s.rows.filter((r) => r.modified).map((r) => r.id)
    setModified({ all: new Set(states.flatMap(ids)), names: new Set(nameState ? nameState.rows.filter((r) => r.changes).map((r) => r.id) : []) })
    setJob(states[0].job)
    setHistory({ undo: states[0].undo, redo: states[0].redo })
    setPending(states[0].pending)
    setLastWrite(states[0].last_write)
    // After the values, which the checks read: a failure here leaves the marks as they were.
    await api
      .infoProblems()
      .then((found) => setProblems(new Map(Object.entries(found).map(([id, list]) => [Number(id), list]))))
      .catch(() => {})
    return states[0]
  }, [])
  useEffect(() => {
    load().catch(() => {})
  }, [load, folder.path, folder.fonts])

  /** The value a column sorts by: a base column, the file, the family, or a field after the edits. */
  const sortValue = useCallback(
    (f: FontFile, id: string): string | number => {
      if (id in f) return f[id as keyof FontFile] as string | number
      const v = afterOf(data?.rows.get(f.id), id)
      return typeof v === "number" ? v : v === null || v === undefined ? "" : String(v)
    },
    [data],
  )
  const fonts = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const list = folder.fonts.filter((x) => (!onlyChanged || modified.all.has(x.id)) && (!onlyProblems || problems.has(x.id)) && (!kinds.size || kinds.has(kindOf(x))) && (!axes || isVariable(x) === (axes === "variable")) && (!q || [x.file, x.family, x.style, x.format, x.hinting].some((v) => v.toLowerCase().includes(q))))
    const compare = (a: string | number, b: string | number) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true }))
    return [...list].sort(
      (a, b) =>
        // Grouped, the family always sorts first so that its fonts stay under its header row.
        (grouped && sortBy.id !== "family" ? a.family.localeCompare(b.family) : 0) ||
        (sortBy.desc ? -1 : 1) * compare(sortValue(a, sortBy.id), sortValue(b, sortBy.id)) ||
        a.file.localeCompare(b.file),
    )
  }, [folder.fonts, filter, grouped, sortBy, sortValue, onlyChanged, modified, onlyProblems, problems, kinds, axes])
  // The font of the panel: the one clicked; if the filter hides it, a selected one still shown, or else the first.
  const focused = fonts.find((f) => f.id === focusId) ?? fonts.find((f) => selected.has(f.id)) ?? fonts[0] ?? null

  // Up and down move the focused font, as in a list.
  const list = useRef<HTMLDivElement>(null)
  // The rows have an id: the table says which one the keys are on (aria-activedescendant).
  const uid = useId()
  const rowId = (id: number) => `${uid}font${id}`
  const ranged = useRef(false)
  // Where a range of checked fonts starts: the font last checked, or the one Shift first moved from.
  const anchor = useRef<number | null>(null)
  /** The fonts shown from one to another, both included, in the order of the table. */
  const between = (a: number, b: number) => {
    const [from, to] = [fonts.findIndex((f) => f.id === a), fonts.findIndex((f) => f.id === b)]
    return from < 0 || to < 0 ? [b] : fonts.slice(Math.min(from, to), Math.max(from, to) + 1).map((f) => f.id)
  }
  /** Move the focused font; with `extend` (Shift) the fonts from where it started to there are the checked ones. */
  const move = (step: number, extend = false) => {
    if (!fonts.length) return
    const at = focused ? fonts.findIndex((f) => f.id === focused.id) : -1
    const next = fonts[Math.min(fonts.length - 1, Math.max(0, at + step))]
    if (extend) {
      anchor.current ??= focused?.id ?? next.id
      setSelected(new Set(between(anchor.current, next.id)))
    }
    setFocusId(next.id)
    list.current?.querySelector(`[data-font="${next.id}"]`)?.scrollIntoView({ block: "nearest" })
  }
  /** Open the menu of a row where `at` is: the same menu as the right click, for the "⋯" of the row and for the keyboard. */
  const openRowMenu = (id: number, at?: Element | null) => {
    const row = list.current?.querySelector(`[data-font="${id}"]`)
    if (!row) return
    const box = (at ?? row.children[1] ?? row).getBoundingClientRect()
    setFocusId(id)
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: at ? box.left : box.left + 24, clientY: box.bottom }))
  }
  /** The keys of the table: arrows move, Shift extends, Space checks, Ctrl+A all, Enter the panel, Esc no selection. */
  const onListKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const at = e.target as HTMLElement
    // A value being typed, a menu: the keys are theirs.
    if (at.tagName === "INPUT" || at.tagName === "TEXTAREA" || at.isContentEditable || at.closest('[role="menu"]')) return
    const inList = at === e.currentTarget
    const done = () => {
      e.preventDefault()
      // From a check box of a row, the keys go on from the table.
      if (!inList) e.currentTarget.focus()
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      done()
      if (!e.shiftKey) anchor.current = null
      move(e.key === "ArrowDown" ? 1 : -1, e.shiftKey)
    } else if (e.key === "Home" || e.key === "End") {
      done()
      if (!e.shiftKey) anchor.current = null
      move(e.key === "Home" ? -fonts.length : fonts.length, e.shiftKey)
    } else if (e.key.toLowerCase() === "a" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      done()
      setSelected(new Set(fonts.map((f) => f.id)))
    } else if (e.key === "Escape" && selected.size) {
      done()
      anchor.current = null
      setSelected(new Set())
    } else if (!inList || !focused) {
      // Space and Enter on a button are its own.
    } else if (e.key === " ") {
      done()
      anchor.current = focused.id
      select([focused.id], !selected.has(focused.id))
    } else if (e.key === "Enter") {
      done()
      setSideList(null)
      setPanelOpen(true)
    } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      done()
      openRowMenu(focused.id)
    }
  }
  useEffect(() => {
    if (!focused) return
    api
      .infoState("name", focused.id)
      .then(setNames)
      .catch(() => {})
  }, [focused?.id, data]) // eslint-disable-line react-hooks/exhaustive-deps

  // While a write runs, ask how far it is; when it ends, say how it went and read the fonts again.
  const running = Boolean(job?.running)
  /** Say how the recalculation or the write that just ended went. */
  const reportJob = (s: InfoState) => {
    if (s.job?.kind === "recalc" && s.report && "changed" in s.report && !s.job.cancelled) {
      const r = s.report
      const title = `Recalculate ${lower(plain(r.title))}`
      const how = r.changed === 0 ? (r.total === 1 ? "the font has the right value already" : `the ${r.total} fonts have the right value already`) : r.total === 1 ? "changes the font" : `changes ${r.changed} of ${r.total} fonts`
      setReport({ text: `${title}: ${how}${r.failed ? ` · ${r.failed} failed` : ""}`, error: r.failed > 0, undo: r.changed > 0 })
    }
    if (s.job?.kind === "write" && s.report && "saved" in s.report) {
      const r = s.report
      const parts = [`${r.saved} saved`, `${r.unchanged} unchanged`, r.failed ? `${r.failed} failed` : "", r.cancelled ? "stopped" : ""].filter(Boolean)
      // Written over the fonts: Undo puts them back, with the edits waiting again.
      setReport({ text: `${r.failed ? "Written, with errors" : "Done"}: ${parts.join(" · ")}`, error: r.failed > 0, undo: r.saved > 0 && r.overwrite && !r.failed })
      if (r.failed) props.onShowLog()
    }
  }
  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      try {
        const s = await api.infoState("OS/2")
        setJob(s.job)
        if (s.job?.running) return
        await load()
        props.onChanged()
        reportJob(s)
      } catch (e) {
        setReport({ text: message(e), error: true })
      }
    }, 250)
    return () => clearInterval(timer)
  }, [running, load]) // eslint-disable-line react-hooks/exhaustive-deps
  const fail = (e: unknown) => setReport({ text: message(e), error: true })
  const write = (outputDir: string | null, save: { reorderTables: boolean; stamp: boolean }) => {
    setWriteOpen(false)
    setReport(null)
    api
      .infoWrite("OS/2", outputDir, save.reorderTables, save.stamp)
      .then((s) => setJob(s.job))
      .catch(fail)
  }

  const selectedIds = [...selected]
  const targets = (id: number) => (selected.has(id) ? selectedIds : [id])
  /** After an edit that went well: what the bar still says is of a command before it, and its Undo would take back this edit. */
  const done = () => {
    setReport(null)
    return load()
  }
  /**
   * Set a main name: in the records its row says (the platforms the font has), or, for several
   * fonts, in those ftcli chooses. Emptied, a typographic name is deleted; the others are needed.
   * Says how it went: null, or why the name was refused. `typed`: the field that asked shows the
   * reason itself; without it, the message of the tool does.
   */
  const setName = (ids: number[], nameId: number, value: string, typed = false): Promise<string | null> => {
    if (!typed) setEditing(null)
    const refused = (e: unknown) => {
      if (!typed) fail(e)
      return message(e)
    }
    const problem = nameProblem(nameId, value)
    if (problem) {
      if (!typed) fail(new Error(`${NAME_LABEL[nameId] ?? `Name ID ${nameId}`}. ${problem}.`))
      return Promise.resolve(problem)
    }
    if (!value)
      return api
        .infoCommand("name", ids, "name.del-names", { name_ids: [nameId] })
        .then(done)
        .then(() => null, refused)
    const own = ids.length === 1 ? data?.rows.get(ids[0])?.names?.[nameId]?.set : null
    // A RIBBI style is the name and its flags: Bold, Italic and Regular of OS/2 and head follow it.
    if (nameId === 2 && LINKED_STYLES.includes(value))
      return api
        .infoStyle("name", ids, value, own ?? null)
        .then((s) => {
          if (s.flags) setReport({ text: `RIBBI style set to ${value}: the style name with the Regular, Bold and Italic flags`, error: false, undo: true })
          else setReport(null)
          return load()
        })
        .then(() => null, refused)
    return api
      .infoCommand("name", ids, "name.set-name", { ...(own ?? { name_id: nameId }), name_string: value })
      .then(done)
      .then(() => null, refused)
  }
  /**
   * Set one record of the name table of a font (All names of the panel): that record alone, where
   * a main name goes to the platforms the font has. Emptied, it is deleted, unless the font needs
   * the name. Says how it went, as `setName` for a typed name.
   */
  const setRecord = (id: number, rec: NameRecord, value: string): Promise<string | null> => {
    const problem = nameProblem(rec.name_id, value)
    if (problem) return Promise.resolve(problem)
    const sent = value ? api.infoCommand("name", [id], "name.set-name", { ...rec.set, name_string: value }) : api.infoCommand("name", [id], "name.del-names", rec.remove ?? {})
    return sent.then(done).then(() => null, message)
  }
  /**
   * Set a value in the fonts. Says how it went: null, or why the value was refused. `typed`: it
   * comes from a field, which stays open and shows the reason; a click (a flag, a menu) has no
   * field, so the message of the tool shows it.
   */
  const edit = (ids: number[], key: string, value: InfoValue, typed = false): Promise<string | null> => {
    const nameId = nameIdOf(key)
    if (nameId !== null) return setName(ids, nameId, String(value ?? ""), typed)
    if (key === RIBBI) return setName(ids, 2, String(value))
    if (!typed) setEditing(null)
    return api
      .infoEdit(tabOf(key), ids, key, value)
      .then((s) => {
        if (!s.styles) return done()
        setReport({ text: `${labelOf(key)}: the style name follows the flags${ids.length > 1 ? ` in ${plural(s.styles, "font")}` : ""}`, error: false, undo: true })
        return load()
      })
      .then(
        () => null,
        (e: unknown) => {
          if (!typed) fail(e)
          return message(e)
        },
      )
  }
  /** How the recalculation of the slope went: it is over when it answers. */
  const sayRecalc = async (s: InfoState, title: string) => {
    await done()
    const o = s.outcome
    if (!o) return
    const how = o.changed === 0 ? (o.total === 1 ? "nothing to change" : `nothing to change in the ${o.total} fonts`) : o.total === 1 ? "changes the font" : `changes ${o.changed} of ${o.total} fonts`
    const left = [
      o.upright ? `${o.total === 1 ? "the glyphs are" : `${plural(o.upright, "font is", "fonts are")}`} upright with Italic on, left on` : "",
      o.failed ? `${o.total === 1 ? "the font has" : plural(o.failed, "font has", "fonts have")} no H to measure` : "",
    ].filter(Boolean)
    setReport({ text: [`Recalculate ${lower(plain(title))}: ${how}`, ...left].join(" · "), error: false, undo: o.changed > 0 })
  }
  const isRecalc = (op: InfoOp) => !!data?.recalcs.some((r) => r.id === op.id)
  /** Run a command or a recalculation, and say how it went: a command may find nothing to change. */
  const start = (tab: string, op: InfoOp, ids: number[], params: Record<string, unknown>) => {
    if (isRecalc(op))
      return void api
        .infoRecalc(tab, ids, op.id, params as Record<string, InfoValue>)
        .then(async (s) => {
          if (op.id === SLOPE) return sayRecalc(s, op.title)
          // A short one is over before anyone asks how far it is: say how it went here.
          const now = await done()
          if (!now.job?.running) reportJob(now)
        })
        .catch(fail)
    api
      .infoCommand(tab, ids, op.id, params)
      .then((s) => {
        const o = s.outcome
        const title = commandTitle(op, tab, false)
        if (o) {
          const how = o.changed === 0 ? `nothing to change in ${o.total === 1 ? "this font" : `these ${o.total} fonts`}` : o.total === 1 ? "done, it waits for Write" : `changes ${o.changed} of ${o.total} fonts, they wait for Write`
          setReport({ text: `${title}: ${how}`, error: false, undo: o.changed > 0 })
        }
        return load()
      })
      .catch(fail)
  }
  /** Rebuild the fonts when they are written (ftcli font rebuild): every table compiled again. */
  const rebuild = (ids: number[]) =>
    api
      .infoRebuild("OS/2", ids)
      .then((s) => {
        const o = s.outcome
        if (o) {
          const how = o.changed === 0 ? (o.total === 1 ? "this font is already rebuilt when written" : "these fonts are already rebuilt when written") : o.total === 1 ? "done, it waits for Write" : `${o.changed} of ${o.total} fonts, they wait for Write`
          setReport({ text: `Rebuild: ${how}`, error: false, undo: o.changed > 0 })
        }
        return load()
      })
      .catch(fail)
  const rebuildHint = "Compile every table again when writing, as ftcli font rebuild: it can fix tables that opening and saving keep as they are"
  const run = (tab: string, op: InfoOp, ids: number[]) => {
    if (op.params.length && !op.preset) return setDialog({ tab, op, ids })
    start(tab, op, ids, op.preset ?? {})
  }
  /** Undo and Redo, for every kind of edit; the keys do the same (Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z). */
  const travel = (back: boolean) => {
    const step = back ? history.undo : history.redo
    if (running || !step) return
    void (back ? api.infoUndo("OS/2") : api.infoRedo("OS/2"))
      .then(done)
      .then(() => {
        // A write taken back or made again: the fonts changed, for the other tools too.
        if (step.kind === "write") props.onChanged()
      })
      .catch(fail)
  }
  /** An edit that Undo takes back or Redo makes again, in words. */
  const stepText = (s: InfoStep) => {
    const n = plural(s.fonts, "font")
    if (s.kind === "write") return s.title ?? ""
    if (s.kind === "set") return `${labelOf(s.key ?? "")} of ${n}`
    if (s.kind === "back") return `${labelOf(s.key ?? "")} taken back in ${n}`
    if (s.kind === "recalc") return `Recalculate ${lower(plain(s.title ?? ""))} in ${n}`
    if (s.kind === "drop") return `${changeTitle({ kind: s.change ?? "command", title: s.title ?? "", key: s.key }, labelOf)} taken back in ${n}`
    return s.kind === "reset" ? `Edits taken back in ${n}` : `${s.title} in ${n}`
  }
  // The edits that wait, read again after each one while their list or the dialog of Write is open.
  useEffect(() => {
    if (!changesOpen && !writeOpen) return
    let current = true
    api
      .infoChanges()
      .then((c) => current && setChanges(c))
      .catch(() => {})
    return () => {
      current = false
    }
  }, [changesOpen, writeOpen, data])
  /** Take back the edit of one value, where it has one of its own. */
  /** Show a font of a side list in the table, also when the filters hide it. */
  const showFont = (id: number) => {
    if (!fonts.some((f) => f.id === id)) clearFilters()
    setFocusId(id)
    requestAnimationFrame(() => list.current?.querySelector(`[data-font="${id}"]`)?.scrollIntoView({ block: "nearest" }))
  }
  /** Fix a problem in the fonts that have it: edits that wait, or (the style flags) a recalculation, which says how it went. */
  const fix = (ids: number[], f: InfoProblem["fixes"][number]) => {
    api
      .infoFix("OS/2", ids, f.id)
      .then(async (s) => {
        if (s.outcome) return sayRecalc(s, "Slope")
        const now = await done()
        if (f.recalc) {
          if (!now.job?.running) reportJob(now)
        } else if (ids.length > 1) setReport({ text: `${f.label} in ${plural(ids.length, "font")}: done, they wait for Write`, error: false, undo: true })
        // In one font the problem goes from the box that was clicked: nothing to add.
      })
      .catch(fail)
  }
  const resetValue = (ids: number[], key: string) =>
    api
      .infoResetValue(tabOf(key), ids, key)
      .then(done)
      .catch(fail)
  const reset = (ids: number[]) =>
    Promise.all([...TABS, "name"].map((t) => api.infoReset(t, ids)))
      .then(done)
      .catch(fail)
  /** Check or uncheck fonts; the panel follows: it shows the fonts checked. */
  const select = (ids: number[], on: boolean) => {
    setSelected((s) => {
      const n = new Set(s)
      ids.forEach((id) => (on ? n.add(id) : n.delete(id)))
      return n
    })
    if (on && ids.length && !(focusId !== null && (selected.has(focusId) || ids.includes(focusId)))) setFocusId(ids[0])
  }

  // The columns of the view: Base has its own and the added ones, a topic its fields.
  const topicView = VIEW_TOPICS.find((t) => t.id === view)
  const widths = useColumnWidths("fontthings.fonts.widths", {
    family: 180,
    file: 240,
    ...Object.fromEntries(BASE.map((b) => [b.id, b.width])),
    ...Object.fromEntries([...added, ...TOPICS.flatMap((t) => t.fields.map((f) => f.key))].map((k) => [k, 124])),
    ...Object.fromEntries(NAME_COLUMNS.map((c) => [c.key, 200])),
  })
  // All the columns the view can show after File, as they come at first; then the ones not
  // hidden, in the order the user gave them.
  const own: string[] = topicView ? topicView.fields.map((f) => f.key).filter((k) => data?.columns.has(k)) : [...(grouped ? [] : ["family"]), ...BASE_COLUMNS, ...added]
  const layout = layouts[view] ?? firstLayout(view)
  const place = (id: string) => {
    const at = layout.order.indexOf(id)
    return at < 0 ? layout.order.length + own.indexOf(id) : at
  }
  const cols = own.filter((id) => !layout.hidden.includes(id)).sort((a, b) => place(a) - place(b))
  const hiddenCols = own.filter((id) => layout.hidden.includes(id))
  const setLayout = (change: (l: Layout) => Layout) => setLayouts((all) => ({ ...all, [view]: change(all[view] ?? firstLayout(view)) }))
  /** Hide a column: a field added with "+" leaves the view as from "+"; the others wait in the menu of the columns. */
  const hideColumn = (id: string) => (!topicView && added.includes(id) ? setAdded((a) => a.filter((x) => x !== id)) : setLayout((l) => ({ ...l, hidden: [...l.hidden.filter((x) => x !== id), id] })))
  const showColumn = (id: string) => setLayout((l) => ({ ...l, hidden: l.hidden.filter((x) => x !== id) }))
  /**
   * Show a value of the panel as a column and bring it in sight: in the view that is open when the
   * column is one of its own, else in Base, where any field can be added.
   */
  const showAsColumn = (key: string) => {
    if (own.includes(key)) showColumn(key)
    else {
      setView("base")
      if (!BASE_COLUMNS.includes(key)) setAdded((a) => (a.includes(key) ? a : [...a, key]))
      setLayouts((all) => ({ ...all, base: { ...(all.base ?? NO_LAYOUT), hidden: (all.base ?? NO_LAYOUT).hidden.filter((x) => x !== key) } }))
    }
    setReveal({ key })
  }
  /** Move a column one place, among the ones shown. */
  const moveColumn = (id: string, by: -1 | 1) => {
    const at = cols.indexOf(id)
    if (at < 0 || at + by < 0 || at + by >= cols.length) return
    const order = [...cols]
    order.splice(at, 1)
    order.splice(at + by, 0, id)
    setLayout((l) => ({ ...l, order }))
  }
  const baseOf = (id: string) => BASE.find((b) => b.id === id)
  const columnIds = ["file", ...cols]
  const template = { gridTemplateColumns: gridColumns([40, ...columnIds.map(widths.width), 44, { width: 0, fill: true }]) }
  const sortHeader = (id: string, title: React.ReactNode, align?: "end" | "center", extra?: { className?: string; title?: string; name?: string }) => (
    <HeaderCell
      key={id}
      align={align}
      // Room for the button of the menu while it shows: the title is cut short, not covered.
      className={cn(extra?.className, align === "end" ? "focus-within:pl-7 hover:pl-7 has-[[data-state=open]]:pl-7" : "focus-within:pr-8 hover:pr-8 has-[[data-state=open]]:pr-8")}
      title={extra?.title}
      sorted={sortBy.id === id && (sortBy.desc ? "desc" : "asc")}
      onSort={() => setSortBy((s) => ({ id, desc: s.id === id ? !s.desc : false }))}
      resize={widths.resize(id)}
      onContextMenu={(e) => {
        e.preventDefault()
        setColumnMenu(id)
      }}
      menu={
        <ColumnMenu
          name={extra?.name ?? (typeof title === "string" ? title : id)}
          side={align === "end" ? "left" : "right"}
          open={columnMenu === id}
          onOpenChange={(on) => setColumnMenu(on ? id : null)}
          sorted={sortBy.id === id && (sortBy.desc ? "desc" : "asc")}
          onSort={(desc) => setSortBy({ id, desc })}
          // File stays first and in view: the font is told by it.
          move={id === "file" ? null : { left: cols.indexOf(id) > 0, right: cols.indexOf(id) < cols.length - 1, by: (n) => moveColumn(id, n) }}
          onHide={id === "file" ? null : () => hideColumn(id)}
          onResetWidth={widths.resize(id).onReset}
        />
      }
    >
      {title}
    </HeaderCell>
  )
  const columnOf = (key: string) => data?.columns.get(key)
  const labelOf = (key: string) => VIEW_TOPICS.flatMap((t) => t.fields).find((f) => f.key === key)?.label ?? columnOf(key)?.name ?? key

  const valueColumns = data ? ownValues(data) : []
  const changed = data ? [...data.rows.values()].filter((r) => r.after && valueColumns.some((c) => r.after![c.key] !== r.values[c.key])) : []
  const changedValues = changed.reduce((n, r) => n + valueColumns.filter((c) => r.after![c.key] !== r.values[c.key]).length, 0)

  /** How many values of a view the edits change: the count next to its name. */
  const changedIn = (id: string) => VIEW_TOPICS.find((t) => t.id === id)?.fields.filter((f) => changed.some((r) => isChanged(r, f.key))).length ?? 0

  const allIds = fonts.map((f) => f.id)
  const allChecked = allIds.length > 0 && allIds.every((id) => selected.has(id))
  const someChecked = allIds.some((id) => selected.has(id))

  /** The commands for some fonts: in the context menu of a row and in the header when rows are selected. */
  const menus = (ids: number[], kind: "context" | "dropdown") => {
    const M =
      kind === "context"
        ? { Item: ContextMenuItem, Choice: ContextMenuChoice, Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger, SubContent: ContextMenuSubContent, Separator: ContextMenuSeparator }
        : { Item: DropdownMenuItem, Choice: DropdownMenuChoice, Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger, SubContent: DropdownMenuSubContent, Separator: DropdownMenuSeparator }
    const nameMenus = names?.menus
    // The CFF commands only where the fonts have CFF names (static .otf).
    const cffMenus = ids.some((id) => afterOf(data?.rows.get(id), "cff.font-name") != null) ? data?.states.CFF?.menus : null
    return {
      // The four RIBBI styles, as in the Style name menu of the panel: the flags follow. The checked one is
      // that of all the fonts, name and flags: where the two differ none is.
      style: LINKED_STYLES.map((v) => {
        const on = ids.every((id) => {
          const row = data?.rows.get(id)
          const name = row?.names?.[2]
          return name?.after === v && afterOf(row, RIBBI) === v
        })
        return (
          <M.Choice key={v} checked={on} onSelect={() => void setName(ids, 2, v)}>
            {v}
          </M.Choice>
        )
      }),
      // A submenu per topic, as the sections of the panel; a topic with one recalculation is that item, after them.
      recalc:
        data &&
        TOPICS.map((topic) => ({ topic, ops: recalcsOf(data, topic) }))
          .filter((x) => x.ops.length > 0)
          .sort((a, b) => Number(a.ops.length === 1) - Number(b.ops.length === 1))
          .map(({ topic, ops }) => {
            const items = ops.map((r) => (
              <M.Item key={r.id} title={fieldOf(r.title)} onSelect={() => run(tabOf(r.id), r, ids)}>
                {recalcLabel(r)}
              </M.Item>
            ))
            return items.length === 1 ? (
              items[0]
            ) : (
              <M.Sub key={topic.id}>
                <M.SubTrigger>{topic.title}</M.SubTrigger>
                <M.SubContent>{items}</M.SubContent>
              </M.Sub>
            )
          }),
      names: nameMenus && (
        <>
          {Object.values(nameMenus.others).map((op) => (
            <M.Item key={op.id} onSelect={() => run("name", op, ids)}>
              {op.title}
              {op.params.length > 0 && !op.preset && "…"}
            </M.Item>
          ))}
          <M.Separator />
          <M.Sub>
            <M.SubTrigger>Delete</M.SubTrigger>
            <M.SubContent>
              {nameMenus.delete.map((op) => (
                <M.Item key={op.id} variant="danger" onSelect={() => run("name", op, ids)}>
                  {op.title}
                  {op.params.length > 0 && !op.preset && "…"}
                </M.Item>
              ))}
            </M.SubContent>
          </M.Sub>
          <M.Sub>
            <M.SubTrigger>Build</M.SubTrigger>
            <M.SubContent>
              {nameMenus.build.map((op) => (
                <M.Item key={op.id} onSelect={() => run("name", op, ids)}>
                  {op.title}
                  {op.params.length > 0 && !op.preset && "…"}
                </M.Item>
              ))}
            </M.SubContent>
          </M.Sub>
          {cffMenus && (
            <>
              <M.Separator />
              <M.Sub>
                <M.SubTrigger>PostScript names (CFF)</M.SubTrigger>
                <M.SubContent>
                  {Object.values(cffMenus.others).map((op) => (
                    <M.Item key={op.id} onSelect={() => run("CFF", op, ids)}>
                      {op.title}…
                    </M.Item>
                  ))}
                  <M.Separator />
                  {cffMenus.delete.map((op) => (
                    <M.Item key={op.title} variant="danger" onSelect={() => run("CFF", op, ids)}>
                      Delete {op.title.charAt(0).toLowerCase() + op.title.slice(1)}
                    </M.Item>
                  ))}
                </M.SubContent>
              </M.Sub>
            </>
          )}
        </>
      ),
      embedding: columnOf("os2.embedding")?.choices.map(([v, l]) => {
        // Checked: what the fonts have (all of them), after the edits.
        const on = ids.length > 0 && ids.every((id) => afterOf(data?.rows.get(id), "os2.embedding") === v)
        return (
          <M.Choice key={v} checked={on} onSelect={() => edit(ids, "os2.embedding", v)}>
            {l}
          </M.Choice>
        )
      }),
    }
  }

  // How wide the row of the views is: with fonts selected, the commands that don't fit there go in "More".
  const bar = useRef<HTMLDivElement>(null)
  const [barWidth, setBarWidth] = useState(0)
  useEffect(() => {
    const row = bar.current
    if (!row) return
    const seen = new ResizeObserver(([entry]) => setBarWidth(entry.contentRect.width))
    seen.observe(row)
    return () => seen.disconnect()
  }, [])
  const selectionCommands = () => {
    const m = menus(selectedIds, "dropdown")
    // The fonts checked that the filter or "Only changed" hide: the commands change them too.
    const hidden = selectedIds.filter((id) => !fonts.some((f) => f.id === id)).length
    const drop = (title: string, items: React.ReactNode) => (
      <DropdownMenu key={title}>
        <DropdownMenuTrigger asChild>
          <Button variant="invisible" className="shrink-0">
            {title} <TriangleDownIcon className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">{items}</DropdownMenuContent>
      </DropdownMenu>
    )
    // The most used first; the ones that don't fit in the row go in "More", with those seldom used.
    const groups: [string, React.ReactNode][] = [
      ["Names", m.names],
      ["Recalculate", m.recalc],
    ]
    const room = barWidth - (hidden > 0 ? 90 : 0)
    const fit = !barWidth || room >= 650 ? 2 : 1
    return (
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <span className="font-semibold whitespace-nowrap text-foreground">{selectedIds.length} selected</span>
        {/* Next to the count, so that it stays in sight when the panel leaves little room for the commands. */}
        <Button variant="invisible" size="sm" className="mr-1 px-1.5 text-muted-foreground" title="Clear selection" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
          <XIcon />
        </Button>
        {hidden > 0 && (
          <button
            className="mr-2 rounded-md text-xs whitespace-nowrap text-attention outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            title={`${plural(hidden, "selected font is", "selected fonts are")} hidden by the filter, and the commands change ${hidden === 1 ? "it" : "them"} too: click to show every font`}
            onClick={clearFilters}
          >
            {hidden} not shown
          </button>
        )}
        {groups.slice(0, fit).map(([title, items]) => drop(title, items))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="invisible" className="shrink-0" title="The other commands for the selected fonts">
              More <TriangleDownIcon className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            {groups.slice(fit).map(([title, items]) => (
              <DropdownMenuSub key={title}>
                <DropdownMenuSubTrigger>{title}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>{items}</DropdownMenuSubContent>
              </DropdownMenuSub>
            ))}
            {fit < groups.length && <DropdownMenuSeparator />}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Embedding</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>{m.embedding}</DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem title={rebuildHint} onSelect={() => void rebuild(selectedIds)}>
              Rebuild
            </DropdownMenuItem>
            {selectedIds.some((id) => modified.all.has(id)) && <DropdownMenuItem onSelect={() => reset(selectedIds)}>Take back the edits</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="flex-1" />
        {/* The commands take the place of the tabs: the views stay a click away. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="invisible" className="shrink-0" title="Change the view: the fonts stay selected">
              <span className="text-muted-foreground">View:</span> {VIEWS.find((v) => v.id === view)?.title} <TriangleDownIcon className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {VIEWS.map((v) => {
              const n = changedIn(v.id)
              return (
                <DropdownMenuChoice key={v.id} checked={view === v.id} onSelect={() => setView(v.id)}>
                  {v.title}
                  {n > 0 && <Counter className="ml-auto">{n}</Counter>}
                </DropdownMenuChoice>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    )
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div data-region="toolbar" className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <div className="relative w-72 min-w-28 shrink">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by file, family, style or format" className="pl-8" />
        </div>
        <FormatMenu fonts={folder.fonts} kinds={kinds} onKinds={setKinds} axes={axes} onAxes={setAxes} />
        <ToggleSwitch className="ml-2" checked={grouped} onCheckedChange={setGrouped}>
          Group by family
        </ToggleSwitch>
        <ToggleSwitch className="ml-2" checked={onlyChanged} onCheckedChange={setOnlyChanged}>
          Only changed
        </ToggleSwitch>
        <div className="flex-1" />
        {/* In a narrow window the two keep only their icon, so that the row fits. */}
        <UndoRedo undo={history.undo && stepText(history.undo)} redo={history.redo && stepText(history.redo)} disabled={running} onTravel={travel} narrow="max-[1199px]:hidden" />
        <Button disabled={props.busy || running} onClick={() => (writable || pending ? setReloadOpen(true) : props.onReload())} title="Read the fonts of the folder again">
          <SyncIcon /> Reload
        </Button>
        <Button
          variant={panelOpen && !sideList ? "selected" : "default"}
          aria-pressed={panelOpen && !sideList}
          onClick={() => {
            // Details, Changes and Problems share the side of the table: one at a time.
            setPanelOpen(sideList !== null || !panelOpen)
            setSideList(null)
          }}
        >
          <SidebarCollapseIcon className="-scale-x-100" /> Details
        </Button>
      </div>

      {/* The views; with fonts selected, their commands take this row: the values are edited in the cells, so the column titles stay. */}
      <div ref={bar} className="flex h-10 shrink-0 items-center border-b px-4">
        {selected.size > 0 ? (
          selectionCommands()
        ) : (
          // In a narrow window the views don't fit: their row scrolls (the line of the current one stays inside it).
          <UnderlineNav className="-mb-px min-w-0 shrink items-stretch self-stretch overflow-x-auto pb-px [scrollbar-width:none]">
            {VIEWS.map((v) => {
              const n = changedIn(v.id)
              return (
                <UnderlineNavItem
                  key={v.id}
                  className="shrink-0"
                  current={view === v.id}
                  onClick={(e) => {
                    setView(v.id)
                    e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" })
                  }}
                  counter={n ? <Counter>{n}</Counter> : undefined}
                >
                  {v.title}
                </UnderlineNavItem>
              )
            })}
          </UnderlineNav>
        )}
      </div>

      <div className="flex min-h-0 flex-1">
        <div
          ref={list}
          tabIndex={0}
          className="group/list min-w-0 flex-1 overflow-auto outline-none"
          onScroll={(e) => setScrolledX(e.currentTarget.scrollLeft > 0)}
          onKeyDown={onListKey}
          // A grid for a screen reader: rows of cells, the selected ones, and the one the keys are on.
          role="grid"
          aria-label="Fonts"
          aria-multiselectable="true"
          aria-activedescendant={focused ? rowId(focused.id) : undefined}
        >
          {/* As wide as its widest row: the header, the family rows and the fonts all have that width. */}
          <div role="presentation" className="w-max min-w-full">
          <div role="row" className={cn("grid items-center", headerRowClass, "sticky top-0 z-10")} style={template}>
            <div role="columnheader" className="sticky left-0 z-[2] grid h-full place-items-center bg-muted">
              <Checkbox
                checked={allChecked ? true : someChecked ? "indeterminate" : false}
                onCheckedChange={(v) => {
                  setSelected(v === true ? new Set(allIds) : new Set())
                  if (v === true && focusId === null && allIds.length) setFocusId(allIds[0])
                }}
                aria-label="Select all"
              />
            </div>
            {sortHeader("file", "File", undefined, { className: "sticky left-10 z-[2] bg-muted pl-0" })}
            {cols.map((k) => {
              if (k === "family") return sortHeader("family", "Family")
              const b = baseOf(k)
              if (b) return sortHeader(b.id, b.title, b.numeric ? "end" : undefined)
              const c = columnOf(k)
              return sortHeader(k, <span className="truncate">{labelOf(k)}</span>, c?.kind === "flag" ? "center" : c && numeric(c) ? "end" : undefined, { title: fieldPath(c), name: labelOf(k) })
            })}
            {/* Fields are added to the Base view; a topic has its own. */}
            {/* Fields are added to the Base view; a topic has its own, and both get back the columns hidden. */}
            <FieldsMenu
              fields={!topicView}
              shown={cols}
              labelOf={labelOf}
              pathOf={(k) => fieldPath(columnOf(k))}
              has={(k) => !!columnOf(k)}
              onToggle={(k) => (cols.includes(k) ? hideColumn(k) : own.includes(k) ? showColumn(k) : setAdded((a) => [...a, k]))}
              own={(topicView ? own : own.filter((id) => !added.includes(id))).map((id) => ({ id, label: id === "family" ? "Family" : (baseOf(id)?.title ?? labelOf(id)), on: !hiddenCols.includes(id) }))}
              onOwn={(id) => (hiddenCols.includes(id) ? showColumn(id) : hideColumn(id))}
              hidden={hiddenCols.length}
            />
            <span />
          </div>

          {fonts.length === 0 && (
            <div role="row">
            <div role="gridcell" aria-colspan={cols.length + 3} className="sticky left-0 w-fit px-4 py-6 text-muted-foreground">
              {!folder.fonts.length ? "No fonts in this folder." : onlyProblems && !problems.size ? "No font with problems." : !onlyChanged ? "No font matches the filter." : filter.trim() || kinds.size || axes ? "No changed font matches the filter." : "No changed fonts: nothing waits for Write."}
              {folder.fonts.length > 0 && (filter.trim() || kinds.size > 0 || axes || onlyChanged || onlyProblems) && (
                <>
                  {" "}
                  <button className="text-accent-text hover:underline" onClick={clearFilters}>
                    Show every font
                  </button>
                </>
              )}
            </div>
            </div>
          )}
          {fonts.map((f, i) => {
            const row = data?.rows.get(f.id)
            const isSel = selected.has(f.id)
            const m = menus(targets(f.id), "context")
            const rowChanges = valueColumns.filter((c) => isChanged(row, c.key))
            const rowChanged = modified.all.has(f.id)
            const changeList = [
              ...rowChanges.map((c) => `${labelOf(c.key)}: ${show(c, row!.values[c.key] ?? null)} → ${show(c, afterOf(row, c.key) as InfoValue)}`),
              // The main names are among the values; "Names" stands for the other records.
              ...(modified.names.has(f.id) && !rowChanges.some((c) => nameIdOf(c.key) !== null) ? ["Names"] : []),
            ]
            return (
              <Fragment key={f.id}>
                {grouped && (i === 0 || fonts[i - 1].family !== f.family) && <FamilyRow family={f.family} ids={fonts.filter((g) => g.family === f.family).map((g) => g.id)} selected={selected} onSelect={select} template={template} blanks={0} columns={cols.map((k) => (k === "family" || baseOf(k) ? undefined : columnOf(k)))} rows={data?.rows} problems={fonts.filter((g) => g.family === f.family && problems.has(g.id)).length} onEdit={edit} />}
                <ContextMenu>
                  <ContextMenuTrigger asChild>
                    <div
                      id={rowId(f.id)}
                      role="row"
                      aria-selected={isSel}
                      data-font={f.id}
                      // Shift+click checks a range: no text selected with it.
                      onMouseDown={(e) => e.shiftKey && e.preventDefault()}
                      // A click shows the font; Ctrl+click and Shift+click check, as on the check box.
                      onClick={(e) => {
                        setFocusId(f.id)
                        if ((e.target as HTMLElement).closest("button,input,textarea,[role=checkbox],[role=menuitem]")) return
                        if (e.shiftKey && anchor.current !== null) select(between(anchor.current, f.id), true)
                        else if (e.ctrlKey || e.metaKey || e.shiftKey) {
                          select([f.id], !selected.has(f.id))
                          anchor.current = f.id
                        }
                      }}
                      // The menu is of this font: the panel shows it, as its "Show details" says.
                      onContextMenu={() => setFocusId(f.id)}
                      className={cn(
                        "group relative grid h-9 items-center border-b hover:bg-accent",
                        isSel && "bg-selection hover:bg-selection",
                        // The font the keys act on, when the table has the keyboard: over the cells that stay in place.
                        focused?.id === f.id &&
                          "after:pointer-events-none after:absolute after:inset-0 after:z-[3] group-focus-visible/list:after:outline-2 group-focus-visible/list:after:-outline-offset-2 group-focus-visible/list:after:outline-ring group-focus-visible/list:after:outline-solid",
                      )}
                      style={template}
                    >
                      <div
                        role="gridcell"
                        className={cn(stickyCell(isSel), "left-0 grid place-items-center", focused?.id === f.id && panelOpen && "before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary")}
                        // With Shift, the fonts from the one checked before to this one go with it.
                        onClickCapture={(e) => {
                          ranged.current = e.shiftKey
                        }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Checkbox
                          checked={isSel}
                          onCheckedChange={(v) => {
                            select(ranged.current && anchor.current !== null ? between(anchor.current, f.id) : [f.id], v === true)
                            if (!ranged.current || anchor.current === null) anchor.current = f.id
                            ranged.current = false
                          }}
                          aria-label="Select this font"
                        />
                      </div>
                      <span role="rowheader" className={cn(stickyCell(isSel), "left-10 flex min-w-0 items-center gap-2 pr-3", scrolledX && "border-r")} title={f.file}>
                        <span className="truncate">{f.file}</span>
                        {rowChanged && <span className="size-2 shrink-0 rounded-full bg-primary" title={["Changed, waits for Write:", ...changeList].join("\n")} />}
                        {problems.has(f.id) && (
                          // What looks wrong in the font: the panel says it in full, with the fixes.
                          <button
                            className="grid shrink-0 place-items-center rounded-sm text-attention outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={plural(problems.get(f.id)!.length, "problem")}
                            title={[`${plural(problems.get(f.id)!.length, "problem")}:`, ...problems.get(f.id)!.map((p) => `• ${p.text}`)].join("\n")}
                            onClick={() => {
                              setSideList(null)
                              setPanelOpen(true)
                            }}
                          >
                            <AlertIcon />
                          </button>
                        )}
                      </span>
                      {cols.map((k) => {
                        if (k === "family")
                          return (
                            <span key={k} role="gridcell" className="truncate px-3">
                              {f.family}
                            </span>
                          )
                        const b = baseOf(k)
                        if (b)
                          return (
                            <span key={b.id} role="gridcell" className={cn("truncate px-3", b.numeric && "text-right tabular-nums", b.id === "hinting" && !f.hinting && "text-muted-foreground")}>
                              {baseText(f, b.id)}
                            </span>
                          )
                        const c = columnOf(k)
                        if (!c || !row) return <span key={k} role="gridcell" />
                        // A name is typed for one font; for the selected fonts together, only the family names.
                        const nameId = nameIdOf(k)
                        const locked =
                          isSel && selected.size > 1 && single(k)
                            ? k === RIBBI
                              ? "The RIBBI style is of one font: select only this one to change it"
                              : `With ${selected.size} fonts selected, only the family names are typed for all of them: this one differs from font to font. Use the Names menu (Find and replace, Build)`
                            : nameId !== null && row.names?.[nameId]?.set === null
                              ? "Only shown: ftcli doesn't set a name in this language"
                              : undefined
                        return (
                          // A click on a value edits it and, as anywhere in the row, shows the font in the panel.
                          <div key={k} role="gridcell" className="h-full min-w-0" title={locked}>
                            <Cell
                              column={c}
                              row={row}
                              className={cn("flex h-full w-full min-w-0 items-center px-3", c.kind === "flag" ? "justify-center" : ["int", "float"].includes(c.kind) ? "justify-end" : "justify-start")}
                              disabled={!!locked}
                              editing={editing === `${f.id}:${k}`}
                              onStartEdit={() => setEditing(`${f.id}:${k}`)}
                              check={checkOf(k)}
                              hint={hintOf(k)}
                              onCancel={() => setEditing(null)}
                              onSet={(v) => edit(targets(f.id), k, v, typedKind(c))}
                            />
                          </div>
                        )
                      })}
                      {/* The commands of the row, for who doesn't think of the right click: the same menu. */}
                      <div role="gridcell" className={cn(stickyCell(isSel), "right-0 grid place-items-center shadow-[-1px_0_0_var(--border)]")} onClick={(e) => e.stopPropagation()}>
                        <button
                          className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-button-hover hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid"
                          title="Commands"
                          aria-label={isSel && selected.size > 1 ? `Commands for the ${selected.size} selected fonts` : `Commands for ${f.file}`}
                          aria-haspopup="menu"
                          onClick={(e) => openRowMenu(f.id, e.currentTarget)}
                        >
                          <KebabHorizontalIcon />
                        </button>
                      </div>
                      <span />
                    </div>
                  </ContextMenuTrigger>
                  <ContextMenuContent className="w-64">
                    <div className="px-4 py-1.5 text-xs font-semibold text-muted-foreground">{isSel && selected.size > 1 ? `${selected.size} selected fonts` : f.file}</div>
                    <ContextMenuSub>
                      <ContextMenuSubTrigger>Names</ContextMenuSubTrigger>
                      <ContextMenuSubContent>{m.names}</ContextMenuSubContent>
                    </ContextMenuSub>
                    <ContextMenuSub>
                      <ContextMenuSubTrigger>Recalculate</ContextMenuSubTrigger>
                      <ContextMenuSubContent>{m.recalc}</ContextMenuSubContent>
                    </ContextMenuSub>
                    {/* The style is of a font, not of a selection. */}
                    {targets(f.id).length === 1 && (
                      <ContextMenuSub>
                        <ContextMenuSubTrigger>RIBBI style</ContextMenuSubTrigger>
                        <ContextMenuSubContent>{m.style}</ContextMenuSubContent>
                      </ContextMenuSub>
                    )}
                    <ContextMenuSub>
                      <ContextMenuSubTrigger>Embedding</ContextMenuSubTrigger>
                      <ContextMenuSubContent>{m.embedding}</ContextMenuSubContent>
                    </ContextMenuSub>
                    <ContextMenuItem title={rebuildHint} onSelect={() => void rebuild(targets(f.id))}>
                      Rebuild
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={() => setPanelOpen(true)}>Show details</ContextMenuItem>
                    <ContextMenuItem disabled={!targets(f.id).some((id) => modified.all.has(id))} onSelect={() => reset(targets(f.id))}>
                      Take back the edits
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              </Fragment>
            )
          })}
          </div>
        </div>
        {changesOpen && data && (
          <ChangesPanel
            width={panelWidth}
            onResize={setPanelWidth}
            changes={changes}
            data={data}
            fonts={folder.fonts}
            labelOf={labelOf}
            busy={running}
            onDrop={(c, ids) =>
              api
                .infoDropChange("OS/2", c.id, ids ?? null)
                .then(done)
                .catch(fail)
            }
            onReset={reset}
            onShow={showFont}
            onClose={() => setSideList(null)}
          />
        )}
        {sideList === "problems" && (
          <ProblemsPanel
            width={panelWidth}
            onResize={setPanelWidth}
            problems={problems}
            fonts={folder.fonts}
            shown={focused?.id ?? null}
            only={onlyProblems}
            onOnly={setOnlyProblems}
            busy={running}
            onFix={fix}
            onShow={showFont}
            onDetails={(id) => {
              showFont(id)
              setSideList(null)
              setPanelOpen(true)
            }}
            onClose={() => setSideList(null)}
          />
        )}
        {!sideList && panelOpen && focused && data && (
          <FontPanel
            width={panelWidth}
            onResize={setPanelWidth}
            font={focused}
            fileOf={(id) => folder.fonts.find((f) => f.id === id)?.file ?? String(id)}
            data={data}
            names={names?.focus === focused.id ? names : null}
            targets={targets(focused.id)}
            labelOf={labelOf}
            columns={cols}
            added={topicView ? [] : added}
            view={view}
            onColumn={(key) => (cols.includes(key) ? hideColumn(key) : showAsColumn(key))}
            problems={problems}
            onFix={fix}
            onEdit={edit}
            onResetValue={resetValue}
            onRecalc={(op, ids) => run(tabOf(op.id), op, ids)}
            onName={(rec, value, typed) => setName(targets(focused.id), rec.name_id, value, typed)}
            onRecord={(rec, value) => setRecord(focused.id, rec, value)}
            onDeleteName={(rec) => api.infoCommand("name", targets(focused.id), "name.del-names", rec.remove ?? {}).then(done).catch(fail)}
            onClose={() => setPanelOpen(false)}
            onOnlyThis={() => setSelected(new Set())}
          />
        )}
      </div>

      <ReportBar report={report} onClose={() => setReport(null)} onUndo={history.undo ? () => travel(true) : undefined} onShowLog={props.onShowLog} />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="shrink-0 whitespace-nowrap text-muted-foreground tabular-nums">
          {fonts.length === folder.fonts.length ? plural(fonts.length, "font") : `${fonts.length} of ${plural(folder.fonts.length, "font")}`} ·{" "}
          {plural(new Set(fonts.map((f) => f.family)).size, "family", "families")}
        </span>
        {job?.running ? (
          <>
            <span className="shrink-0">{job.kind === "write" ? "Writing" : "Recalculating"}…</span>
            <div className="h-1.5 max-w-80 flex-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary transition-[width]" style={{ width: `${(100 * job.done) / Math.max(1, job.total)}%` }} />
            </div>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {job.done} of {plural(job.total, "font")}
            </span>
            <Button variant="invisible" onClick={() => api.infoCancel("OS/2").catch(() => {})}>
              <SquareCircleIcon /> Stop
            </Button>
            <div className="flex-1" />
          </>
        ) : (
          <>
            {(problems.size > 0 || onlyProblems || sideList === "problems") && (
              // The problems, one by one: their list takes the place of Details.
              <Button
                variant={sideList === "problems" ? "selected" : "invisible"}
                aria-pressed={sideList === "problems"}
                className="-mx-2 shrink-0"
                title="Values that contradict each other, or that a font can't have: see which, and fix them"
                onClick={() => setSideList(sideList === "problems" ? null : "problems")}
              >
                {problems.size ? (
                  <>
                    <AlertIcon className="text-attention" /> {onlyProblems ? `Only the ${problems.size} with problems` : `${problems.size} with problems`}
                  </>
                ) : (
                  <>
                    <CheckIcon className="text-success" /> No problems
                  </>
                )}
              </Button>
            )}
            {pending || changesOpen ? (
              // The edits that wait, one by one: their list takes the place of Details.
              <Button variant={changesOpen ? "selected" : "invisible"} aria-pressed={changesOpen} className="-ml-2" title="See the changes that wait for Write, and take them back one by one" onClick={() => setSideList(changesOpen ? null : "changes")}>
                <ListUnorderedIcon /> {changesText(changedValues, changed.length, writable)}
              </Button>
            ) : (
              <span className="shrink-0 whitespace-nowrap text-muted-foreground">No changes</span>
            )}
            <div className="flex-1" />
            {lastWrite && !report && (
              // How the last write went stays here when the bar over the footer is closed.
              <button
                className={cn("min-w-0 truncate rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", lastWrite.failed ? "text-destructive" : "text-muted-foreground")}
                title={`${lastWriteTitle(lastWrite)}\nSee the log`}
                onClick={props.onShowLog}
              >
                {lastWriteText(lastWrite)}
              </button>
            )}
          </>
        )}
        {/* Never disabled for having nothing to write, nor "Write 0 changed fonts…": its dialog says what is missing. */}
        <Button variant="primary" disabled={running} onClick={() => setWriteOpen(true)}>
          {writable ? `Write ${plural(writable, "changed font")}…` : "Write…"}
        </Button>
      </footer>

      <WriteDialog
        open={writeOpen}
        onOpenChange={setWriteOpen}
        missing={
          writable
            ? null
            : {
                title: "Nothing to write",
                text: folder.fonts.length
                  ? "No font has edits waiting. Change a value in the table or in the panel, or give a command to the selected fonts: the edits wait here until Write."
                  : "The folder has no fonts.",
              }
        }
        title={`Write ${plural(writable, "changed font")}`}
        description="The edits are written with the operations of ftcli, in the same order for every font, and each font is saved once. The dialog closes at once: the progress is shown on the page, and the report in the log."
        folder={folder.path}
        copiesName="edited"
        action="Write"
        onWrite={write}
        onError={(m) => setReport({ text: m, error: true })}
      >
        {data && <WriteReview fonts={folder.fonts.filter((f) => modified.all.has(f.id))} data={data} changes={changes} labelOf={labelOf} />}
      </WriteDialog>

      <Dialog open={reloadOpen} onOpenChange={setReloadOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Reload and drop the changes?</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DialogMessage>
              Reload reads the folder again: {writable ? `the changes of ${plural(writable, "font")}, which wait for Write,` : "the commands given, which wait for Write,"} are dropped. The fonts are not touched.
            </DialogMessage>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="danger"
              onClick={() => {
                setReloadOpen(false)
                props.onReload()
              }}
            >
              Reload and drop them
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <OpDialog
        op={dialog?.op ?? null}
        title={dialog ? commandTitle(dialog.op, dialog.tab, isRecalc(dialog.op)) : undefined}
        scope={dialog ? `For ${plural(dialog.ids.length, "font")}.` : ""}
        action={actionOf(dialog?.op ?? null)}
        nameIds={names?.menus?.name_ids}
        fontIds={fontIds}
        onClose={() => setDialog(null)}
        onRun={(params) => {
          const d = dialog!
          setDialog(null)
          start(d.tab, d.op, d.ids, params)
        }}
      />
    </div>
  )
}

/** What the edits change: the values, and the fonts where only names or commands (Rebuild) change. */
function changesText(values: number, fonts: number, writable: number): string {
  const others = Math.max(0, writable - fonts)
  const parts = [values ? `${plural(values, "value")} changed in ${plural(fonts, "font")}` : "", others ? (values ? `${plural(others, "more font")} changed` : `${plural(others, "font")} changed`) : ""]
  const text = parts.filter(Boolean).join(", ")
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "No changes"
}

/**
 * A cell that stays when the table scrolls sideways (the check box, the file): opaque, with the
 * color of its row over it, since the colors of hover and selection are translucent.
 */
const stickyCell = (selected: boolean) =>
  cn("sticky z-[1] h-full bg-background", selected ? "bg-[linear-gradient(var(--selection),var(--selection))]" : "group-hover:bg-[linear-gradient(var(--accent),var(--accent))]")

/** The row of a family, over its fonts: its check box checks them all. */
function FamilyRow(props: {
  family: string
  ids: number[]
  selected: Set<number>
  onSelect: (ids: number[], on: boolean) => void
  template: React.CSSProperties
  blanks: number
  columns: (InfoColumn | undefined)[]
  rows: Map<number, InfoRow> | undefined
  /** How many of its fonts have problems. */
  problems: number
  onEdit: (ids: number[], key: string, value: InfoValue, typed?: boolean) => Promise<string | null>
}) {
  const on = props.ids.filter((id) => props.selected.has(id)).length
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <div role="row" className="grid h-9 items-center border-b bg-muted" style={props.template}>
      <div role="gridcell" className="sticky left-0 z-[1] grid h-full place-items-center bg-muted">
        <Checkbox checked={on === props.ids.length ? true : on ? "indeterminate" : false} onCheckedChange={(v) => props.onSelect(props.ids, v === true)} aria-label={`Select ${props.family}`} />
      </div>
      <div role="rowheader" className="sticky left-10 z-[1] flex h-full min-w-0 items-center gap-2 bg-muted pr-3">
        <span className="truncate font-semibold">{props.family || "No family name"}</span>
        <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">{plural(props.ids.length, "font")}</span>
        {props.problems > 0 && (
          <span className="flex shrink-0 items-center gap-1 text-xs whitespace-nowrap text-attention tabular-nums" title={`${plural(props.problems, "font")} of the family with problems`}>
            <AlertIcon size={12} /> {props.problems}
          </span>
        )}
      </div>
      {Array.from({ length: props.blanks }, (_, i) => (
        <span key={i} role="gridcell" />
      ))}
      {/* The value the fonts of the family share, or how many they have; set here, it goes to them all. */}
      {props.columns.map((c, i) => {
        if (!c) return <span key={i} role="gridcell" />
        // The fonts of the family that have the value (a TrueType font has no CFF names): an edit goes to them.
        const ids = props.ids.filter((id) => (afterOf(props.rows?.get(id), c.key) ?? null) !== null)
        const all = ids.map((id) => afterOf(props.rows?.get(id), c.key)) as InfoValue[]
        const changed = ids.some((id) => isChanged(props.rows?.get(id), c.key))
        const distinct = [...new Set(all.map((v) => JSON.stringify(v)))].map((v) => JSON.parse(v) as InfoValue)
        const align = c.kind === "flag" ? "justify-center" : numeric(c) ? "justify-end" : "justify-start"
        if (!all.length) return <span key={c.key} role="gridcell" />
        const mixed = distinct.length > 1
        // Of the names, the fonts of a family share only the family names: the others are only summed up.
        const editable = c.editable && !single(c.key)
        const title = mixed ? distinct.map((v) => `${show(c, v)} (${all.filter((x) => x === v).length})`).join(", ") : editable ? "Click to set it in all the fonts of the family" : undefined
        const text = (
          // A style or a full name differs from font to font by its nature: no mark for that.
          <span className={cn("truncate", numeric(c) && "font-mono text-xs", mixed ? (single(c.key) ? "text-muted-foreground" : "font-semibold text-attention") : changed ? "font-semibold text-primary" : "text-muted-foreground")}>
            {mixed ? `${distinct.length} values` : show(c, distinct[0])}
          </span>
        )
        if (!editable)
          return (
            <div key={c.key} role="gridcell" className={cn("flex h-full min-w-0 items-center px-3", align)} title={title}>
              {text}
            </div>
          )
        if (c.kind === "flag")
          return (
            <div key={c.key} role="gridcell" className="flex h-full items-center justify-center" title={title}>
              <Checkbox
                checked={mixed ? "indeterminate" : !!distinct[0]}
                disabled={c.set_only && !mixed && !!distinct[0]}
                onCheckedChange={(v) => props.onEdit(ids, c.key, v === true)}
                aria-label={`${c.name} of ${props.family}`}
              />
            </div>
          )
        if (c.kind === "choice")
          return (
            <div key={c.key} role="gridcell" className="h-full min-w-0">
              <SpreadValue choices={c.choices} value={mixed ? undefined : distinct[0]} onChoose={(v) => props.onEdit(ids, c.key, v)}>
                <button className={cn("flex h-full w-full min-w-0 items-center gap-1 px-3 outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring", align)} title={title}>
                  {text}
                  <EditMark choice />
                </button>
              </SpreadValue>
            </div>
          )
        if (editing === c.key)
          return (
            <div key={c.key} role="gridcell" className="h-full min-w-0">
              <EditBox
                column={c}
                value={mixed ? null : distinct[0]}
                className="flex h-full w-full min-w-0 items-center"
                check={checkOf(c.key)}
                hint={hintOf(c.key)}
                onCancel={() => setEditing(null)}
                onSet={(v) => props.onEdit(ids, c.key, v, true)}
              />
            </div>
          )
        return (
          <div key={c.key} role="gridcell" className="h-full min-w-0">
            <button className={cn("flex h-full w-full min-w-0 items-center px-3 outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring", align)} title={title} onClick={() => setEditing(c.key)}>
              {text}
            </button>
          </div>
        )
      })}
      <span role="gridcell" className="sticky right-0 z-[1] h-full bg-muted shadow-[-1px_0_0_var(--border)]" />
      <span />
    </div>
  )
}

const isChanged = (row: InfoRow | undefined, key: string) => !!row?.after && row.after[key] !== row.values[key]
const afterOf = (row: InfoRow | undefined, key: string) => (row ? (row.after ? row.after[key] : row.values[key]) : null)
const fieldPath = (c: InfoColumn | undefined) =>
  c ? (c.key.startsWith("name.") ? `name ${c.field}` : `${c.key.startsWith("os2.") ? "OS/2" : c.key.startsWith("cff.") ? "CFF" : c.key.split(".")[0]}.${c.field}`) : ""

/** The "+" at the end of the header: the fields, by topic, checked when they are columns. */
function FieldsMenu(props: {
  /** The fields of the fonts by topic, added as columns: in the Base view. */
  fields: boolean
  /** The columns the table shows, whether the view has them or they were added. */
  shown: string[]
  labelOf: (k: string) => string
  pathOf: (k: string) => string
  has: (k: string) => boolean
  onToggle: (k: string) => void
  /** The columns the view has of its own, shown or hidden. */
  own: { id: string; label: string; on: boolean }[]
  onOwn: (id: string) => void
  /** How many of them are hidden: said on the button. */
  hidden: number
}) {
  const ownItems = props.own.map((c) => (
    <DropdownMenuChoice key={c.id} multiple checked={c.on} onSelect={() => props.onOwn(c.id)}>
      <span className="truncate">{c.label}</span>
    </DropdownMenuChoice>
  ))
  return (
    <div role="columnheader" className="sticky right-0 z-[2] h-full">
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className={cn(
            "grid h-full w-full place-items-center border-r bg-muted text-muted-foreground shadow-[-1px_0_0_var(--border)] outline-none hover:bg-button-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring",
            props.hidden > 0 && "text-primary",
          )}
          title={props.hidden ? `${plural(props.hidden, "column")} hidden: show or hide columns` : props.fields ? "Add or remove columns" : "Show or hide columns"}
          aria-label="Columns"
        >
          {props.fields ? <PlusIcon /> : <EyeIcon />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[70vh] w-72 overflow-y-auto">
        {props.fields ? (
          <>
            <DropdownMenuLabel>Columns</DropdownMenuLabel>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                Base
                <Counter className="ml-auto">{props.own.filter((c) => c.on).length}</Counter>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-56">{ownItems}</DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Fields shown as columns</DropdownMenuLabel>
            {VIEW_TOPICS.map((t) => (
              <DropdownMenuSub key={t.id}>
                <DropdownMenuSubTrigger>
                  {t.title}
                  {t.fields.some((f) => props.shown.includes(f.key)) && <Counter className="ml-auto">{t.fields.filter((f) => props.shown.includes(f.key)).length}</Counter>}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-80">
                  {t.fields
                    .filter((f) => props.has(f.key))
                    .map((f) => (
                      <DropdownMenuChoice key={f.key} multiple checked={props.shown.includes(f.key)} onSelect={() => props.onToggle(f.key)}>
                        <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
                          <span className="truncate">{props.labelOf(f.key)}</span>
                          <span className="shrink-0 font-mono text-xs text-muted-foreground">{props.pathOf(f.key)}</span>
                        </span>
                      </DropdownMenuChoice>
                    ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ))}
          </>
        ) : (
          <>
            <DropdownMenuLabel>Columns of this view</DropdownMenuLabel>
            {ownItems}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    </div>
  )
}

/**
 * The menu of a column, as in GitHub Projects' table view: sort, move, width, hide. Its button
 * lies over the end of the title and shows with the pointer on the title or with the keyboard;
 * a right click on the title opens the same menu.
 */
function ColumnMenu(props: {
  name: string
  /** Where the button lies: on the left under a title on the right (the numbers). */
  side: "left" | "right"
  open: boolean
  onOpenChange: (open: boolean) => void
  sorted: "asc" | "desc" | false
  onSort: (desc: boolean) => void
  /** Null for a column that stays where it is. */
  move: { left: boolean; right: boolean; by: (n: -1 | 1) => void } | null
  /** Null for a column that can't be hidden. */
  onHide: (() => void) | null
  onResetWidth: () => void
}) {
  return (
    <DropdownMenu open={props.open} onOpenChange={props.onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          className={cn(
            "absolute top-1/2 z-[1] grid size-6 -translate-y-1/2 place-items-center rounded-md bg-muted text-muted-foreground opacity-0 outline-none hover:bg-button-hover hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring group-hover/th:opacity-100 data-[state=open]:opacity-100",
            props.side === "left" ? "left-1" : "right-1.5",
          )}
          title="Column options"
          aria-label={`Options of the column ${props.name}`}
        >
          <TriangleDownIcon />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={props.side === "left" ? "start" : "end"} className="w-56">
        <DropdownMenuLabel>{props.name}</DropdownMenuLabel>
        <DropdownMenuChoice checked={props.sorted === "asc"} onSelect={() => props.onSort(false)}>
          <ArrowUpIcon />
          Sort ascending
        </DropdownMenuChoice>
        <DropdownMenuChoice checked={props.sorted === "desc"} onSelect={() => props.onSort(true)}>
          <ArrowDownIcon />
          Sort descending
        </DropdownMenuChoice>
        {props.move && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={!props.move.left} onSelect={() => props.move?.by(-1)}>
              <ArrowLeftIcon />
              Move left
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!props.move.right} onSelect={() => props.move?.by(1)}>
              <ArrowRightIcon />
              Move right
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={props.onResetWidth}>
          <ArrowBothIcon />
          Default width
        </DropdownMenuItem>
        {props.onHide && (
          <DropdownMenuItem onSelect={props.onHide}>
            <EyeClosedIcon />
            Hide column
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The panel of the focused font: every value, by topic, editable. */
function FontPanel(props: {
  width: number
  onResize: (width: number) => void
  font: Folder["fonts"][number]
  fileOf: (id: number) => string
  data: Merged
  names: InfoState | null
  targets: number[]
  labelOf: (k: string) => string
  /** The columns the table shows now, and the command that makes a value one of them. */
  columns: string[]
  onColumn: (key: string) => void
  /** The columns added to the view by hand: the only ones whose button is always in sight. */
  added: string[]
  /** The view of the table: opening the one of a topic brings its section in sight. */
  view: string
  /** Nothing edited yet: say how. */
  problems: Map<number, InfoProblem[]>
  onFix: (ids: number[], fix: InfoProblem["fixes"][number]) => void
  onEdit: (ids: number[], key: string, value: InfoValue, typed?: boolean) => Promise<string | null>
  onResetValue: (ids: number[], key: string) => void
  onRecalc: (op: InfoOp, ids: number[]) => void
  onName: (record: NameRecord, value: string, typed: boolean) => Promise<string | null>
  /** Set one record of the font, typed in All names. */
  onRecord: (record: NameRecord, value: string) => Promise<string | null>
  onDeleteName: (record: NameRecord) => void
  onClose: () => void
  onOnlyThis: () => void
}) {
  const { font, data, targets, fileOf } = props
  const row = data.rows.get(font.id)
  // What the edits of the font say when ftcli tries them: an error, or a command that finds nothing to do.
  const nameRow = props.names?.rows.find((r) => r.id === font.id)
  // No more than half of the window, whatever the width asked for.
  const frame = { className: "relative flex max-w-[50%] shrink-0 flex-col border-l", style: { width: props.width } }
  const notes = [...new Set([row?.error, ...(row?.messages ?? []), nameRow?.error, ...(nameRow?.messages ?? [])].filter((n): n is string => !!n))]
  // The sections open, remembered: the panel stays as it is from a font to the next.
  const [open, setOpen] = useState<Set<string>>(() => new Set(stored("panel-open")?.split(",") ?? ["names", ...TOPICS.filter((t) => t.open).map((t) => t.id)]))
  useEffect(() => {
    store("panel-open", [...open].join(","))
  }, [open])
  // The view of a topic opens its section here, at the top; the panel stays as it was when it opens.
  const sections = useRef<HTMLDivElement>(null)
  const shownView = useRef(props.view)
  useEffect(() => {
    if (shownView.current === props.view) return
    shownView.current = props.view
    if (!VIEW_TOPICS.some((t) => t.id === props.view)) return
    setOpen((o) => new Set(o).add(props.view))
    requestAnimationFrame(() => {
      const list = sections.current
      const el = list?.querySelector<HTMLElement>(`[data-section="${props.view}"]`)
      if (list && el) list.scrollTop += el.getBoundingClientRect().top - list.getBoundingClientRect().top
    })
  }, [props.view])
  // The values whose words of the trade are explained now: a click on the "i" of the label.
  const [about, setAbout] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<string | null>(null)
  const [bits, setBits] = useState<BitsTopic | null>(null)
  const [allNames, setAllNames] = useState(false)
  // The sections that show the values seldom needed too.
  const [moreOf, setMoreOf] = useState<Set<string>>(new Set())
  // The words typed in the field of the panel: only the values whose name or field has them all are shown.
  const [query, setQuery] = useState("")
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const hit = (...texts: (string | undefined)[]) => words.every((w) => texts.some((t) => t?.toLowerCase().includes(w)))
  useEffect(() => {
    setEditing(null)
    setBits(null)
  }, [font.id])
  // The names of the font are read after the rest: until then the ones shown before, dimmed, so
  // that the sections under them don't jump.
  const lastNames = useRef(props.names)
  if (props.names) lastNames.current = props.names
  const namesState = props.names ?? lastNames.current
  // The file, its tables and features, and the axes of a variable font: read from the file.
  const [details, setDetails] = useState<Details | null>(null)
  useEffect(() => {
    let current = true
    api
      .details(font.id)
      .then((d) => current && setDetails(d))
      .catch((e) => current && setDetails({ file: font.file, error: message(e) }))
    return () => {
      current = false
    }
  }, [font.id, font.file, props.data])
  if (!row) return null
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const mixed = (key: string) => targets.length > 1 && new Set(targets.map((id) => JSON.stringify(afterOf(data.rows.get(id), key)))).size > 1
  const others = targets.filter((id) => id !== font.id).length
  /** The values of the selected fonts, sorted, each once. */
  const spread = (key: string) => {
    const c = data.columns.get(key)!
    const vals = [...new Set(targets.map((id) => afterOf(data.rows.get(id), key)))].filter((v) => v !== null && v !== undefined)
    vals.sort((a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b))))
    return vals.map((v) => show(c, v as InfoValue))
  }
  /** Numbers: lowest to highest; text: the first value and how many more. */
  const range = (key: string) => {
    const c = data.columns.get(key)!
    const v = spread(key)
    if (!v.length) return "Mixed"
    return c.kind === "int" || c.kind === "float" ? `${v[0]} – ${v[v.length - 1]}` : `${v[0]} + ${v.length - 1} more`
  }

  if (bits)
    return (
      <div {...frame}>
        <PanelResizer width={props.width} onResize={props.onResize} />
        <button className="flex h-10 shrink-0 items-center gap-2 border-b px-4 text-left text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => setBits(null)}>
          <ArrowLeftIcon /> Back to {font.file}
        </button>
        <BitsPanel
          topic={bits}
          row={row}
          targets={targets.map((id) => data.rows.get(id)!).filter(Boolean)}
          columns={[...data.columns.values()]}
          disabled={false}
          onSet={(_r, c, v) => props.onEdit(targets, c.key, v)}
          onClose={() => setBits(null)}
        />
      </div>
    )

  const section = (id: string, title: string, count: number | null, body: React.ReactNode, action?: React.ReactNode) => (
    <section className="border-b" data-section={id}>
      <div className="flex h-10 items-center gap-1 pr-2 pl-2">
        <button
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left font-semibold hover:bg-accent disabled:hover:bg-transparent"
          onClick={() => toggle(id)}
          aria-expanded={open.has(id) || words.length > 0}
          // What is found is shown: nothing to open or close.
          disabled={words.length > 0}
        >
          {open.has(id) || words.length > 0 ? <ChevronDownIcon className="text-muted-foreground" /> : <ChevronRightIcon className="text-muted-foreground" />}
          {title}
          {count !== null && count > 0 && <Counter className="ml-1">{count}</Counter>}
        </button>
        {action}
      </div>
      {(open.has(id) || words.length > 0) && <div className="pb-2">{body}</div>}
    </section>
  )
  /** The selected fonts whose value of the field the edits change. */
  const changedFonts = (key: string) => targets.filter((id) => isChanged(data.rows.get(id), key))
  const changedIn = (t: Topic) => t.fields.filter((f) => changedFonts(f.key).length > 0).length
  /** What the edits do to a field, font by font: for the tooltip. */
  const changesTitle = (key: string) => {
    const c = data.columns.get(key)!
    const ids = changedFonts(key)
    const lines = ids.map((id) => {
      const r = data.rows.get(id)!
      return `${fileOf(id)}: ${show(c, r.values[key] ?? null)} → ${show(c, afterOf(r, key) as InfoValue)}`
    })
    // With several fonts, how many of them the edits change.
    return (ids.length && targets.length > 1 ? [`Changed in ${ids.length} of ${targets.length} fonts:`, ...lines] : lines).join("\n")
  }

  // What looks wrong in the font, or in the selected fonts: each problem once, with the fonts that have it.
  const found: { problem: InfoProblem; ids: number[] }[] = []
  for (const id of targets)
    for (const problem of props.problems.get(id) ?? []) {
      const same = found.find((x) => x.problem.id === problem.id)
      if (same) same.ids.push(id)
      else found.push({ problem, ids: [id] })
    }
  /** The mark next to a value that a problem is about, with what is wrong. */
  const problemMark = (key: string) => {
    const about = found.filter((x) => x.problem.keys.some((k) => k === key || (key === RIBBI && (k === "name.2" || RIBBI_FLAGS.includes(k) || k === "head.bold" || k === "head.italic"))))
    if (!about.length) return null
    const text = about.map((x) => (targets.length > 1 ? `${x.problem.title} (${plural(x.ids.length, "font")})` : x.problem.text)).join("\n")
    return (
      <span className="shrink-0 text-attention" title={text} role="img" aria-label={text}>
        <AlertIcon size={12} />
      </span>
    )
  }

  const records = namesState?.records ?? []
  // The record a name is read from, as in the table: the Windows English one, else a Windows one, else the first.
  const recordOf = (id: number) => records.find((r) => r.key === `3/1/1033/${id}`) ?? records.find((r) => r.name_id === id && r.platform.startsWith("Windows")) ?? records.find((r) => r.name_id === id)
  const main = MAIN_NAMES.map(recordOf).filter((r): r is NameRecord => !!r)
  // The record of the style name: in All names too it is chosen from the menu.
  const style = recordOf(2)
  // What the search finds: the main names, the records of All names, the values of each topic, the lines read from the file.
  const mainFound = main.filter((r) => hit(NAME_LABEL[r.name_id], `name ID ${r.name_id}`, `nameID ${r.name_id}`, "Names"))
  const recordsFound = words.length ? records.filter((r) => hit(r.name, `name ID ${r.name_id}`, `nameID ${r.name_id}`)) : records
  const topics = TOPICS.map((t) => ({
    topic: t,
    fields:
      t.id === "cff" && t.fields.every((f) => row.values[f.key] === null)
        ? []
        : t.fields.filter((f) => data.columns.has(f.key) && (row.values[f.key] !== null || data.columns.get(f.key)!.kind === "string") && hit(props.labelOf(f.key), fieldPath(data.columns.get(f.key)), t.title, ABOUT[f.key])),
  })).filter((x) => x.fields.length > 0)
  const fileLines = details?.file === font.file ? (details.sections?.find((x) => x.title === "File")?.lines ?? []).filter(([label]) => hit(label, "File")) : []
  const fileExtra = { tables: !!details?.tables && hit("Tables", "File"), features: !!details?.features && hit("Features", "File") }
  const fileShown = details?.file === font.file && (!words.length || fileLines.length > 0 || fileExtra.tables || fileExtra.features)
  const otherSections = details?.file === font.file ? (details.sections ?? []).filter((x) => x.title.startsWith("Axes") || x.title === "Named instances").map((x) => ({ title: x.title, lines: x.lines.filter(([label]) => hit(label, x.title)) })).filter((x) => x.lines.length > 0) : []
  const nothing = words.length > 0 && !mainFound.length && !recordsFound.length && !topics.length && !fileShown && !otherSections.length
  /**
   * The button that shows a value as a column of the table, and hides it again: at the end of the
   * label, under the pointer; pressed while the value is a column, and always in sight when it is
   * one added by hand (in the view of a topic every value is a column already).
   */
  const asColumn = (key: string) => (
    <button
      className={cn(
        "absolute top-1/2 right-0 grid size-6 -translate-y-1/2 place-items-center rounded-md bg-background opacity-0 outline-none group-hover/value:opacity-100 hover:bg-button-hover hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring",
        props.columns.includes(key) && "bg-pressed text-foreground hover:bg-pressed",
        props.added.includes(key) && "opacity-100",
      )}
      title={props.columns.includes(key) ? "Hide column" : "Show as column"}
      aria-pressed={props.columns.includes(key)}
      data-pinned={props.added.includes(key) || undefined}
      aria-label={`Show ${props.labelOf(key)} as column`}
      onClick={() => props.onColumn(key)}
    >
      <TableIcon size={14} />
    </button>
  )

  /** The "i" after a label that needs a word more: it shows it, and hides it again. */
  const aboutMark = (key: string) =>
    ABOUT[key] && (
      <button
        className={cn("relative grid size-6 shrink-0 place-items-center rounded-md outline-none hover:bg-button-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", about.has(key) && "bg-pressed text-foreground")}
        aria-expanded={about.has(key)}
        aria-label={`What ${props.labelOf(key)} is`}
        title={about.has(key) ? "Hide the explanation" : "What it is"}
        onClick={() =>
          setAbout((s) => {
            const n = new Set(s)
            if (!n.delete(key)) n.add(key)
            return n
          })
        }
      >
        <InfoIcon size={14} />
      </button>
    )
  const aboutText = (key: string) => about.has(key) && <p className="px-4 pb-1.5 text-xs text-muted-foreground">{ABOUT[key]}</p>
  /** The button that takes back the edits a value has of its own. */
  const takeBack = (key: string) => {
    const own = targets.filter((id) => data.rows.get(id)?.own?.includes(key))
    if (!own.length) return null
    return (
      <button
        className="-mr-2 -ml-2 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        title={others > 0 ? `Take this change back in ${own.length === targets.length ? `the ${targets.length} fonts` : plural(own.length, "font")}` : `Back to ${show(data.columns.get(key)!, row.values[key] ?? null)}`}
        aria-label={`Take back the change of ${props.labelOf(key)}`}
        onClick={() => props.onResetValue(own, key)}
      >
        <UndoIcon size={14} />
      </button>
    )
  }
  /** The check box of a flag. */
  const flag = (c: InfoColumn) => (
    <label
      className={cn("flex h-8 min-w-0 items-center gap-2 px-2", c.editable ? "cursor-pointer" : "cursor-default")}
      title={changesTitle(c.key) || (c.set_only && afterOf(row, c.key) ? "Set Italic or Bold to clear it" : !c.editable ? "Only shown: ftcli doesn't set it" : undefined)}
    >
      <Checkbox
        checked={mixed(c.key) ? "indeterminate" : !!afterOf(row, c.key)}
        disabled={!c.editable || (c.set_only && !!afterOf(row, c.key))}
        onCheckedChange={(v) => props.onEdit(targets, c.key, v === true)}
      />
    </label>
  )
  const ids = ["names", ...topics.map((x) => x.topic.id), "file", ...otherSections.map((x) => x.title)]
  const anyOpen = ids.some((id) => open.has(id))

  return (
    <aside {...frame} aria-label="Font details">
      <PanelResizer width={props.width} onResize={props.onResize} />
      <div className="flex shrink-0 items-start gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          {others > 0 ? (
            <>
              <h2 className="truncate font-semibold">{targets.length} selected fonts</h2>
              <p className="text-xs text-muted-foreground">
                Values that differ show their range; an edit goes to all {targets.length}.{" "}
                <button className="text-accent-text hover:underline" onClick={props.onOnlyThis}>
                  Show only {font.file}
                </button>
              </p>
            </>
          ) : (
            <>
              <h2 className="truncate font-semibold" title={font.file}>
                {font.file}
              </h2>
              <p className="text-xs text-muted-foreground">
                {font.family} {font.style} · {font.format}
              </p>
            </>
          )}
        </div>
        <button className="-mr-1 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" onClick={props.onClose} aria-label="Close">
          <XIcon />
        </button>
      </div>
      <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2">
      <div className="relative min-w-0 flex-1">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.stopPropagation()
              setQuery("")
            }
          }}
          placeholder="Find a value by name or field"
          aria-label="Find a value by name or field"
          className="px-8"
        />
        {query && (
          <button className="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => setQuery("")} aria-label="Clear" title="Clear">
            <XIcon />
          </button>
        )}
      </div>
        <Button
          variant="invisible"
          className="-mr-1 size-8 shrink-0 px-0 text-muted-foreground"
          disabled={words.length > 0}
          title={anyOpen ? "Close all the sections" : "Open all the sections"}
          aria-label={anyOpen ? "Close all the sections" : "Open all the sections"}
          onClick={() => setOpen(new Set(anyOpen ? [] : ids))}
        >
          {anyOpen ? <FoldIcon /> : <UnfoldIcon />}
        </Button>
      </div>
      {notes.length > 0 && (
        <div className={cn("mx-4 mt-3 rounded-md border px-3 py-2 text-xs", nameRow?.error || row?.error ? "border-danger-border bg-danger-muted" : "border-attention-border bg-attention-muted")}>
          {notes.map((n) => (
            <p key={n} className="select-text break-words">
              {n}
            </p>
          ))}
        </div>
      )}
      {found.length > 0 && (
        <div className="mx-4 mt-3 shrink-0 rounded-md border border-attention-border bg-attention-muted px-3 py-1 text-xs" role="group" aria-label="Problems">
          {found.map(({ problem, ids }) => (
            <div key={problem.id} className="flex items-start gap-2 py-1">
              <AlertIcon className="mt-px shrink-0 text-attention" />
              <div className="min-w-0 flex-1">
                <p className="break-words select-text" title={targets.length > 1 ? ids.map((id) => fileOf(id)).join("\n") : undefined}>
                  {targets.length > 1 ? `${ids.length} of ${targets.length} fonts: ${problem.title}` : problem.text}
                </p>
                {problem.fixes.length > 0 && (
                  <div className="mt-1.5 mb-1 flex flex-wrap gap-2">
                    {problem.fixes.map((f) => (
                      <Button key={f.id} size="sm" onClick={() => props.onFix(ids, f)}>
                        {f.label}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <div ref={sections} className="min-h-0 flex-1 overflow-y-auto">
        {nothing && (
          <p className="px-4 py-6 text-center text-muted-foreground">
            No value has "{query.trim()}" in its name or field.{" "}
            <button className="text-accent-text hover:underline" onClick={() => setQuery("")}>
              Show all
            </button>
          </p>
        )}
        {(mainFound.length > 0 || recordsFound.length > 0) && section(
          "names",
          "Names",
          records.filter((r) => r.status && r.name_id !== 2).length, // the style name counts in Style
          <div className={cn(!props.names && "pointer-events-none opacity-50")}>
            {others > 0 && (
              <p className="px-4 pb-1 text-xs text-muted-foreground">
                The names of {font.file}. A family name typed here goes to all {targets.length} fonts; the other names differ from font to font: change them with the Names menu.
              </p>
            )}
            {mainFound.map((r) => (
              <NameLine
                key={`${font.id}:${r.key}`}
                label={NAME_LABEL[r.name_id]}
                record={r}
                // One string for all the fonts is right for the family names only.
                locked={others > 0 && !SHARED_NAMES.includes(r.name_id) ? `With ${targets.length} fonts selected, only the family names are typed here: this one differs from font to font. Use the Names menu (Find and replace, Build)` : undefined}
                mark={
                  <>
                    {problemMark(nameKey(r.name_id))}
                    {aboutMark(nameKey(r.name_id))}
                  </>
                }
                about={aboutText(nameKey(r.name_id))}
                column={asColumn(nameKey(r.name_id))}
                onSet={(v, typed) => props.onName(r, v, typed)}
              />
            ))}
            <button className="mx-4 mt-1 flex items-center gap-1 text-accent-text hover:underline" onClick={() => setAllNames(!allNames)}>
              {allNames ? <ChevronDownIcon /> : <ChevronRightIcon />} All names <Counter>{recordsFound.length}</Counter>
            </button>
            {allNames && recordsFound.length > 0 && (
              <div className="mx-4 mt-2 overflow-hidden rounded-md border">
                {recordsFound.map((r) => {
                  // One font, a record ftcli can set, not one that the edits delete: a click on the text changes it.
                  const can = others === 0 && r.set !== null && r.status !== "deleted"
                  const text = r.after ?? r.string ?? ""
                  const look = cn("break-words", r.status === "deleted" && "text-muted-foreground line-through", (r.status === "changed" || r.status === "added") && "font-semibold text-accent-text")
                  const press = "-mx-1 flex w-[calc(100%+0.5rem)] items-start gap-2 rounded-sm px-1 text-left outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring"
                  const title = r.status === "changed" ? `${r.string} → ${r.after}` : undefined
                  return (
                    <div key={r.key} className="group flex items-start gap-2 border-b px-2 py-1.5 last:border-b-0">
                      <span className="w-7 shrink-0 text-right font-mono text-xs leading-5 text-muted-foreground">{r.name_id}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-muted-foreground">
                          {r.name} · {r.platform} · {r.language}
                        </div>
                        {editing === `record:${r.key}` ? (
                          <EditBox
                            column={{ ...NAME_COLUMNS[0], key: `record:${r.key}` }}
                            value={text}
                            className="-mx-2 py-0.5"
                            lines
                            check={(t) => nameProblem(r.name_id, t)}
                            hint={hintOf(nameKey(r.name_id))}
                            onCancel={() => setEditing(null)}
                            onSet={(v) => props.onRecord(r, String(v ?? ""))}
                          />
                        ) : can && r.key === style?.key ? (
                          // The style of the main names: the same record, so the same menu, and the flags follow it.
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button className={cn(look, press)} title={title}>
                                <span className="min-w-0 flex-1 whitespace-pre-line">{text}</span>
                                <EditMark choice />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                              {LINKED_STYLES.map((c) => (
                                <DropdownMenuChoice key={c} checked={c === text} onSelect={() => c !== text && void props.onName(r, c, false)}>
                                  {c}
                                  {r.string !== text && c === r.string && <span className="ml-auto text-xs text-muted-foreground">now</span>}
                                </DropdownMenuChoice>
                              ))}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : can ? (
                          <button className={cn(look, press)} title={title} onClick={() => setEditing(`record:${r.key}`)}>
                            <span className="min-w-0 flex-1 whitespace-pre-line">{text || "—"}</span>
                            <EditMark />
                          </button>
                        ) : (
                          <div
                            className={cn(look, "whitespace-pre-line", others === 0 && r.set === null && "text-muted-foreground")}
                            title={others === 0 && r.set === null ? "Only shown: ftcli doesn't set a name of this platform or language" : title}
                          >
                            {text}
                          </div>
                        )}
                      </div>
                      {others === 0 && r.remove && r.status !== "deleted" && (
                        <button className="rounded-sm p-1 text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-accent hover:text-foreground" onClick={() => props.onDeleteName(r)} title="Delete this name">
                          <TrashIcon size={14} />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>,
        )}
        {topics.map(({ topic: t, fields: all }) => {
          // Behind "more values": the seldom needed ones that say nothing now. One that is on, changed or has a problem is in sight.
          const quiet = all.filter((f) => f.more && !words.length && !changedFonts(f.key).length && !problemMark(f.key) && !props.added.includes(f.key) && (f.usual || !targets.some((id) => afterOf(data.rows.get(id), f.key) === true)))
          const showMore = moreOf.has(t.id)
          const fields = showMore ? all : all.filter((f) => !quiet.includes(f))
          return (
            <Fragment key={t.id}>
              {section(
                t.id,
                t.title,
                changedIn(t),
                <>
                {fields.map((f) => {
                  const c = data.columns.get(f.key)!
                  // Of one font: with several it is only shown.
                  const locked = others > 0 && single(f.key)
                  return (
                    <Fragment key={`${font.id}:${f.key}`}>
                    <div className="group/value flex min-h-8 items-center gap-3 px-4">
                      <span className="relative flex w-[46%] shrink-0 items-center gap-1.5 text-muted-foreground has-[[data-pinned]]:pr-7">
                        <span className="truncate" title={fieldPath(c)}>
                          {props.labelOf(f.key)}
                        </span>
                        {problemMark(f.key)}
                        {aboutMark(f.key)}
                        {asColumn(f.key)}
                      </span>
                      <div className="flex h-8 min-w-0 flex-1 items-center" title={locked ? "The RIBBI style is of one font: select only one to change it" : undefined}>
                        {c.kind === "flag" ? (
                          flag(c)
                        ) : others > 0 && (mixed(f.key) || changedFonts(f.key).length > 0) ? (
                          editing === f.key ? (
                            <EditBox
                              column={c}
                              value={null}
                              className="flex h-8 w-full min-w-0 items-center"
                              check={checkOf(f.key)}
                              hint={hintOf(f.key)}
                              onCancel={() => setEditing(null)}
                              onSet={(v) => props.onEdit(targets, f.key, v, true)}
                            />
                          ) : (
                            // A choice (the embedding) opens its menu: what is chosen goes to all the fonts.
                            <SpreadValue choices={c.editable && !locked && c.kind === "choice" ? c.choices : null} value={mixed(f.key) ? undefined : (afterOf(row, f.key) as InfoValue)} onChoose={(v) => props.onEdit(targets, f.key, v)}>
                              <button
                                className={cn("group flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", c.editable && !locked && "hover:bg-button-hover")}
                                disabled={!c.editable || locked}
                                title={changesTitle(f.key) || spread(f.key).join(", ")}
                                onClick={c.kind === "choice" ? undefined : () => setEditing(f.key)}
                              >
                                <span className={cn("truncate", changedFonts(f.key).length ? "font-semibold text-accent-text" : "text-muted-foreground italic", numeric(c) && "font-mono text-xs")}>
                                  {mixed(f.key) ? range(f.key) : show(c, afterOf(row, f.key) as InfoValue)}
                                </span>
                                {c.editable && !locked && <EditMark choice={c.kind === "choice"} />}
                              </button>
                            </SpreadValue>
                          )
                        ) : (
                          <Cell
                            column={c}
                            row={row}
                            className="flex h-8 w-full min-w-0 items-center justify-start gap-2 rounded-md px-2"
                            panel
                            disabled={locked}
                            editing={editing === f.key}
                            onStartEdit={() => setEditing(f.key)}
                            check={checkOf(f.key)}
                            hint={hintOf(f.key)}
                            onCancel={() => setEditing(null)}
                            onSet={(v) => props.onEdit(targets, f.key, v, typedKind(c))}
                          />
                        )}
                      </div>
                      {takeBack(f.key)}
                    </div>
                    {aboutText(f.key)}
                    </Fragment>
                  )
                })}
                {quiet.length > 0 && (
                  <button
                    className="mx-4 mt-1 flex items-center gap-1 text-accent-text hover:underline"
                    aria-expanded={showMore}
                    title={quiet.map((f) => props.labelOf(f.key)).join(", ")}
                    onClick={() =>
                      setMoreOf((s) => {
                        const n = new Set(s)
                        if (!n.delete(t.id)) n.add(t.id)
                        return n
                      })
                    }
                  >
                    {showMore ? <ChevronDownIcon /> : <ChevronRightIcon />} {showMore ? "Fewer values" : "More values"} <Counter>{quiet.length}</Counter>
                  </button>
                )}
                </>,
                <>
                  {/* One recalculation is the button itself; a menu only to choose among several. */}
                  {recalcsOf(data, t).length === 1 &&
                    recalcsOf(data, t).map((r) => (
                      <Button key={r.id} size="sm" variant="invisible" title={`${commandTitle(r, tabOf(r.id), true)} of ${others > 0 ? `the ${targets.length} fonts` : "the font"}`} onClick={() => props.onRecalc(r, targets)}>
                        Recalculate{r.params.length > 0 && "…"}
                      </Button>
                    ))}
                  {recalcsOf(data, t).length > 1 && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="sm" variant="invisible" title={`Recalculate the values of ${t.title} from the glyphs and the other values of ${others > 0 ? `the ${targets.length} fonts` : "the font"}`}>
                          Recalculate <TriangleDownIcon className="text-muted-foreground" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {recalcsOf(data, t).map((r) => (
                          <DropdownMenuItem key={r.id} title={fieldOf(r.title)} onSelect={() => props.onRecalc(r, targets)}>
                            {recalcLabel(r)}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                  {t.bits && (
                    <Button size="sm" variant="invisible" onClick={() => setBits(t.bits!)} title={BITS[t.bits]}>
                      Bits
                    </Button>
                  )}
                </>,
              )}
            </Fragment>
          )
        })}
        {details?.file === font.file && (
          <>
            {fileShown && section(
              "file",
              others > 0 ? `File of ${font.file}` : "File",
              null,
              <>
                {details.error && <p className="px-4 text-destructive select-text">{details.error}</p>}
                {fileLines.map(([label, value]) => (
                  <DetailLine key={label} label={label} value={value} />
                ))}
                {details.tables && fileExtra.tables && <DetailLine label="Tables" value={details.tables.join(" ")} mono />}
                {details.features && fileExtra.features && <DetailLine label="Features" value={details.features.length ? details.features.join(" ") : "none"} mono />}
              </>,
            )}
            {otherSections.map((x) => (
                <Fragment key={x.title}>
                  {section(
                    x.title,
                    x.title,
                    null,
                    x.lines.map(([label, value]) => <DetailLine key={label} label={label} value={value} />),
                  )}
                </Fragment>
              ))}
          </>
        )}
      </div>
    </aside>
  )
}

/** A value before and after its edit, as in the cells. */
function BeforeAfter(props: { column: InfoColumn; row: InfoRow }) {
  const { column, row } = props
  const mono = (column.kind === "text" || numeric(column)) && "font-mono text-xs"
  return (
    <span className="flex min-w-0 items-center gap-1" title={`${show(column, row.values[column.key] ?? null)} → ${show(column, afterOf(row, column.key) as InfoValue)}`}>
      <span className={cn("truncate text-muted-foreground", mono)}>{show(column, row.values[column.key] ?? null)}</span>
      <span className="text-muted-foreground">→</span>
      <span className={cn("truncate font-semibold text-primary", mono)}>{show(column, afterOf(row, column.key) as InfoValue)}</span>
    </span>
  )
}

/** The last write in a few words, for the footer. */
function lastWriteText(w: InfoLastWrite): string {
  const parts = [`${w.saved} saved`, w.failed ? `${w.failed} failed` : "", w.cancelled ? "stopped" : ""].filter(Boolean)
  const at = new Date(w.at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  // The time first: in a narrow window the end is cut.
  return `Last write ${at}: ${parts.join(", ")}`
}
const lastWriteTitle = (w: InfoLastWrite) => `${w.saved} saved, ${w.unchanged} unchanged, ${w.failed} failed${w.cancelled ? ", stopped" : ""}${w.copies ? `\nCopies in ${w.copies}` : ""}`

/**
 * What Write changes, font by font, in its dialog: the values before and after, and the commands
 * that wait. Only to read: an edit is taken back in Changes.
 */
function WriteReview(props: { fonts: Folder["fonts"]; data: Merged; changes: InfoChange[] | null; labelOf: (k: string) => string }) {
  const { data } = props
  const fonts = [...props.fonts].sort((a, b) => a.file.localeCompare(b.file))
  // A few fonts are shown open; more, closed with what changes in a line.
  const [open, setOpen] = useState<Set<number>>(() => new Set(fonts.length <= 3 ? fonts.map((f) => f.id) : []))
  const toggle = (id: number) =>
    setOpen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const valueColumns = ownValues(data)
  const all = fonts.length > 0 && fonts.every((f) => open.has(f.id))
  return (
    <div className="grid gap-2 border-b pb-4">
      <div className="flex items-center">
        <h3 className="flex-1 text-xs font-semibold">What changes</h3>
        {fonts.length > 1 && (
          <button className="rounded-sm text-xs text-muted-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setOpen(new Set(all ? [] : fonts.map((f) => f.id)))}>
            {all ? "Close all" : "Open all"}
          </button>
        )}
      </div>
      <div className="max-h-64 overflow-y-auto rounded-md border">
        {fonts.map((f) => {
          const row = data.rows.get(f.id)
          const values = valueColumns.filter((c) => isChanged(row, c.key))
          // A command that sets a name is said by the name it changes.
          const commands = (props.changes ?? []).filter((c) => c.kind === "command" && c.fonts.includes(f.id) && !(c.keys?.length && c.keys.every((k) => values.some((col) => col.key === k))))
          const isOpen = open.has(f.id)
          return (
            <div key={f.id} className="border-b last:border-b-0">
              <button className="flex min-h-10 w-full items-center gap-1.5 px-2 py-1 text-left outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid" aria-expanded={isOpen} onClick={() => toggle(f.id)}>
                {isOpen ? <ChevronDownIcon className="shrink-0 text-muted-foreground" /> : <ChevronRightIcon className="shrink-0 text-muted-foreground" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{f.file}</span>
                  {!isOpen && <span className="block truncate text-xs text-muted-foreground">{[...values.map((c) => props.labelOf(c.key)), ...commands.map((c) => c.title)].join(", ")}</span>}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{plural(values.length + commands.length, "change")}</span>
              </button>
              {isOpen && (
                <div className="pb-2">
                  {row &&
                    values.map((c) => (
                      <div key={c.key} className="flex min-h-7 items-center gap-3 pr-3 pl-8">
                        <span className="w-[42%] shrink-0 truncate text-muted-foreground" title={fieldPath(c)}>
                          {props.labelOf(c.key)}
                        </span>
                        <BeforeAfter column={c} row={row} />
                      </div>
                    ))}
                  {commands.map((c) => (
                    <div key={c.id} className="flex min-h-7 items-center gap-3 pr-3 pl-8">
                      <span className="w-[42%] shrink-0 truncate text-muted-foreground">Command</span>
                      <span className="min-w-0 truncate font-semibold text-primary" title={c.title}>
                        {c.title}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** The button that takes an edit back. */
function TakeBack(props: { title: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      title={props.title}
      aria-label={props.title}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <UndoIcon size={14} />
    </button>
  )
}

/** A list in the place of Details (Changes, Problems): its title, a line that says what it lists, a row of controls. */
function SideList(props: { title: string; text: string; width: number; onResize: (width: number) => void; onClose: () => void; controls?: React.ReactNode; children: React.ReactNode }) {
  return (
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width: props.width }} aria-label={props.title}>
      <PanelResizer width={props.width} onResize={props.onResize} />
      <div className="flex shrink-0 items-start gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{props.title}</h2>
          <p className="text-xs text-muted-foreground">{props.text}</p>
        </div>
        <button className="-mr-1 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" onClick={props.onClose} aria-label="Close">
          <XIcon />
        </button>
      </div>
      {props.controls && <div className="flex shrink-0 items-center border-b px-4 py-2">{props.controls}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto">{props.children}</div>
    </aside>
  )
}

/** The file of a font in a side list: a click shows the font in the table. */
function FontLink(props: { file: string; current?: boolean; className?: string; onClick: () => void }) {
  return (
    <button
      className={cn("min-w-0 truncate rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", props.current && "font-semibold", props.className)}
      title={`Show ${props.file} in the table`}
      aria-current={props.current || undefined}
      onClick={props.onClick}
    >
      {props.file}
    </button>
  )
}

/** The fonts with each problem: the most common first. */
function byProblem(problems: Map<number, InfoProblem[]>): { problem: InfoProblem; fonts: { id: number; text: string; values: string }[] }[] {
  const found = new Map<string, { problem: InfoProblem; fonts: { id: number; text: string; values: string }[] }>()
  for (const [id, list] of problems)
    for (const problem of list) {
      const same = found.get(problem.id) ?? { problem, fonts: [] }
      same.fonts.push({ id, text: problem.text, values: problem.values })
      found.set(problem.id, same)
    }
  return [...found.values()].sort((a, b) => b.fonts.length - a.fonts.length || a.problem.title.localeCompare(b.problem.title))
}

/**
 * Problems: what the checks made on opening found, in the place of Details. Each problem is a line
 * with its fonts, fixed in all of them or in one; the fixes are edits that wait for Write.
 */
function ProblemsPanel(props: {
  width: number
  onResize: (width: number) => void
  problems: Map<number, InfoProblem[]>
  fonts: Folder["fonts"]
  /** The font the table shows. */
  shown: number | null
  only: boolean
  onOnly: (only: boolean) => void
  busy: boolean
  onFix: (ids: number[], fix: InfoProblem["fixes"][number]) => void
  onShow: (id: number) => void
  onDetails: (id: number) => void
  onClose: () => void
}) {
  const groups = byProblem(props.problems)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const fileOf = (id: number) => props.fonts.find((f) => f.id === id)?.file ?? String(id)
  return (
    <SideList
      title="Problems"
      text="Values that contradict each other, or that a font can't have. The fixes wait for Write."
      width={props.width}
      onResize={props.onResize}
      onClose={props.onClose}
      controls={
        (groups.length > 0 || props.only) && (
          <ToggleSwitch checked={props.only} onCheckedChange={props.onOnly}>
            Only fonts with problems
          </ToggleSwitch>
        )
      }
    >
      {groups.length === 0 && <p className="px-4 py-6 text-muted-foreground">No problems in the values of the fonts. The Fix tool checks the glyphs too.</p>}
      {groups.map(({ problem, fonts }) => (
        <div key={problem.id} className="border-b py-2">
          <div className="px-2">
            <button
              className="flex w-full min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              aria-expanded={open.has(problem.id)}
              onClick={() => toggle(problem.id)}
            >
              {open.has(problem.id) ? <ChevronDownIcon className="shrink-0 text-muted-foreground" /> : <ChevronRightIcon className="shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1">
                <span className="block break-words">{problem.title}</span>
                <span className="block text-xs text-muted-foreground">{fonts.length === 1 ? fileOf(fonts[0].id) : plural(fonts.length, "font")}</span>
              </span>
            </button>
          </div>
          {problem.fixes.length > 0 && (
            <div className="flex flex-wrap gap-2 py-1 pr-4 pl-10">
              {problem.fixes.map((f) => (
                <Button key={f.id} size="sm" disabled={props.busy} title={fonts.length > 1 ? `In the ${fonts.length} fonts with this problem` : undefined} onClick={() => props.onFix(fonts.map((x) => x.id), f)}>
                  {f.label}
                </Button>
              ))}
            </div>
          )}
          {open.has(problem.id) &&
            fonts.map(({ id, text, values }) => (
              <div key={id} className="flex min-h-10 items-center gap-3 py-1.5 pr-4 pl-10">
                <div className="min-w-0 flex-1">
                  <FontLink file={fileOf(id)} current={id === props.shown} className="block max-w-full" onClick={() => props.onShow(id)} />
                  {values && (
                    <p className="text-xs break-words text-muted-foreground select-text" title={text}>
                      {values}
                    </p>
                  )}
                </div>
                {problem.fixes.length === 0 ? (
                  // The right value can't be told: it is typed in Details.
                  <Button size="sm" title={`Open the details of ${fileOf(id)}, where the value can be changed`} onClick={() => props.onDetails(id)}>
                    Details
                  </Button>
                ) : fonts.length === 1 ? null : problem.fixes.length === 1 ? (
                  <Button size="sm" disabled={props.busy} title={`${problem.fixes[0].label} in ${fileOf(id)} only`} onClick={() => props.onFix([id], problem.fixes[0])}>
                    Fix
                  </Button>
                ) : (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" disabled={props.busy} title={`Fix ${fileOf(id)} only`}>
                        Fix <TriangleDownIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {problem.fixes.map((f) => (
                        <DropdownMenuItem key={f.id} onSelect={() => props.onFix([id], f)}>
                          {f.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            ))}
        </div>
      ))}
    </SideList>
  )
}

/**
 * Changes: the edits that wait for Write, in the place of Details. By change, each edit is a line
 * with the fonts that have it, taken back from all of them or from one; by font, each font
 * shows the values that writing changes. Nothing here writes: Write is under it.
 */
function ChangesPanel(props: {
  width: number
  onResize: (width: number) => void
  changes: InfoChange[] | null
  data: Merged
  fonts: Folder["fonts"]
  labelOf: (k: string) => string
  busy: boolean
  onDrop: (change: InfoChange, ids?: number[]) => void
  onReset: (ids: number[]) => void
  onShow: (id: number) => void
  onClose: () => void
}) {
  const { data, changes } = props
  const [by, setBy] = useState<"change" | "font">(() => (stored("changes") === "font" ? "font" : "change"))
  useEffect(() => {
    store("changes", by)
  }, [by])
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const fileOf = (id: number) => props.fonts.find((f) => f.id === id)?.file ?? String(id)
  const valueColumns = ownValues(data)
  const edited = new Set((changes ?? []).flatMap((c) => c.fonts))
  const fontLink = (id: number, className?: string) => <FontLink file={fileOf(id)} className={className} onClick={() => props.onShow(id)} />
  return (
    <SideList
      title="Changes"
      text="What waits for Write: nothing is written to the fonts until then."
      width={props.width}
      onResize={props.onResize}
      onClose={props.onClose}
      controls={
        <div className="segmented" role="radiogroup" aria-label="List the changes">
          {(
            [
              ["change", "By change"],
              ["font", "By font"],
            ] as const
          ).map(([value, label]) => (
            <button key={value} role="radio" aria-checked={by === value} data-on={by === value} onClick={() => setBy(value)}>
              <span>
                <span data-text={label}>{label}</span>
              </span>
            </button>
          ))}
        </div>
      }
    >
        {changes?.length === 0 && <p className="px-4 py-6 text-muted-foreground">No changes: nothing waits for Write.</p>}
        {by === "change" &&
          changes?.map((c) => {
            const column = c.kind === "set" && c.key ? data.columns.get(c.key) : undefined
            // The values to show font by font: the one set, or the ones the recalculation computes.
            const keys = (c.kind === "set" ? (column ? [column.key] : []) : (c.keys ?? [])).filter((k) => data.columns.has(k))
            const all = c.fonts.length === 1 ? fileOf(c.fonts[0]) : `the ${c.fonts.length} fonts`
            return (
              <div key={c.id} className="border-b">
                <div className="flex min-h-12 items-center gap-1 px-2">
                  <button
                    className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                    aria-expanded={open.has(c.id)}
                    onClick={() => toggle(c.id)}
                  >
                    {open.has(c.id) ? <ChevronDownIcon className="shrink-0 text-muted-foreground" /> : <ChevronRightIcon className="shrink-0 text-muted-foreground" />}
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate">{changeTitle(c, props.labelOf)}</span>
                        {column && (
                          <>
                            <span className="text-muted-foreground">→</span>
                            <span className={cn("truncate font-semibold text-primary", c.value !== null && c.value !== undefined && numeric(column) && "font-mono text-xs")}>
                              {c.value === null || c.value === undefined ? "different values" : show(column, c.value)}
                            </span>
                          </>
                        )}
                      </span>
                      <span className="block text-xs text-muted-foreground">{c.fonts.length === 1 ? fileOf(c.fonts[0]) : plural(c.fonts.length, "font")}</span>
                    </span>
                  </button>
                  <TakeBack title={`Take back “${changeTitle(c, props.labelOf)}” from ${all}`} disabled={props.busy} onClick={() => props.onDrop(c)} />
                </div>
                {open.has(c.id) && (
                  <div className="pb-2">
                    {c.fonts.map((id) => {
                      const row = data.rows.get(id)
                      const shown = keys.map((k) => data.columns.get(k)!).filter((col) => isChanged(row, col.key))
                      return (
                        <div key={id} className="flex min-h-8 items-center gap-3 pr-2 pl-10">
                          {fontLink(id, "flex-1")}
                          {row && shown.length === 1 && <BeforeAfter column={shown[0]} row={row} />}
                          {row && shown.length > 1 && (
                            <span className="shrink-0 text-xs text-muted-foreground" title={shown.map((col) => `${props.labelOf(col.key)}: ${show(col, row.values[col.key] ?? null)} → ${show(col, afterOf(row, col.key) as InfoValue)}`).join("\n")}>
                              {plural(shown.length, "value")}
                            </span>
                          )}
                          {c.fonts.length > 1 && <TakeBack title={`Take back “${changeTitle(c, props.labelOf)}” from ${fileOf(id)} only`} disabled={props.busy} onClick={() => props.onDrop(c, [id])} />}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        {by === "font" &&
          changes &&
          props.fonts
            .filter((f) => edited.has(f.id))
            .sort((a, b) => a.file.localeCompare(b.file))
            .map((f) => {
              const row = data.rows.get(f.id)
              const shown = valueColumns.filter((c) => isChanged(row, c.key))
              const own = changes.filter((c) => c.fonts.includes(f.id))
              // The edit a value comes from: the one that sets it, the recalculation that computes it, or the last command that sets the name.
              const source = (key: string) => [...own].reverse().find((c) => (c.kind === "set" ? c.key === key : c.keys?.includes(key)))
              // A command that sets a name is taken back from the line of the name.
              const commands = own.filter((c) => c.kind === "command" && !(c.keys?.length && c.keys.every((k) => shown.some((col) => col.key === k) && source(k) === c)))
              return (
                <div key={f.id} className="border-b pb-2">
                  <div className="flex h-10 items-center gap-1 pr-2 pl-4">
                    {fontLink(f.id, "flex-1 font-semibold")}
                    <TakeBack title={`Take back every change of ${f.file}`} disabled={props.busy} onClick={() => props.onReset([f.id])} />
                  </div>
                  {row &&
                    shown.map((c) => {
                      const from = source(c.key)
                      return (
                        // A name is long: its title goes over it, and the two strings have the whole line.
                        <div key={c.key} className="flex min-h-8 flex-wrap items-center gap-x-3 pr-2 pl-4">
                          <span className={cn("truncate text-muted-foreground", c.kind === "string" ? "w-full pt-1 text-xs" : "w-[42%] shrink-0")} title={fieldPath(c)}>
                            {props.labelOf(c.key)}
                          </span>
                          <span className="flex min-w-0 flex-1">
                            <BeforeAfter column={c} row={row} />
                          </span>
                          {from ? (
                            <TakeBack title={`Take back “${changeTitle(from, props.labelOf)}” from this font`} disabled={props.busy} onClick={() => props.onDrop(from, [f.id])} />
                          ) : (
                            <span className="size-7 shrink-0" />
                          )}
                        </div>
                      )
                    })}
                  {commands.map((c) => (
                    <div key={c.id} className="flex min-h-8 items-center gap-3 pr-2 pl-4">
                      <span className="w-[42%] shrink-0 truncate text-muted-foreground">Command</span>
                      <span className="min-w-0 flex-1 truncate font-semibold text-primary" title={c.title}>
                        {c.title}
                      </span>
                      <TakeBack title={`Take back “${c.title}” from this font`} disabled={props.busy} onClick={() => props.onDrop(c, [f.id])} />
                    </div>
                  ))}
                  {!shown.length && !commands.length && <p className="px-4 text-xs text-muted-foreground">Its edits leave the font as it is.</p>}
                </div>
              )
            })}
    </SideList>
  )
}

/** A value of several fonts in the panel: with choices, its button opens their menu. */
function SpreadValue(props: { choices: InfoColumn["choices"] | null; /** The value, when the fonts share it. */ value?: InfoValue; onChoose: (value: InfoValue) => void; children: React.ReactNode }) {
  if (!props.choices) return <>{props.children}</>
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{props.children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {props.choices.map(([value, label]) => (
          <DropdownMenuChoice key={value} checked={value === props.value} onSelect={() => props.onChoose(value)}>
            {label}
          </DropdownMenuChoice>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A line read from the file: shown only. */
function DetailLine(props: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex min-h-8 items-start gap-3 px-4 py-1.5">
      <span className="w-[46%] shrink-0 truncate text-muted-foreground">{props.label}</span>
      <span className={cn("min-w-0 flex-1 px-2 break-words select-text", props.mono && "font-mono text-xs leading-5")}>{props.value || "–"}</span>
    </div>
  )
}

/** A main name: the string, click to edit (Windows English record, the others follow with Build). */
function NameLine(props: {
  label: string
  record: NameRecord
  locked?: string
  choices?: string[]
  mark?: React.ReactNode
  /** What the name is, while its "i" is open. */
  about?: React.ReactNode
  /** The button that shows the name as a column. */
  column?: React.ReactNode
  /** Set the name. `typed`: it comes from the field, which shows why a name is refused (the promise says it). */
  onSet: (value: string, typed: boolean) => Promise<string | null>
}) {
  const [edit, setEdit] = useState(false)
  const r = props.record
  const value = r.after ?? r.string ?? ""
  const can = r.set !== null && !props.locked
  // A name with a few right values (the style) is chosen from a menu, as in the table.
  if (props.choices && can)
    return (
      <>
        <div className="group/value flex min-h-8 items-center gap-3 px-4">
          <span className="relative flex w-[46%] shrink-0 items-center gap-1.5 text-muted-foreground has-[[data-pinned]]:pr-7">
            <span className="truncate" title={`name ID ${r.name_id}`}>
              {props.label}
            </span>
            {props.mark}
            {props.column}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className={cn("group flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring", r.status && "font-semibold text-accent-text")}
                title={r.status === "changed" ? `${r.string} → ${r.after}` : value}
              >
                <span className="truncate">{value || show({ kind: "string" } as InfoColumn, null)}</span>
                <EditMark choice />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {props.choices.map((c) => (
                <DropdownMenuChoice key={c} checked={c === value} onSelect={() => c !== value && void props.onSet(c, false)}>
                  {c}
                  {r.string !== value && c === r.string && <span className="ml-auto text-xs text-muted-foreground">now</span>}
                </DropdownMenuChoice>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {props.about}
      </>
    )
  return (
    <div className="group/value flex min-h-8 items-center gap-3 px-4">
      <span className="relative flex w-[46%] shrink-0 items-center gap-1.5 text-muted-foreground has-[[data-pinned]]:pr-7">
        <span className="truncate" title={`name ID ${r.name_id}`}>
          {props.label}
        </span>
        {props.mark}
        {props.column}
      </span>
      {edit ? (
        // The field of the table: it says what the name can be and, in red, why it can't be the one typed.
        <EditBox
          column={NAME_COLUMNS.find((c) => c.key === nameKey(r.name_id)) ?? ({ key: nameKey(r.name_id), kind: "string" } as InfoColumn)}
          value={value}
          className="-mx-1 flex h-8 min-w-0 flex-1 items-center"
          check={checkOf(nameKey(r.name_id))}
          hint={hintOf(nameKey(r.name_id))}
          onCancel={() => setEdit(false)}
          onSet={(v) => props.onSet(String(v ?? ""), true)}
        />
      ) : (
        <button
          className={cn(
            "group flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
            can ? "hover:bg-button-hover" : "cursor-default text-muted-foreground",
            r.status && "font-semibold text-accent-text",
          )}
          onClick={() => {
            if (can) setEdit(true)
          }}
          title={props.locked ?? (r.status === "changed" ? `${r.string} → ${r.after}` : value)}
        >
          <span className="truncate">{value || show({ kind: "string" } as InfoColumn, null)}</span>
          {can && <EditMark />}
        </button>
      )}
    </div>
  )
}
