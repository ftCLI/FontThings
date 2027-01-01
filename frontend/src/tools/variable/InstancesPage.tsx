// Variable fonts › Instances: one list of the instances of a group of variable fonts. Each can be in
// the fonts (fvar, at the next Write) and exported as a static font, at once. The names come from the
// axis names, also those that wait for Write.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { AlertIcon, KebabHorizontalIcon, SidebarCollapseIcon, UploadIcon } from "@primer/octicons-react"
import { AddDialog, AddRow, LocationFields, MissingRow, NamesDialog, SAMPLE, Sample, byPlace, keyOf, location, manyMissing, missingOf, num, sameAt, sum, useRoom, type At, type MissingValue } from "@/components/instances"
import { ChoiceField } from "@/components/form-field"
import { JobBar } from "@/components/job-bar"
import { OutputFolder, TakenNames } from "@/components/new-files-output"
import { PanelHeader } from "@/components/panel-header"
import { PendingFooter, PendingUndoRedo, usePending } from "@/components/pending"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { SaveChoicesFields, useSaveChoices } from "@/components/save-options"
import { Toolbar } from "@/components/toolbar"
import { VariablePicker, useVariableScope, writeScope } from "@/components/variable-picker"
import { Badge, Counter } from "@/components/ui/badge"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu"
import { HeaderCell, gridColumns, headerRowClass, useColumnWidths } from "@/components/ui/data-table"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { Radio } from "@/components/ui/radio"
import { MissingDialog, type Missing } from "@/components/write-dialog"
import { api, type Folder, type StaticChange, type StaticGroup, type StaticInstance, type StaticOutput, type StaticState, type ValueName, type VariableChange, type VariableFamily, type VariableInstance } from "@/lib/api"
import { cn } from "@/lib/utils"
import { FamilyName, ReplaceDialog, Section, baseName, outcome, useExportOutput, type Output } from "@/tools/variable/common"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const COLUMNS = { name: 140, location: 160, font: 125, becomes: 195 }

/** What the instances to export of a group wait for: the values without a name and, of a custom weight or width axis, those without a class. */
function waitedBy(g: StaticGroup, chosen = g.static.instances.filter((i) => i.export)): MissingValue[] {
  const found = missingOf(g.axes, chosen)
  for (const a of g.axes) {
    if ((a.role !== "weight" && a.role !== "width") || a.tag === "wght" || a.tag === "wdth") continue
    for (const m of found) if (m.tag === a.tag) m.cls = a.role
    for (const v of a.values) {
      if (v.change === "removed" || v.cls !== null) continue
      const count = chosen.filter((i) => Math.abs(i.at[a.tag] - v.value) < 1e-6).length
      if (count) found.push({ tag: a.tag, value: v.value, count, name: v.name, cls: a.role })
    }
  }
  return found.sort(byPlace(g.axes))
}
/** The name of an instance in the list: its style, with the family when the words of the axes go there. */
const nameOf = (g: StaticGroup, i: StaticInstance) => (i.outputs[0] ? (g.static.super_family ? i.outputs[0].style : i.outputs[0].full) : "")

/** What the variable fonts have of an instance: it is there, it waits for Write, or it goes at Write. */
type InFont = { on: boolean; change: VariableInstance["change"]; named: VariableInstance | undefined }
type Focus = { family: string; key: string }

export function InstancesPage(props: { folder: Folder; onChanged: () => void; onShowLog: () => void; onPage: (page: string) => void }) {
  const { folder, onChanged, onShowLog } = props
  const { version, refresh: readPending } = usePending()
  const [state, setState] = useState<StaticState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<ReportMessage | null>(null)
  const [output, setOutput] = useExportOutput("fontthings.instancer.output", folder.path, "static")
  const [save, setSave] = useSaveChoices()
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.instancer.panel-open") !== "0")
  const [focus, setFocus] = useState<Focus | null>(null)
  const [adding, setAdding] = useState<{ group: StaticGroup; start: At | null } | null>(null)
  const [naming, setNaming] = useState<{ group: StaticGroup; rows: MissingValue[]; then?: StaticInstance } | null>(null)
  const nameAll = (group: StaticGroup) => setNaming({ group, rows: waitedBy(group) })
  const [families, setFamilies] = useState<VariableFamily[]>([])
  const [exporting, setExporting] = useState(false)
  const [single, setSingle] = useState<{ family: string; instance: StaticInstance } | null>(null)
  const [why, setWhy] = useState<Missing | null>(null)
  const running = Boolean(state?.job?.running)
  const showPanel = (on: boolean) => {
    setPanelOpen(on)
    localStorage.setItem("fontthings.instancer.panel-open", on ? "1" : "0")
  }
  const outputDir = output.folder.trim() || null

  // Only the last one asked for is shown: the folder is typed a key at a time.
  const asked = useRef(0)
  const read = useCallback(async () => {
    const n = ++asked.current
    try {
      const [s, v] = await Promise.all([api.instancerState(outputDir, output.overwrite), api.variableState()])
      if (n !== asked.current) return
      setState(s)
      setFamilies(v.families)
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
      await read()
      readPending()
      return null
    } catch (e) {
      return message(e)
    }
  }
  const edit = (family: string, change: StaticChange) => made(api.instancerEdit(family, change))
  /** A change of the variable fonts (the names of the axes, a named instance): it waits for Write. */
  const variable = (family: string, change: VariableChange) => made(api.variableEdit(family, change))
  const said = (change: Promise<string | null>) => void change.then((e) => e && setError(e))
  const run = (family: string, change: StaticChange) => said(edit(family, change))

  /** What the variable fonts have of an instance. */
  const fontOf = (g: StaticGroup, i: StaticInstance): InFont => {
    const named = families.find((f) => f.family === g.family)?.instances.find((v) => sameAt(v.at, i.at, g.axes))
    return { on: i.origin !== "added", change: named?.change ?? "", named }
  }
  /** Put instances in the variable fonts at the next Write, or take them out; out of them they stay in the list, unless not `listed`. */
  const putInFont = (g: StaticGroup, list: StaticInstance[], on: boolean, listed = true) => said(made(api.variablePut(g.family, list.map((i) => i.at), on, listed)))

  // While it exports, ask how far it is; when it ends, say how it went.
  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      try {
        const s = await api.instancerJob()
        setState((old) => (old ? { ...old, ...s } : old))
        if (s.job?.running) return
        if (s.report) {
          const r = outcome(s.report, "static font")
          const made = s.report.fonts.flatMap((f) => f.out_files.length ? f.out_files.map(baseName) : f.out_file ? [baseName(f.out_file)] : [])
          setReport({ ...r, text: `${r.text}${made.length && made.length < 3 ? `: ${made.join(", ")}` : ""} · in ${baseName(output.folder)}` })
        }
        onChanged()
        void read()
        readPending()
      } catch (e) {
        setError(message(e))
      }
    }, 250)
    return () => clearInterval(timer)
  }, [running, onChanged, read, readPending])

  const all = state?.groups ?? []
  const [scoped, choose] = useVariableScope(folder, all)
  const groups = useMemo(() => (scoped ? [scoped] : []), [scoped])
  const shown = useMemo(() => {
    const group = groups.find((g) => g.family === focus?.family)
    const instance = group?.static.instances.find((i) => i.key === focus?.key)
    if (group && instance) return { group, instance }
    // The panel never opens empty: the first instance of the list.
    const first = group ?? groups.find((g) => g.static.instances.length) ?? groups[0]
    return first ? { group: first, instance: first.static.instances[0] ?? null } : null
  }, [groups, focus])

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">{error ?? "Reading the variable fonts…"}</div>

  const chosen = groups.flatMap((g) => g.static.instances.filter((i) => i.export).map((i) => ({ group: g, instance: i })))
  const files = chosen.flatMap((c) => c.instance.outputs)
  const taken = output.overwrite ? files.filter((o) => o.exists) : []
  const exportLabel = files.length ? `Export ${plural(files.length, "static font")}` : "Export"
  /** Why the export can't start: said by a dialog when Export is clicked. */
  const missing = ((): Missing | null => {
    if (!all.length) return { title: "No variable fonts", text: "The folder has no variable fonts: only they have instances to export." }
    if (!chosen.length) return { title: "No instance to export", text: "Check the instances to export, or add some in the last row of a family." }
    const waits = groups.find((g) => waitedBy(g).length)
    if (waits) {
      const found = waitedBy(waits)
      const names = found.filter((m) => m.name === undefined).length
      return {
        variant: "warning",
        title: names ? `${plural(names, "value")} without a name` : `${plural(found.length, "value")} without a class`,
        text: names
          ? `The static fonts of ${waits.title} take their names from the axis names, and ${names === 1 ? "a value has" : `${names} values have`} none yet.`
          : `The weight and width classes of OS/2 can't be told from a custom axis of ${waits.title}: give one to each value.`,
        action: { label: names ? "Name the values…" : "Set the classes…", run: () => nameAll(waits) },
      }
    }
    const show = (c: { group: StaticGroup; instance: StaticInstance }) => () => {
      setFocus({ family: c.group.family, key: c.instance.key })
      showPanel(true)
    }
    const clash = chosen.find((c) => c.instance.outputs.some((o) => o.clash))
    if (clash)
      return {
        variant: "warning",
        title: "Two static fonts with the same name",
        text: `${clash.instance.outputs.find((o) => o.clash)!.postscript} would be the name of more than one: change the name of an axis value or the family name, or leave one of them out.`,
        action: { label: "Show the instance", run: show(clash) },
      }
    const wrong = chosen.find((c) => c.instance.problems.length)
    if (wrong) return { variant: "warning", title: "A name the fonts can't have", text: `${wrong.instance.problems.join(". ")}.`, action: { label: "Show the instance", run: show(wrong) } }
    return null
  })()
  const exportOne = (g: StaticGroup, i: StaticInstance, sure = false) => {
    const waits = waitedBy(g, [i])
    if (waits.length) return setNaming({ group: g, rows: waits, then: i })
    if (!outputDir) return setExporting(true)
    if (!sure && output.overwrite && i.outputs.some((o) => o.exists)) return setSingle({ family: g.family, instance: i })
    setSingle(null)
    setReport(null)
    setError(null)
    api.instancerRun(outputDir, output.overwrite, save.reorderTables, save.stamp, [g.family], i.at).then(
      (s) => setState((old) => (old ? { ...old, ...s } : old)),
      (e: unknown) => setError(message(e)),
    )
  }
  const start = () => {
    setReport(null)
    setError(null)
    const some = groups.length < all.length ? groups.map((g) => g.family) : null
    api.instancerRun(outputDir, output.overwrite, save.reorderTables, save.stamp, some).then(
      (s) => setState((old) => (old ? { ...old, ...s } : old)),
      (e: unknown) => setError(message(e)),
    )
  }
  const undoExport = () => {
    setReport(null)
    api.instancerTravel(true).then(() => {
      onChanged()
      void read()
      readPending()
    }, (e: unknown) => setError(message(e)))
  }

  const here = families.filter((f) => f.family === scoped?.family)
  const elsewhere = new Set(families.filter((f) => f !== here[0]).flatMap((f) => f.waiting)).size
  const vf = here.flatMap((f) => f.instances)
  const count = (c: VariableInstance["change"]) => vf.filter((v) => v.change === c).length
  const waitingFonts = new Set(here.flatMap((f) => f.waiting)).size
  const changed = [count("add") && `${count("add")} new in the fonts`, count("rename") && `${count("rename")} renamed`, count("remove") && `${count("remove")} removed`].filter(Boolean)
  const summary = changed.length ? `${changed.join(", ")}${waitingFonts ? ` · ${plural(waitingFonts, "variable font")} to write` : ""}` : ""

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <Toolbar>
        <VariablePicker
          folder={folder}
          groups={all}
          current={scoped}
          disabled={running}
          onChoose={(family) => {
            choose(family)
            setReport(null)
            setError(null)
          }}
          onRegroup={() => {
            void read()
            readPending()
          }}
          onError={setError}
        />
        <div className="flex-1" />
        <PendingUndoRedo disabled={running} />
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Details" title="How the instance shown looks, and its names (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="fit-2:hidden">Details</span>
        </Button>
      </Toolbar>
      {state.job?.running && (
        <JobBar
          doing="Exporting"
          job={state.job}
          stop={{ title: "Stop the export?", kept: "The static fonts already made stay.", current: "The one being made is finished first.", left: "{n} are not made.", button: "Stop" }}
          onPause={(paused) => said(made(api.convertPause(paused)))}
          onStop={() => said(made(api.convertCancel()))}
        />
      )}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto">
          {!all.length ? (
            <p className="p-6 text-muted-foreground">The folder has no variable fonts: only they have instances to export.</p>
          ) : (
            <InstancesTable
              groups={groups}
              focus={shown?.instance ? { family: shown.group.family, key: shown.instance.key } : null}
              disabled={running}
              onFocus={setFocus}
              onOpen={() => showPanel(true)}
              onEdit={edit}
              onRun={run}
              onVariable={variable}
              onAxes={() => props.onPage("axes")}
              fontOf={fontOf}
              onFont={putInFont}
              onExportOne={exportOne}
              onNameAll={nameAll}
              onSeveral={(group, start) => setAdding({ group, start })}
              onError={setError}
            />
          )}
        </div>
        {panelOpen && shown && (
          <DetailsPanel
            folder={folder}
            group={shown.group}
            instance={shown.instance}
            running={running}
            onEdit={(change) => edit(shown.group.family, change)}
            onNameAll={() => nameAll(shown.group)}
            onExport={() => shown.instance && exportOne(shown.group, shown.instance)}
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
        <span className="min-w-0 truncate text-muted-foreground">{[summary || (all.length > 0 && `${plural(chosen.length, "instance")} to export`), elsewhere && `${plural(elsewhere, "other font")} to write`].filter(Boolean).join(" · ")}</span>
        <PendingFooter part="instances" without="instances" scope={writeScope(all, scoped, folder)} disabled={running}>
          <Button className="shrink-0" disabled={running} onClick={() => (missing ? setWhy(missing) : setExporting(true))}>
            <UploadIcon /> {exportLabel}…
          </Button>
        </PendingFooter>
      </footer>

      {adding && (
        <AddDialog
          family={adding.group}
         
          into={`Of ${adding.group.title}`}
          taken={adding.group.static.instances.map((i) => i.at)}
          start={adding.start}
          onClose={() => setAdding(null)}
          onAdd={(at, names) => variable(adding.group.family, { kind: "add", at, names })}
        />
      )}
      {naming && (
        <NamesDialog
          family={naming.group}
          rows={naming.rows}
         
          note="They are used here at once."
          onClose={() => setNaming(null)}
          onName={async (names: ValueName[]) => {
            const refused = await variable(naming.group.family, { kind: "names", names })
            if (!refused && naming.then) exportOne({ ...naming.group, axes: naming.group.axes.map((a) => ({ ...a, values: a.values.map((v) => ({ ...v, cls: v.cls ?? 0 })) })) }, { ...naming.then, missing: [] })
            return refused
          }}
        />
      )}
      <ExportDialog
        open={exporting}
        files={files.length}
        overlaps={state.options.overlaps}
        output={output}
        save={save}
        onOverlaps={(value) => said(made(api.instancerSetOption("overlaps", value)))}
        onOutput={setOutput}
        onSave={setSave}
        taken={taken.length}
        onError={setError}
        onClose={() => setExporting(false)}
        onExport={() => {
          setExporting(false)
          start()
        }}
      />
      <ReplaceDialog open={single !== null} what="static font" paths={(single?.instance.outputs ?? []).filter((o) => o.exists).map((o) => o.path)} onClose={() => setSingle(null)} onReplace={() => single && exportOne(groups.find((g) => g.family === single.family)!, single.instance, true)} />
      <MissingDialog missing={why} onClose={() => setWhy(null)} />
    </div>
  )
}

type MenuItem = typeof DropdownMenuItem | typeof ContextMenuItem
type MenuSeparator = typeof DropdownMenuSeparator | typeof ContextMenuSeparator

function InstancesTable(props: {
  groups: StaticGroup[]
  focus: Focus | null
  disabled: boolean
  onFocus: (f: Focus) => void
  onOpen: () => void
  onEdit: (family: string, change: StaticChange) => Promise<string | null>
  onRun: (family: string, change: StaticChange) => void
  onVariable: (family: string, change: VariableChange) => Promise<string | null>
  /** The page of the names of the axes. */
  onAxes: () => void
  fontOf: (g: StaticGroup, i: StaticInstance) => InFont
  onFont: (g: StaticGroup, list: StaticInstance[], on: boolean, listed?: boolean) => void
  onExportOne: (g: StaticGroup, i: StaticInstance) => void
  onNameAll: (group: StaticGroup) => void
  onSeveral: (group: StaticGroup, start: At | null) => void
  onError: (text: string) => void
}) {
  const { disabled } = props
  const [draft, setDraft] = useState<{ family: string; start: At } | null>(null)
  const widths = useColumnWidths("fontthings.instancer.widths", COLUMNS)
  const [table, room] = useRoom()
  // With little room the file goes first: its name is the one of the instance, and the panel has it.
  const tight = room < sum(COLUMNS) + 48
  const template = tight ? "minmax(0,1fr) 116px 72px 40px" : gridColumns([widths.width("name"), widths.width("location"), widths.width("font"), { width: widths.width("becomes"), fill: true }, 48])
  const columns = tight ? 4 : 5
  const flat = props.groups.flatMap((g) => g.static.instances.map((i) => ({ family: g.family, key: i.key })))
  const focused = () => {
    const g = props.groups.find((x) => x.family === props.focus?.family)
    const i = g?.static.instances.find((x) => x.key === props.focus?.key)
    return g && i ? { g, i } : null
  }
  const move = (by: number) => {
    const k = flat.findIndex((r) => r.family === props.focus?.family && r.key === props.focus.key)
    const next = flat[Math.min(flat.length - 1, Math.max(0, k + by))]
    if (!next) return
    props.onFocus(next)
    document.getElementById(rowId(next))?.scrollIntoView({ block: "nearest" })
  }
  const startOf = (g: StaticGroup): At | null => {
    const from = focused()
    return from?.g.family === g.family ? from.i.at : null
  }
  const openDraft = (g: StaticGroup) => setDraft({ family: g.family, start: Object.fromEntries(g.axes.map((a) => [a.tag, startOf(g)?.[a.tag] ?? a.default])) })
  const toggle = (g: StaticGroup, list: StaticInstance[], on: boolean) => {
    const at = list.filter((i) => i.export !== on).map((i) => i.at)
    if (at.length && !disabled) props.onRun(g.family, { kind: "export", at, on })
  }
  const remove = (g: StaticGroup, list: StaticInstance[]) => props.onRun(g.family, { kind: "remove", at: list.map((i) => i.at) })

  /** An instance added here goes from the list, in the variable fonts at the next Write or not. */
  const drop = (g: StaticGroup, i: StaticInstance) => {
    if (i.origin === "added") remove(g, [i])
    else props.onFont(g, [i], false, false)
  }

  // One list for the right-click menu of a row and its "⋯".
  const rowItems = (g: StaticGroup, i: StaticInstance, Item: MenuItem, Separator: MenuSeparator): ReactNode => {
    const f = props.fontOf(g, i)
    const v = f.named
    const renamable = v && v.origin === "fvar" && v.change !== "remove" && v.style !== v.fresh_style && !v.missing.length
    return (
      <>
        <Item disabled={disabled} onSelect={() => props.onExportOne(g, i)}>
          Export this instance
        </Item>
        <Item onSelect={props.onOpen}>Show its names and files</Item>
        <Separator />
        {f.on ? (
          <Item disabled={disabled} onSelect={() => props.onFont(g, [i], false)}>
            {f.change === "add" ? "Only export it, not in the variable fonts" : "Remove from the variable fonts"}
          </Item>
        ) : (
          <Item disabled={disabled} onSelect={() => props.onFont(g, [i], true)}>
            {f.change === "remove" ? "Keep it in the variable fonts" : "Put it in the variable fonts"}
          </Item>
        )}
        {v && renamable && (
          <Item disabled={disabled} onSelect={() => void props.onVariable(g.family, { kind: "instance", at: i.at, fvar: v.change === "rename" ? null : "rename" }).then((e) => e && props.onError(e))}>
            {v.change === "rename" ? `Keep the name of the font: “${v.style}”` : `Rename from the axis names: “${v.fresh_style}”`}
          </Item>
        )}
        {(i.origin === "waiting" || (i.origin === "added" && f.change !== "remove")) && (
          <Item variant="danger" disabled={disabled} onSelect={() => drop(g, i)}>
            Remove from the list
          </Item>
        )}
      </>
    )
  }
  const groupItems = (g: StaticGroup, Item: MenuItem, Separator: MenuSeparator): ReactNode => {
    const added = g.static.instances.filter((i) => i.origin === "added" && props.fontOf(g, i).change !== "remove")
    const renamable = g.instances.filter((i) => i.origin === "fvar" && !i.change && i.style !== i.fresh_style && !i.missing.length)
    return (
      <>
        <Item disabled={disabled} onSelect={() => toggle(g, g.static.instances, true)}>
          Export all its instances
        </Item>
        <Item disabled={disabled} onSelect={() => toggle(g, g.static.instances, false)}>
          Leave all of them out
        </Item>
        <Separator />
        <Item onSelect={props.onAxes}>Edit the axis names…</Item>
        {renamable.length > 0 && (
          <Item disabled={disabled} title={renamable.map((i) => `${i.style} → ${i.fresh_style}`).join("\n")} onSelect={() => void props.onVariable(g.family, { kind: "rename", at: renamable.map((i) => i.at) }).then((e) => e && props.onError(e))}>
            Rename {plural(renamable.length, "instance")} from the axis names
          </Item>
        )}
        {added.length > 0 && (
          <Item variant="danger" disabled={disabled} onSelect={() => remove(g, added)}>
            Remove the {plural(added.length, "instance")} only to export
          </Item>
        )}
      </>
    )
  }
  return (
    <div
      ref={table}
      role="grid"
      aria-label="Instances"
      aria-activedescendant={props.focus ? rowId(props.focus) : undefined}
      tabIndex={0}
      className="grid outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
      style={{ gridTemplateColumns: template, minWidth: tight ? undefined : widths.width("name") + widths.width("location") + widths.width("font") + widths.width("becomes") + 48 }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        const now = focused()
        const by = { ArrowDown: 1, ArrowUp: -1, Home: -flat.length, End: flat.length }[e.key]
        if (by !== undefined) move(by)
        else if (e.key === "Enter") props.onOpen()
        else if (e.key === " " && now) toggle(now.g, [now.i], !now.i.export)
        else if (e.key === "Insert") openDraft(now?.g ?? props.groups[0])
        else if (e.key === "Delete" && now && (now.i.origin === "waiting" || (now.i.origin === "added" && props.fontOf(now.g, now.i).change !== "remove")) && !disabled) drop(now.g, now.i)
        else return
        e.preventDefault()
      }}
    >
      <div role="row" className={cn("sticky top-0 z-10 col-span-full grid grid-cols-subgrid", headerRowClass)}>
        <HeaderCell resize={tight ? undefined : widths.resize("name")} title="The name of the instance: in the variable fonts, and the style of the static ones">
          Instance
        </HeaderCell>
        {!tight && (
          <HeaderCell resize={widths.resize("location")} title="The values of the axes">
            Location
          </HeaderCell>
        )}
        <HeaderCell resize={tight ? undefined : widths.resize("font")} title="Checked: it is a named instance of the variable fonts, or will be at the next Write (fvar)">
          In the font
        </HeaderCell>
        <HeaderCell line="none" title="Checked: Export makes a static font of it, from each variable font">
          Export
        </HeaderCell>
        <HeaderCell line="none" />
      </div>
      {props.groups.map((g) => {
        const list = g.static.instances
        const on = list.filter((i) => i.export).length
        const also = g.families.slice(1)
        return (
          <Fragment key={g.family}>
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <div role="row" className="col-span-full grid h-8 grid-cols-subgrid items-center border-b bg-muted">
                  <div role="rowheader" aria-colspan={columns - 3} className={cn("flex w-0 min-w-full items-center gap-2 px-4", !tight && "col-span-2")}>
                    <span className="max-w-[60%] shrink-0 truncate font-semibold" title={g.families.join(", ")}>
                      {g.title}
                    </span>
                    <span className="min-w-0 truncate text-xs text-muted-foreground">
                      {also.length && !g.alone ? `with ${also.join(", ")} · ` : ""}
                      {plural(g.fonts.length, "font")}
                    </span>
                  </div>
                  <div role="gridcell" className="truncate px-4 text-xs text-muted-foreground">
                    {list.filter((i) => i.origin !== "added").length} of {list.length}
                  </div>
                  <div role="gridcell" className="flex items-center gap-2 px-4">
                    <Checkbox
                      checked={on === 0 ? false : on === list.length ? true : "indeterminate"}
                      disabled={disabled || !list.length}
                      aria-label={`Export the instances of ${g.family}`}
                      onCheckedChange={() => toggle(g, list, on < list.length)}
                    />
                    {!tight && <span className="text-xs text-muted-foreground">{on} of {list.length}</span>}
                  </div>
                  <div role="gridcell" className="-col-end-1 flex justify-end pr-2">
                    <RowMenu label={`Commands of ${g.family}`}>{groupItems(g, DropdownMenuItem, DropdownMenuSeparator)}</RowMenu>
                  </div>
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent>{groupItems(g, ContextMenuItem, ContextMenuSeparator)}</ContextMenuContent>
            </ContextMenu>
            <MissingRow family={g} columns={columns} found={waitedBy(g)} onName={(tag, value, name) => props.onVariable(g.family, { kind: "name", tag, value, name })} onAll={() => props.onNameAll(g)} />
            {!list.length && <p className="col-span-full border-b px-4 py-2 text-muted-foreground">The fonts have no named instances: add those to export here.</p>}
            {list.map((i) => {
              const at: Focus = { family: g.family, key: i.key }
              const current = props.focus?.family === at.family && props.focus.key === at.key
              const file = i.outputs[0]
              const font = props.fontOf(g, i)
              const warning = <Warning instance={i} />
              return (
                <ContextMenu key={i.key}>
                  <ContextMenuTrigger asChild>
                    <div
                      role="row"
                      id={rowId(at)}
                      aria-selected={current}
                      className={cn("col-span-full grid h-8 grid-cols-subgrid items-center border-b hover:bg-accent", current && "bg-selection")}
                      onClick={() => props.onFocus(at)}
                      onDoubleClick={props.onOpen}
                    >
                      <div role="rowheader" className={cn("flex min-w-0 items-center gap-2 px-4", !i.export && !font.on && "text-muted-foreground")}>
                        {i.missing.length ? (
                          <span className="truncate text-muted-foreground" title={`${i.missing.map((m) => `${m.tag} ${num(m.value)}`).join(" and ")}: name it in the row under the family`}>
                            {tight ? location(i.at, g.axes) : "No name yet"}
                          </span>
                        ) : (
                          <span className="truncate" title={file?.full}>
                            {nameOf(g, i)}
                          </span>
                        )}
                        {font.change === "rename" && !tight && <span className="truncate text-xs text-muted-foreground">was {font.named?.style}</span>}
                        {tight && warning}
                      </div>
                      {tight ? null : (i.origin === "waiting" || (i.origin === "added" && font.change !== "remove")) && !disabled ? (
                        <LocationFields
                          at={i.at}
                          axes={g.axes}
                          onEdit={() => props.onFocus(at)}
                          onPlace={async (to) => {
                            const refused = i.origin === "waiting" ? await props.onVariable(g.family, { kind: "place", at: i.at, to }) : await props.onEdit(g.family, { kind: "place", at: i.at, to })
                            if (!refused) props.onFocus({ family: g.family, key: keyOf(to) })
                            return refused
                          }}
                        />
                      ) : (
                        <div role="gridcell" className="truncate px-4 text-muted-foreground tabular-nums" title={location(i.at, g.axes)}>
                          {location(i.at, g.axes)}
                        </div>
                      )}
                      <div role="gridcell" className="flex items-center gap-2 px-4" onDoubleClick={(e) => e.stopPropagation()}>
                        <Checkbox checked={font.on} disabled={disabled} aria-label={`${nameOf(g, i) || location(i.at, g.axes)} in the variable fonts`} onCheckedChange={(v) => props.onFont(g, [i], v === true)} />
                        {font.change === "add" && <Badge variant="success" title="The variable fonts get it at the next Write">New</Badge>}
                        {font.change === "remove" && <Badge variant="danger" title="The variable fonts lose it at the next Write">{tight ? "Goes" : "Removed"}</Badge>}
                        {font.change === "rename" && !tight && <Badge variant="accent">Renamed</Badge>}
                      </div>
                      <div role="gridcell" className={cn("flex min-w-0 items-center gap-2 px-4", !i.export && "text-muted-foreground")} onDoubleClick={(e) => e.stopPropagation()}>
                        <Checkbox checked={i.export} disabled={disabled} aria-label={`Export ${nameOf(g, i) || location(i.at, g.axes)}`} onCheckedChange={(v) => toggle(g, [i], v === true)} />
                        {tight || !i.export ? null : file && !i.missing.length ? (
                          <>
                            <span className="truncate" title={i.outputs.map((o) => o.path).join("\n")}>
                              {baseName(file.path)}
                            </span>
                            {i.outputs.length > 1 && (
                              <Counter title={i.outputs.map((o) => baseName(o.path)).join("\n")} aria-label={`${i.outputs.length - 1} more`}>
                                +{i.outputs.length - 1}
                              </Counter>
                            )}
                            {warning}
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </div>
                      <div role="gridcell" className="flex justify-end pr-2">
                        <RowMenu label={`Commands of ${nameOf(g, i) || location(i.at, g.axes)}`}>{rowItems(g, i, DropdownMenuItem, DropdownMenuSeparator)}</RowMenu>
                      </div>
                    </div>
                  </ContextMenuTrigger>
                  <ContextMenuContent>{rowItems(g, i, ContextMenuItem, ContextMenuSeparator)}</ContextMenuContent>
                </ContextMenu>
              )
            })}
            {!disabled && (
              <AddRow
                family={g}
                columns={columns}
               
                start={draft?.family === g.family ? draft.start : null}
                onStart={(open) => (open ? openDraft(g) : setDraft(null))}
                taken={(at) => {
                  const there = list.find((i) => sameAt(i.at, at, g.axes))
                  return there ? nameOf(g, there) : null
                }}
                onAdd={async (at) => {
                  const refused = await props.onVariable(g.family, { kind: "add", at: [at] })
                  if (!refused) props.onFocus({ family: g.family, key: keyOf(at) })
                  return refused
                }}
                onSeveral={(start) => props.onSeveral(g, start ?? startOf(g))}
              />
            )}
          </Fragment>
        )
      })}
    </div>
  )
}
const rowId = (f: Focus) => `instance-${f.family}-${f.key}`

function RowMenu(props: { label: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="invisible" size="sm" aria-label={props.label} title="Commands">
          <KebabHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{props.children}</DropdownMenuContent>
    </DropdownMenu>
  )
}

/** What to know before an instance is exported: a name that is wrong or of another one, a file that is replaced. */
function Warning({ instance: i }: { instance: StaticInstance }) {
  if (!i.export || i.missing.length) return null
  const wrong = [...i.problems, ...(i.outputs.some((o) => o.clash) ? ["Another static font has the same name"] : [])]
  const text = wrong.length ? wrong.join("\n") : i.outputs.some((o) => o.exists) ? "A file with this name is there already" : null
  if (!text) return null
  return (
    <span className={cn("grid shrink-0 place-items-center", wrong.length ? "text-destructive" : "text-attention")} role="img" aria-label={text} title={text}>
      <AlertIcon />
    </span>
  )
}

/** How the instance clicked looks in each font, its names, and those of its family. */
function DetailsPanel(props: {
  folder: Folder
  group: StaticGroup
  instance: StaticInstance | null
  running: boolean
  onEdit: (change: StaticChange) => Promise<string | null>
  onNameAll: () => void
  onExport: () => void
  onError: (text: string) => void
  onClose: () => void
}) {
  const { group: g, instance: i, running } = props
  const [width, setWidth] = usePanelWidth("fontthings.instancer.panel")
  const others = g.axes.filter((a) => a.role === "width" || a.role === "optical" || a.role === "other")
  const waits = waitedBy(g)
  const run = (change: StaticChange) => void props.onEdit(change).then((e) => e && props.onError(e))
  return (
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label="Details">
      <PanelResizer width={width} onResize={setWidth} />
      <PanelHeader title={i ? (i.missing.length ? "Instance without a name" : (i.outputs[0]?.full ?? g.title)) : g.title} onClose={props.onClose}>
        <p className="text-xs text-muted-foreground">{i ? location(i.at, g.axes) : "No instances yet"}</p>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {i && i.export && i.missing.length > 0 && manyMissing(waits) && (
          <Banner variant="warning" className="m-4">
            <p>Its name comes from the axis names, and {i.missing.map((m) => `${m.tag} ${num(m.value)}`).join(" and ")} {i.missing.length > 1 ? "have" : "has"} none yet.</p>
            <Button size="sm" className="mt-2" onClick={props.onNameAll}>
              Name {plural(waits.length, "value")}…
            </Button>
          </Banner>
        )}
        {i && i.problems.length > 0 && (
          <Banner variant="warning" className="m-4">
            {i.problems.join(". ")}
          </Banner>
        )}
        {i?.outputs.map((o) => <StaticFont key={o.id} folder={props.folder} output={o} at={i.at} named={!i.missing.length} />)}

        {i && (
          <div className="border-b px-4 py-3">
            <Button size="sm" disabled={running} onClick={props.onExport}>
              <UploadIcon /> Export this instance
            </Button>
          </div>
        )}
        <Section title={`Static fonts of ${g.title}`}>
          <FamilyName key={`${g.family}/${g.static.family_name}`} now={g.static.family_name} family={g.title} disabled={running} onSet={(name) => props.onEdit({ kind: "family_name", name })} />
          {others.length > 0 && (
            <div role="radiogroup" aria-label="Where the words go" className="grid gap-2.5">
              <span className="text-xs text-muted-foreground">The words of {others.map((a) => a.name).join(", ")} go</span>
              <ChoiceField control={<Radio name="instancer-super" checked={g.static.super_family} disabled={running} onChange={() => run({ kind: "super_family", on: true })} />} label="In the style: one family with all of them" disabled={running} />
              <ChoiceField control={<Radio name="instancer-super" checked={!g.static.super_family} disabled={running} onChange={() => run({ kind: "super_family", on: false })} />} label="In the family name: a family for each" disabled={running} />
            </div>
          )}
        </Section>
      </div>
    </aside>
  )
}

/** Where the static fonts go and how they are made: what the last export had, until it is changed. */
function ExportDialog(props: {
  open: boolean
  files: number
  taken: number
  overlaps: StaticState["options"]["overlaps"]
  output: Output
  save: ReturnType<typeof useSaveChoices>[0]
  onOverlaps: (value: "keep" | "remove") => void
  onOutput: (patch: Partial<Output>) => void
  onSave: ReturnType<typeof useSaveChoices>[1]
  onError: (text: string) => void
  onClose: () => void
  onExport: () => void
}) {
  const { output } = props
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-w-120">
        <DialogHeader>
          <DialogTitle>Export {plural(props.files, "static font")}</DialogTitle>
          <DialogDescription>New files: the variable fonts stay as they are, also if they have changes waiting for Write</DialogDescription>
        </DialogHeader>
        <DialogBody className="p-0">
        <Section title="Overlapping contours">
          <div role="radiogroup" aria-label="Overlapping contours" className="grid gap-2.5">
            <ChoiceField control={<Radio name="instancer-overlaps" checked={props.overlaps === "keep"}  onChange={() => props.onOverlaps("keep")} />} label="Keep them" help="As the variable fonts have them."  />
            <ChoiceField control={<Radio name="instancer-overlaps" checked={props.overlaps === "remove"}  onChange={() => props.onOverlaps("remove")} />} label="Remove them" help="As static fonts usually are. Slower."  />
          </div>
        </Section>
        <Section title="Output">
          <OutputFolder value={output.folder}  onChange={(folder) => props.onOutput({ folder, proposed: false })} onError={props.onError} />
          {!output.folder.trim() && <span className="text-xs text-destructive">Choose a folder to export into</span>}
          {props.taken > 0 && <Banner variant="warning">{plural(props.taken, "file")} with these names {props.taken === 1 ? "is" : "are"} there already, and will be replaced. Undo puts them back.</Banner>}
          <TakenNames name="instancer-taken" overwrite={output.overwrite}  onChange={(overwrite) => props.onOutput({ overwrite })} />
          <SaveChoicesFields className="mt-1 border-t pt-3" value={props.save}  onChange={props.onSave} />
        </Section>
        </DialogBody>
        <DialogFooter>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => output.folder.trim() && props.onExport()}>
            Export
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** One static font: from which variable font, how it looks, its names and its file. */
function StaticFont(props: { folder: Folder; output: StaticOutput; at: At; named: boolean }) {
  const { output: o } = props
  const source = props.folder.fonts[o.id]?.file ?? ""
  const lines: [string, string, string][] = [
    ["Family", o.family, "Family name (ID 16, or 1)"],
    ["Style", o.style, "Style name (ID 17, or 2)"],
    ...(o.family_id1 !== o.family ? ([["Family name", `${o.family_id1} · ${o.style_id2}`, "Family name and style name of the apps with four styles for a family (IDs 1 and 2)"]] as [string, string, string][]) : []),
    ["Weight, width", `${o.weight_class ?? "—"}, ${o.width_class ?? "—"}`, "OS/2.usWeightClass, OS/2.usWidthClass"],
    ["File", baseName(o.path), o.path],
  ]
  return (
    <div className="border-b px-4 py-3">
      <p className="truncate text-xs text-muted-foreground" title={source}>
        From {source}
      </p>
      <Sample fontId={o.id} at={props.at} text={localStorage.getItem("fontthings.axes.sample") || SAMPLE} />
      {props.named && (
        <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
          {lines.map(([label, value, tip]) => (
            <Fragment key={label}>
              <dt className="text-muted-foreground" title={tip}>
                {label}
              </dt>
              <dd className="truncate select-text" title={tip}>
                {value}
              </dd>
            </Fragment>
          ))}
        </dl>
      )}
      {props.named && o.dropped && <p className="mt-1 text-xs text-muted-foreground">The PostScript name and the file can't have {[...o.dropped].join(" ")}: they are written without.</p>}
      {o.clash && <p className="mt-1 text-destructive">Another static font has the same name.</p>}
    </div>
  )
}
