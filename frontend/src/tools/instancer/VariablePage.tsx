// Export › Instancer › Variable fonts: the variable fonts with less of their axes, each one whole,
// limited to a range or kept at one value. What is kept is of the family, as its axes are.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AlertIcon, SidebarCollapseIcon, UploadIcon } from "@primer/octicons-react"
import { FontCell, FontTable, useFontTable } from "@/components/font-table"
import { FontFilters, useFontView } from "@/components/font-view"
import { FormField } from "@/components/form-field"
import { NamesDialog, SAMPLE, Sample, byPlace, num, type MissingValue } from "@/components/instances"
import { JobBar } from "@/components/job-bar"
import { OutputFolder, TakenNames } from "@/components/new-files-output"
import { NumberField } from "@/components/number-field"
import { PanelHeader } from "@/components/panel-header"
import { PendingUndoRedo, usePending } from "@/components/pending"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { SaveChoicesFields, useSaveChoices } from "@/components/save-options"
import { Toolbar } from "@/components/toolbar"
import { Badge } from "@/components/ui/badge"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { MissingDialog, noFontShown, type Missing } from "@/components/write-dialog"
import { api, type AxisLimit, type Folder, type LimitedGroup, type LimitedOutput, type LimitedState, type StaticChange, type VariableAxis } from "@/lib/api"
import { cn } from "@/lib/utils"
import type { ToolId } from "@/tools"
import { FamilyName, ReplaceDialog, Section, baseName, outcome, useExportOutput } from "@/tools/instancer/common"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const COLUMNS = [
  { id: "file", title: "File", width: 210 },
  { id: "becomes", title: "Becomes", width: 190 },
  { id: "axes", title: "Axes", width: 200, end: true, tip: "What the new font keeps of the axes" },
]
const PANEL_KEY = "fontthings.instancer.variable.panel-open"

/** "opsz 14 only · wght 300–700": what a font keeps of its axes. */
const axesText = (o: LimitedOutput) => o.axes.map((a) => (a.min === a.max ? `${a.tag} ${num(a.min)} only` : `${a.tag} ${num(a.min)}${a.min < 0 ? " to " : "–"}${num(a.max)}`)).join(" · ")

/** What the new defaults of a family wait for: a name or, of a custom weight or width axis, a class. */
function waitedBy(g: LimitedGroup): MissingValue[] {
  const found = new Map<string, MissingValue>()
  for (const o of g.limited.outputs.filter((x) => x.changed)) {
    for (const a of g.axes) {
      const value = o.at[a.tag]
      const custom = (a.role === "weight" || a.role === "width") && a.tag !== "wght" && a.tag !== "wdth"
      const cls = custom ? (a.role as "weight" | "width") : undefined
      const named = a.values.find((v) => v.change !== "removed" && Math.abs(v.value - value) < 1e-6)
      const nameless = o.missing.some((m) => m.tag === a.tag)
      const classless = custom && named?.cls === null && Math.abs(value - a.default) > 1e-6
      if (!nameless && !classless) continue
      const key = `${a.tag}=${value}`
      found.set(key, { tag: a.tag, value, count: (found.get(key)?.count ?? 0) + 1, cls, ...(nameless ? {} : { name: named?.name }) })
    }
  }
  return [...found.values()].sort(byPlace(g.axes))
}

export function VariablePage(props: { folder: Folder; onChanged: () => void; onShowLog: () => void; onGo: (to: { tool: ToolId; page?: string }) => void }) {
  const { folder, onChanged, onShowLog } = props
  const view = useFontView()
  const { version, refresh: readPending } = usePending()
  const [state, setState] = useState<LimitedState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<ReportMessage | null>(null)
  const [output, setOutput] = useExportOutput("fontthings.instancer.variable.output", folder.path, "variable")
  const [save, setSave] = useSaveChoices()
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem(PANEL_KEY) !== "0")
  const [naming, setNaming] = useState<LimitedGroup | null>(null)
  const [why, setWhy] = useState<Missing | null>(null)
  const [confirm, setConfirm] = useState(false)
  const running = Boolean(state?.job?.running)
  const outputDir = output.folder.trim() || null
  const showPanel = (on: boolean) => {
    setPanelOpen(on)
    localStorage.setItem(PANEL_KEY, on ? "1" : "0")
  }

  // Only the last one asked for is shown: the folder is typed a key at a time.
  const asked = useRef(0)
  const read = useCallback(async () => {
    const n = ++asked.current
    try {
      const s = await api.limitedState(outputDir, output.overwrite)
      if (n === asked.current) setState(s)
    } catch (e) {
      if (n === asked.current) setError(message(e))
    }
  }, [outputDir, output.overwrite])
  useEffect(() => {
    void read()
  }, [read, version, folder])

  /** A change made: why it was refused, or null. */
  const made = async (change: Promise<unknown>): Promise<string | null> => {
    try {
      await change
      setError(null)
      setReport(null)
      await read()
      readPending()
      return null
    } catch (e) {
      return message(e)
    }
  }
  const said = (change: Promise<string | null>) => void change.then((e) => e && setError(e))

  // While it exports, ask how far it is; when it ends, say how it went.
  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      try {
        const s = await api.limitedJob()
        setState((old) => (old ? { ...old, ...s } : old))
        if (s.job?.running) return
        if (s.report) setReport(outcome(s.report, "variable font", true))
        onChanged()
        void read()
        readPending()
      } catch (e) {
        setError(message(e))
      }
    }, 250)
    return () => clearInterval(timer)
  }, [running, onChanged, read, readPending])

  // The rows: the variable fonts, by the families whose axes go together.
  const byId = useMemo(() => new Map((state?.groups ?? []).flatMap((g) => g.limited.outputs.map((o) => [o.id, { group: g, output: o }] as const))), [state])
  const variable = useMemo(() => folder.fonts.filter((f) => byId.has(f.id)), [folder.fonts, byId])
  const groups = useMemo(
    () =>
      (state?.groups ?? [])
        .map((g) => ({ group: g, fonts: g.limited.outputs.flatMap((o) => (folder.fonts[o.id] && view.matches(folder.fonts[o.id]) ? [folder.fonts[o.id]] : [])) }))
        .filter((g) => g.fonts.length),
    [state, folder.fonts, view],
  )
  const rows = useMemo(() => groups.flatMap((g) => g.fonts), [groups])
  const table = useFontTable({ all: variable, rows, selectable: (id) => byId.get(id)?.output.changed ?? false })

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">{error ?? "Reading the variable fonts…"}</div>

  const shown = table.focused ? byId.get(table.focused.id) : undefined
  const chosen = (table.selectedIds.length ? table.selectedIds : rows.map((f) => f.id)).flatMap((id) => byId.get(id) ?? []).filter((c) => c.output.changed)
  const taken = output.overwrite ? chosen.filter((c) => c.output.exists) : []
  const paths = chosen.map((c) => c.output.path.toLowerCase())
  const clashes = new Set(chosen.filter((c) => paths.filter((p) => p === c.output.path.toLowerCase()).length > 1).map((c) => c.output.id))
  const label = chosen.length ? `Export ${plural(chosen.length, "variable font")}` : "Export"
  /** Why the export can't start: said by a dialog when Export is clicked. */
  const missing = ((): Missing | null => {
    if (!variable.length) return { title: "No variable fonts", text: "The folder has no variable fonts: only they have axes to limit." }
    if (!rows.length) return noFontShown(view.clearFilters)
    if (!chosen.length) return { title: "Nothing to export yet", text: "Every axis is whole. Choose in the panel what the new fonts keep of an axis: a range, or one value.", action: panelOpen ? undefined : { label: "Show the axes", run: () => showPanel(true) } }
    const waits = chosen.find((c) => waitedBy(c.group).length)
    if (waits)
      return {
        variant: "warning",
        title: "A new default without a name",
        text: `The default of ${waits.group.family} moves, and the new font takes its style from the axis names: ${waitedBy(waits.group).map((m) => `${m.tag} ${num(m.value)}`).join(" and ")} must have a name${waitedBy(waits.group).some((m) => m.cls) ? " and a class" : ""}.`,
        action: { label: "Name it…", run: () => setNaming(waits.group) },
      }
    const show = (id: number) => () => {
      table.setFocusId(id)
      showPanel(true)
    }
    const wrong = chosen.find((c) => c.output.problems.length)
    if (wrong) return { variant: "warning", title: "A font that can't be made", text: `${folder.fonts[wrong.output.id].file}: ${wrong.output.problems.join(". ")}.`, action: { label: "Show the font", run: show(wrong.output.id) } }
    const clash = chosen.find((c) => clashes.has(c.output.id))
    if (clash) return { variant: "warning", title: "Two variable fonts with the same name", text: `${baseName(clash.output.path)} would be the name of more than one: select only one of them, or give the families different names.`, action: { label: "Show the font", run: show(clash.output.id) } }
    if (!outputDir) return { variant: "warning", title: "No folder to export into", text: "Type or choose the folder of the new fonts in Output.", action: panelOpen ? undefined : { label: "Show the options", run: () => showPanel(true) } }
    return null
  })()
  const start = () => {
    setConfirm(false)
    setReport(null)
    setError(null)
    api.limitedRun(chosen.map((c) => c.output.id), outputDir, output.overwrite, save.reorderTables, save.stamp).then(
      (s) => setState((old) => (old ? { ...old, ...s } : old)),
      (e: unknown) => setError(message(e)),
    )
  }
  const click = () => (missing ? setWhy(missing) : taken.length ? setConfirm(true) : start())
  const undoExport = () => {
    setReport(null)
    api.instancerTravel(true).then(
      () => {
        onChanged()
        void read()
        readPending()
      },
      (e: unknown) => setError(message(e)),
    )
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <Toolbar>
        <FontFilters fonts={folder.fonts} />
        <div className="flex-1" />
        <PendingUndoRedo disabled={running} />
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Options" title="What the new fonts keep of the axes, and the options of the export (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="fit-2:hidden">Options</span>
        </Button>
      </Toolbar>
      {state.job?.running && (
        <JobBar
          doing="Exporting"
          job={state.job}
          stop={{ title: "Stop the export?", kept: "The variable fonts already made stay.", current: "The one being made is finished first.", left: "{n} are not made.", button: "Stop" }}
          onPause={(paused) => said(made(api.convertPause(paused)))}
          onStop={() => said(made(api.convertCancel()))}
        />
      )}
      <div className="flex min-h-0 flex-1">
        <FontTable
          table={table}
          columns={COLUMNS}
          widthsKey="fontthings.instancer.variable.columns"
          commands={
            <Button variant="invisible" className="shrink-0" disabled={running} onClick={click}>
              <UploadIcon /> {label}
            </Button>
          }
          whyOthers={(n) => `${plural(n, "selected font")}: nothing changes in ${n === 1 ? "it" : "them"} here`}
          whyNot={(f) => (byId.get(f.id)?.output.changed ? undefined : "Every axis is whole: limit one in the panel to export this font")}
          groups={groups.map(({ group: g, fonts }) => ({
            key: g.family,
            fonts,
            label: `Select ${g.family}`,
            title: g.family,
            note: `${g.families.length > 1 ? `with ${g.families.slice(1).join(", ")} · ` : ""}${plural(fonts.length, "font")}`,
          }))}
          onOpen={() => showPanel(true)}
          empty={
            variable.length ? (
              <>
                No variable font shown.{" "}
                <button className="text-primary hover:underline" onClick={view.clearFilters}>
                  Show every font
                </button>
              </>
            ) : (
              "The folder has no variable fonts: only they have axes to limit."
            )
          }
          cells={(f) => {
            const o = byId.get(f.id)!.output
            const waits = o.changed && waitedBy(byId.get(f.id)!.group).length > 0
            const wrong = o.changed ? [...o.problems, ...(clashes.has(f.id) ? ["Another variable font would have the same name"] : []), ...(waits ? ["The new default has no name yet"] : [])] : []
            const note = wrong.length ? wrong.join("\n") : o.changed && o.exists ? "A file with this name is there already" : null
            return (
              <>
                <FontCell header className="truncate px-3" title={f.file}>
                  {f.file}
                </FontCell>
                <FontCell className={cn("flex min-w-0 items-center gap-1.5 px-3", !o.changed && "text-muted-foreground")}>
                  {o.changed ? (
                    <>
                      <span className="truncate" title={o.path}>
                        {baseName(o.path)}
                      </span>
                      {note && (
                        <span className={cn("grid shrink-0 place-items-center", wrong.length ? "text-destructive" : "text-attention")} role="img" aria-label={note} title={note}>
                          <AlertIcon />
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="truncate">Nothing changes</span>
                  )}
                </FontCell>
                <FontCell className={cn("truncate px-3 tabular-nums", !o.changed && "text-muted-foreground")} title={axesText(o)}>
                  {axesText(o)}
                </FontCell>
              </>
            )
          }}
        />
        {panelOpen && shown && (
          <LimitsPanel
            file={folder.fonts[shown.output.id].file}
            group={shown.group}
            output={shown.output}
            clash={clashes.has(shown.output.id)}
            to={output}
            save={save}
            running={running}
            onEdit={(change) => made(api.instancerEdit(shown.group.family, change))}
            onName={() => setNaming(shown.group)}
            onAxes={() => props.onGo({ tool: "names", page: "axes" })}
            onOutput={setOutput}
            onSave={setSave}
            onError={setError}
            onClose={() => showPanel(false)}
          />
        )}
      </div>

      <ReportBar
        report={error ? { text: error, error: true } : report}
        onClose={() => {
          setError(null)
          setReport(null)
        }}
        onUndo={undoExport}
        onShowLog={onShowLog}
      />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground" title={outputDir ?? undefined}>
          {chosen.length ? `${plural(chosen.length, "variable font")} ${table.selectedIds.length ? "selected" : "to export"}${outputDir ? ` · into ${outputDir}` : ""}` : variable.length ? "Every axis is whole: nothing to export yet" : ""}
        </span>
        <div className="flex-1" />
        <Button variant="primary" className="shrink-0" disabled={running} onClick={click}>
          <UploadIcon /> {label}
        </Button>
      </footer>

      {naming && (
        <NamesDialog
          family={naming}
          rows={waitedBy(naming)}
          noun="variable font"
          note="They are used here at once."
          onClose={() => setNaming(null)}
          onName={(names) => made(api.variableEdit(naming.family, { kind: "names", names }))}
        />
      )}
      <MissingDialog missing={why} onClose={() => setWhy(null)} />
      <ReplaceDialog open={confirm} what="variable font" paths={taken.map((c) => c.output.path)} onClose={() => setConfirm(false)} onReplace={start} />
    </div>
  )
}

/** The axes of the family of the font shown, what the font becomes, and what is the same for all: the output. */
function LimitsPanel(props: {
  file: string
  group: LimitedGroup
  output: LimitedOutput
  clash: boolean
  to: ReturnType<typeof useExportOutput>[0]
  save: ReturnType<typeof useSaveChoices>[0]
  running: boolean
  onEdit: (change: StaticChange) => Promise<string | null>
  onName: () => void
  onAxes: () => void
  onOutput: ReturnType<typeof useExportOutput>[1]
  onSave: ReturnType<typeof useSaveChoices>[1]
  onError: (text: string) => void
  onClose: () => void
}) {
  const { group: g, output: o, running, to } = props
  const [width, setWidth] = usePanelWidth("fontthings.instancer.variable.panel")
  const waits = o.changed ? waitedBy(g) : []
  const kept = o.instances.filter((i) => i.kept)
  return (
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label="Options">
      <PanelResizer width={width} onResize={setWidth} />
      <PanelHeader title={props.file} tooltip={props.file} onClose={props.onClose}>
        <p className="text-xs text-muted-foreground">{o.changed ? `Becomes ${baseName(o.path)}` : "Every axis is whole: nothing changes"}</p>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {waits.length > 0 && (
          <Banner variant="warning" className="m-4">
            <p>
              The default moves to {waits.map((m) => `${m.tag} ${num(m.value)}`).join(" and ")}, which has no {waits.some((m) => m.name === undefined) ? "name" : "class"} yet: the new font takes its style from it.
            </p>
            <Button size="sm" className="mt-2" onClick={props.onName}>
              Name it…
            </Button>
          </Banner>
        )}
        {o.problems.length > 0 && !waits.length && (
          <Banner variant="warning" className="m-4">
            {o.problems.join(". ")}.
          </Banner>
        )}
        {props.clash && (
          <Banner variant="warning" className="m-4">
            Another variable font would have the same name: select only one of them.
          </Banner>
        )}
        <div className="border-b px-4 py-3">
          <p className="truncate text-xs text-muted-foreground">
            The default: {g.axes.map((a) => `${a.tag} ${num(o.at[a.tag])}`).join(" · ")}
            {o.style && !waits.length ? ` · ${o.style}` : ""}
          </p>
          <Sample fontId={o.id} at={o.at} text={localStorage.getItem("fontthings.axes.sample") || SAMPLE} />
        </div>
        <Section title={g.limited.outputs.length > 1 ? `Axes of ${g.family}, the same for its ${g.limited.outputs.length} fonts` : `Axes of ${g.family}`}>
          <div className="grid gap-5">
            {g.axes.map((a) => (
              <AxisField key={`${g.family}/${a.tag}`} axis={a} limit={g.limited.limits[a.tag]} disabled={running} onLimit={(limit) => void props.onEdit({ kind: "limit", tag: a.tag, limit }).then((e) => e && props.onError(e))} />
            ))}
          </div>
        </Section>
        <Section title={o.changed && o.instances.length ? `Named instances: ${kept.length} of ${o.instances.length} stay` : "Named instances"}>
          {o.instances.length === 0 && <p className="text-muted-foreground">The font has none.</p>}
          {o.changed && o.instances.length > 0 && kept.length === 0 && (
            <Banner variant="warning">
              <p>None of them is in what the axes keep: the apps would list only the default.</p>
              <Button size="sm" className="mt-2" onClick={props.onAxes}>
                Add some in Axes and instances
              </Button>
            </Banner>
          )}
          <ul className="grid gap-1.5">
            {o.instances.map((i, k) => (
              <li key={k} className={cn("flex items-center gap-2", !i.kept && "text-muted-foreground")}>
                <span className="min-w-0 flex-1 truncate">{i.style}</span>
                {!i.kept && (
                  <Badge variant="secondary" title="Out of what the axes keep">
                    Dropped
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        </Section>
        <Section title={`Names of ${g.family}`}>
          <FamilyName
            key={`${g.family}/${g.limited.family_name}`}
            now={g.limited.family_name}
            family={g.family}
            disabled={running}
            help={`Empty: ${g.family}. Another name lets the new fonts be installed next to the originals.`}
            onSet={(name) => props.onEdit({ kind: "limited_name", name })}
          />
        </Section>
        <Section title="Output">
          <OutputFolder value={to.folder} disabled={running} onChange={(folder) => props.onOutput({ folder, proposed: false })} onError={props.onError} />
          {!to.folder.trim() && <span className="text-xs text-destructive">Choose a folder to export into</span>}
          <TakenNames name="instancer-variable-taken" overwrite={to.overwrite} disabled={running} onChange={(overwrite) => props.onOutput({ overwrite })} />
          <SaveChoicesFields className="mt-1 border-t pt-3" value={props.save} disabled={running} onChange={props.onSave} />
        </Section>
      </div>
    </aside>
  )
}

type Mode = "whole" | "range" | "one"
const MODES: [Mode, string][] = [
  ["whole", "Whole"],
  ["range", "Range"],
  ["one", "One value"],
]

/** What the new fonts keep of an axis. */
function AxisField(props: { axis: VariableAxis; limit: AxisLimit | undefined; disabled: boolean; onLimit: (limit: null | { at: number } | AxisLimit) => void }) {
  const { axis: a, limit, disabled } = props
  // A range just chosen is still the whole axis: it is no change until a value of it is.
  const [ranging, setRanging] = useState(false)
  const mode: Mode = limit ? (limit.min === limit.max ? "one" : "range") : ranging ? "range" : "whole"
  const now = limit ?? { min: a.min, default: a.default, max: a.max }
  const set = (patch: Partial<AxisLimit>) => {
    const next = { ...now, ...patch }
    next.default = Math.min(next.max, Math.max(next.min, next.default))
    const whole = next.min === a.min && next.max === a.max && next.default === a.default
    setRanging(whole)
    props.onLimit(whole ? null : next)
  }
  const pick = (m: Mode) => {
    if (m === mode) return
    setRanging(m === "range")
    if (m === "one") props.onLimit({ at: now.default })
    else if (limit) props.onLimit(null)
  }
  const named = a.values.find((v) => v.change !== "removed" && Math.abs(v.value - now.default) < 1e-6)
  const field = (key: keyof AxisLimit, label: string, min: number, max: number) => (
    <FormField label={label}>
      <NumberField limits={{ kind: "float", min, max }} value={now[key]} disabled={disabled} aria-label={`${label} of ${a.name}`} onChange={(v) => v !== null && set({ [key]: v })} />
    </FormField>
  )
  return (
    <FormField as="div" label={a.name === a.tag ? a.tag : `${a.name} (${a.tag})`} limits={`${num(a.min)} to ${num(a.max)}, default ${num(a.default)}`}>
      <div className="segmented w-fit" role="radiogroup" aria-label={a.name}>
        {MODES.map(([m, label]) => (
          <button key={m} role="radio" aria-checked={mode === m} data-on={mode === m} disabled={disabled} onClick={() => pick(m)}>
            <span>
              <span data-text={label}>{label}</span>
            </span>
          </button>
        ))}
      </div>
      {mode === "range" && (
        <>
          <div className="mt-1 grid grid-cols-3 items-start gap-2">
            {field("min", "From", a.min, now.max)}
            {field("default", "Default", now.min, now.max)}
            {field("max", "To", now.min, a.max)}
          </div>
          {now.default !== a.default && <span className="text-xs text-muted-foreground">The default moves from {num(a.default)}: the file can get larger than the original.</span>}
        </>
      )}
      {mode === "one" && (
        <div className="mt-1 grid w-40 gap-1">
          <NumberField limits={{ kind: "float", min: a.min, max: a.max }} value={now.default} disabled={disabled} aria-label={`Value of ${a.name}`} onChange={(v) => v !== null && props.onLimit({ at: v })}>
            <span className="text-xs text-muted-foreground">{named ? `${named.name}. ` : ""}The axis goes.</span>
          </NumberField>
        </div>
      )}
    </FormField>
  )
}
