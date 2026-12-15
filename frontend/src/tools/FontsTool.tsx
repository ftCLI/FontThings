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
import { ArrowDown, ArrowUp, PanelRight, RefreshCw, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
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

  const sortHeader = (id: string, title: string, numeric = false) => (
    <button
      key={id}
      onClick={() => setSortBy((s) => ({ id, desc: s.id === id ? !s.desc : false }))}
      className={cn("flex items-center gap-1 truncate px-3 text-left outline-none hover:text-foreground", numeric && "justify-end")}
    >
      {title}
      {sortBy.id === id && (sortBy.desc ? <ArrowDown className="size-3.5 shrink-0" /> : <ArrowUp className="size-3.5 shrink-0" />)}
    </button>
  )
  const grid = cn(
    "grid items-center",
    grouped
      ? "grid-cols-[minmax(200px,2fr)_minmax(100px,1.2fr)_84px_70px_60px_76px_70px_104px]"
      : "grid-cols-[minmax(120px,1fr)_minmax(180px,1.6fr)_minmax(90px,1fr)_84px_70px_60px_76px_70px_104px]",
  )
  const shownFamilies = new Set(visible.map((f) => f.family)).size

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <div className="relative w-80">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by file, family, style or format" className="h-8 pl-8" />
        </div>
        <Button variant={grouped ? "selected" : "outline"} size="sm" aria-pressed={grouped} onClick={() => setGrouped(!grouped)}>
          Group by family
        </Button>
        <div className="flex-1" />
        <Button variant="outline" size="sm" disabled={props.busy} onClick={props.onReload} title="Read the fonts of the folder again">
          <RefreshCw /> Reload
        </Button>
        <Button variant={detailsOpen ? "selected" : "outline"} size="sm" aria-pressed={detailsOpen} onClick={() => setDetailsOpen(!detailsOpen)}>
          <PanelRight /> Details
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
          <div className={cn(grid, "sticky top-0 z-10 h-9 min-w-fit border-b bg-background font-medium text-muted-foreground")}>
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
      <h2 className="truncate text-[15px] font-semibold select-text" title={font.file}>
        {font.file.split("/").pop()}
      </h2>
      <p className="text-muted-foreground">
        {font.family} {font.style} · {font.format}
      </p>
      {details?.file === font.file && details.error && <p className="mt-3 text-destructive select-text">{details.error}</p>}
      {details?.file === font.file &&
        details.sections?.map((s) => (
          <section key={s.title} className="mt-4">
            <h3 className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{s.title}</h3>
            {s.lines.map(([label, value]) => (
              <div key={label} className="flex gap-3 border-b py-1.5 last:border-b-0">
                <span className="w-[46%] shrink-0 text-muted-foreground">{label}</span>
                <span className="min-w-0 break-words select-text">{value || "–"}</span>
              </div>
            ))}
          </section>
        ))}
      {details?.file === font.file && details.tables && (
        <section className="mt-4">
          <h3 className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Tables</h3>
          <p className="font-mono text-xs leading-5 select-text">{details.tables.join(" ")}</p>
        </section>
      )}
      {details?.file === font.file && details.features && (
        <section className="mt-4">
          <h3 className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Features</h3>
          <p className="font-mono text-xs leading-5 select-text">{details.features.length ? details.features.join(" ") : "none"}</p>
        </section>
      )}
    </aside>
  )
}
