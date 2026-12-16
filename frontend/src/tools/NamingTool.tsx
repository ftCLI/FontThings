import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"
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
import { ArrowDown, ArrowRight, ArrowUp, Check, ChevronDown, PanelRight, RefreshCw, RotateCcw, Undo2, Search, TriangleAlert, X } from "lucide-react"
import type { SaveChoices } from "@/components/save-options"
import type { Folder } from "@/lib/api"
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
import { WriteDialog } from "@/tools/naming/WriteDialog"
import { DetailsPanel } from "@/tools/naming/DetailsPanel"
import { FamilyNamesBanner, FamilyNamesDialog } from "@/tools/naming/FamilyNamesDialog"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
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
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"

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
const FILTERED = ["family", "file", "new", "old", "widthText", "weightText", "slopeText", "opticalText"]
const FIELDS: { id: Field; title: string; text: keyof FontRow }[] = [
  { id: "width", title: "Width", text: "widthText" },
  { id: "weight", title: "Weight", text: "weightText" },
  { id: "slope", title: "Slope", text: "slopeText" },
  { id: "optical", title: "Optical size", text: "opticalText" },
]
const EMPTY: FontRow[] = []

type Page = "fonts" | "styles" | "options"
/** The floating bar of the commands for the selected rows. */
const barTone =
  // The ghost buttons inside take the bar's colours in every state (hover, focus, open menu).
  "flex items-center gap-1 rounded-md bg-bar px-2 text-white [&_button]:text-white! [&_button]:bg-transparent! [&_button:hover]:bg-white/15! [&_button:focus-visible]:bg-white/15! [&_button[data-state=open]]:bg-white/15! [&_svg]:text-white/80!"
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
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [filter, setFilter] = useState("")
  const [onlyChanged, setOnlyChanged] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const anchor = useRef<number | null>(null)
  const [sortBy, setSortBy] = useState<{ id: string; desc: boolean }>(() => ({
    id: localStorage.getItem("fontthings.naming.grouped") === "0" ? "family" : "file",
    desc: false,
  }))
  /** The rows of the Set family dialog; null when it is closed. */
  const [familyIds, setFamilyIds] = useState<number[] | null>(null)
  const [rebuildOpen, setRebuildOpen] = useState(false)
  const [writeOpen, setWriteOpen] = useState(false)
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
  /** The font shown in the details: the last one clicked. */
  const [focusId, setFocusId] = useState<number | null>(null)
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

  const run = useCallback(async (call: () => Promise<Snapshot | null>, done?: string) => {
    setBusy(true)
    try {
      const s = await call()
      if (s) setSnap(s)
      if (done) setMessage({ text: done })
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
  useEffect(() => {
    if (!message || message.error) return
    const t = setTimeout(() => setMessage(null), 2500)
    return () => clearTimeout(t)
  }, [message])

  const data = useMemo(() => (snap ? (onlyChanged ? snap.rows.filter((r) => r.changed) : snap.rows) : EMPTY), [snap, onlyChanged])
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
    state: { sorting, globalFilter: filter },
    onSortingChange: () => {},
    onGlobalFilterChange: setFilter,
    globalFilterFn: "includesString",
    getColumnCanGlobalFilter: (c) => FILTERED.includes(c.id),
  })
  const visible = table.getRowModel().rows.map((r) => r.original)
  const selectedIds = visible.filter((r) => selected.has(r.id)).map((r) => r.id)
  const selectedRows = snap ? snap.rows.filter((r) => selectedIds.includes(r.id)) : EMPTY

  const edit = (ids: number[], field: Field | "family", value: string | number) => run(() => api.edit(ids, field, value))
  const recalc = (ids: number[], source: number) => run(() => api.recalc(ids, source), "Recalculated")
  const setChecked = (ids: number[], value: boolean) => run(() => api.setChecked(ids, value))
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
      setMessage({ text: `${errors ? "Written, with errors" : "Done"}: ${parts.join(" · ")}${errors || warnings ? " · see the log" : ""}`, error: errors })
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
      return true
    } catch (e) {
      showError(e)
      return false
    }
  }
  const setMapping = (kind: MappingKind, entries: MappingEntry[]) => attempt(() => api.setMapping(kind, entries))
  const setOptions = (options: Options) => attempt(() => api.setOptions(options))

  const clickRow = (e: React.MouseEvent, id: number) => {
    setFocusId(id)
    if ((e.target as HTMLElement).closest("button,[role=checkbox],[role=menuitem]")) return
    const ids = visible.map((r) => r.id)
    if (e.shiftKey && anchor.current !== null && ids.includes(anchor.current)) {
      const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(id)].sort((x, y) => x - y)
      setSelected(new Set(ids.slice(a, b + 1)))
      return
    }
    // A click toggles the row, as its check box does.
    anchor.current = id
    toggleSel([id], !selected.has(id))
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
        document.getElementById("filter")?.focus()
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
  const skipped = snap.rows.filter((r) => !r.checked).length
  const selSkipped = selectedRows.length > 0 && selectedRows.every((r) => !r.checked)
  const familyRows = familyIds ? snap.rows.filter((r) => familyIds.includes(r.id)) : EMPTY
  const fields = FIELDS.filter((f) => f.id !== "optical" || snap.uses_optical)
  // Grouped, the family is in the header rows; otherwise it is the first column.
  const grid = cn(
    "grid items-center",
    grouped
      ? snap.uses_optical
        ? "grid-cols-[40px_minmax(170px,1.2fr)_160px_200px_120px_150px_minmax(300px,2.4fr)]"
        : "grid-cols-[40px_minmax(170px,1.2fr)_160px_200px_120px_minmax(300px,2.6fr)]"
      : snap.uses_optical
        ? "grid-cols-[40px_minmax(170px,1.1fr)_minmax(150px,1fr)_160px_200px_120px_150px_minmax(300px,2.2fr)]"
        : "grid-cols-[40px_minmax(170px,1.1fr)_minmax(150px,1fr)_160px_200px_120px_minmax(300px,2.4fr)]",
  )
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
          className={cn(grid, "group/family h-11 items-end border-b border-b-foreground/25 pb-1.5", body.length > 0 && "mt-3")}
        >
          <div className="grid place-items-center">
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
          <div className="col-span-full col-start-2 flex items-baseline gap-2.5">
            <span className={cn("text-[15px] font-semibold", !family && "font-normal text-muted-foreground italic")}>
              {family || "No family"}
            </span>
            <span className="text-xs text-muted-foreground">
              {group.length} font{group.length === 1 ? "" : "s"}
            </span>
            <button
              className="text-xs text-accent-text opacity-0 outline-none group-hover/family:opacity-100 hover:underline focus-visible:opacity-100"
              onClick={() => setFamilyIds(group.map((x) => x.id))}
            >
              Rename…
            </button>
          </div>
        </div>,
      )
    }
    const isSel = selected.has(r.id)
    body.push(
      <div
        key={r.id}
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
          "group h-9 border-b border-l-2 border-l-transparent hover:bg-muted/60",
          isSel && "border-l-primary bg-selection hover:bg-selection",
        )}
      >
        <div className="grid place-items-center">
          <Checkbox
            checked={isSel}
            onCheckedChange={(v) => {
              anchor.current = r.id
              toggleSel([r.id], v === true)
            }}
            aria-label="Select this font"
          />
        </div>
        <div className={cn("truncate pr-3", !r.checked && "text-muted-foreground")} title={r.path}>
          {r.file}
        </div>
        {!grouped && (
          <div className="pr-2">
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
            label={String(r[f.text]) || (f.id === "slope" ? "" : "—")}
            value={String(r[f.id])}
            choices={snap.choices[f.id]}
            onPick={(v) => edit(targets(r.id), f.id, f.id === "width" || f.id === "weight" ? Number(v) : v)}
          />
        ))}
        <NameCell row={r} />
      </div>,
    )
  }

  const barBody = (
    <>
      <span className="px-2 font-semibold whitespace-nowrap">{selectedIds.length} selected</span>
      <Button variant="ghost" size="sm" onClick={() => setFamilyIds(selectedIds)}>
        Family…
      </Button>
      {fields.map((f) => (
        <DropdownMenu key={f.id}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className={cn(!common(f.id) && "text-muted-foreground")}>
              {common(f.id) ?? f.title} <ChevronDown className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <ChoiceItems
              Item={DropdownMenuItem}
              choices={snap.choices[f.id]}
              current={new Set(selectedRows.map((r) => String(r[f.id])))}
              onPick={(v) => edit(selectedIds, f.id, f.id === "width" || f.id === "weight" ? Number(v) : v)}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm">
            Recalculate <ChevronDown className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {snap.choices.recalc.map(([v, l]) => (
            <DropdownMenuItem key={v} onSelect={() => recalc(selectedIds, Number(v))}>
              From {fromLabel(l)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="ghost" size="sm" onClick={() => setChecked(selectedIds, selSkipped)}>
        {selSkipped ? "Write again" : "Don't write"}
      </Button>
      <div className="flex-1" />
      <Button
        variant="ghost"
        size="sm"
        className="text-muted-foreground"
        onClick={() => setSelected(new Set())}
        title="Clear selection"
        aria-label="Clear selection"
      >
        <X />
        {!detailsOpen && " Clear selection"}
      </Button>
    </>
  )
  return (
    <div className="relative flex h-full flex-col">
      {props.nav &&
        createPortal(
        <nav className="ml-3 flex shrink-0 gap-5 self-stretch whitespace-nowrap" aria-label="Naming pages">
          {(
            [
              ["fonts", "Fonts", snap.rows.length],
              ["styles", "Styles", null],
              ["options", "Naming options", null],
            ] as const
          ).map(([id, title, count]) => (
            <button
              key={id}
              onClick={() => setPage(id)}
              className={cn(
                "-mb-px flex items-center gap-1.5 border-b-2 pb-0.5 outline-none hover:text-foreground focus-visible:text-foreground",
                page === id ? "border-tab font-medium text-foreground" : "border-transparent text-muted-foreground",
              )}
            >
              {/* The medium weight of the open page is reserved, so the tabs never move. */}
              <span className="grid">
                <span className="invisible col-start-1 row-start-1 font-medium" aria-hidden>
                  {title}
                </span>
                <span className="col-start-1 row-start-1">{title}</span>
              </span>
              {count !== null && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
            </button>
          ))}
        </nav>,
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
        <details className="mx-4 mt-2 rounded-md border border-destructive/30 px-3 py-1.5 text-xs text-destructive">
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
          <div className="flex h-12 shrink-0 items-center gap-2 px-4">
            <div className="relative w-full min-w-40 max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="filter"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter by file, family or name"
                className="h-8 pl-8"
              />
            </div>
            <Button variant={onlyChanged ? "selected" : "outline"} size="sm" onClick={() => setOnlyChanged((v) => !v)}>
              Only changed
            </Button>
            <Button
              variant={grouped ? "selected" : "outline"}
              size="sm"
              onClick={() => {
                setSortBy({ id: grouped ? "family" : "file", desc: false })
                setGrouped(!grouped)
              }}
            >
              Group by family
            </Button>
            <div className="flex-1" />
            {/* The selected fonts, or every font shown when none is selected. */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={!visible.length} title="Recalculate width, weight and slope from a name of the fonts">
                  <RefreshCw /> Recalculate from <ChevronDown className="text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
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
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRebuildOpen(true)}
              disabled={isWriting}
              title="Read the fonts again and start the rows over"
            >
              <RotateCcw /> Rebuild from fonts
            </Button>
            <Button
              variant={detailsOpen ? "selected" : "outline"}
              size="sm"
              onClick={() => setDetailsOpen((v) => !v)}
              title="Show or hide the details of the font clicked last (Ctrl+I)"
            >
              <PanelRight /> Details
            </Button>
          </div>
          {/* The commands for the selected rows float over the bottom of the table. */}
          {selectedIds.length > 0 && (
            // Centred on the table, not on the window, when the details take the right side, and
            // never wider than the table.
            <div
              className="pointer-events-none absolute bottom-16 left-0 z-40 flex justify-center px-4"
              style={{ right: detailsOpen ? 400 : 0 }}
            >
              <div className={cn(barTone, "pointer-events-auto h-11 max-w-full overflow-x-auto rounded-lg shadow-xl")}>
                {barBody}
              </div>
            </div>
          )}

          <div className="flex min-h-0 flex-1">
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <main className="min-h-0 min-w-0 flex-1 overflow-auto border-y">
                  <div className={cn("min-w-[960px]", selectedIds.length > 0 && "pb-20")}>
                    <div className={cn(grid, "sticky top-0 z-20 h-9 border-b bg-muted font-semibold text-muted-foreground")}>
                      <div className="grid place-items-center">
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
                      {["file", ...(grouped ? [] : ["family"]), ...fields.map((f) => f.id), "new"].map((id) => {
                        const active = sortBy.id === id
                        const Arrow = sortBy.desc ? ArrowDown : ArrowUp
                        return (
                          <button
                            key={id}
                            className={cn(
                              "flex items-center gap-1 text-left hover:text-foreground",
                              id !== "file" && id !== "new" && "pl-2",
                              active && "text-foreground",
                            )}
                            onClick={() => setSortBy({ id, desc: active ? !sortBy.desc : false })}
                          >
                            {String(table.getColumn(id)!.columnDef.header)}
                            {active && <Arrow className="size-3" />}
                          </button>
                        )
                      })}
                    </div>
                    {body}
                    {!visible.length && <div className="p-10 text-center text-muted-foreground">No font matches the filter.</div>}
                  </div>
                </main>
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
                          current={new Set(selectedRows.map((r) => String(r[f.id])))}
                          onPick={(v) => edit(selectedIds, f.id, f.id === "width" || f.id === "weight" ? Number(v) : v)}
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
                rowId={focusId !== null && snap.rows.some((r) => r.id === focusId) ? focusId : (selectedIds[0] ?? null)}
                onClose={() => setDetailsOpen(false)}
              />
            )}
          </div>
        </>
      )}

      <footer className={cn("flex items-center gap-4 px-4 py-2.5", page !== "fonts" && "border-t")}>
        <span className="text-muted-foreground">
          {toWrite} changed to write{skipped ? ` · ${skipped} skipped` : ""}
          {page === "fonts" && visible.length !== snap.rows.length && ` · ${visible.length} shown`}
        </span>
        {snap.collisions.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-1.5 text-destructive outline-none hover:underline">
                <TriangleAlert className="size-4" />
                {snap.collisions.length} name collision{snap.collisions.length === 1 ? "" : "s"}: nothing can be written
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-w-xl">
              {snap.collisions.map((c) => (
                <div key={c} className="px-2 py-1 text-xs select-text">
                  {c}
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="text-muted-foreground">No name collisions</span>
        )}
        <span className={cn(snap.save_error ? "text-destructive" : "text-muted-foreground")}>
          {snap.save_error || (snap.revertable ? "Changes saved in ftCLI_files" : snap.source)}
        </span>
        <div className="flex-1" />
        <Button
          variant="outline"
          onClick={() => setRevertOpen(true)}
          disabled={busy || isWriting || !snap.revertable}
          title="Put the project back as it was when the folder was opened"
        >
          <Undo2 /> Revert…
        </Button>
        <Button
          onClick={() => setWriteOpen(true)}
          disabled={busy || isWriting || !toWrite || snap.collisions.length > 0}
          title={snap.collisions.length ? "Solve the name collisions first." : !toWrite ? "Nothing to write." : undefined}
        >
          Write {toWrite} changed font{toWrite === 1 ? "" : "s"}…
        </Button>
      </footer>

      <FamilyDialog
        open={familyIds !== null}
        onOpenChange={(o) => !o && setFamilyIds(null)}
        count={familyIds?.length ?? 0}
        initial={familyRows.length && familyRows.every((r) => r.family === familyRows[0].family) ? familyRows[0].family : ""}
        onApply={(v) => familyIds && edit(familyIds, "family", v)}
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
        selectedIds={selectedIds}
        selectedCount={snap.rows.filter((r) => selectedIds.includes(r.id) && r.checked && r.changed).length}
        onWrite={(outputDir, ids, save) =>
          write(outputDir, ids, ids ? snap.rows.filter((r) => ids.includes(r.id) && r.checked && r.changed).length : toWrite, save)
        }
        onError={showError}
      />
      <Dialog open={revertOpen} onOpenChange={setRevertOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Revert the project?</DialogTitle>
            <DialogDescription>
              The rows, the styles mapping and the naming options go back to how they were when the folder was opened, in
              ftCLI_files too. Fonts already written are not touched.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button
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
            <DialogDescription>
              All the rows are read again from the fonts. The changes made to the rows are lost.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button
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

      {message && (
        <div
          role="status"
          className={cn(
            "absolute bottom-16 left-1/2 z-50 flex max-w-xl -translate-x-1/2 items-center gap-3 rounded-md px-4 py-2 shadow-lg",
            message.error ? "bg-destructive text-white" : "bg-foreground text-background",
          )}
        >
          <span className="select-text">{message.text}</span>
          {message.error && (
            <button onClick={() => setMessage(null)} aria-label="Close">
              <X className="size-4" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** A value picked from a menu: plain text, with a field and an arrow under the pointer. */
function ValueMenu(props: { label: string; value: string; choices: Choice[]; onPick: (value: string) => void }) {
  return (
    <div className="pr-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="flex h-7 w-full items-center justify-between gap-1 rounded-md border border-transparent px-2 text-left outline-none group-hover:border-input hover:border-input focus-visible:border-ring data-[state=open]:border-ring">
            <span className="truncate">{props.label}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <ChoiceItems Item={DropdownMenuItem} choices={props.choices} current={new Set([props.value])} onPick={props.onPick} />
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
}) {
  const { Item } = props
  const one = props.current.size === 1
  return (
    <>
      {props.choices.map(([v, l], i) => {
        const isCurrent = one && props.current.has(String(v))
        return (
          <Fragment key={String(v)}>
            {i === 1 && props.choices[0][0] === "" && <div role="separator" className="-mx-1 my-1 h-px bg-border" />}
            <Item onSelect={() => props.onPick(String(v))} className={cn("pl-7", isCurrent && "font-semibold")}>
              {isCurrent && <Check className="absolute left-2 text-primary" />}
              {l}
            </Item>
          </Fragment>
        )
      })}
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
    <div className={cn("flex min-w-0 items-center gap-2 pr-4 whitespace-nowrap", !r.checked && "opacity-60")} title={tip}>
      {r.changed && r.old !== r.new && (
        <>
          <s className="truncate text-muted-foreground decoration-muted-foreground/60">{r.old || "—"}</s>
          <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
        </>
      )}
      <span className={cn("truncate", r.changed ? "font-semibold" : "text-muted-foreground")}>{r.new}</span>
      {/* The full name stays, other names, classes or flags change: listed in the tooltip. */}
      {r.changed && r.old === r.new && (
        <span className="shrink-0 text-xs text-muted-foreground">
          {r.changes.length} other change{r.changes.length === 1 ? "" : "s"}
        </span>
      )}
      {r.collision && <Badge variant="destructive">collision</Badge>}
      {!r.checked && <Badge variant="outline">skipped</Badge>}
      {r.warnings.length > 0 && <TriangleAlert className="size-3.5 shrink-0 text-amber-600" />}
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
  useEffect(() => {
    if (props.open) setValue(props.initial)
  }, [props.open, props.initial])
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (value.trim()) props.onApply(value.trim())
            props.onOpenChange(false)
          }}
        >
          <DialogHeader>
            <DialogTitle>Set family</DialogTitle>
            <DialogDescription>For {props.count === 1 ? "this font" : `the ${props.count} selected fonts`}.</DialogDescription>
          </DialogHeader>
          <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="Family name" />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!value.trim()}>
              Set family
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
