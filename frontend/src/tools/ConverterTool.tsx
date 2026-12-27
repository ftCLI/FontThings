import { useCallback, useEffect, useMemo, useState } from "react"
import { AlertIcon, ArrowRightIcon, ArrowSwitchIcon, CheckCircleIcon, DashIcon, SidebarCollapseIcon, XCircleIcon } from "@primer/octicons-react"
import { PanelHeader } from "@/components/panel-header"
import { Badge, Counter } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogMessage, DialogTitle } from "@/components/ui/dialog"
import { FontCell, FontTable, nextSort, useFontTable } from "@/components/font-table"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import { Select } from "@/components/ui/select"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { JobBar } from "@/components/job-bar"
import { NumberField, limitsText } from "@/components/number-field"
import { ChoiceField, FormField } from "@/components/form-field"
import { FontFilters, useFontGroups, useFontView } from "@/components/font-view"
import { UndoRedo } from "@/components/undo-redo"
import { SaveChoicesFields, useSaveChoices } from "@/components/save-options"
import { MissingDialog, noFontShown, type Missing } from "@/components/write-dialog"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { Toolbar } from "@/components/toolbar"
import { api, isBrowserMode, type ConvertOption, type ConvertPlan, type ConvertReport, type ConvertState, type CollectionFile, type FontFile, type Folder } from "@/lib/api"
import { cn, joinPath } from "@/lib/utils"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Where the converted fonts go, and what is done with a name that is taken: remembered. */
type Output = { elsewhere: boolean; folder: string; overwrite: boolean; /** The folder is the one proposed, not one chosen: it follows the open folder. */ proposed?: boolean }
const OUTPUT_KEY = "fontthings.converter.output"
function readOutput(): Output {
  try {
    return { elsewhere: false, folder: "", overwrite: true, ...JSON.parse(localStorage.getItem(OUTPUT_KEY) ?? "{}") }
  } catch {
    return { elsewhere: false, folder: "", overwrite: true }
  }
}

type SortKey = "file" | "format" | "family" | "style" | "upm" | "glyphs" | "becomes"
const COLUMNS: { id: SortKey; title: string; width: number; numeric?: boolean; tip?: string }[] = [
  { id: "file", title: "File", width: 200 },
  { id: "becomes", title: "Becomes", width: 200 },
  { id: "format", title: "Format", width: 76 },
  { id: "family", title: "Family", width: 130 },
  { id: "style", title: "Style", width: 100 },
  { id: "upm", title: "UPM", width: 64, numeric: true, tip: "Units per em (head.unitsPerEm)" },
  { id: "glyphs", title: "Glyphs", width: 72, numeric: true, tip: "Number of glyphs (maxp.numGlyphs)" },
]

/** The file name of a path, and the path relative to the open folder when it is in it. */
const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path
function relative(path: string, folder: string) {
  const root = folder.replace(/[\\/]+$/, "")
  return path.startsWith(root) && /[\\/]/.test(path.charAt(root.length)) ? path.slice(root.length + 1).replace(/\\/g, "/") : path
}

/** The conversions of `ftcli converter`, on the fonts of the open folder: each one becomes a new file, the originals stay as they are. */
export function ConverterTool(props: { folder: Folder; onChanged: () => void; onShowLog: () => void }) {
  const { folder, onChanged, onShowLog } = props
  const [state, setState] = useState<ConvertState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [targetId, setTargetId] = useState(() => localStorage.getItem("fontthings.converter.target") ?? "otf")
  const [output, setOutputState] = useState<Output>(readOutput)
  const [save, setSave] = useSaveChoices()
  const [plan, setPlan] = useState<Record<string, ConvertPlan>>({})
  const view = useFontView()
  // The panel of the options opens and closes as Details in Fonts.
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.converter.panel-open") !== "0")
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.converter.panel-open", open ? "1" : "0")
  }
  const [onlyConvertible, setOnlyConvertible] = useState(() => localStorage.getItem("fontthings.converter.only") === "1")
  const [sortBy, setSortBy] = useState<{ id: SortKey; desc: boolean }>({ id: "file", desc: false })
  const [report, setReport] = useState<ReportMessage | null>(null)
  const [confirm, setConfirm] = useState<number[] | null>(null)
  const [why, setWhy] = useState<Missing | null>(null)
  const running = Boolean(state?.job?.running)
  const target = state?.targets.find((t) => t.id === targetId) ?? state?.targets[0]
  const outputDir = output.elsewhere && output.folder.trim() ? output.folder.trim() : null

  const setOutput = (patch: Partial<Output>) =>
    setOutputState((o) => {
      const next = { ...o, ...patch }
      localStorage.setItem(OUTPUT_KEY, JSON.stringify(next))
      return next
    })

  // The folder proposed for another open folder, or none: the one of this folder instead.
  useEffect(() => {
    const own = joinPath(folder.path, "converted")
    if ((output.proposed && output.folder !== own) || (output.elsewhere && !output.folder.trim())) setOutput({ folder: own, proposed: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder.path])

  const call = useCallback(async (fn: () => Promise<ConvertState>) => {
    try {
      setState(await fn())
      setError(null)
    } catch (e) {
      setError(message(e))
    }
  }, [])

  useEffect(() => {
    api.convertState().then(setState).catch((e) => setError(message(e)))
  }, [folder.path])

  /** Undo and Redo of the last write over the fonts: the folder is read again. */
  const travel = async (back: boolean) => {
    setReport(null)
    await call(back ? api.convertUndo : api.convertRedo)
    onChanged()
  }

  // What each font becomes: again when the conversion, the output or the fonts change.
  // The fonts and the collections of the folder: a collection is a row as a font is.
  const rows = useMemo(() => [...folder.fonts, ...(folder.collections ?? []).map(collectionRow)], [folder.fonts, folder.collections])
  const fontsKey = rows.map((f) => f.file).join("\n")
  // The options name the files too (the formats of the web, the names obfuscated), those of the other targets as well (Prefer).
  const optionsKey = JSON.stringify(state?.options ?? null)
  useEffect(() => {
    if (!target || running) return
    let live = true
    api
      .convertPlan(target.id, outputDir, output.overwrite)
      .then((p) => live && setPlan(p))
      .catch((e) => live && setError(message(e)))
    return () => {
      live = false
    }
  }, [target, outputDir, output.overwrite, fontsKey, optionsKey, running])

  // While a conversion runs, ask for its progress; when it ends, say how it went.
  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      const s = await api.convertState()
      setState(s)
      if (!s.job?.running) {
        onChanged()
        if (s.report) setReport(outcome(s.report, s.targets.find((t) => t.id === s.report!.target)?.title ?? ""))
      }
    }, 250)
    return () => clearInterval(timer)
  }, [running, onChanged])

  const convertible = useCallback((id: number) => plan[String(id)]?.status === "ok", [plan])
  const fonts = useMemo(() => {
    const text = (f: FontFile, key: SortKey) => {
      if (key !== "becomes") return String(f[key])
      const p = plan[String(f.id)]
      return p?.status === "ok" ? baseName(p.out_file) : ""
    }
    return rows
      .filter((f) => !onlyConvertible || convertible(f.id))
      .filter(view.matches)
      .sort((a, b) => (sortBy.desc ? -1 : 1) * text(a, sortBy.id).localeCompare(text(b, sortBy.id), undefined, { numeric: true }) || a.file.localeCompare(b.file))
  }, [rows, view.matches, onlyConvertible, convertible, sortBy, plan])

  const { groups, rows: ordered, fileOf } = useFontGroups(fonts)
  // The selection is the one of the other tools: here only the fonts that can be converted to the target count.
  const table = useFontTable({ all: rows, rows: ordered, selectable: convertible })
  const { focused, selectedIds } = table
  // The fonts converted: the selected ones that can be, or with none selected all those shown that can be.
  // Only the fonts that can be converted to the target can be selected: the others, after a change of target, drop out.
  const chosen = (selectedIds.length ? selectedIds : fonts.map((f) => f.id)).filter(convertible)
  // The files there already that the conversion replaces: the CSS file of a folder once.
  const taken = [
    ...new Set(
      chosen.flatMap((id) => {
        const p = plan[String(id)]
        return p?.status === "ok" ? p.taken : []
      }),
    ),
  ]

  const run = (ids: number[]) => {
    setConfirm(null)
    if (!target) return
    setReport(null)
    call(() => api.convertRun(target.id, ids, outputDir, output.overwrite, save.reorderTables, save.stamp))
  }
  const problem = target && state ? sectionsOf(target.id, state).map((s) => state.problems[s.id]).find(Boolean) : null
  const showOptions = panelOpen ? undefined : { label: "Show the options", run: () => showPanel(true) }
  /** Every font of the folder again: no filter, and not only the ones that change. */
  const showAll = () => {
    view.clearFilters()
    setOnlyConvertible(false)
    localStorage.setItem("fontthings.converter.only", "0")
  }
  /** Why the conversion can't start: said by a dialog when Convert is clicked. */
  const missing = ((): Missing | null => {
    if (!target) return null
    if (!rows.length) return { title: "No fonts to convert", text: "The folder has no fonts." }
    if (!selectedIds.length && !fonts.length) return noFontShown(showAll)
    if (!chosen.length)
      return {
        title: "Nothing to convert",
        text: `None of the ${plural(selectedIds.length || fonts.length, "font")} ${selectedIds.length ? "selected" : "shown"} can be converted to ${target.title}: the Becomes column says why, font by font.`,
      }
    if (problem) return { variant: "warning", title: "An option has a wrong value", text: problem, action: showOptions }
    if (output.elsewhere && !outputDir)
      return { variant: "warning", title: "No folder to convert into", text: "Type or choose the folder of the converted fonts in Output, or convert next to the originals.", action: showOptions }
    return null
  })()
  const start = () => (missing ? setWhy(missing) : taken.length && output.overwrite ? setConfirm(chosen) : run(chosen))

  if (!state || !target) return <div className="grid h-full place-items-center text-muted-foreground">{error ?? "Reading the conversions…"}</div>
  // Never "Convert 0 fonts to OTF".
  const convertLabel = chosen.length ? `Convert ${plural(chosen.length, "font")} to ${target.title}` : `Convert to ${target.title}`

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* The conversion first; then, on the left as in Fonts and Naming, the filters. */}
      <Toolbar>
        <span className="shrink-0 text-muted-foreground fit-1:hidden">Convert to</span>
        <div className="segmented" role="radiogroup" aria-label="Convert to">
          {state.targets.map((t) => (
            <button
              key={t.id}
              role="radio"
              aria-checked={t.id === target.id}
              data-on={t.id === target.id}
              disabled={running}
              title={t.summary}
              onClick={() => {
                setTargetId(t.id)
                localStorage.setItem("fontthings.converter.target", t.id)
              }}
            >
              <span>
                <span data-text={t.title}>{t.title}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="mx-2 h-5 w-px shrink-0 bg-border fit-4:hidden" />
        <FontFilters fonts={rows} group />
        <ToggleSwitch
          className="ml-2"
          checked={onlyConvertible}
          onCheckedChange={(v) => {
            setOnlyConvertible(v)
            localStorage.setItem("fontthings.converter.only", v ? "1" : "0")
          }}
        >
          Only convertible
        </ToggleSwitch>
        <div className="flex-1" />
        <UndoRedo undo={state.undo} redo={state.redo} disabled={running} onTravel={(back) => void travel(back)} />
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Options" title="The options of the conversion and the font shown (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="fit-2:hidden">Options</span>
        </Button>
      </Toolbar>
      {state.job?.running && (
        <JobBar
          doing="Converting"
          job={state.job}
          stop={{
            title: "Stop the conversion?",
            kept: "The fonts already converted stay.",
            current: "The one being converted is finished first.",
            left: "{n} are not converted.",
            button: "Stop",
          }}
          onPause={(paused) => call(() => api.convertPause(paused))}
          onStop={() => call(api.convertCancel)}
        />
      )}

      <div className="flex min-h-0 flex-1">
        <FontTable
          table={table}
          columns={COLUMNS.map((c, i) => ({ ...c, fill: c.id === "becomes", end: i === COLUMNS.length - 1 }))}
          widthsKey="fontthings.converter.columns"
          sort={sortBy}
          onSort={(id) => setSortBy((s) => nextSort(s, id as SortKey))}
          commands={
            <Button variant="invisible" className="shrink-0" disabled={running} onClick={start}>
              <ArrowSwitchIcon /> {convertLabel}
            </Button>
          }
          whyOthers={(n) => `${plural(n, "selected font")} can't be converted to ${target.title}`}
          whyNot={(f) => {
            const p = plan[String(f.id)]
            return p?.status === "n/a" ? `${p.reason}: it can't be converted to ${target.title}` : undefined
          }}
          groups={groups?.map((g) => ({ ...g, note: plural(g.fonts.length, "font") }))}
          onOpen={() => showPanel(true)}
          empty={
            <>
              {rows.length ? "No font shown." : "The folder has no fonts."}{" "}
              {rows.length > 0 && (
                <button
                  className="text-primary hover:underline"
                  onClick={showAll}
                >
                  Show every font
                </button>
              )}
            </>
          }
          cells={(f) => {
            const p = plan[String(f.id)]
            const ok = p?.status === "ok"
            return (
              <>
                <FontCell header className={cn("truncate px-3", !ok && "text-muted-foreground")} title={f.file}>
                  {fileOf(f)}
                </FontCell>
                <FontCell className="flex min-w-0 items-center gap-1.5 px-3">
                  {!p ? null : p.status === "ok" ? (
                    <>
                      <span className="truncate" title={p.out_files.join("\n")}>
                        {f.id < 0 ? plural(p.out_files.length, "file") : relative(p.out_file, folder.path)}
                      </span>
                      {p.out_files.length > 1 && f.id >= 0 && (
                        <Counter title={p.out_files.map((f) => relative(f, folder.path)).join("\n")} aria-label={`${p.out_files.length - 1} more`}>
                          +{p.out_files.length - 1}
                        </Counter>
                      )}
                      {p.exists && (
                        <span className="grid shrink-0 place-items-center text-attention" role="img" aria-label="Replaces a file" title={p.out_files.length > 1 ? "Some files with these names are there already: the conversion replaces them" : "A file with this name is there already: the conversion replaces it"}>
                          <AlertIcon />
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="truncate text-muted-foreground" title={p.reason}>
                      {p.reason}
                    </span>
                  )}
                </FontCell>
                <FontCell className={cn("truncate px-3", !ok && "text-muted-foreground")}>{f.format}</FontCell>
                <FontCell className={cn("truncate px-3", !ok && "text-muted-foreground")}>{f.family}</FontCell>
                <FontCell className={cn("truncate px-3", !ok && "text-muted-foreground")}>{f.style}</FontCell>
                <FontCell className={cn("truncate px-3 text-right tabular-nums", !ok && "text-muted-foreground")}>{f.upm}</FontCell>
                <FontCell className={cn("truncate px-3 text-right tabular-nums", !ok && "text-muted-foreground")}>{f.glyphs}</FontCell>
              </>
            )
          }}
        />
        {panelOpen && <ConverterPanel
          state={state}
          targetId={target.id}
          font={focused}
          plan={focused ? plan[String(focused.id)] : undefined}
          folder={folder}
          output={output}
          setOutput={setOutput}
          save={save}
          setSave={setSave}
          running={running}
          onOption={(id, name, value) => call(() => api.convertSetOption(id, name, value))}
          onReset={(id) => call(() => api.convertResetOptions(id))}
          onError={setError}
          onClose={() => showPanel(false)}
        />}
      </div>

      <ReportBar
        report={error ? { text: error, error: true } : report}
        onClose={() => {
          setError(null)
          setReport(null)
        }}
        onUndo={state.undo ? () => void travel(true) : undefined}
        onShowLog={onShowLog}
      />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground">
          {plural(chosen.length, "font")} {selectedIds.length ? "selected" : "shown"} can be converted to {target.title}
          {outputDir ? ` · into ${outputDir}` : " · next to the originals"}
        </span>
        <div className="flex-1" />
        <Button variant="primary" disabled={running} onClick={start}>
          <ArrowSwitchIcon /> {convertLabel}
        </Button>
      </footer>

      <MissingDialog missing={why} onClose={() => setWhy(null)} />
      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Replace {plural(taken.length, "file")}?</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DialogMessage>
              {taken.length === 1 ? "A file that the conversion writes is there already" : `${taken.length} files that the conversion writes are there already`}
              : {taken.slice(0, 3).map(baseName).join(", ")}
              {taken.length > 3 ? "…" : ""}. They are replaced by the converted fonts. To keep them, choose “Add a number to the name” in Output.
            </DialogMessage>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button variant="danger" onClick={() => confirm && run(confirm)}>
              Replace and convert
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** A collection as a row of the table: its fonts are counted where a font has its style. */
function collectionRow(c: CollectionFile): FontFile {
  return { id: c.id, file: c.file, outlines: c.format === "OTC" ? "PostScript" : "TrueType", flavor: "", variable: false, format: c.format, family: c.family, style: plural(c.count, "font"), weight: 0, width: 0, version: "", glyphs: c.glyphs, upm: c.upm, hinting: "" }
}

/** How a conversion went, for the message of 5 s (an error stays until closed). */
function outcome(report: ConvertReport, title: string): { text: string; error: boolean; undo: boolean } {
  const parts = [`${report.converted} of ${plural(report.total, "font")} converted to ${title}`]
  // The files that were there already can be put back.
  if (report.replaced) parts.push(`${plural(report.replaced, "file")} replaced`)
  if (report.cancelled) parts.push("stopped")
  if (report.failed) parts.push(`${report.failed} failed`)
  return { text: parts.join(" · "), error: report.failed > 0, undo: report.replaced > 0 && !report.failed }
}

/**
 * The options that count for a conversion, by the target they belong to: its own, those of the outlines that Web converts
 * and, last, which of two web fonts of the same name is converted.
 */
function sectionsOf(targetId: string, state: ConvertState): { id: string; title: string }[] {
  const outlines = targetId === "otf" ? "PostScript" : targetId === "ttf" ? "TrueType" : targetId === "web" ? String(state.options.web?.outlines ?? "keep") : "keep"
  return [
    ...(targetId === "web" ? [{ id: "web", title: "Options of Web" }] : []),
    ...(outlines === "keep" ? [] : [{ id: outlines === "PostScript" ? "otf" : "ttf", title: `Conversion to ${outlines} outlines` }]),
    // A web font that stays as it is never becomes the file of its twin, unless the names are hashes.
    ...(targetId === "web" && outlines === "keep" && !state.options.web?.obfuscate_names ? [] : [{ id: "desktop", title: "Same font in WOFF and WOFF2" }]),
  ]
}

/** The font clicked, the options of the conversion and where the new fonts go. */
function ConverterPanel(props: {
  state: ConvertState
  targetId: string
  font: FontFile | null
  plan: ConvertPlan | undefined
  folder: Folder
  output: Output
  setOutput: (patch: Partial<Output>) => void
  save: ReturnType<typeof useSaveChoices>[0]
  setSave: ReturnType<typeof useSaveChoices>[1]
  running: boolean
  onOption: (id: string, name: string, value: unknown) => void
  onReset: (id: string) => void
  onError: (message: string) => void
  onClose: () => void
}) {
  const { state, font, plan, output } = props
  const [width, setWidth] = usePanelWidth("fontthings.converter.panel")
  const target = state.targets.find((t) => t.id === props.targetId)!
  const result = font ? state.report?.fonts.find((r) => r.id === font.id && state.report?.target === target.id) : undefined
  const browse = async () => {
    try {
      const picked = await api.pickOutputFolder()
      if (picked) props.setOutput({ folder: picked, elsewhere: true, proposed: false })
    } catch (e) {
      props.onError(message(e))
    }
  }
  // Several commands are steps, each on the files of the one before.
  const commands = (state.commands[target.id] ?? [target.command]).map((command) => [command, output.overwrite ? "" : "--no-overwrite", output.elsewhere && output.folder ? `-out "${output.folder}"` : "", props.save.stamp ? "-rts" : "", "FOLDER"].filter(Boolean).join(" "))
  return (
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label="Conversion">
      <PanelResizer width={width} onResize={setWidth} />
      <PanelHeader title={font ? font.file : "Conversion"} tooltip={font?.file} onClose={props.onClose}>
        {font ? `${font.format} · ${font.family} ${font.style}` : "Click a font to see it."}
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {font && (
          <section className="mb-4 border-b pb-4">
            {plan?.status === "ok" ? (
              <>
                {plan.out_files.map((f) => (
                  <p key={f} className="mt-2 flex items-start gap-1.5 select-text">
                    <ArrowRightIcon className="mt-0.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 break-all">{relative(f, props.folder.path)}</span>
                  </p>
                ))}
                {plan.css_file && (
                  <p className="mt-2 flex items-start gap-1.5 text-muted-foreground select-text" title="With CSS file: written once for all the web fonts of the folder">
                    <ArrowRightIcon className="mt-0.5 shrink-0" />
                    <span className="min-w-0 break-all">{relative(plan.css_file, props.folder.path)}, with the other fonts of its folder</span>
                  </p>
                )}
              </>
            ) : (
              // Just converted, it is already what was asked: the result says it.
              plan &&
              result?.status !== "converted" && (
                <p className="mt-2 flex items-center gap-1.5 text-muted-foreground">
                  <DashIcon className="shrink-0" /> {plan.reason}: not converted to {target.title}.
                </p>
              )
            )}
            {result && (
              <div className="mt-2 flex gap-2">
                {result.status === "converted" ? <CheckCircleIcon className="mt-0.5 shrink-0 text-success" /> : <XCircleIcon className="mt-0.5 shrink-0 text-destructive" />}
                <div className="min-w-0 flex-1 text-xs select-text">
                  <div className={result.status === "failed" ? "text-destructive" : ""}>{result.status === "converted" ? "Converted" : "Not converted"}</div>
                  {result.messages.map((m, i) => (
                    <div key={i} className={cn("break-words", result.status === "failed" && i === result.messages.length - 1 ? "text-destructive" : "text-muted-foreground")}>
                      {m}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        <p className="mb-4 text-xs text-muted-foreground">{target.summary}</p>
        {sectionsOf(target.id, state).map(({ id, title }, i) => {
          const { options: all } = state.targets.find((t) => t.id === id)!
          const options = state.options[id] ?? {}
          const counts = (o: ConvertOption) => Object.entries(o.only).every(([k, values]) => values.includes(options[k]))
          return (
            <section key={id} className={i ? "mt-5 border-t pt-4" : undefined}>
              <div className="mb-2 flex items-center">
                <h3 className="flex-1 text-xs font-semibold text-muted-foreground">{title}</h3>
                <Button variant="invisible" size="sm" disabled={props.running || all.every((o) => options[o.name] === o.default)} onClick={() => props.onReset(id)} aria-label={`Reset ${title}`} title="The options of ftcli">
                  Reset
                </Button>
              </div>
              <div className="grid gap-3">
                {all.map((o) => (
                  <OptionField
                    key={o.name}
                    option={o}
                    value={options[o.name]}
                    disabled={props.running || !counts(o)}
                    why={counts(o) ? null : needs(o, all, options)}
                    note={note(o, all, options, font)}
                    onChange={(v) => props.onOption(id, o.name, v)}
                  />
                ))}
                {state.problems[id] && <span className="text-xs text-destructive">{state.problems[id]}</span>}
              </div>
            </section>
          )
        })}

        <section className="mt-5 border-t pt-4">
          <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Output</h3>
          <div className="grid gap-2.5">
            <label className={cn("flex items-center gap-2.5", props.running && "text-muted-foreground")}>
              <Radio name="converter-where" checked={!output.elsewhere} disabled={props.running} onChange={() => props.setOutput({ elsewhere: false })} />
              Next to the original fonts
            </label>
            <label className={cn("flex items-center gap-2.5", props.running && "text-muted-foreground")}>
              <Radio
                name="converter-where"
                checked={output.elsewhere}
                disabled={props.running}
                // A folder is proposed at once, as Fix does with "fixed": Convert never waits for one.
                onChange={() => props.setOutput(output.folder.trim() ? { elsewhere: true } : { elsewhere: true, folder: joinPath(props.folder.path, "converted"), proposed: true })}
              />
              In a folder (the subfolders are kept)
            </label>
            <div className="ml-6.5 flex gap-2">
              <Input className="min-w-0 font-mono text-xs" value={output.folder} placeholder="Folder" disabled={!output.elsewhere || props.running} onChange={(e) => props.setOutput({ folder: e.target.value, proposed: false })} />
              {!isBrowserMode() && (
                <Button disabled={props.running} onClick={browse}>
                  Browse…
                </Button>
              )}
            </div>
            {output.elsewhere && !output.folder.trim() && <span className="ml-6.5 text-xs text-destructive">Choose a folder to convert into</span>}
            <div className="mt-1 text-xs font-semibold text-muted-foreground">When a file with the same name is there</div>
            <label className={cn("flex items-center gap-2.5", props.running && "text-muted-foreground")}>
              <Radio name="converter-taken" checked={output.overwrite} disabled={props.running} onChange={() => props.setOutput({ overwrite: true })} />
              Replace it
            </label>
            <label className={cn("flex items-center gap-2.5", props.running && "text-muted-foreground")}>
              <Radio name="converter-taken" checked={!output.overwrite} disabled={props.running} onChange={() => props.setOutput({ overwrite: false })} />
              Add a number to the name
            </label>
            <SaveChoicesFields className="mt-1 border-t pt-3" value={props.save} disabled={props.running} onChange={props.setSave} />
          </div>
        </section>

        <section className="mt-5 border-t pt-4">
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Same as</h3>
          {commands.length > 1 && <p className="mb-2 text-xs text-muted-foreground">These commands, one after the other, each on the files of the one before.</p>}
          {commands.map((command) => (
            <code key={command} className="block font-mono text-xs break-words select-text not-first-of-type:mt-2">
              {command}
            </code>
          ))}
        </section>
      </div>
    </aside>
  )
}

/** Why an option doesn't count with the others as they are: "Needs Correct contours", "Only with qu2cu (fontTools)". */
function needs(o: ConvertOption, all: ConvertOption[], options: Record<string, unknown>) {
  const [name, values] = Object.entries(o.only).find(([k, values]) => !values.includes(options[k])) ?? []
  const other = all.find((x) => x.name === name)
  if (!other || !values) return null
  if (other.type === "bool") return values[0] === true ? `Needs ${other.label}` : `Only without ${other.label}`
  return `Only with ${values.map((v) => other.choices[String(v)] ?? String(v)).join(" or ")}`
}

/** A number of units, as short as it can be said ("1", "2.05"). */
function units(n: number) {
  const text = String(Math.round(n * 100) / 100)
  return `${text} ${text === "1" ? "unit" : "units"}`
}

/** What a number means in the font shown: a tolerance in its units, how far Simplify can move a curve. */
function note(o: ConvertOption, all: ConvertOption[], options: Record<string, unknown>, font: FontFile | null) {
  const upm = (options.target_upm as number | null | undefined) ?? font?.upm
  const scaled = options.target_upm != null
  const at = scaled ? `at ${upm} UPM` : `in this font (${upm} UPM)`
  if (o.per_em) {
    const value = options[o.name] as number
    return upm ? `= ${units((value / 1000) * upm)} ${at}` : null
  }
  if (o.multiple_of) {
    const level = options[o.name] as number
    const base = all.find((x) => x.name === o.multiple_of)
    if (!base || !level) return level === 0 ? "Doesn't merge" : null
    const tolerance = options[base.name] as number
    const times = `${level} × ${base.label.toLowerCase()}`
    return upm ? `Merges may move curves up to ${units(((level * tolerance) / 1000) * upm)} ${at} (${times})` : `Merges may move curves up to ${times}`
  }
  return null
}

/** One option: a check box, a menu of choices, a segmented control or a number (an optional one can be empty). */
function OptionField(props: { option: ConvertOption; value: unknown; disabled: boolean; why: string | null; note: string | null; onChange: (value: unknown) => void }) {
  const { option: o } = props
  const why = props.why && <span className="block text-xs text-muted-foreground">{props.why}</span>
  if (o.type === "bool")
    return (
      <ChoiceField
        control={<Checkbox className="mt-0.5" checked={props.value === true} disabled={props.disabled} onCheckedChange={(v) => props.onChange(v === true)} />}
        label={o.label}
        disabled={props.disabled}
        title={o.flag}
      >
        {why}
        <span className="block text-xs text-muted-foreground">{o.help}</span>
        {o.attention && props.value === true && (
          <span className="mt-1 flex gap-1.5 text-xs text-attention">
            <AlertIcon className="mt-px size-3 shrink-0" /> {o.attention}
          </span>
        )}
      </ChoiceField>
    )
  const field = {
    label: o.label,
    badge: o.experimental ? <Badge variant="attention">Experimental</Badge> : undefined,
    disabled: props.disabled,
    title: o.flag,
    help: (
      <>
        {why}
        {o.segmented && props.note && !props.why && <span className="text-xs text-muted-foreground">{props.note}</span>}
        <span className="text-xs text-muted-foreground">{o.help}</span>
      </>
    ),
  }
  if (o.segmented) {
    // A few whole numbers, or the choices of a "choice".
    const values: (number | string)[] = o.type === "choice" ? Object.keys(o.choices) : Array.from({ length: (o.max ?? 0) - (o.min ?? 0) + 1 }, (_, i) => (o.min ?? 0) + i)
    return (
      <FormField {...field} as="div">
        <div className="segmented w-fit" role="radiogroup" aria-label={o.label}>
          {values.map((v) => {
            const label = o.type === "choice" ? o.choices[String(v)] : (o.labels[String(v)] ?? String(v))
            return (
              <button key={v} role="radio" aria-checked={props.value === v} data-on={props.value === v} disabled={props.disabled} onClick={() => props.value !== v && props.onChange(v)}>
                <span>
                  <span data-text={label}>{label}</span>
                </span>
              </button>
            )
          })}
        </div>
      </FormField>
    )
  }
  return (
    <FormField {...field} limits={o.type === "choice" ? undefined : limitsText(o)}>
      {o.type === "choice" ? (
        <Select value={String(props.value)} disabled={props.disabled} onChange={(e) => props.onChange(e.target.value)}>
          {Object.entries(o.choices).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      ) : (
        <OptionNumber option={o} value={props.value as number | null} disabled={props.disabled} note={props.why ? null : props.note} onChange={props.onChange} />
      )}
    </FormField>
  )
}

/** A number of the options (NumberField, which says when it is out of the usual values). */
function OptionNumber(props: { option: ConvertOption; value: number | null; disabled: boolean; note: string | null; onChange: (value: unknown) => void }) {
  const { option: o } = props
  return (
    <NumberField
      limits={{ kind: o.type === "int" ? "int" : "float", min: o.min, max: o.max, empty: o.optional ? "as the font" : undefined }}
      value={props.value}
      disabled={props.disabled}
      steps={o.steps}
      increment={o.increment}
      placeholder={o.optional ? "As the font" : undefined}
      className="w-28"
      onChange={props.onChange}
    >
      {props.note && <span className="text-xs text-muted-foreground">{props.note}</span>}
    </NumberField>
  )
}
