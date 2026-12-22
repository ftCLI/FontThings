import { useCallback, useEffect, useMemo, useState } from "react"
import { AlertIcon, CheckCircleIcon, SidebarCollapseIcon, UnfoldIcon, XCircleIcon, XIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogMessage, DialogTitle } from "@/components/ui/dialog"
import { FontCell, FontTable, nextSort, useFontTable, type FontGroup } from "@/components/font-table"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { JobBar } from "@/components/job-bar"
import { NumberField, limitsText } from "@/components/number-field"
import { ChoiceField, FormField } from "@/components/form-field"
import { FontFilters, useFontView } from "@/components/font-view"
import { UndoRedo } from "@/components/undo-redo"
import { OutputTarget, SaveChoicesFields, useSaveChoices, type SaveChoices } from "@/components/save-options"
import {
  api,
  type FontFile,
  type Folder,
  type MetricsFamily,
  type MetricsFont,
  type MetricsGlyphs,
  type MetricsReport,
  type MetricsSource,
  type MetricsState,
  type MetricsValues,
} from "@/lib/api"
import { cn } from "@/lib/utils"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const percent = (n: number | null | undefined) => (n === null || n === undefined ? "" : `${Math.round(n * 100)}%`)
const joinPath = (folder: string, name: string) => folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name

type Planned = Extract<MetricsFont, { status: "change" | "ok" }>
const planned = (p: MetricsFont | undefined): p is Planned => p !== undefined && p.status !== "error"

/** The columns of values: each shows the value now and, when writing changes it, the new one. */
type ValueKey = "line_height" | "ascender" | "descender" | "line_gap" | "win_ascent" | "win_descent"
const VALUE_COLUMNS: { id: ValueKey; title: string; width: number; tip: string }[] = [
  { id: "line_height", title: "Line height", width: 104, tip: "Typo ascender − descender + line gap, as a share of the em" },
  { id: "ascender", title: "Ascender", width: 112, tip: "Typo and hhea ascender (OS/2.sTypoAscender, hhea.ascent)" },
  { id: "descender", title: "Descender", width: 112, tip: "Typo and hhea descender (OS/2.sTypoDescender, hhea.descent)" },
  { id: "line_gap", title: "Line gap", width: 100, tip: "Typo and hhea line gap (OS/2.sTypoLineGap, hhea.lineGap)" },
  { id: "win_ascent", title: "Win ascent", width: 112, tip: "OS/2.usWinAscent: Windows clips what is higher" },
  { id: "win_descent", title: "Win descent", width: 116, tip: "OS/2.usWinDescent: Windows clips what is lower" },
]
type SortKey = "file" | ValueKey
const COLUMNS: { id: SortKey; title: string; width: number; numeric?: boolean; tip?: string }[] = [
  { id: "file", title: "File", width: 240 },
  ...VALUE_COLUMNS.map((c) => ({ ...c, numeric: true })),
]

/** A value of a font now and after: typo and hhea together when they agree, else typo alone with the hhea one in the tooltip. */
function valueOf(v: MetricsValues, key: ValueKey, upm: number): { text: string; title?: string } {
  const pair = (typo: number, hhea: number) => (typo === hhea ? { text: String(typo) } : { text: String(typo), title: `hhea ${hhea}` })
  switch (key) {
    case "line_height":
      return { text: percent((v.typo_ascender - v.typo_descender + v.typo_line_gap) / upm) }
    case "ascender":
      return pair(v.typo_ascender, v.hhea_ascender)
    case "descender":
      return pair(v.typo_descender, v.hhea_descender)
    case "line_gap":
      return pair(v.typo_line_gap, v.hhea_line_gap)
    case "win_ascent":
      return { text: String(v.win_ascent) }
    case "win_descent":
      return { text: String(v.win_descent) }
  }
}

function sortValue(p: MetricsFont | undefined, key: ValueKey): number {
  if (!planned(p)) return -Infinity
  const v = p.metrics
  if (key === "line_height") return p.line_height ?? 0
  return { ascender: v.typo_ascender, descender: v.typo_descender, line_gap: v.typo_line_gap, win_ascent: v.win_ascent, win_descent: v.win_descent }[key]
}

/** A value, as Fonts shows an edit that waits: "old → new" when it changes. */
function Change(props: { now: { text: string; title?: string }; after: { text: string; title?: string } }) {
  const { now, after } = props
  const title = [now.title && `Now: ${now.title}`, after.title && `After: ${after.title}`].filter(Boolean).join("\n") || undefined
  if (now.text === after.text && now.title === after.title)
    return (
      <span className="truncate font-mono text-xs" title={title}>
        {after.text}
      </span>
    )
  return (
    <span className="flex min-w-0 items-center justify-end gap-1" title={title}>
      <span className="truncate font-mono text-xs text-muted-foreground">{now.text}</span>
      <span className="text-muted-foreground">→</span>
      <span className="truncate font-mono text-xs font-semibold text-primary">{after.text}</span>
    </span>
  )
}

/** Vertical metrics: `ftcli fix vertical-metrics` on the families of the open folder, with what each font gets before it is written. */
export function MetricsTool(props: { folder: Folder; onChanged: () => void; onShowLog: () => void }) {
  const { folder, onChanged, onShowLog } = props
  const [state, setState] = useState<MetricsState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const view = useFontView()
  const [onlyChanging, setOnlyChanging] = useState(() => localStorage.getItem("fontthings.metrics.only") === "1")
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.metrics.panel-open") !== "0")
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.metrics.panel-open", open ? "1" : "0")
  }
  const [sortBy, setSortBy] = useState<{ id: SortKey; desc: boolean }>({ id: "file", desc: false })
  const [writeOpen, setWriteOpen] = useState(false)
  const [toast, setToast] = useState<{ text: string; error: boolean; undo: boolean } | null>(null)
  const job = state?.job
  const running = Boolean(job?.running)

  const call = useCallback(async (fn: () => Promise<MetricsState>) => {
    try {
      setState(await fn())
      setError(null)
    } catch (e) {
      setError(message(e))
    }
  }, [])

  /** Undo and Redo of the last write over the fonts: the folder is read again. */
  const travel = async (back: boolean) => {
    setToast(null)
    await call(back ? api.metricsUndo : api.metricsRedo)
    onChanged()
    // The fonts put back are measured again.
    api.metricsMeasure().then(setState).catch((e) => setError(message(e)))
  }

  // Every font is measured when the tool opens, and the ones that change after (written by another tool, or reloaded).
  const fontsKey = folder.fonts.map((f) => `${f.file}:${f.version}:${f.glyphs}`).join("\n")
  useEffect(() => {
    api.metricsMeasure().then(setState).catch((e) => setError(message(e)))
  }, [folder.path, fontsKey])

  // While fonts are measured or written, ask for the progress; when a write ends, say how it went.
  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      const s = await api.metricsState()
      setState(s)
      if (!s.job?.running) {
        if (s.job?.kind === "write") {
          onChanged()
          if (s.report) setToast(outcome(s.report))
          // The fonts written over are measured again.
          api.metricsMeasure().then(setState).catch((e) => setError(message(e)))
        } else if (!s.plan && !s.job?.cancelled) {
          // Fonts changed while they were measured (an Undo): the ones left are measured now.
          api.metricsMeasure().then(setState).catch((e) => setError(message(e)))
        }
      }
    }, 250)
    return () => clearInterval(timer)
  }, [running, onChanged])

  useEffect(() => {
    if (!toast || toast.error) return
    const timer = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(timer)
  }, [toast])

  const plan = state?.plan ?? null
  const planOf = useCallback((id: number) => plan?.fonts[String(id)], [plan])
  const changes = useCallback((id: number) => planOf(id)?.status === "change", [planOf])

  const byId = useMemo(() => new Map(folder.fonts.map((f) => [f.id, f])), [folder.fonts])
  const shown = useMemo(() => {
    const dir = sortBy.desc ? -1 : 1
    return folder.fonts
      .filter((f) => !onlyChanging || changes(f.id))
      .filter(view.matches)
      .sort((a, b) => {
        const by =
          sortBy.id === "file"
            ? a.file.localeCompare(b.file, undefined, { numeric: true })
            : sortValue(planOf(a.id), sortBy.id) - sortValue(planOf(b.id), sortBy.id)
        return dir * by || a.file.localeCompare(b.file)
      })
  }, [folder.fonts, view.matches, onlyChanging, changes, sortBy, planOf])

  // The families, in the order of the plan, with their fonts shown: the rows of the table.
  const groups = useMemo(() => {
    if (!plan) return [{ family: null as MetricsFamily | null, fonts: shown }]
    const ids = new Set(shown.map((f) => f.id))
    const order = new Map(shown.map((f, i) => [f.id, i]))
    const found = plan.families
      .map((family) => ({ family: family as MetricsFamily | null, fonts: family.fonts.filter((id) => ids.has(id)).sort((a, b) => order.get(a)! - order.get(b)!).map((id) => byId.get(id)!) }))
      .filter((g) => g.fonts.length)
    const unmeasured = shown.filter((f) => !planned(planOf(f.id)))
    if (unmeasured.length) found.push({ family: null, fonts: unmeasured })
    return found
  }, [plan, shown, byId, planOf])
  const rows = useMemo(() => groups.flatMap((g) => g.fonts), [groups])

  const table = useFontTable({ all: folder.fonts, rows })
  const { focused, selectedIds } = table
  const focusedPlan = focused ? planOf(focused.id) : undefined
  const focusedFamily = plan?.families.find((f) => planned(focusedPlan) && f.key === focusedPlan.family) ?? null

  // Written: the selected fonts that change, or with none selected all those shown that change.
  const chosen = (selectedIds.length ? selectedIds : rows.map((f) => f.id)).filter(changes)

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">{error ?? "Reading the fonts…"}</div>
  const writeLabel = `Write ${plural(chosen.length, "font")}`
  const method = state.methods.find((m) => m.id === state.options.method)

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <span className="shrink-0 text-muted-foreground">Method</span>
        <div className="segmented" role="radiogroup" aria-label="Method">
          {state.methods.map((m) => (
            <button key={m.id} role="radio" aria-checked={m.id === state.options.method} data-on={m.id === state.options.method} disabled={running} title={m.help} onClick={() => m.id !== state.options.method && call(() => api.metricsSetOption("method", m.id))}>
              <span>
                <span data-text={m.title}>{m.title}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="mx-2 h-5 w-px shrink-0 bg-border" />
        <FontFilters fonts={folder.fonts} />
        <ToggleSwitch
          className="ml-2"
          checked={onlyChanging}
          onCheckedChange={(v) => {
            setOnlyChanging(v)
            localStorage.setItem("fontthings.metrics.only", v ? "1" : "0")
          }}
        >
          Only changing
        </ToggleSwitch>
        <div className="flex-1" />
        {/* In a narrow window the buttons keep only their icon, so that the row fits. */}
        <UndoRedo undo={state.undo} redo={state.redo} disabled={running && job?.kind === "write"} onTravel={(back) => void travel(back)} narrow="max-[1439px]:hidden" />
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Details" title="The values of the font shown, its family and the options (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="max-[1439px]:hidden">Details</span>
        </Button>
      </div>
      {error && (
        <div className="flex items-center gap-2 border-b border-danger-border bg-danger-muted px-4 py-2 text-destructive">
          <span className="flex-1 select-text">{error}</span>
          <Button variant="invisible" size="sm" onClick={() => setError(null)} aria-label="Dismiss">
            <XIcon />
          </Button>
        </div>
      )}
      {job?.running && (
        <JobBar
          doing={job.kind === "measure" ? "Measuring" : "Writing"}
          job={job}
          stop={
            job.kind === "measure"
              ? { title: "Stop measuring?", kept: "The fonts measured so far are kept: the others are measured when the tool opens again.", current: "", left: "", button: "Stop" }
              : { title: "Stop writing?", kept: "The fonts already saved stay.", current: "The one being written is finished first.", left: "{n} are not written.", button: "Stop" }
          }
          onPause={(paused) => call(() => api.metricsPause(paused))}
          onStop={() => call(api.metricsCancel)}
        />
      )}

      <div className="flex min-h-0 flex-1">
        <FontTable
          table={table}
          columns={COLUMNS}
          widthsKey="fontthings.metrics.widths"
          sort={sortBy}
          onSort={(id) => setSortBy((s) => nextSort(s, id as SortKey))}
          commands={
            <Button variant="invisible" className="shrink-0" disabled={running || !chosen.length} onClick={() => setWriteOpen(true)}>
              <UnfoldIcon /> {writeLabel}…
            </Button>
          }
          groups={plan ? groups.map((g) => familyGroup(g.family, g.fonts, g.fonts.filter((f) => changes(f.id)).length)) : undefined}
          cells={(f) => <FontCells font={f} plan={planOf(f.id)} />}
          onOpen={() => showPanel(true)}
          empty={
            <>
              {folder.fonts.length ? (onlyChanging && plan ? "No font shown: the metrics of every font shown are already these." : "No font shown.") : "The folder has no fonts."}{" "}
              {folder.fonts.length > 0 && (
                <button
                  className="text-primary hover:underline"
                  onClick={() => {
                    view.clearFilters()
                    setOnlyChanging(false)
                    localStorage.setItem("fontthings.metrics.only", "0")
                  }}
                >
                  Show every font
                </button>
              )}
            </>
          }
        />
        {panelOpen && (
          <MetricsPanel
            state={state}
            font={focused}
            plan={focusedPlan}
            family={focusedFamily}
            running={running}
            onOption={(name, value) => call(() => api.metricsSetOption(name, value))}
            onManual={(family, name, value) => call(() => api.metricsSetManual(family, name, value))}
            onReset={() => call(api.metricsReset)}
          />
        )}
      </div>

      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground">
          {!plan
            ? `${state.measured} of ${plural(folder.fonts.length, "font")} measured`
            : `${plural(chosen.length, "font")} ${selectedIds.length ? "selected" : "shown"} ${chosen.length === 1 ? "changes" : "change"} · ${method?.title ?? ""}`}
        </span>
        <div className="flex-1" />
        <Button variant="primary" disabled={running || !chosen.length} onClick={() => setWriteOpen(true)}>
          <UnfoldIcon /> {writeLabel}…
        </Button>
      </footer>

      {toast && (
        <div
          role="status"
          className={cn(
            "absolute bottom-16 left-1/2 z-50 flex max-w-xl -translate-x-1/2 items-center gap-3 rounded-md px-4 py-2 shadow-[var(--floating-shadow)]",
            toast.error ? "bg-danger-emphasis text-white" : "bg-bar text-white",
          )}
        >
          <span className="select-text">{toast.text}</span>
          {toast.undo && (
            <button className="shrink-0 rounded-sm font-semibold underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-white" onClick={() => void travel(true)}>
              Undo
            </button>
          )}
          {toast.error && (
            <>
              <button
                className="shrink-0 rounded-sm font-semibold underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-white"
                onClick={() => {
                  setToast(null)
                  onShowLog()
                }}
              >
                Show log
              </button>
              <button onClick={() => setToast(null)} aria-label="Close">
                <XIcon className="size-4" />
              </button>
            </>
          )}
        </div>
      )}

      <WriteDialog
        open={writeOpen}
        onOpenChange={setWriteOpen}
        folder={folder}
        fontIds={chosen}
        method={method?.title ?? ""}
        onWrite={(outputDir, save) => {
          setWriteOpen(false)
          call(() => api.metricsWrite(chosen, outputDir, save.reorderTables, save.stamp))
        }}
        onError={setError}
      />
    </div>
  )
}

/** The row of a family: its name, its fonts, how many change; its check box selects them all. */
function familyGroup(family: MetricsFamily | null, fonts: FontFile[], changing: number): FontGroup<FontFile> {
  return {
    key: family?.key ?? "-",
    fonts,
    label: `Select ${family?.name ?? "the fonts not measured"}`,
    title: <span className="truncate font-semibold">{family ? family.name || "No family name" : "Not measured"}</span>,
    note: (
      <>
        {plural(fonts.length, "font")}
        {family && ` · ${changing ? `${changing} to change` : "nothing to change"}`}
        {family && Object.keys(family.manual).length > 0 && " · values chosen by hand"}
      </>
    ),
  }
}

/** The cells of a font: its file, with what is wrong with it, and its values now and after. */
function FontCells({ font: f, plan: p }: { font: FontFile; plan: MetricsFont | undefined }) {
  const warnings = planned(p) ? p.notes.filter((n) => n.level === "warning") : []
  return (
    <>
      <FontCell header className="flex min-w-0 items-center gap-1.5 px-3">
        <span className={cn("truncate", planned(p) && p.status === "ok" && "text-muted-foreground")} title={f.file}>
          {f.file}
        </span>
        {warnings.length > 0 && (
          <span className="grid shrink-0 place-items-center text-attention" role="img" aria-label="Warnings" title={warnings.map((n) => n.text).join("\n")}>
            <AlertIcon />
          </span>
        )}
        {p?.status === "error" && (
          <span className="grid shrink-0 place-items-center text-destructive" role="img" aria-label="Error" title={p.error}>
            <XCircleIcon />
          </span>
        )}
      </FontCell>
      {VALUE_COLUMNS.map((c) => (
        <FontCell key={c.id} className="flex min-w-0 justify-end px-3 tabular-nums">
          {planned(p) ? <Change now={valueOf(p.current, c.id, p.upm)} after={valueOf(p.metrics, c.id, p.upm)} /> : <span className="text-muted-foreground">–</span>}
        </FontCell>
      ))}
    </>
  )
}

/** Where an extreme of the family comes from: "Agrave in Font-Bold.ttf (Black)". */
function sourceText(s: MetricsSource) {
  const where = s.instance || (s.location ? Object.entries(s.location).map(([tag, v]) => `${tag} ${v}`).join(", ") : "")
  return { glyph: s.glyph, file: s.file, where }
}

const VALUE_ROWS: { key: keyof MetricsValues; label: string; field: string }[] = [
  { key: "typo_ascender", label: "Typo ascender", field: "OS/2.sTypoAscender" },
  { key: "typo_descender", label: "Typo descender", field: "OS/2.sTypoDescender" },
  { key: "typo_line_gap", label: "Typo line gap", field: "OS/2.sTypoLineGap" },
  { key: "hhea_ascender", label: "hhea ascender", field: "hhea.ascent" },
  { key: "hhea_descender", label: "hhea descender", field: "hhea.descent" },
  { key: "hhea_line_gap", label: "hhea line gap", field: "hhea.lineGap" },
  { key: "win_ascent", label: "Win ascent", field: "OS/2.usWinAscent" },
  { key: "win_descent", label: "Win descent", field: "OS/2.usWinDescent" },
]

/** The font clicked (its values now and after, the notes), its family (where the values come from, the ones chosen by hand) and the options. */
function MetricsPanel(props: {
  state: MetricsState
  font: FontFile | null
  plan: MetricsFont | undefined
  family: MetricsFamily | null
  running: boolean
  onOption: (name: string, value: unknown) => void
  onManual: (family: string, name: string, value: number | null) => void
  onReset: () => void
}) {
  const { state, font, plan: p, family } = props
  const [width, setWidth] = usePanelWidth("fontthings.metrics.panel")
  const options = state.options
  const gf = options.method === "gf"
  const changed = JSON.stringify(options) !== JSON.stringify(state.defaults) || Object.keys(state.commands).length > 1
  const command = (family && state.commands[family.key]) ?? state.commands["*"]
  const manualOf = (name: "ascender" | "descender" | "line_gap") => family?.manual[name] ?? null
  return (
    <aside className="relative max-w-[50%] shrink-0 border-l" style={{ width }} aria-label="Vertical metrics">
      <PanelResizer width={width} onResize={setWidth} />
      <div className="h-full overflow-y-auto px-5 py-4">
        {font && (
          <section className="mb-4 border-b pb-4">
            <h2 className="truncate text-base font-semibold select-text" title={font.file}>
              {font.file}
            </h2>
            <p className="mt-1 text-muted-foreground">
              {font.format} · {font.family} {font.style} · {font.upm} UPM
            </p>
            {p?.status === "error" && (
              <p className="mt-2 flex items-start gap-1.5 text-destructive select-text">
                <XCircleIcon className="mt-0.5 shrink-0" /> {p.error}
              </p>
            )}
            {!p && <p className="mt-2 text-muted-foreground">Not measured yet.</p>}
            {planned(p) && (
              <>
                <MetricsPreview fontId={font.id} plan={p} />
                <p className="mt-2 flex items-center gap-1.5">
                  {p.status === "ok" ? (
                    <>
                      <CheckCircleIcon className="shrink-0 text-success" /> Already has these values
                    </>
                  ) : (
                    <>
                      <UnfoldIcon className="shrink-0 text-muted-foreground" /> Line height {percent(p.line_height_before)} → {percent(p.line_height)} of the em
                    </>
                  )}
                </p>
                <div className="mt-3 grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1 text-sm">
                  <span className="text-xs font-semibold text-muted-foreground">Value</span>
                  <span className="text-right text-xs font-semibold text-muted-foreground">Now</span>
                  <span className="text-right text-xs font-semibold text-muted-foreground">After</span>
                  {VALUE_ROWS.map((r) => {
                    const now = p.current[r.key]
                    const after = p.metrics[r.key]
                    return (
                      <div key={r.key} className="contents">
                        <span title={r.field}>{r.label}</span>
                        <span className={cn("text-right font-mono text-xs leading-5", now !== after && "text-muted-foreground")}>{now}</span>
                        <span className={cn("text-right font-mono text-xs leading-5", now !== after && "font-semibold text-primary")}>{after}</span>
                      </div>
                    )
                  })}
                  <span title="OS/2.fsSelection bit 7: the typo values are used for the line">Use typo metrics</span>
                  <span className={cn("text-right text-xs leading-5", !p.use_typo_metrics && "text-muted-foreground")}>{p.use_typo_metrics ? "On" : "Off"}</span>
                  <span className={cn("text-right text-xs leading-5", !p.use_typo_metrics && "font-semibold text-primary")}>On</span>
                  {p.os2_version !== null && (
                    <>
                      <span title="OS/2.version: Use typo metrics needs version 4">OS/2 version</span>
                      <span className="text-right font-mono text-xs leading-5 text-muted-foreground">{p.os2_version}</span>
                      <span className="text-right font-mono text-xs leading-5 font-semibold text-primary">4</span>
                    </>
                  )}
                </div>
                {p.notes.filter((n) => n.level === "warning").length > 0 && (
                  <div className="mt-3 grid gap-1.5 rounded-md border border-attention-border bg-attention-muted px-3 py-2">
                    {p.notes
                      .filter((n) => n.level === "warning")
                      .map((n) => (
                        <p key={n.text} className="flex gap-1.5 text-xs select-text">
                          <AlertIcon className="mt-px size-3.5 shrink-0 text-attention" /> <span>{n.text[0].toUpperCase() + n.text.slice(1)}{n.family ? " (the family)" : ""}</span>
                        </p>
                      ))}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {family && (
          <section className="mb-4 border-b pb-4">
            <h3 className="mb-2 text-xs font-semibold text-muted-foreground">{family.key ? `Family ${family.name}` : family.name}</h3>
            <div className="grid gap-1.5">
              {(
                [
                  ["Ascender", family.sources.ascender, gf ? "The reference of the ascender" : null],
                  ["Descender", family.sources.descender, gf ? "The deepest of a-z" : null],
                  ["Top", family.sources.top, "The highest glyph: the win ascent"],
                  ["Bottom", family.sources.bottom, "The lowest glyph: the win descent"],
                ] as const
              ).map(([label, s, tip]) => {
                if (!tip) return null
                const t = s ? sourceText(s) : null
                return (
                  <div key={label} className="grid grid-cols-[5.5rem_1fr] gap-2" title={tip ?? undefined}>
                    <span className="text-muted-foreground">{label}</span>
                    {t ? (
                      <span className="min-w-0 select-text">
                        <span className="font-mono text-xs">{t.glyph}</span> <span className="text-muted-foreground">in</span> <span className="break-all">{t.file}</span>
                        {t.where && <span className="text-muted-foreground"> ({t.where})</span>}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">{label === "Ascender" ? "No Abreveacute or Agrave: the top of the family" : label === "Descender" ? "No a-z below the baseline: the bottom of the family" : "–"}</span>
                    )}
                  </div>
                )
              })}
            </div>
            <h4 className="mt-4 mb-2 text-xs font-semibold text-muted-foreground">Chosen by hand</h4>
            <p className="mb-2 text-xs text-muted-foreground">For the fonts of this family only, in place of the method. Empty: from the method.</p>
            <div className="grid gap-3">
              {(["ascender", "descender", "line_gap"] as const).map((name) => {
                const l = { kind: "int" as const, min: name === "line_gap" ? 0 : -32768, max: name === "descender" ? 0 : 32767, empty: "from the method" }
                return (
                  <FormField key={name} label={name === "line_gap" ? "Line gap" : name[0].toUpperCase() + name.slice(1)} limits={limitsText({ ...l, optional: true })} title={`--${name.replace("_", "-")}`}>
                    <NumberField limits={l} value={manualOf(name)} disabled={props.running} placeholder="From the method" className="w-40" aria-label={name} onChange={(v) => props.onManual(family.key, name, v)} />
                  </FormField>
                )
              })}
            </div>
          </section>
        )}

        <section>
          <div className="mb-2 flex items-center">
            <h3 className="flex-1 text-xs font-semibold text-muted-foreground">Options</h3>
            <Button variant="invisible" size="sm" disabled={props.running || !changed} onClick={props.onReset} title="The options of ftcli, and no value chosen by hand">
              Reset
            </Button>
          </div>
          <p className="mb-3 text-xs text-muted-foreground">{state.methods.find((m) => m.id === options.method)?.help}</p>
          <div className="grid gap-3">
            <FormField label="Minimum line height" limits={limitsText({ min: 0, max: 3, increment: 0.05 })} disabled={!gf} title="--min-line-height">
              <NumberField
                limits={{ kind: "float", min: 0, max: 3 }}
                value={options.min_line_height}
                disabled={props.running || !gf}
                increment={0.05}
                className="w-28"
                aria-label="Minimum line height"
                onChange={(v) => v !== null && props.onOption("min_line_height", v)}
              >
                <span className="text-xs text-muted-foreground">
                  {gf ? (options.min_line_height ? `${percent(options.min_line_height)} of the em; 0 keeps the values measured` : "Off: the values measured") : "Only with Google Fonts"}
                </span>
              </NumberField>
            </FormField>
            <ChoiceField
              control={<Checkbox className="mt-0.5" checked={options.single_family} disabled={props.running} onCheckedChange={(v) => props.onOption("single_family", v === true)} />}
              label="All the fonts are one family"
              help="By default the fonts are grouped by their typographic family name (name ID 16, or 1)."
              title="--single-family"
            />
          </div>
        </section>

        <section className="mt-5 border-t pt-4">
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Same as</h3>
          <code className="block font-mono text-xs break-words select-text">{command}</code>
        </section>
      </div>
    </aside>
  )
}

/** How a write went, for the message of 5 s (an error stays until closed). */
function outcome(report: MetricsReport): { text: string; error: boolean; undo: boolean } {
  const parts = [report.saved ? `${report.saved} of ${plural(report.total, "font")} changed` : "Nothing to change"]
  if (report.cancelled) parts.push("stopped")
  if (report.failed) parts.push(`${report.failed} failed`)
  // Saved over the fonts, the write is one step of Undo: the message offers it.
  return { text: parts.join(" · "), error: report.failed > 0, undo: report.saved > 0 && report.overwrite }
}

/** Where the fonts go: over the originals or as copies in a folder; a warning for the fonts with edits waiting in Fonts. */
function WriteDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  folder: Folder
  fontIds: number[]
  method: string
  onWrite: (outputDir: string | null, save: SaveChoices) => void
  onError: (message: string) => void
}) {
  const [copies, setCopies] = useState(false)
  const [outputDir, setOutputDir] = useState("")
  const [save, setSave] = useSaveChoices()
  const [waiting, setWaiting] = useState<string[]>([])
  const { open, folder, fontIds } = props
  useEffect(() => {
    if (!open) return
    setOutputDir((d) => d || joinPath(folder.path, "fixed"))
    const files = new Set(fontIds.map((id) => folder.fonts.find((f) => f.id === id)?.file))
    api
      .infoWaiting()
      .then((w) => setWaiting(w.filter((f) => files.has(f))))
      .catch(() => setWaiting([]))
  }, [open, folder, fontIds])
  return (
    <Dialog open={open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Write the vertical metrics of {plural(fontIds.length, "font")}</DialogTitle>
          <DialogDescription>{props.method}: the values of their families, and Use typo metrics on.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-3">
          {waiting.length > 0 && !copies && (
            <DialogMessage className="flex gap-2 rounded-md border border-attention-border bg-attention-muted px-3 py-2">
              <AlertIcon className="mt-0.5 shrink-0 text-attention" />
              <span>
                {waiting.length === 1 ? `${waiting[0]} has edits` : `${waiting.length} of these fonts have edits`} waiting in Fonts: its Write puts them on top of these values.
              </span>
            </DialogMessage>
          )}
          <OutputTarget copies={copies} onCopies={setCopies} folder={outputDir} onFolder={setOutputDir} onError={props.onError} copiesNote="the subfolders are kept" />
          <SaveChoicesFields className="border-t pt-3" value={save} onChange={setSave} />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" disabled={copies && !outputDir.trim()} onClick={() => props.onWrite(copies ? outputDir.trim() : null, save)}>
            Write
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The glyphs of the font clicked (H, d, g and those that gave the extremes of the family) with the
 * lines of its metrics, now or after: the typo ascender and descender, which make the line (with
 * the line gap), and the win values, beyond which Windows clips.
 */
function MetricsPreview(props: { fontId: number; plan: Planned }) {
  const { fontId, plan } = props
  const [glyphs, setGlyphs] = useState<MetricsGlyphs | null>(null)
  const [when, setWhen] = useState<"now" | "after">("after")
  const key = JSON.stringify(plan.metrics)
  useEffect(() => {
    let live = true
    api
      .metricsGlyphs(fontId)
      .then((g) => live && setGlyphs(g))
      .catch(() => live && setGlyphs(null))
    return () => {
      live = false
    }
  }, [fontId, key])
  if (!glyphs || !glyphs.glyphs.length) return null
  const v = when === "now" ? plan.current : plan.metrics
  const { upm } = glyphs
  const gap = upm * 0.12
  const width = glyphs.glyphs.reduce((w, g) => w + g.advance, 0)
  const all = [plan.current, plan.metrics]
  const top = Math.max(...all.flatMap((m) => [m.typo_ascender + m.typo_line_gap, m.win_ascent, m.hhea_ascender])) + gap
  const bottom = Math.min(...all.flatMap((m) => [m.typo_descender, -m.win_descent, m.hhea_descender])) - gap
  const stroke = upm * 0.006
  const span = top - bottom
  // The line: typo ascender to descender, plus the gap (half above, half below, as browsers do).
  const lineTop = v.typo_ascender + v.typo_line_gap / 2
  const lineBottom = v.typo_descender - v.typo_line_gap / 2
  const lines: { y: number; text: string; className: string; dash?: boolean }[] = [
    { y: v.win_ascent, text: `Win ${v.win_ascent}`, className: "text-attention", dash: true },
    { y: v.typo_ascender, text: `Asc ${v.typo_ascender}`, className: "text-primary" },
    { y: 0, text: "0", className: "text-muted-foreground" },
    { y: v.typo_descender, text: `Desc ${v.typo_descender}`, className: "text-primary" },
    { y: -v.win_descent, text: `Win ${-v.win_descent}`, className: "text-attention", dash: true },
  ]
  // The labels, as shares of the height, pushed apart where two lines are close (from the top).
  const at: number[] = []
  for (const l of lines) {
    const want = (top - l.y) / span
    at.push(at.length ? Math.max(want, at[at.length - 1] + 0.11) : want)
  }
  // And back from the bottom, so that the last ones stay in the box.
  for (let i = at.length - 1; i >= 0; i--) at[i] = Math.min(at[i], i === at.length - 1 ? 0.92 : at[i + 1] - 0.11)
  let x = gap / 2
  return (
    <div className="mt-3">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="flex-1 text-xs font-semibold text-muted-foreground">Preview</h3>
        <div className="segmented" role="radiogroup" aria-label="Values shown">
          {(["now", "after"] as const).map((w) => (
            <button key={w} role="radio" aria-checked={when === w} data-on={when === w} onClick={() => setWhen(w)}>
              <span>
                <span data-text={w === "now" ? "Now" : "After"}>{w === "now" ? "Now" : "After"}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex rounded-md border bg-background">
        <div className="relative w-20 shrink-0 border-r" aria-hidden>
          {lines.map((l, i) => (
            <span key={l.text} className={cn("absolute right-2 -translate-y-1/2 font-mono text-xs whitespace-nowrap", l.className)} style={{ top: `${Math.max(at[i], 0.06) * 100}%` }}>
              {l.text}
            </span>
          ))}
        </div>
        <svg
          className="min-w-0 flex-1"
          viewBox={`0 ${-top} ${width + gap} ${span}`}
          role="img"
          aria-label={`The glyphs with the ${when === "now" ? "current" : "new"} vertical metrics`}
        >
          <title>{`Line height ${percent((v.typo_ascender - v.typo_descender + v.typo_line_gap) / upm)} of the em; the shaded band is the line`}</title>
          <rect x={0} y={-lineTop} width={width + gap} height={lineTop - lineBottom} className="text-primary" fill="currentColor" fillOpacity={0.08} />
          {lines.map((l) => (
            <line key={l.text} className={l.className} x1={0} x2={width + gap} y1={-l.y} y2={-l.y} stroke="currentColor" strokeWidth={stroke} strokeDasharray={l.dash ? `${stroke * 4} ${stroke * 3}` : undefined} />
          ))}
          <g className="text-foreground">
            {glyphs.glyphs.map((g) => {
              const from = x
              x += g.advance
              return (
                <path key={g.name} d={g.path} transform={`translate(${from} 0) scale(1 -1)`} fill="currentColor">
                  <title>{g.name}</title>
                </path>
              )
            })}
          </g>
        </svg>
      </div>
    </div>
  )
}
