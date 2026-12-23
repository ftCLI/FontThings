import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type SortingState,
} from "@tanstack/react-table"
import { AlertIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, HistoryIcon, SidebarCollapseIcon, SyncIcon, UndoIcon, XIcon } from "@primer/octicons-react"
import type { SaveChoices } from "@/components/save-options"
import { FontFilters, useFontView } from "@/components/font-view"
import { UndoRedo } from "@/components/undo-redo"
import { api as appApi, type FontFile, type Folder } from "@/lib/api"
import {
  api,
  type Choice,
  type Field,
  type FontRow,
  type MappingEntry,
  type MappingKind,
  type Options,
  type Snapshot,
  type WriteProgress,
} from "@/tools/naming/api"
import { OptionsPage } from "@/tools/naming/OptionsPage"
import { StylesPage } from "@/tools/naming/StylesPage"
import { ValueDialog, type OwnValue } from "@/tools/naming/ValueDialog"
import { WriteDialog } from "@/tools/naming/WriteDialog"
import { DetailsPanel } from "@/tools/naming/DetailsPanel"
import { FamilyNamesBanner, FamilyNamesDialog } from "@/tools/naming/FamilyNamesDialog"
import { cn } from "@/lib/utils"
import { Badge, Counter } from "@/components/ui/badge"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { UnderlineNav, UnderlineNavItem } from "@/components/ui/underline-nav"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogMessage,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { gridColumns, HeaderCell, headerRowClass, useColumnWidths } from "@/components/ui/data-table"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { keyText } from "@/lib/keys"

// TanStack Table: sorting and the text filter. Ties sort by file name.
const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
  columnFilteringFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  filterFns: { includesString: filterFn_includesString },
})
const helper = createColumnHelper<typeof features, FontRow>()
const columns = helper.columns([
  helper.accessor("family", { header: "Family", sortFn: "alphanumeric" }),
  helper.accessor("file", { header: "File", sortFn: "alphanumeric" }),
  helper.accessor("width", { header: "Width", sortFn: "basic" }),
  helper.accessor("weight", { header: "Weight", sortFn: "basic" }),
  helper.accessor("slope", { header: "Slope", sortFn: "alphanumeric" }),
  helper.accessor("optical", { header: "Optical size", sortFn: "alphanumeric" }),
  helper.accessor("new", { header: "Full name · now → after writing", sortFn: "alphanumeric" }),
  helper.accessor("old", {}),
  helper.accessor("widthText", {}),
  helper.accessor("weightText", {}),
  helper.accessor("slopeText", {}),
  helper.accessor("opticalText", {}),
])
const FIELDS: { id: Field; title: string; text: keyof FontRow }[] = [
  { id: "width", title: "Width", text: "widthText" },
  { id: "weight", title: "Weight", text: "weightText" },
  { id: "slope", title: "Slope", text: "slopeText" },
  { id: "optical", title: "Optical size", text: "opticalText" },
]
/** The value of a row in its menu: "Other…" when it is not in the styles mapping. */
const OTHER = "\0other"
const inMenu = (r: FontRow, field: Field) => (r.own.includes(field) ? OTHER : String(r[field]))
const EMPTY: FontRow[] = []
/** The widths the columns have at first. */
const WIDTHS: Record<string, number> = { file: 200, family: 180, width: 160, weight: 200, slope: 120, optical: 150 }

type Page = "fonts" | "styles" | "options"
/** "File name" → "file name" after "From", but "PostScript name" and "CFF FullName" stay as they are. */
const fromLabel = (label: string) => (/^(CFF|PostScript)/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1))
type Tri = boolean | "indeterminate"
const tri = (rows: FontRow[]): Tri => {
  const n = rows.filter((r) => r.checked).length
  return n === 0 ? false : n === rows.length ? true : "indeterminate"
}

/**
 * Font Naming Assistant as a tool, on the open folder: the same pages (Fonts, Styles, Naming
 * options), the same project in ftCLI_files. Its pages are tabs in the header of the window.
 */
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

type Outcome = { text: string; undo: boolean }

/** How a command went: how many of its fonts it changed, or that it found nothing to change. */
const outcome = (ids: number[], what: string) => (before: Snapshot | null, after: Snapshot | null): Outcome => {
  const old = new Map(before?.rows.map((r) => [r.id, JSON.stringify(r)]))
  const changed = (after?.rows ?? []).filter((r) => ids.includes(r.id) && old.get(r.id) !== JSON.stringify(r)).length
  if (!changed) return { text: `${what}: nothing to change in ${ids.length === 1 ? "the font" : `the ${ids.length} fonts`}`, undo: false }
  if (ids.length === 1) return { text: `${what}: 1 font changed`, undo: true }
  return { text: `${what}: ${changed === ids.length ? `all ${ids.length} fonts` : `${changed} of ${ids.length} fonts`} changed`, undo: true }
}

export function NamingTool(props: {
  folder: Folder
  /** Where the tabs of the pages go: the header of the window. */
  nav: HTMLElement | null
  /** Fonts were written: the folder and the log changed. */
  onChanged: () => void
  /** A write had errors or warnings: the log, which has them, is opened. */
  onShowLog: () => void
}) {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<ReportMessage | null>(null)
  // The filter, the fonts selected and the one shown are the ones of the other tools (useFontView).
  const view = useFontView()
  const [onlyChanged, setOnlyChanged] = useState(false)
  const anchor = useRef<number | null>(null)
  const [sortBy, setSortBy] = useState<{ id: string; desc: boolean }>(() => ({
    id: localStorage.getItem("fontthings.naming.grouped") === "0" ? "family" : "file",
    desc: false,
  }))
  /** The rows of the Set family dialog; null when it is closed. */
  const [familyIds, setFamilyIds] = useState<number[] | null>(null)
  /** The value typed in the dialog of "Other…", and its fonts; null when it is closed. */
  const [other, setOther] = useState<{ ids: number[]; field: (typeof FIELDS)[number] } | null>(null)
  const [rebuildOpen, setRebuildOpen] = useState(false)
  const [writeOpen, setWriteOpen] = useState(false)
  // The fonts with edits waiting in Fonts: its Write would put them on top of what Naming writes.
  const [inFonts, setInFonts] = useState<string[]>([])
  useEffect(() => {
    if (!writeOpen) return
    appApi.infoWaiting().then(setInFonts, () => setInFonts([]))
  }, [writeOpen])
  const [familyNamesOpen, setFamilyNamesOpen] = useState(false)
  const [page, setPage] = useState<Page>("fonts")
  const [grouped, setGrouped] = useState(() => localStorage.getItem("fontthings.naming.grouped") !== "0")
  useEffect(() => {
    localStorage.setItem("fontthings.naming.grouped", grouped ? "1" : "0")
  }, [grouped])
  const [detailsOpen, setDetailsOpen] = useState(() => localStorage.getItem("fontthings.naming.details") !== "0")
  useEffect(() => {
    localStorage.setItem("fontthings.naming.details", detailsOpen ? "1" : "0")
  }, [detailsOpen])
  const widths = useColumnWidths("fontthings.naming.widths", WIDTHS)
  /** The write that runs, and how far it is; ``started`` once the first font is being written. */
  const [writing, setWriting] = useState<(WriteProgress & { started: boolean }) | null>(null)
  const isWriting = writing !== null
  // While the fonts are written, ask how far the write is.
  useEffect(() => {
    if (!isWriting) return
    const timer = setInterval(async () => {
      const { progress } = await api.progress().catch(() => ({ progress: null }))
      setWriting((w) => {
        if (!w) return w
        if (progress) return { ...progress, total: progress.total || w.total, started: true }
        // Written: the other tools read the fonts again.
        return w.started ? { ...w, done: w.total, file: "" } : w
      })
    }, 250)
    return () => clearInterval(timer)
  }, [isWriting])

  const snapRef = useRef<Snapshot | null>(null)
  snapRef.current = snap
  /** Runs a call that gives the project back; `done` says how it went, from the rows before and after. */
  const run = useCallback(async (call: () => Promise<Snapshot | null>, done?: string | ((before: Snapshot | null, after: Snapshot | null) => Outcome)) => {
    setBusy(true)
    const before = snapRef.current
    try {
      const s = await call()
      if (s) setSnap(s)
      const said = typeof done === "function" ? done(before, s) : { text: done ?? "", undo: false }
      // A command that changed something offers to take it back, as in Fonts.
      // Nothing to say: what the bar still says is of a command before this one.
      setMessage(said.text ? { text: said.text, undo: said.undo && Boolean(s?.undo) } : null)
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : String(e), error: true })
    } finally {
      setBusy(false)
    }
  }, [])

  // The project of the open folder: read (or opened, the first time) when the tool is shown.
  useEffect(() => {
    run(api.snapshot)
  }, [run, props.folder.path, props.folder.recursive])

  // Naming numbers the rows of its project, the other tools the fonts of the folder: the file tells
  // which font a row is. A row whose file the folder doesn't list keeps a selection of its own.
  const { fontOf, rowOf } = useMemo(() => {
    const byFile = new Map(props.folder.fonts.map((f) => [f.file, f]))
    const fontOf = new Map<number, FontFile>()
    const rowOf = new Map<number, number>()
    for (const r of snap?.rows ?? EMPTY) {
      const font = byFile.get(r.file.replace(/\\/g, "/"))
      if (!font) continue
      fontOf.set(r.id, font)
      rowOf.set(font.id, r.id)
    }
    return { fontOf, rowOf }
  }, [props.folder.fonts, snap?.rows])
  const [loose, setLoose] = useState<Set<number>>(new Set())
  const selected = useMemo(() => {
    const rows = new Set(loose)
    for (const id of view.selected) {
      const row = rowOf.get(id)
      if (row !== undefined) rows.add(row)
    }
    return rows
  }, [view.selected, rowOf, loose])
  const setSelected = (rows: Set<number>) => {
    setLoose(new Set([...rows].filter((r) => !fontOf.has(r))))
    // The fonts selected that Naming has no row for stay selected for the other tools.
    view.setSelected((before) => new Set([...[...before].filter((id) => !rowOf.has(id)), ...[...rows].flatMap((r) => fontOf.get(r)?.id ?? [])]))
  }
  /** The font shown in the details: the last one clicked. */
  const [looseFocus, setLooseFocus] = useState<number | null>(null)
  const focusId = looseFocus ?? (view.focusId !== null ? (rowOf.get(view.focusId) ?? null) : null)
  const setFocusId = (row: number) => {
    const font = fontOf.get(row)
    setLooseFocus(font ? null : row)
    if (font) view.setFocusId(font.id)
  }

  // The rows shown: the filter field also finds a font by the names it has and will get.
  const { filter, finds, kinds, axes } = view
  const data = useMemo(() => {
    if (!snap) return EMPTY
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
    return snap.rows.filter((r) => {
      if (onlyChanged && !r.changed) return false
      const text = `${r.file} ${r.family} ${r.new} ${r.old} ${r.widthText} ${r.weightText} ${r.slopeText} ${r.opticalText}`
      const font = fontOf.get(r.id)
      // A row the folder doesn't list has no format to filter by.
      return font ? finds(font, text) : !kinds.size && !axes && words.every((w) => text.toLowerCase().includes(w))
    })
  }, [snap, onlyChanged, filter, finds, kinds, axes, fontOf])
  // Grouped, the family always sorts first so that its fonts stay under its header row.
  const sorting = useMemo<SortingState>(() => {
    const rest = sortBy.id === "file" ? [sortBy] : [sortBy, { id: "file", desc: false }]
    return grouped && sortBy.id !== "family" ? [{ id: "family", desc: false }, ...rest] : rest
  }, [sortBy, grouped])
  const table = useTable({
    features,
    columns,
    data,
    getRowId: (r) => String(r.id),
    state: { sorting },
    onSortingChange: () => {},
  })
  const visible = table.getRowModel().rows.map((r) => r.original)
  const selectedIds = visible.filter((r) => selected.has(r.id)).map((r) => r.id)
  const selectedRows = snap ? snap.rows.filter((r) => selectedIds.includes(r.id)) : EMPTY

  // A value set in one cell shows itself; a command on several fonts says how many it changed.
  const edit = (ids: number[], field: Field | "family", value: string | number) =>
    run(() => api.edit(ids, field, value), ids.length > 1 || field === "family" ? outcome(ids, field === "family" ? "Family" : FIELDS.find((f) => f.id === field)!.title) : undefined)
  const editWords = (ids: number[], field: (typeof FIELDS)[number], v: OwnValue) =>
    run(() => api.editWords(ids, field.id, v.value, v.short, v.long), ids.length > 1 ? outcome(ids, field.title) : undefined)
  const recalc = (ids: number[], source: number) => run(() => api.recalc(ids, source), outcome(ids, "Recalculated"))
  // The boxes and the count of the footer show it: nothing to say.
  const setChecked = (ids: number[], value: boolean) =>
    run(() => api.setChecked(ids, value))
  /** Undo (back) or Redo, from the buttons, the keys or the message. */
  const travel = (back: boolean) => {
    if (busy || isWriting || !(back ? snap?.undo : snap?.redo)) return
    setMessage(null)
    // With no change of Naming to take back, it is a write over the fonts: the folder changed.
    void run(() => api.travel(back)).then(() => props.onChanged())
  }
  const triSel = (rows: FontRow[]): Tri => {
    const n = rows.filter((r) => selected.has(r.id)).length
    return n === 0 ? false : n === rows.length ? true : "indeterminate"
  }
  const toggleSel = (ids: number[], on: boolean) => {
    const next = new Set(selected)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    setSelected(next)
  }
  const [revertOpen, setRevertOpen] = useState(false)
  const showError = (e: unknown) => setMessage({ text: e instanceof Error ? e.message : String(e), error: true })

  const write = async (outputDir: string | null, ids: number[] | null, count: number, save: SaveChoices) => {
    setMessage(null)
    setWriting({ done: 0, total: count, file: "", started: false })
    try {
      const { report, snapshot } = await api.write(outputDir, ids, save.reorderTables, save.stamp)
      setSnap(snapshot)
      props.onChanged()
      // The report of each font is in the log: here only how it went.
      const parts = [
        `${report.written} written`,
        `${report.unchanged} unchanged`,
        report.failed ? `${report.failed} failed` : "",
        report.missing.length ? `${report.missing.length} not found` : "",
      ].filter(Boolean)
      const errors = report.failed > 0 || report.missing.length > 0
      const warnings = report.fonts.some((f) => f.warnings.length > 0)
      // Written over the fonts: Undo puts them back, and the names wait again.
      setMessage({ text: `${errors ? "Written, with errors" : "Done"}: ${parts.join(" · ")}${errors || warnings ? " · see the log" : ""}`, error: errors, undo: !outputDir && report.written > 0 && !errors })
      if (errors || warnings) props.onShowLog()
    } catch (e) {
      showError(e)
      props.onChanged()
    } finally {
      setWriting(null)
    }
  }
  /** Page edits that can be refused: false after showing why, so that the page puts its value back. */
  const attempt = async (call: () => Promise<Snapshot>) => {
    try {
      setSnap(await call())
      setMessage(null)
      return true
    } catch (e) {
      showError(e)
      return false
    }
  }
  const setMapping = (kind: MappingKind, entries: MappingEntry[]) => attempt(() => api.setMapping(kind, entries))
  const setOptions = (options: Options) => attempt(() => api.setOptions(options))

  /** The rows shown from the one checked before to `id`, in the order of the table. */
  const between = (from: number, id: number) => {
    const ids = visible.map((r) => r.id)
    const [a, b] = [ids.indexOf(from), ids.indexOf(id)].sort((x, y) => x - y)
    return a < 0 ? [id] : ids.slice(a, b + 1)
  }
  /** Check or uncheck a row; with Shift, the rows from the one checked before to it. */
  const checkRow = (id: number, on: boolean, range: boolean) => {
    if (range && anchor.current !== null) toggleSel(between(anchor.current, id), on)
    else {
      anchor.current = id
      toggleSel([id], on)
    }
  }
  /** A click shows the font in Details, as in Fonts; Ctrl+click and Shift+click check, as on the check box. */
  const clickRow = (e: React.MouseEvent, id: number) => {
    setFocusId(id)
    if ((e.target as HTMLElement).closest("button,[role=checkbox],[role=menuitem]")) return
    if (e.shiftKey) checkRow(id, true, true)
    else if (e.ctrlKey || e.metaKey) checkRow(id, !selected.has(id), false)
  }
  const ranged = useRef(false)
  const list = useRef<HTMLDivElement>(null)
  // The rows have an id: the table says which one the keys are on (aria-activedescendant).
  const uid = useId()
  const rowId = (id: number) => `${uid}font${id}`
  // The commands of the selection that fit in the visible width of the table; the others go in
  // "More", as in Fonts. `fit` starts from all of them and drops one while the last overflows.
  const commandsBar = useRef<HTMLDivElement>(null)
  const [listWidth, setListWidth] = useState(0)
  const [fit, setFit] = useState(Infinity)
  useEffect(() => {
    const el = list.current
    if (!el) return
    const seen = new ResizeObserver(([entry]) => setListWidth(entry.contentRect.width))
    seen.observe(el)
    return () => seen.disconnect()
  }, [page, snap === null])
  const commandsKey = `${listWidth} ${selected.size} ${JSON.stringify(snap?.rows.filter((r) => selected.has(r.id)))}`
  useLayoutEffect(() => {
    setFit(Infinity)
  }, [commandsKey])
  useLayoutEffect(() => {
    const bar = commandsBar.current
    const last = bar?.lastElementChild
    if (!bar || !last || !list.current || fit <= 0) return
    const right = list.current.getBoundingClientRect().left + list.current.clientWidth
    if (last.getBoundingClientRect().right > right - 8) setFit((f) => Math.min(f, bar.childElementCount) - 1)
  })
  /** The font shown in Details: the one clicked, or the first one selected, or the first of the list (as Fonts). */
  const shownId = focusId !== null && visible.some((r) => r.id === focusId) ? focusId : (selectedIds[0] ?? visible[0]?.id ?? null)
  const move = (step: number, extend: boolean) => {
    if (!visible.length) return
    const at = visible.findIndex((r) => r.id === shownId)
    const next = visible[Math.min(visible.length - 1, Math.max(0, at + step))].id
    if (extend) {
      anchor.current ??= shownId ?? next
      setSelected(new Set(between(anchor.current, next)))
    }
    setFocusId(next)
    list.current?.querySelector(`[data-font="${next}"]`)?.scrollIntoView({ block: "nearest" })
  }
  /** The keys of the table, as in Fonts: arrows, Home and End move (Shift checks a range), Space checks, Enter opens Details. */
  const onListKey = (e: React.KeyboardEvent<HTMLElement>) => {
    const at = e.target as HTMLElement
    if (at.tagName === "INPUT" || at.tagName === "TEXTAREA" || at.closest('[role="menu"]')) return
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
      move(e.key === "Home" ? -visible.length : visible.length, e.shiftKey)
    } else if (!inList || shownId === null) {
      // Space and Enter on a button are its own.
    } else if (e.key === " ") {
      done()
      checkRow(shownId, !selected.has(shownId), false)
    } else if (e.key === "Enter") {
      done()
      setDetailsOpen(true)
    }
  }
  /** The rows an action on a row applies to: the selection when the row is in it. */
  const targets = (id: number) => (selected.has(id) ? selectedIds : [id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input,textarea")
      // Escape closes an open menu or dialog first; the next one clears the selection.
      const layer = document.querySelector("[role=menu],[role=dialog]")
      if (e.key === "Escape" && !typing && !layer && page === "fonts") setSelected(new Set())
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === "i" && page === "fonts") {
        e.preventDefault()
        setDetailsOpen((v) => !v)
      }
      if (mod && e.key.toLowerCase() === "f" && page === "fonts") {
        e.preventDefault()
        document.querySelector<HTMLInputElement>('input[aria-label="Filter fonts"]')?.focus()
      }
      // Ctrl+Z and Ctrl+Y on every page, as in Fonts; in a text field they take back what was typed.
      const key = e.key.toLowerCase()
      if (mod && !e.altKey && !typing && !layer && (key === "z" || key === "y")) {
        e.preventDefault()
        travel(key === "z" && !e.shiftKey)
      }
      if (mod && e.key.toLowerCase() === "a" && !typing && page === "fonts") {
        e.preventDefault()
        setSelected(new Set(visible.map((r) => r.id)))
      }
    }
    // Capture phase: runs before a menu or dialog closes itself on Escape.
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  })

  if (!snap)
    return (
      <div className="grid h-full place-items-center text-muted-foreground">
        {busy ? "Reading the fonts…" : message?.error ? <p className="text-destructive select-text">{message.text}</p> : null}
      </div>
    )

  const toWrite = snap.rows.filter((r) => r.checked && r.changed).length
  /** The fonts whose names collide: on the page of the fonts, with no filter, selected and the first one in sight. */
  const showCollisions = () => {
    const ids = snap.rows.filter((r) => r.collision).map((r) => r.id)
    if (!ids.length) return
    setPage("fonts")
    view.clearFilters()
    setOnlyChanged(false)
    setSelected(new Set(ids))
    setFocusId(ids[0])
    // After the rows are drawn again.
    setTimeout(() => list.current?.querySelector(`[data-font="${ids[0]}"]`)?.scrollIntoView({ block: "center" }), 50)
  }
  const skipped = snap.rows.filter((r) => !r.checked).length
  const selSkipped = selectedRows.length > 0 && selectedRows.every((r) => !r.checked)
  const familyRows = familyIds ? snap.rows.filter((r) => familyIds.includes(r.id)) : EMPTY
  const fields = FIELDS.filter((f) => f.id !== "optical" || snap.uses_optical)
  // Grouped, the family is in the header rows; otherwise it is the first column. The full name
  // takes the rest of the width.
  const columnIds = ["file", ...(grouped ? [] : ["family"]), ...fields.map((f) => f.id)]
  const template = { gridTemplateColumns: gridColumns([40, ...columnIds.map(widths.width), { width: 300, fill: true }]) }
  const grid = "grid items-center"
  const common = (field: Field) => {
    const text = FIELDS.find((f) => f.id === field)!.text
    return selectedRows.length && selectedRows.every((r) => r[text] === selectedRows[0][text])
      ? String(selectedRows[0][text]) || "—"
      : undefined
  }

  const body: React.ReactNode[] = []
  let family: string | null = null
  for (const r of visible) {
    if (grouped && r.family !== family) {
      family = r.family
      const group = visible.filter((x) => x.family === r.family)
      body.push(
        <div
          key={`g-${family}`}
          role="row"
          // As the row of a group in the other tables (GitHub Projects): grey, the name in semibold.
          className={cn(grid, "group/family h-9 border-b bg-muted")}
          style={template}
        >
          <div role="gridcell" className="grid place-items-center">
            <Checkbox
              checked={triSel(group)}
              onCheckedChange={() =>
                toggleSel(
                  group.map((x) => x.id),
                  triSel(group) !== true,
                )
              }
              aria-label={`Write the fonts of ${family}`}
            />
          </div>
          <div role="rowheader" aria-colspan={columnIds.length + 1} className="col-span-full col-start-2 flex min-w-0 items-center gap-2 pr-3">
            <span className={cn("truncate font-semibold", !family && "font-normal text-muted-foreground italic")}>
              {family || "No family"}
            </span>
            <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
              {group.length} font{group.length === 1 ? "" : "s"}
            </span>
            <button
              className="shrink-0 text-xs text-accent-text opacity-0 outline-none group-hover/family:opacity-100 hover:underline focus-visible:underline focus-visible:opacity-100"
              onClick={() => setFamilyIds(group.map((x) => x.id))}
            >
              Rename…
            </button>
          </div>
        </div>,
      )
    }
    const isSel = selected.has(r.id)
    const shown = r.id === shownId
    body.push(
      <div
        key={r.id}
        id={rowId(r.id)}
        role="row"
        aria-selected={isSel}
        data-font={r.id}
        // Shift+click checks a range: no text selected with it.
        onMouseDown={(e) => e.shiftKey && e.preventDefault()}
        onClick={(e) => clickRow(e, r.id)}
        onContextMenu={() => {
          setFocusId(r.id)
          if (!selected.has(r.id)) {
            anchor.current = r.id
            setSelected(new Set([r.id]))
          }
        }}
        className={cn(
          grid,
          "group relative h-9 border-b hover:bg-accent",
          isSel && "bg-selection hover:bg-selection",
          // The font shown in Details, as in Fonts: a blue bar on the left; the outline while the table has the keyboard.
          shown && detailsOpen && "before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary",
          shown &&
            "after:pointer-events-none after:absolute after:inset-0 after:z-[3] group-focus-visible/list:after:outline-2 group-focus-visible/list:after:-outline-offset-2 group-focus-visible/list:after:outline-ring group-focus-visible/list:after:outline-solid",
        )}
        style={template}
      >
        <div
          role="gridcell"
          className="grid place-items-center"
          // With Shift, the rows from the one checked before to this one go with it.
          onClickCapture={(e) => {
            ranged.current = e.shiftKey
          }}
        >
          <Checkbox
            checked={isSel}
            onCheckedChange={(v) => {
              checkRow(r.id, v === true, ranged.current)
              ranged.current = false
            }}
            aria-label="Select this font"
          />
        </div>
        <div role="rowheader" className={cn("truncate pr-3", !r.checked && "text-muted-foreground")} title={r.path}>
          {r.file}
        </div>
        {!grouped && (
          <div role="gridcell" className="pr-2">
            <button
              className="flex h-7 w-full items-center rounded-md border border-transparent px-2 text-left outline-none group-hover:border-input hover:border-input focus-visible:border-ring"
              onClick={() => setFamilyIds(targets(r.id))}
              title="Set family…"
            >
              <span className={cn("truncate", !r.family && "text-muted-foreground italic")}>{r.family || "No family"}</span>
            </button>
          </div>
        )}
        {fields.map((f) => (
          <ValueMenu
            key={f.id}
            name={f.title}
            label={String(r[f.text]) || (f.id === "slope" ? "" : "—")}
            value={inMenu(r, f.id)}
            choices={snap.choices[f.id]}
            onPick={(v) => edit(targets(r.id), f.id, f.id === "width" || f.id === "weight" ? Number(v) : v)}
            onOther={() => setOther({ ids: targets(r.id), field: f })}
          />
        ))}
        <NameCell row={r} />
      </div>,
    )
  }

  /** The commands for the selected rows, shown in the table header: each in the row, and as it goes in "More". */
  const commands: { key: string; bar: React.ReactNode; more: React.ReactNode }[] = [
    {
      key: "family",
      bar: (
        <Button variant="invisible" className="shrink-0" onClick={() => setFamilyIds(selectedIds)}>
          Family…
        </Button>
      ),
      more: <DropdownMenuItem onSelect={() => setFamilyIds(selectedIds)}>Family…</DropdownMenuItem>,
    },
    ...fields.map((f) => {
      const items = (
        <ChoiceItems
          Item={DropdownMenuItem}
          choices={snap.choices[f.id]}
          current={new Set(selectedRows.map((r) => inMenu(r, f.id)))}
          onPick={(v) => edit(selectedIds, f.id, f.id === "width" || f.id === "weight" ? Number(v) : v)}
          onOther={() => setOther({ ids: selectedIds, field: f })}
        />
      )
      return {
        key: f.id,
        bar: (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="invisible" className={cn("shrink-0", !common(f.id) && "text-muted-foreground")}>
                {common(f.id) ?? f.title} <ChevronDownIcon className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">{items}</DropdownMenuContent>
          </DropdownMenu>
        ),
        more: (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{f.title}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>{items}</DropdownMenuSubContent>
          </DropdownMenuSub>
        ),
      }
    }),
    (() => {
      const items = snap.choices.recalc.map(([v, l]) => (
        <DropdownMenuItem key={v} onSelect={() => recalc(selectedIds, Number(v))}>
          From {fromLabel(l)}
        </DropdownMenuItem>
      ))
      return {
        key: "recalc",
        bar: (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="invisible" className="shrink-0">
                Recalculate <ChevronDownIcon className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">{items}</DropdownMenuContent>
          </DropdownMenu>
        ),
        more: (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Recalculate</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>{items}</DropdownMenuSubContent>
          </DropdownMenuSub>
        ),
      }
    })(),
    {
      key: "write",
      bar: (
        <Button variant="invisible" className="shrink-0" onClick={() => setChecked(selectedIds, selSkipped)}>
          {selSkipped ? "Write again" : "Don't write"}
        </Button>
      ),
      more: <DropdownMenuItem onSelect={() => setChecked(selectedIds, selSkipped)}>{selSkipped ? "Write again" : "Don't write"}</DropdownMenuItem>,
    },
  ]
  // The count and the X are the first two children of the bar.
  const shown = Math.max(0, Math.min(commands.length, fit - 2))
  const selectionCommands = (
    <>
      <span className="font-semibold whitespace-nowrap text-foreground">{selectedIds.length} selected</span>
      {/* Next to the count, so that it stays in sight when Details leaves little room for the commands. */}
      <Button variant="invisible" size="sm" className="mr-1 shrink-0 px-1.5 text-muted-foreground" title="Clear selection" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
        <XIcon />
      </Button>
      {commands.slice(0, shown).map((c) => (
        <Fragment key={c.key}>{c.bar}</Fragment>
      ))}
      {shown < commands.length && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="invisible" className="shrink-0" title="The other commands for the selected fonts">
              More <ChevronDownIcon className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            {commands.slice(shown).map((c) => (
              <Fragment key={c.key}>{c.more}</Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  )
  return (
    <div className="relative flex h-full flex-col">
      {props.nav &&
        createPortal(
        <UnderlineNav className="ml-1" aria-label="Naming pages">
          {(
            [
              ["fonts", "Fonts", snap.rows.length],
              ["styles", "Styles", null],
              ["options", "Naming options", null],
            ] as const
          ).map(([id, title, count]) => (
            <UnderlineNavItem key={id} current={page === id} onClick={() => setPage(id)} counter={count !== null && <Counter>{count}</Counter>}>
              {title}
            </UnderlineNavItem>
          ))}
        </UnderlineNav>,
          props.nav,
        )}

      {writing && (
        <div className="flex h-9 shrink-0 items-center gap-3 border-b px-4" title={writing.file}>
          <span className="shrink-0">{writing.started && !writing.file ? "Reading the fonts again…" : "Writing…"}</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-[width]" style={{ width: `${(100 * writing.done) / Math.max(1, writing.total)}%` }} />
          </div>
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {writing.done} of {writing.total} font{writing.total === 1 ? "" : "s"}
          </span>
        </div>
      )}
      {snap.errors.length > 0 && (
        <details className="mx-4 mt-2 rounded-md border border-danger-border px-3 py-1.5 text-xs text-destructive">
          <summary>
            {snap.errors.length} problem{snap.errors.length === 1 ? "" : "s"} reading the project
          </summary>
          <div className="mt-1 max-h-24 overflow-auto select-text">
            {snap.errors.map((e) => (
              <div key={e}>{e}</div>
            ))}
          </div>
        </details>
      )}

      {page === "styles" && <StylesPage snap={snap} onSet={setMapping} onReset={(kind) => run(() => api.resetMapping(kind))} />}
      {page === "options" && <OptionsPage snap={snap} onSet={setOptions} />}
      {page === "fonts" && (
        <>
          <FamilyNamesBanner
            hints={snap.family_names}
            onReview={() => setFamilyNamesOpen(true)}
            onDismiss={() => run(() => api.dismissFamilyNames(true))}
          />
          <div data-region="toolbar" className="flex h-12 shrink-0 items-center gap-2 px-4">
            <FontFilters fonts={props.folder.fonts} />
            <ToggleSwitch
              className="ml-2"
              checked={grouped}
              onCheckedChange={(on) => {
                setSortBy({ id: on ? "file" : "family", desc: false })
                setGrouped(on)
              }}
            >
              Group by family
            </ToggleSwitch>
            <ToggleSwitch className="ml-2" checked={onlyChanged} onCheckedChange={setOnlyChanged}>
              Only changed
            </ToggleSwitch>
            <div className="flex-1" />
            {/* The selected fonts, or every font shown when none is selected. */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                {/* In a narrow window the button keeps only its icon, so that the row fits. */}
                <Button disabled={!visible.length} aria-label="Recalculate from" title="Recalculate width, weight and slope from a name of the fonts">
                  <SyncIcon /> <span className="max-[1439px]:hidden">Recalculate from</span> <ChevronDownIcon className="text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>
                  {selectedIds.length
                    ? `${selectedIds.length} selected font${selectedIds.length === 1 ? "" : "s"}`
                    : visible.length === snap.rows.length
                      ? `All ${visible.length} fonts`
                      : `The ${visible.length} fonts shown`}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {snap.choices.recalc.map(([v, l]) => (
                  <DropdownMenuItem
                    key={v}
                    onSelect={() => recalc(selectedIds.length ? selectedIds : visible.map((r) => r.id), Number(v))}
                  >
                    {l}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {/* In a narrow window these keep only their icon, so that the row fits (Fonts does it under 1200 px: Naming has Recalculate from too). */}
            <UndoRedo undo={snap.undo} redo={snap.redo} disabled={busy || isWriting} onTravel={travel} narrow="max-[1439px]:hidden" keys={false} />
            {/* Revert and Rebuild both start over: one menu. */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button aria-label="Start over" disabled={isWriting} title="Go back to the project as it was when the folder was opened, or build the rows again from the fonts">
                  <HistoryIcon /> <span className="max-[1439px]:hidden">Start over</span> <ChevronDownIcon className="text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem disabled={!snap.revertable} onSelect={() => setRevertOpen(true)}>
                  <UndoIcon /> Revert to the project as opened…
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setRebuildOpen(true)}>
                  <SyncIcon /> Rebuild from the fonts…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant={detailsOpen ? "selected" : "default"}
              onClick={() => setDetailsOpen((v) => !v)}
              title={`Show or hide the details of the font clicked last (${keyText("Ctrl+I")})`}
            >
              <SidebarCollapseIcon className="-scale-x-100" /> Details
            </Button>
          </div>
          <div className="flex min-h-0 flex-1">
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <div
                  ref={list}
                  tabIndex={0}
                  onKeyDown={onListKey}
                  className="group/list min-h-0 min-w-0 flex-1 overflow-auto border-y outline-none"
                  // A grid for a screen reader: rows of cells, the selected ones, and the one the keys are on.
                  role="grid"
                  aria-label="Fonts"
                  aria-multiselectable="true"
                  aria-activedescendant={shownId !== null && visible.some((r) => r.id === shownId) ? rowId(shownId) : undefined}
                >
                  <div role="presentation" className="min-w-fit">
                    <div role="row" className={cn(grid, headerRowClass, "sticky top-0 z-20")} style={template}>
                      <div role="columnheader" className="grid place-items-center">
                        <Checkbox
                          checked={triSel(visible)}
                          onCheckedChange={() =>
                            toggleSel(
                              visible.map((r) => r.id),
                              triSel(visible) !== true,
                            )
                          }
                          aria-label="Select all the fonts shown"
                        />
                      </div>
                      {/* With rows selected, their commands take the place of the column titles, as in
                          GitHub's issue list. */}
                      {selectedIds.length > 0 ? (
                        <div ref={commandsBar} role="gridcell" aria-colspan={columnIds.length + 1} className="col-[2/-1] flex min-w-0 items-center gap-1 pr-2 font-normal text-foreground">
                          {selectionCommands}
                        </div>
                      ) : (
                        [...columnIds, "new"].map((id) => (
                          <HeaderCell
                            key={id}
                            className={id === "file" ? "pr-2 pl-0" : "px-2"}
                            sorted={sortBy.id === id && (sortBy.desc ? "desc" : "asc")}
                            onSort={() => setSortBy({ id, desc: sortBy.id === id ? !sortBy.desc : false })}
                            resize={id === "new" ? undefined : widths.resize(id, 64)}
                            line={id === "new" ? "none" : "right"}
                          >
                            {String(table.getColumn(id)!.columnDef.header)}
                          </HeaderCell>
                        ))
                      )}
                    </div>
                    {body}
                    {!visible.length && (
                      <div role="row">
                      <div role="gridcell" aria-colspan={columnIds.length + 2} className="p-10 text-center text-muted-foreground">
                        {onlyChanged && !view.filtered ? "No changed fonts." : "No font matches the filter."}{" "}
                        {(view.filtered || onlyChanged) && (
                          <button
                            className="text-primary hover:underline"
                            onClick={() => {
                              view.clearFilters()
                              setOnlyChanged(false)
                            }}
                          >
                            Show every font
                          </button>
                        )}
                      </div>
                      </div>
                    )}
                  </div>
                </div>
              </ContextMenuTrigger>
              {selectedIds.length > 0 && (
                <ContextMenuContent>
                  <ContextMenuItem onSelect={() => setFamilyIds(selectedIds)}>
                    Set family of {selectedIds.length === 1 ? "this font" : `the ${selectedIds.length} selected fonts`}…
                  </ContextMenuItem>
                  {fields.map((f) => (
                    <ContextMenuSub key={f.id}>
                      <ContextMenuSubTrigger>{f.title}</ContextMenuSubTrigger>
                      <ContextMenuSubContent>
                        <ChoiceItems
                          Item={ContextMenuItem}
                          choices={snap.choices[f.id]}
                          current={new Set(selectedRows.map((r) => inMenu(r, f.id)))}
                          onPick={(v) => edit(selectedIds, f.id, f.id === "width" || f.id === "weight" ? Number(v) : v)}
                          onOther={() => setOther({ ids: selectedIds, field: f })}
                        />
                      </ContextMenuSubContent>
                    </ContextMenuSub>
                  ))}
                  <ContextMenuSub>
                    <ContextMenuSubTrigger>Recalculate</ContextMenuSubTrigger>
                    <ContextMenuSubContent>
                      {snap.choices.recalc.map(([v, l]) => (
                        <ContextMenuItem key={v} onSelect={() => recalc(selectedIds, Number(v))}>
                          From {fromLabel(l)}
                        </ContextMenuItem>
                      ))}
                    </ContextMenuSubContent>
                  </ContextMenuSub>
                  <ContextMenuSeparator />
                  {selSkipped ? (
                    <ContextMenuItem onSelect={() => setChecked(selectedIds, true)}>Write again</ContextMenuItem>
                  ) : (
                    <ContextMenuItem onSelect={() => setChecked(selectedIds, false)}>Don't write</ContextMenuItem>
                  )}
                </ContextMenuContent>
              )}
            </ContextMenu>
            {detailsOpen && (
              <DetailsPanel
                snap={snap}
                rowId={shownId}
                onClose={() => setDetailsOpen(false)}
              />
            )}
          </div>
        </>
      )}

      <ReportBar report={message} onClose={() => setMessage(null)} onUndo={snap.undo ? () => travel(true) : undefined} onShowLog={props.onShowLog} />
      <footer className={cn("flex items-center gap-4 px-4 py-2.5 whitespace-nowrap", (page !== "fonts" || message) && "border-t")}>
        <span className="text-muted-foreground">
          {/* Not "changed": on opening nothing was changed yet, these are the fonts a write would change. */}
          {toWrite ? `${toWrite} font${toWrite === 1 ? "" : "s"} to change` : "No fonts to change"}
          {skipped ? ` · ${skipped} skipped` : ""}
          {page === "fonts" && visible.length !== snap.rows.length && ` · ${visible.length} shown`}
        </span>
        {snap.collisions.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-1.5 text-destructive outline-none hover:underline">
                <AlertIcon className="size-4" />
                {snap.collisions.length} name collision{snap.collisions.length === 1 ? "" : "s"}: nothing can be written
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-w-xl">
              {snap.collisions.map((c) => (
                <div key={c} className="px-4 py-1 text-xs select-text">
                  {c}
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="text-muted-foreground">No name collisions</span>
        )}
        <span className={cn("min-w-0 truncate", snap.save_error ? "text-destructive" : "text-muted-foreground")}>
          {snap.save_error || (snap.revertable ? "Changes saved in ftCLI_files" : snap.source)}
        </span>
        <div className="flex-1" />
        {/* Collisions or nothing to write don't turn the button off: its dialog says what is missing. */}
        <Button
          variant="primary"
          onClick={() => setWriteOpen(true)}
          disabled={busy || isWriting}
        >
          {toWrite ? `Write ${toWrite} changed font${toWrite === 1 ? "" : "s"}…` : "Write…"}
        </Button>
      </footer>

      <FamilyDialog
        open={familyIds !== null}
        onOpenChange={(o) => !o && setFamilyIds(null)}
        count={familyIds?.length ?? 0}
        initial={familyRows.length && familyRows.every((r) => r.family === familyRows[0].family) ? familyRows[0].family : ""}
        onApply={(v) => familyIds && edit(familyIds, "family", v)}
      />
      <ValueDialog
        field={other?.field ?? null}
        rows={other ? snap.rows.filter((r) => other.ids.includes(r.id)) : EMPTY}
        onClose={() => setOther(null)}
        onApply={(v) => other && editWords(other.ids, other.field, v)}
      />
      <FamilyNamesDialog
        open={familyNamesOpen}
        onOpenChange={setFamilyNamesOpen}
        hints={snap.family_names}
        onDone={(s, text) => {
          setSnap(s)
          setMessage({ text })
        }}
        onError={showError}
      />
      <WriteDialog
        open={writeOpen}
        onOpenChange={setWriteOpen}
        snap={snap}
        count={toWrite}
        missing={
          snap.collisions.length
            ? {
                variant: "warning",
                title: `${snap.collisions.length} name collision${snap.collisions.length === 1 ? "" : "s"}`,
                text: (
                  <>
                    Nothing can be written while checked fonts would get the same names. Change the names of one of them, or uncheck it.
                    <ul className="mt-1.5 max-h-32 list-disc overflow-auto pl-4 text-xs">
                      {snap.collisions.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </>
                ),
                action: { label: "Show the fonts that collide", run: showCollisions },
              }
            : !toWrite
              ? {
                  title: "Nothing to write",
                  text: snap.rows.length ? "No checked font changes: the fonts have these names, style flags and classes already." : "The folder has no fonts.",
                }
              : null
        }
        selectedIds={selectedIds}
        selectedCount={snap.rows.filter((r) => selectedIds.includes(r.id) && r.checked && r.changed).length}
        waiting={snap.rows.filter((r) => r.checked && r.changed && inFonts.includes(r.file.replace(/\\/g, "/")))}
        onWrite={(outputDir, ids, save) =>
          write(outputDir, ids, ids ? snap.rows.filter((r) => ids.includes(r.id) && r.checked && r.changed).length : toWrite, save)
        }
        onError={showError}
      />
      <Dialog open={revertOpen} onOpenChange={setRevertOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Revert the project?</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DialogMessage>
              The rows, the styles mapping and the naming options go back to how they were when the folder was opened, in
              ftCLI_files too, and Undo starts over. Fonts already written are not touched.
            </DialogMessage>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              onClick={() => {
                setRevertOpen(false)
                setSelected(new Set())
                run(api.revert, "Project reverted")
              }}
            >
              Revert
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rebuildOpen} onOpenChange={setRebuildOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rebuild from the fonts?</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DialogMessage>
              All the rows are read again from the fonts, and the changes made to the rows go. Undo brings them back.
            </DialogMessage>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              onClick={() => {
                setRebuildOpen(false)
                setSelected(new Set())
                run(api.rebuild, "Rows rebuilt from the fonts")
              }}
            >
              Rebuild
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  )
}

/** A value picked from a menu: plain text, with a field and an arrow under the pointer. */
function ValueMenu(props: { /** What the value is (Slope): the name of the button of a font that has none. */ name: string; label: string; value: string; choices: Choice[]; onPick: (value: string) => void; onOther: () => void }) {
  return (
    <div role="gridcell" className="pr-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            aria-label={props.label ? undefined : `${props.name}: none`}
            className="flex h-7 w-full items-center justify-between gap-1 rounded-md border border-transparent px-2 text-left outline-none group-hover:border-input hover:border-input focus-visible:border-ring data-[state=open]:border-ring"
          >
            <span className="truncate">{props.label}</span>
            <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <ChoiceItems Item={DropdownMenuItem} choices={props.choices} current={new Set([props.value])} onPick={props.onPick} onOther={props.onOther} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** The choices of a menu; the current one is bold with a check mark. */
function ChoiceItems(props: {
  Item: typeof DropdownMenuItem | typeof ContextMenuItem
  choices: Choice[]
  current: Set<string>
  onPick: (value: string) => void
  /** "Other…", the last item: a value that is not in the styles mapping. */
  onOther: () => void
}) {
  const { Item } = props
  const Separator = Item === ContextMenuItem ? ContextMenuSeparator : DropdownMenuSeparator
  const one = props.current.size === 1
  return (
    <>
      {props.choices.map(([v, l], i) => {
        const isCurrent = one && props.current.has(String(v))
        return (
          <Fragment key={String(v)}>
            {i === 1 && props.choices[0][0] === "" && <Separator />}
            <Item onSelect={() => props.onPick(String(v))} className={cn("pl-7", isCurrent && "font-semibold")}>
              {isCurrent && <CheckIcon className="absolute left-2 text-primary" />}
              {l}
            </Item>
          </Fragment>
        )
      })}
      <Separator />
      <Item onSelect={props.onOther} className={cn("pl-7", one && props.current.has(OTHER) && "font-semibold")}>
        {one && props.current.has(OTHER) && <CheckIcon className="absolute left-2 text-primary" />}
        Other…
      </Item>
    </>
  )
}

function NameCell({ row: r }: { row: FontRow }) {
  const tip = [
    r.collision ? "Collides with another checked font." : "",
    ...(r.changes.length ? r.changes : ["Writing changes nothing."]),
    ...r.warnings.map((w) => `⚠ ${w}`),
    r.ps && `PostScript name: ${r.ps}`,
  ]
    .filter(Boolean)
    .join("\n")
  return (
    <div role="gridcell" className={cn("flex min-w-0 items-center gap-2 pr-4 pl-2 whitespace-nowrap", !r.checked && "opacity-60")} title={tip}>
      {r.changed && r.old !== r.new && (
        <>
          <s className="truncate text-muted-foreground decoration-muted-foreground/60">{r.old || "—"}</s>
          <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
        </>
      )}
      <span className={cn("truncate", r.changed ? "font-semibold" : "text-muted-foreground")}>{r.new}</span>
      {/* The full name stays, other names, classes or flags change: listed in the tooltip. */}
      {r.changed && r.old === r.new && (
        <span className="shrink-0 text-xs text-muted-foreground">
          {r.changes.length} other change{r.changes.length === 1 ? "" : "s"}
        </span>
      )}
      {r.collision && <Badge variant="danger">collision</Badge>}
      {!r.checked && <Badge variant="secondary">skipped</Badge>}
      {r.warnings.length > 0 && <AlertIcon className="size-3.5 shrink-0 text-attention" />}
    </div>
  )
}

function FamilyDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  count: number
  initial: string
  onApply: (value: string) => void
}) {
  const [value, setValue] = useState(props.initial)
  // Asked with no name typed: the field says so, the button stays.
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    if (!props.open) return
    setValue(props.initial)
    setAsked(false)
  }, [props.open, props.initial])
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(e) => {
            e.preventDefault()
            if (!value.trim()) return setAsked(true)
            props.onApply(value.trim())
            props.onOpenChange(false)
          }}
        >
          <DialogHeader>
            <DialogTitle>Set family</DialogTitle>
            <DialogDescription>For {props.count === 1 ? "this font" : `the ${props.count} selected fonts`}.</DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-1">
            <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="Family name" aria-label="Family name" aria-invalid={asked && !value.trim() ? true : undefined} />
            {asked && !value.trim() && (
              <span role="alert" className="text-xs text-destructive">
                Type the family name.
              </span>
            )}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button">
                Cancel
              </Button>
            </DialogClose>
            <Button variant="primary" type="submit">
              Set family
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
