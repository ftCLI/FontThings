import { Fragment, useEffect, useMemo, useRef, useState } from "react"
import {
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  columnFilteringFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type SortingState,
} from "@tanstack/react-table"
import { SearchIcon, SidebarCollapseIcon, SyncIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { gridColumns, HeaderCell, headerRowClass, useColumnWidths } from "@/components/ui/data-table"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { Input } from "@/components/ui/input"
import { api, type Details, type FontFile, type Folder } from "@/lib/api"
import { cn } from "@/lib/utils"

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
const helper = createColumnHelper<typeof features, FontFile>()
const columns = helper.columns([
  helper.accessor("family", { header: "Family", sortFn: "alphanumeric" }),
  helper.accessor("file", { header: "File", sortFn: "alphanumeric" }),
  helper.accessor("style", { header: "Style", sortFn: "alphanumeric" }),
  helper.accessor("format", { header: "Format", sortFn: "alphanumeric" }),
  helper.accessor("weight", { header: "Weight", sortFn: "basic" }),
  helper.accessor("width", { header: "Width", sortFn: "basic" }),
  helper.accessor("version", { header: "Version", sortFn: "alphanumeric" }),
  helper.accessor("glyphs", { header: "Glyphs", sortFn: "basic" }),
  helper.accessor("hinting", { header: "Hinting", sortFn: "alphanumeric" }),
])
const FILTERED = ["family", "file", "style", "format", "hinting"]
/** The columns after Family and File, and whether their values are numbers (right-aligned). */
const COLUMNS: { id: keyof FontFile; title: string; numeric?: boolean }[] = [
  { id: "style", title: "Style" },
  { id: "format", title: "Format" },
  { id: "weight", title: "Weight", numeric: true },
  { id: "width", title: "Width", numeric: true },
  { id: "version", title: "Version", numeric: true },
  { id: "glyphs", title: "Glyphs", numeric: true },
  { id: "hinting", title: "Hinting" },
]
/** The widths the columns have at first. */
const WIDTHS: Record<string, number> = { family: 180, file: 240, style: 120, format: 84, weight: 84, width: 76, version: 88, glyphs: 80, hinting: 104 }

const stored = (key: string) => localStorage.getItem(`fontthings.fonts.${key}`)
const store = (key: string, value: boolean) => localStorage.setItem(`fontthings.fonts.${key}`, value ? "1" : "0")

/** Overview: every font of the open folder, with the details of the one clicked. Writes nothing. */
export function FontsTool(props: { folder: Folder; busy: boolean; onReload: () => void }) {
  const { folder } = props
  const [filter, setFilter] = useState("")
  const [sortBy, setSortBy] = useState<{ id: string; desc: boolean }>({ id: "file", desc: false })
  const [grouped, setGrouped] = useState(() => stored("grouped") !== "0")
  useEffect(() => {
    store("grouped", grouped)
  }, [grouped])
  const [detailsOpen, setDetailsOpen] = useState(() => stored("details") !== "0")
  useEffect(() => {
    store("details", detailsOpen)
  }, [detailsOpen])
  const [focusId, setFocusId] = useState<number | null>(null)

  // Grouped, the family always sorts first so that its fonts stay under its header row.
  const sorting = useMemo<SortingState>(() => {
    const rest = sortBy.id === "file" ? [sortBy] : [sortBy, { id: "file", desc: false }]
    return grouped && sortBy.id !== "family" ? [{ id: "family", desc: false }, ...rest] : rest
  }, [sortBy, grouped])
  const table = useTable({
    features,
    columns,
    data: folder.fonts,
    getRowId: (r) => String(r.id),
    state: { sorting, globalFilter: filter },
    onSortingChange: () => {},
    onGlobalFilterChange: setFilter,
    globalFilterFn: "includesString",
    getColumnCanGlobalFilter: (c) => FILTERED.includes(c.id),
  })
  const visible = table.getRowModel().rows.map((r) => r.original)
  const focused = folder.fonts.find((f) => f.id === focusId) ?? visible[0] ?? null

  // Up and down move the focused font, as in a list.
  const list = useRef<HTMLDivElement>(null)
  const move = (step: number) => {
    if (!visible.length) return
    const at = focused ? visible.findIndex((f) => f.id === focused.id) : -1
    const next = visible[Math.min(visible.length - 1, Math.max(0, at + step))]
    setFocusId(next.id)
    list.current?.querySelector(`[data-font="${next.id}"]`)?.scrollIntoView({ block: "nearest" })
  }

  const widths = useColumnWidths("fontthings.fonts.widths", WIDTHS)
  const ids = [...(grouped ? [] : ["family"]), "file", ...COLUMNS.map((c) => c.id)]
  const template = { gridTemplateColumns: gridColumns(ids.map(widths.width)) }
  const sortHeader = (id: string, title: string, numeric = false) => (
    <HeaderCell
      key={id}
      align={numeric ? "end" : undefined}
      sorted={sortBy.id === id && (sortBy.desc ? "desc" : "asc")}
      onSort={() => setSortBy((s) => ({ id, desc: s.id === id ? !s.desc : false }))}
      resize={widths.resize(id)}
    >
      {title}
    </HeaderCell>
  )
  const grid = "grid items-center"
  const shownFamilies = new Set(visible.map((f) => f.family)).size

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <div className="relative w-80">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by file, family, style or format" className="pl-8" />
        </div>
        <ToggleSwitch className="ml-2" checked={grouped} onCheckedChange={setGrouped}>
          Group by family
        </ToggleSwitch>
        <div className="flex-1" />
        <Button disabled={props.busy} onClick={props.onReload} title="Read the fonts of the folder again">
          <SyncIcon /> Reload
        </Button>
        <Button variant={detailsOpen ? "selected" : "default"} aria-pressed={detailsOpen} onClick={() => setDetailsOpen(!detailsOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> Details
        </Button>
      </div>

      <div className="flex min-h-0 flex-1">
        <div
          ref={list}
          tabIndex={0}
          className="min-w-0 flex-1 overflow-auto outline-none"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault()
              move(e.key === "ArrowDown" ? 1 : -1)
            }
          }}
        >
          <div role="row" className={cn(grid, headerRowClass, "sticky top-0 z-10 min-w-fit")} style={template}>
            {!grouped && sortHeader("family", "Family")}
            {sortHeader("file", "File")}
            {COLUMNS.map((c) => sortHeader(c.id, c.title, c.numeric))}
          </div>
          {visible.length === 0 && <div className="px-4 py-6 text-muted-foreground">{folder.fonts.length ? "No font matches the filter." : "No fonts in this folder."}</div>}
          {visible.map((f, i) => (
            <Fragment key={f.id}>
              {grouped && (i === 0 || visible[i - 1].family !== f.family) && (
                <div className="flex h-9 min-w-fit items-center gap-2 border-b bg-muted px-3">
                  <span className="font-semibold">{f.family || "No family name"}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {visible.filter((g) => g.family === f.family).length} font{visible.filter((g) => g.family === f.family).length === 1 ? "" : "s"}
                  </span>
                </div>
              )}
              <div
                data-font={f.id}
                onClick={() => setFocusId(f.id)}
                className={cn(grid, "h-9 min-w-fit border-b hover:bg-accent", focused?.id === f.id && "bg-selection hover:bg-selection")}
                style={template}
              >
                {!grouped && <span className="truncate px-3">{f.family}</span>}
                <span className="truncate px-3" title={f.file}>
                  {f.file}
                </span>
                {COLUMNS.map((c) => (
                  <span key={c.id} className={cn("truncate px-3", c.numeric && "text-right tabular-nums", c.id === "hinting" && !f.hinting && "text-muted-foreground")}>
                    {c.id === "hinting" ? f.hinting || "none" : String(f[c.id])}
                  </span>
                ))}
              </div>
            </Fragment>
          ))}
        </div>
        {detailsOpen && focused && <DetailsPanel font={focused} />}
      </div>

      <footer className="flex h-9 shrink-0 items-center gap-5 border-t px-4 text-muted-foreground">
        <span className="tabular-nums">
          {visible.length === folder.fonts.length ? `${count(folder.fonts.length, "font")}` : `${visible.length} of ${count(folder.fonts.length, "font")}`} · {count(filter ? shownFamilies : folder.families, "family", "families")}
        </span>
        <span>Read only: this view writes nothing</span>
      </footer>
    </div>
  )
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The details of the focused font, read from its file each time. */
function DetailsPanel({ font }: { font: FontFile }) {
  const [details, setDetails] = useState<Details | null>(null)
  useEffect(() => {
    let current = true
    api
      .details(font.id)
      .then((d) => current && setDetails(d))
      .catch((e) => current && setDetails({ file: font.file, error: e instanceof Error ? e.message : String(e) }))
    return () => {
      current = false
    }
  }, [font.id, font.file])

  return (
    <aside className="w-[360px] shrink-0 overflow-y-auto border-l px-5 py-4" aria-label="Details">
      <h2 className="truncate text-base font-semibold select-text" title={font.file}>
        {font.file.split("/").pop()}
      </h2>
      <p className="text-muted-foreground">
        {font.family} {font.style} · {font.format}
      </p>
      {details?.file === font.file && details.error && <p className="mt-3 text-destructive select-text">{details.error}</p>}
      {details?.file === font.file &&
        details.sections?.map((s) => (
          <section key={s.title} className="mt-4">
            <h3 className="mb-1 text-xs font-semibold text-muted-foreground">{s.title}</h3>
            {s.lines.map(([label, value]) => (
              <div key={label} className="flex gap-3 border-b py-1.5 last:border-b-0">
                <span className="w-[38%] shrink-0 text-muted-foreground">{label}</span>
                <span className="min-w-0 break-words select-text">{value || "–"}</span>
              </div>
            ))}
          </section>
        ))}
      {details?.file === font.file && details.tables && (
        <section className="mt-4">
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Tables</h3>
          <p className="font-mono text-xs leading-5 select-text">{details.tables.join(" ")}</p>
        </section>
      )}
      {details?.file === font.file && details.features && (
        <section className="mt-4">
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Features</h3>
          <p className="font-mono text-xs leading-5 select-text">{details.features.length ? details.features.join(" ") : "none"}</p>
        </section>
      )}
    </aside>
  )
}
