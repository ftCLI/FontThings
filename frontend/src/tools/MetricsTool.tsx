import { useCallback, useEffect, useMemo, useState } from "react"
import { AlertIcon, CheckCircleIcon, ChevronLeftIcon, ChevronRightIcon, ScreenFullIcon, SidebarCollapseIcon, UnfoldIcon, XCircleIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FontCell, FontTable, nextSort, useFontTable, type FontGroup } from "@/components/font-table"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { JobBar } from "@/components/job-bar"
import { NumberField, limitsText } from "@/components/number-field"
import { ChoiceField, FormField } from "@/components/form-field"
import { FontFilters, useFontView } from "@/components/font-view"
import { ReportBar } from "@/components/report-bar"
import {
  api,
  type FontFile,
  type Folder,
  type MetricsFamily,
  type MetricsFont,
  type MetricsGlyphs,
  type MetricsSource,
  type MetricsState,
  type MetricsValues,
} from "@/lib/api"
import { PendingFooter, PendingUndoRedo, usePending } from "@/components/pending"
import { cn } from "@/lib/utils"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const percent = (n: number | null | undefined) => (n === null || n === undefined ? "" : `${Math.round(n * 100)}%`)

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
  const { folder, onShowLog } = props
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

  const waiting = usePending()
  const { version, refresh: readPending } = waiting
  // A write or Undo, here or in another page: the options and the fonts are read (and measured) again.
  useEffect(() => {
    if (version) void call(api.metricsMeasure)
  }, [version, call])
  useEffect(() => {
    if (state) readPending()
  }, [state, readPending])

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
        if (!s.plan && !s.job?.cancelled) {
          // Fonts changed while they were measured (an Undo): the ones left are measured now.
          api.metricsMeasure().then(setState).catch((e) => setError(message(e)))
        }
      }
    }, 250)
    return () => clearInterval(timer)
  }, [running])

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
  const { focused } = table
  const focusedPlan = focused ? planOf(focused.id) : undefined
  const focusedFamily = plan?.families.find((f) => planned(focusedPlan) && f.key === focusedPlan.family) ?? null

  const changing = rows.filter((f) => changes(f.id)).length

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">{error ?? "Reading the fonts…"}</div>
  const method = state.methods.find((m) => m.id === state.options.method)
  /** Every font of the folder again: no filter, and not only the ones that change. */
  const showAll = () => {
    view.clearFilters()
    setOnlyChanging(false)
    localStorage.setItem("fontthings.metrics.only", "0")
  }
  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div data-region="toolbar" className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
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
        <PendingUndoRedo narrow="max-[1439px]:hidden" />
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Details" title="The values of the font shown, its family and the options (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="max-[1439px]:hidden">Details</span>
        </Button>
      </div>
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
            <Button variant="invisible" className="shrink-0" disabled={waiting.running} onClick={() => waiting.write("line", true)}>
              <UnfoldIcon /> Write…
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
                  onClick={showAll}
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
            fonts={rows.filter((f) => planned(planOf(f.id)))}
            onFont={table.setFocusId}
            running={running}
            onOption={(name, value) => call(() => api.metricsSetOption(name, value))}
            onManual={(family, name, value) => call(() => api.metricsSetManual(family, name, value))}
            onReset={() => call(api.metricsReset)}
          />
        )}
      </div>

      <ReportBar
        report={error ? { text: error, error: true } : waiting.report}
        onClose={() => (error ? setError(null) : waiting.closeReport())}
        onUndo={waiting.undo ? () => waiting.travel(true) : undefined}
        onShowLog={onShowLog}
      />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="shrink-0 text-muted-foreground">
          {!plan ? `${state.measured} of ${plural(folder.fonts.length, "font")} measured` : `${changing} of ${plural(rows.length, "font")} shown ${changing === 1 ? "changes" : "change"} · ${method?.title ?? ""}`}
        </span>
        <PendingFooter part="line" without="line" disabled={running} />
      </footer>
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
  /** The fonts of the table that can be drawn, in its order: Previous and Next of the large preview. */
  fonts: FontFile[]
  onFont: (id: number) => void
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
    <aside className="relative max-w-[50%] shrink-0 border-l" style={{ width }} aria-label="Line height">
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
                <MetricsPreview font={font} plan={p} fonts={props.fonts} onFont={props.onFont} />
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
              help="By default the fonts are grouped by their OT family name (name ID 16, or 1)."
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

type When = "now" | "after"

/** The preview of the font clicked, now or after; a double click, or the button over it, shows it large. */
function MetricsPreview(props: { font: FontFile; plan: Planned; fonts: FontFile[]; onFont: (id: number) => void }) {
  const { font, plan } = props
  const [glyphs, setGlyphs] = useState<MetricsGlyphs | null>(null)
  const [when, setWhen] = useState<When>("after")
  // The preview enlarged, in a dialog in the middle of the window.
  const [large, setLarge] = useState(false)
  const key = JSON.stringify(plan.metrics)
  useEffect(() => {
    let live = true
    api
      .metricsGlyphs(font.id)
      .then((g) => live && setGlyphs(g))
      .catch(() => live && setGlyphs(null))
    return () => {
      live = false
    }
  }, [font.id, key])
  const drawn = glyphs?.glyphs.length ? glyphs : null
  if (!drawn && !large) return null
  return (
    <div className="mt-3">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="flex-1 text-xs font-semibold text-muted-foreground">Preview</h3>
        <Button variant="invisible" size="sm" className="shrink-0 px-1.5 text-muted-foreground" aria-label="Enlarge the preview" title="Enlarge the preview (or double click on it)" onClick={() => setLarge(true)}>
          <ScreenFullIcon />
        </Button>
        <WhenSwitch when={when} onWhen={setWhen} />
      </div>
      {drawn && <MetricsDrawing glyphs={drawn} plan={plan} when={when} onEnlarge={() => setLarge(true)} />}
      <MetricsDialog open={large} onOpenChange={setLarge} font={font} plan={plan} glyphs={drawn} when={when} onWhen={setWhen} fonts={props.fonts} onFont={props.onFont} />
    </div>
  )
}

function WhenSwitch(props: { when: When; onWhen: (when: When) => void }) {
  return (
    <div className="segmented" role="radiogroup" aria-label="Values shown">
      {(["now", "after"] as const).map((w) => (
        <button key={w} role="radio" aria-checked={props.when === w} data-on={props.when === w} onClick={() => props.onWhen(w)}>
          <span>
            <span data-text={w === "now" ? "Now" : "After"}>{w === "now" ? "Now" : "After"}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

/**
 * The preview as large as the window lets it be. The arrows go to the font before and after, in the
 * order of the table.
 */
function MetricsDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  font: FontFile
  plan: Planned
  glyphs: MetricsGlyphs | null
  when: When
  onWhen: (when: When) => void
  fonts: FontFile[]
  onFont: (id: number) => void
}) {
  const { font, plan, glyphs, fonts } = props
  const at = fonts.findIndex((f) => f.id === font.id)
  const go = (by: number) => {
    const next = at < 0 ? undefined : fonts[at + by]
    if (next) props.onFont(next.id)
  }
  const { width, top, bottom } = glyphs ? frameOf(glyphs, plan) : { width: 3, top: 1, bottom: 0 }
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {/* As wide as the drawing is at the height the window leaves it (7rem: its labels and the padding). */}
      <DialogContent
        className="sm:max-w-none"
        style={{ width: `min(calc(100vw - 2rem), 72rem, max(32rem, calc((100dvh - 17rem) * ${width / (top - bottom)} + 7rem)))` }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
          e.preventDefault()
          go(e.key === "ArrowLeft" ? -1 : 1)
        }}
      >
        <DialogHeader>
          <DialogTitle>{font.file}</DialogTitle>
          <DialogDescription>
            {plan.status === "ok" ? `Line height ${percent(plan.line_height)} of the em: already has these values` : `Line height ${percent(plan.line_height_before)} → ${percent(plan.line_height)} of the em`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="mb-3 flex items-center gap-4">
            <p className="flex-1 text-xs text-muted-foreground">The shaded band is the line. Windows clips what is beyond the Win lines.</p>
            <WhenSwitch when={props.when} onWhen={props.onWhen} />
          </div>
          {glyphs ? <MetricsDrawing glyphs={glyphs} plan={plan} when={props.when} large /> : <div className="grid h-40 place-items-center text-muted-foreground">No glyph to draw</div>}
        </DialogBody>
        <DialogFooter className="items-center">
          <span className="flex-1 text-xs text-muted-foreground">
            Font {at + 1} of {fonts.length} shown
          </span>
          <Button disabled={at <= 0} title="The font before (Left arrow)" onClick={() => go(-1)}>
            <ChevronLeftIcon /> Previous
          </Button>
          <Button disabled={at < 0 || at >= fonts.length - 1} title="The font after (Right arrow)" onClick={() => go(1)}>
            Next <ChevronRightIcon />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** What the drawing takes, in font units: the glyphs side by side, and every line of now and of after. */
function frameOf(glyphs: MetricsGlyphs, plan: Planned) {
  const gap = glyphs.upm * 0.12
  const all = [plan.current, plan.metrics]
  return {
    gap,
    width: glyphs.glyphs.reduce((w, g) => w + g.advance, 0) + gap,
    top: Math.max(...all.flatMap((m) => [m.typo_ascender + m.typo_line_gap, m.win_ascent, m.hhea_ascender])) + gap,
    bottom: Math.min(...all.flatMap((m) => [m.typo_descender, -m.win_descent, m.hhea_descender])) - gap,
  }
}

/**
 * The glyphs of the font clicked (H, d, g and those that gave the extremes of the family) with the
 * lines of its metrics, now or after: the typo ascender and descender, which make the line (with
 * the line gap), and the win values, beyond which Windows clips.
 */
function MetricsDrawing(props: { glyphs: MetricsGlyphs; plan: Planned; when: When; large?: boolean; onEnlarge?: () => void }) {
  const { glyphs, plan, when } = props
  const v = when === "now" ? plan.current : plan.metrics
  const { upm } = glyphs
  const { gap, width, top, bottom } = frameOf(glyphs, plan)
  const stroke = upm * (props.large ? 0.003 : 0.006)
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
  const apart = props.large ? 0.05 : 0.11
  const at: number[] = []
  for (const l of lines) {
    const want = (top - l.y) / span
    at.push(at.length ? Math.max(want, at[at.length - 1] + apart) : want)
  }
  // And back from the bottom, so that the last ones stay in the box.
  for (let i = at.length - 1; i >= 0; i--) at[i] = Math.min(at[i], i === at.length - 1 ? 0.92 : at[i + 1] - apart)
  let x = gap / 2
  return (
    <div className={cn("flex rounded-md border bg-background", props.onEnlarge && "cursor-zoom-in")} title={props.onEnlarge && "Double click to enlarge"} onDoubleClick={props.onEnlarge}>
      <div className="relative w-20 shrink-0 border-r" aria-hidden>
        {lines.map((l, i) => (
          <span key={l.text} className={cn("absolute right-2 -translate-y-1/2 font-mono text-xs whitespace-nowrap", l.className)} style={{ top: `${Math.max(at[i], 0.06) * 100}%` }}>
            {l.text}
          </span>
        ))}
      </div>
      <svg
        className="min-w-0 flex-1"
        viewBox={`0 ${-top} ${width} ${span}`}
        role="img"
        aria-label={`The glyphs with the ${when === "now" ? "current" : "new"} vertical metrics`}
      >
        <title>{`Line height ${percent((v.typo_ascender - v.typo_descender + v.typo_line_gap) / upm)} of the em; the shaded band is the line`}</title>
        <rect x={0} y={-lineTop} width={width} height={lineTop - lineBottom} className="text-primary" fill="currentColor" fillOpacity={0.08} />
        {lines.map((l) => (
          <line key={l.text} className={l.className} x1={0} x2={width} y1={-l.y} y2={-l.y} stroke="currentColor" strokeWidth={stroke} strokeDasharray={l.dash ? `${stroke * 4} ${stroke * 3}` : undefined} />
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
  )
}
