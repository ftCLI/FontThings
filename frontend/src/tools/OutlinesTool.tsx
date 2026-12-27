import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AlertIcon, CheckCircleIcon, ChecklistIcon, ChevronLeftIcon, ChevronRightIcon, PencilIcon, ScreenFullIcon, SidebarCollapseIcon, SyncIcon, XCircleIcon, XIcon } from "@primer/octicons-react"
import { FontFilters, useFontGroups, useFontView } from "@/components/font-view"
import { FontCell, FontTable, useFontTable } from "@/components/font-table"
import { UndoRedo } from "@/components/undo-redo"
import { OperationsPanel } from "@/components/operations-panel"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { Badge, Counter } from "@/components/ui/badge"
import { LabelGroup } from "@/components/ui/label-group"
import { Button } from "@/components/ui/button"
import { JobBar } from "@/components/job-bar"
import { MissingDialog, WriteDialog, noFontShown, type Missing } from "@/components/write-dialog"
import { Banner } from "@/components/ui/banner"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { Toolbar } from "@/components/toolbar"
import { api, type FontFile, type Folder, type GlyphDrawing, type GlyphDrawings, type OutlinesCommand, type OutlinesReport, type OutlinesResult, type OutlinesState } from "@/lib/api"
import { cn } from "@/lib/utils"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** How an item of a command is counted: "3 glyphs", "1 mapping". */
/** The ranges are named in words: not in the type of the glyph names. */
const isRanges = (c: OutlinesCommand) => c.group === "Character ranges"
const unitOf = (c: OutlinesCommand, n: number) => (c.unit === "font" ? "" : plural(n, c.unit))

/** The short name of a command in a cell of the table. */
const shortTitle = (c: OutlinesCommand) => c.title.replace(/^Remove glyphs$/, "Remove").replace(/ \(.*\)$/, "")

/**
 * Outlines and glyphs: the fonts of the folder in a table, as in Fix, with what the commands
 * checked change in each one; the commands, grouped, in the panel. They are checked on copies of
 * the selected fonts (or of all those shown; only what was not checked yet). Each Apply is one step
 * of Undo. In Glyph set Check and Apply run the commands chosen, in the order of the list. Outlines
 * has no boxes: both run the command opened, which the table shows, as on contours that another
 * command redrew first it would not do what its check showed; with none opened Check tries them all.
 */
export function OutlinesTool(props: { /** The commands on the contours and the units per em, or those on which glyphs there are. */ part: "outlines" | "glyphs"; /** The command to show at first, asked by another tool. */ focus?: string; folder: Folder; onChanged: () => void; onShowLog: () => void }) {
  const { folder, onChanged, onShowLog } = props
  const [state, setState] = useState<OutlinesState | null>(null)
  // In Glyph set, the commands whose box is checked: the ones Check and Apply run.
  const [chosenSet, setChosen] = useState<Set<string>>(new Set())
  // The command opened in the panel: the table shows what it does to each font.
  const [focusId, setFocusId] = useState<string | null>(props.focus ?? null)
  const [applyOpen, setApplyOpen] = useState(false)
  const view = useFontView()
  const [onlyChanging, setOnlyChanging] = useState(() => localStorage.getItem("fontthings.outlines.only") === "1")
  const [panelOpen, setPanelOpen] = useState(() => Boolean(props.focus) || localStorage.getItem("fontthings.outlines.panel-open") !== "0")
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.outlines.panel-open", open ? "1" : "0")
  }
  const [report, setReport] = useState<ReportMessage | null>(null)
  const [noCheck, setNoCheck] = useState(false)
  const running = Boolean(state?.job?.running)

  const call = useCallback(
    async (fn: () => Promise<OutlinesState>) => {
      try {
        const s = await fn()
        setState(s)
        return s
      } catch (e) {
        setReport({ text: message(e), error: true, undo: false })
        return null
      }
    },
    [],
  )

  useEffect(() => {
    void call(api.outlinesState)
  }, [folder.path, call])

  // While a check or an Apply runs, ask for its progress; when it ends, the folder may have changed.
  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      const s = await api.outlinesState()
      setState(s)
      if (!s.job?.running) onChanged()
    }, 250)
    return () => clearInterval(timer)
  }, [running, onChanged])

  // An Apply says how it went when its report comes, once: the state keeps the report after the bar
  // is closed, and the job may be a check by then (the fonts written are checked again at once).
  const applying = useRef(false)
  useEffect(() => {
    if (state?.job?.running && state.job.kind === "apply") applying.current = true
    if (!applying.current || !state?.report) return
    applying.current = false
    setReport(outcome(state.report))
  }, [state])

  const travel = useCallback(
    async (back: boolean) => {
      setReport(null)
      if (await call(back ? api.outlinesUndo : api.outlinesRedo)) onChanged()
    },
    [call, onChanged],
  )

  const commands = useMemo(() => (state?.catalog ?? []).filter((c) => ["Glyphs", "Character ranges"].includes(c.group) === (props.part === "glyphs")), [state, props.part])
  /** What was checked of these commands, by font: the other tool has the results of its own. */
  const results = useMemo(() => {
    const mine = Object.entries(state?.results ?? {}).map(([font, found]) => [font, Object.fromEntries(Object.entries(found).filter(([id]) => commands.some((c) => c.id === id)))] as const)
    return Object.fromEntries(mine.filter(([, found]) => Object.keys(found).length)) as OutlinesState["results"]
  }, [state, commands])
  const resultOf = useCallback((fontId: number, id: string): OutlinesResult | undefined => results[String(fontId)]?.[id], [results])
  /** The commands that change a font, of those checked on it. */
  const changing = useCallback((fontId: number) => commands.filter((c) => resultOf(fontId, c.id)?.status === "needed"), [commands, resultOf])
  const shown = useMemo(
    () =>
      folder.fonts
        .filter(view.matches)
        .filter((f) => !onlyChanging || changing(f.id).length > 0)
        .sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true })),
    [folder.fonts, view.matches, onlyChanging, changing],
  )
  const { groups, rows, fileOf } = useFontGroups(shown)
  const table = useFontTable({ all: folder.fonts, rows })
  const { selectedIds } = table
  const focused = commands.find((c) => c.id === focusId) ?? null
  /** One command at a time, with no boxes: the one opened. */
  const single = props.part === "outlines"
  const applied = commands.filter((c) => (single ? c === focused : chosenSet.has(c.id))).map((c) => c.id)
  const toCheck = single && !focused ? commands.map((c) => c.id) : applied

  // Check and Apply go to the selected fonts, or with none selected to all those shown.
  const targetIds = useMemo(() => (selectedIds.length ? selectedIds : rows.map((f) => f.id)), [selectedIds, rows])
  const needed = (id: string) => targetIds.filter((f) => resultOf(f, id)?.status === "needed")
  /** The fonts of the target on which a command was not checked yet. */
  const notChecked = (id: string) => targetIds.filter((f) => !resultOf(f, id))
  // Apply goes to the fonts that one of its commands changes, and to those where one was not checked.
  const fontIds = [...new Set(applied.flatMap((id) => [...needed(id), ...notChecked(id)]))].sort((a, b) => a - b)
  const changingFonts = new Set(applied.flatMap(needed)).size
  const uncheckedFonts = [...new Set(applied.flatMap(notChecked))]
  const checkFonts = [...new Set(toCheck.flatMap(notChecked))]
  const checkCommands = toCheck.filter((id) => notChecked(id).length)
  const check = (again = false, ids = toCheck) => {
    if (!ids.length) return setNoCheck(true)
    setReport(null)
    void call(() => api.outlinesCheck(ids, targetIds, again))
  }
  const apply = () => setApplyOpen(true)

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">Reading the commands…</div>
  const anyChecked = Object.keys(results).length > 0
  const where = selectedIds.length ? "selected" : "shown"
  // Contours commands take the hinting of the glyphs they change.
  const hinted = commands.some((c) => applied.includes(c.id) && c.group === "Contours") ? folder.fonts.filter((f) => fontIds.includes(f.id) && f.hinting).length : 0
  // Never "Apply 0 commands…".
  const applyLabel = single ? (focused ? `Apply ${focused.title}` : "Apply a command") : applied.length ? `Apply ${plural(applied.length, "command")}` : "Apply commands"
  const noCommand = "Check the box of the commands in the list: only those run, on the fonts selected or, with none selected, on those shown."
  const showCommands = panelOpen ? undefined : { label: "Show the commands", run: () => showPanel(true) }
  /** Every font of the folder again: no filter, and not only the ones that change. */
  const showAll = () => {
    view.clearFilters()
    setOnlyChanging(false)
    localStorage.setItem("fontthings.outlines.only", "0")
  }
  /** Why Apply has nothing to do: its dialog says it. */
  const missing = ((): Missing | null => {
    if (!folder.fonts.length) return { title: "No fonts to change", text: "The folder has no fonts." }
    if (single && !focused) return { title: "No command is open", text: "Open a command in the list: the table shows what it changes, and Apply runs that one. The others can follow, one at a time, each on the outlines the last one left.", action: showCommands }
    if (!applied.length) return { title: "No command is chosen", text: noCommand, action: showCommands }
    if (!selectedIds.length && !rows.length) return noFontShown(showAll)
    if (!fontIds.length)
      return { title: "Nothing to change", text: `The check found nothing for ${applied.length === 1 ? "this command" : "these commands"} in the ${plural(targetIds.length, "font")} ${where}.` }
    return null
  })()

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <Toolbar>
        <FontFilters fonts={folder.fonts} group />
        <ToggleSwitch
          className="ml-2"
          checked={onlyChanging}
          disabled={!anyChecked}
          onCheckedChange={(v) => {
            setOnlyChanging(v)
            localStorage.setItem("fontthings.outlines.only", v ? "1" : "0")
          }}
        >
          Only changing
        </ToggleSwitch>
        <div className="flex-1" />
        <UndoRedo undo={state.undo} redo={state.redo} disabled={running && state.job?.kind === "apply"} onTravel={(back) => void travel(back)} />
        {running ? null : !toCheck.length ? (
          <Button variant="primary" title="Check the box of the commands to check: only those run, on the fonts selected or shown" onClick={() => check()}>
            <ChecklistIcon /> Check
          </Button>
        ) : checkFonts.length ? (
          <Button variant="primary" title={`${!single ? "The commands chosen run" : focused ? "The command opened runs" : "All the commands run, each by itself,"} on copies of the fonts ${where} in memory: nothing is written until you apply`} onClick={() => check()}>
            <ChecklistIcon /> Check {plural(checkCommands.length, "command")}
            <span className="fit-2:hidden">on {plural(checkFonts.length, "font")}</span>
          </Button>
        ) : (
          <Button disabled={!targetIds.length} title={`Run ${!single ? "the commands chosen" : focused ? "the command opened" : "all the commands"} again on the fonts ${where}`} aria-label="Check again" onClick={() => check(true)}>
            <SyncIcon /> <span className="fit-2:hidden">Check again</span>
          </Button>
        )}
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Commands" title="The commands, their options and what they do (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="fit-2:hidden">Commands</span>
        </Button>
      </Toolbar>
      {state.job?.running && (
        <JobBar
          doing={state.job.kind === "check" ? "Checking" : "Applying"}
          job={state.job}
          stop={
            state.job.kind === "check"
              ? { title: "Stop the check?", kept: "The fonts checked so far are not kept: the next check starts again from the first.", current: "", left: "", button: "Stop" }
              : { title: "Stop applying?", kept: "The fonts already saved stay, and Undo puts them back.", current: "The one being changed is finished first.", left: "{n} are not changed.", button: "Stop" }
          }
          onPause={(paused) => call(() => api.outlinesPause(paused))}
          onStop={() => call(api.outlinesCancel)}
        />
      )}
      {!anyChecked && !running && (
        <div className="shrink-0 border-b border-attention-border bg-attention-muted px-4 py-2">
          {single
            ? "Nothing checked yet. Check tries the command opened, or all of them with none opened (it takes longer), on copies of the fonts in memory. They are applied one at a time: open one to see what it changes."
            : "Nothing checked yet. Check the box of the commands to try, then Check: they run on copies of the fonts in memory, and nothing is written until you apply."}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <FontTable
          table={table}
          columns={[
            { id: "file", title: "File", width: 260 },
            focused
              ? {
                  id: "changes",
                  width: 420,
                  end: true,
                  tip: "What this command changes in each font. Esc shows every command again.",
                  title: (
                    <span className="flex min-w-0 items-center gap-1 text-foreground">
                      <span className="truncate">{focused.title}</span>
                      <Button
                        variant="invisible"
                        size="sm"
                        className="-my-1 px-1.5 text-muted-foreground"
                        aria-label="Show every command"
                        title="Show every command (Esc)"
                        onClick={(e) => {
                          e.stopPropagation()
                          setFocusId(null)
                        }}
                      >
                        <XIcon />
                      </Button>
                    </span>
                  ),
                }
              : { id: "changes", title: "Changes", width: 420, end: true, tip: `The commands that change each font, of those checked on it${single ? ". Click one to see what it changes, and to apply it" : "; those not chosen are grey"}` },
          ]}
          widthsKey="fontthings.outlines.widths"
          commands={
            <>
              <Button variant="invisible" className="shrink-0" disabled={running} onClick={() => check(!checkFonts.length)} title={`Run ${!single ? "the commands chosen" : focused ? "the command opened" : "all the commands"} on copies of the selected fonts in memory`}>
                <ChecklistIcon /> Check {plural(selectedIds.length, "font")}
              </Button>
              <Button variant="invisible" className="shrink-0" disabled={running} onClick={apply}>
                <PencilIcon /> {applyLabel}…
              </Button>
            </>
          }
          onOpen={() => showPanel(true)}
          onEscape={() => {
            if (!focusId) return false
            setFocusId(null)
            return true
          }}
          groups={groups?.map((g) => {
            const checked = g.fonts.filter((f) => results[String(f.id)]).length
            const change = g.fonts.filter((f) => changing(f.id).length > 0).length
            return {
              ...g,
              note: [plural(g.fonts.length, "font"), change ? `${change} to change` : checked ? "nothing to change" : "", anyChecked && checked < g.fonts.length ? `${g.fonts.length - checked} not checked` : ""].filter(Boolean).join(" · "),
            }
          })}
          cells={(f) => (
            <FontCells
              font={f}
              name={fileOf(f)}
              results={results[String(f.id)]}
              changing={changing(f.id)}
              chosen={single ? null : chosenSet}
              focus={focused}
              onCommand={(id) => {
                setFocusId(id)
                showPanel(true)
              }}
            />
          )}
          empty={
            <>
              {folder.fonts.length ? (onlyChanging ? "No font shown changes." : "No font shown.") : "The folder has no fonts."}{" "}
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
          <OperationsPanel
            title="Commands"
            noun="command"
            subtitle={`${plural(commands.length, "command")} · ${single ? "applied one at a time" : "applied in the order of the list"}`}
            widthKey="fontthings.outlines.panel"
            groups={[...new Set(commands.map((c) => c.group))].map((g) => ({ title: g, operations: commands.filter((c) => c.group === g) }))}
            words={(c) => c.cli}
            status={(c) => ({ checked: targetIds.some((f) => resultOf(f, c.id)), needed: needed(c.id).length > 0 })}
            badge={(c) => {
              const results = targetIds.map((f) => resultOf(f, c.id))
              const checked = results.filter(Boolean).length
              const n = needed(c.id).length
              const errors = results.filter((r) => r?.status === "error").length
              const missing = results.find((r) => r?.status === "missing")?.reason
              if (state.changed.includes(c.id) && checked === 0)
                return (
                  <Badge variant="attention" title="Its values changed after the check">
                    check again
                  </Badge>
                )
              if (!checked) return null
              return (
                <>
                  {errors > 0 && <Badge variant="danger">{plural(errors, "error")}</Badge>}
                  {missing ? (
                    <Badge variant="secondary" title={missing}>
                      needs a value
                    </Badge>
                  ) : results.every((r) => !r || r.status === "n/a") ? (
                    <Badge variant="secondary" title={results.find((r) => r?.reason)?.reason}>
                      not applicable
                    </Badge>
                  ) : n > 0 ? (
                    <Badge variant="attention" title={`It changes ${n} of the ${plural(checked, "font")} ${where} it was checked on`}>
                      {n} of {checked}
                      {checked < targetIds.length ? " checked" : ""}
                    </Badge>
                  ) : (
                    errors === 0 && <CheckCircleIcon className="text-success" aria-label="Nothing to change" />
                  )}
                </>
              )
            }}
            nothing="nothing to change"
            chosen={single ? undefined : chosenSet}
            onChosen={setChosen}
            focusId={focusId}
            onFocus={setFocusId}
            running={running}
            params={state.params}
            onParam={(c, name, value) => call(() => api.outlinesSetParam(c, name, value))}
            scope={(s) => (s === "Static" ? "Static fonts" : s)}
            command={(c) => `ftcli ${c.cli} FOLDER`}
            result={(c) => <GlyphsOf command={c} font={table.focused} result={table.focused ? resultOf(table.focused.id, c.id) : undefined} params={state.params[c.id] ?? {}} />}
            onClose={() => showPanel(false)}
          />
        )}
      </div>

      <ReportBar report={report} onClose={() => setReport(null)} onUndo={state.undo ? () => void travel(true) : undefined} onShowLog={onShowLog} />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="flex min-w-0 items-center gap-1">
          <span className="truncate text-muted-foreground">
            {single ? (focused?.title ?? "No command open") : `${plural(applied.length, "command")} chosen`}
            {applied.length > 0 && ` · ${plural(changingFonts, "font")} ${where} will change${uncheckedFonts.length ? ` · ${uncheckedFonts.length} not checked` : ""}`}
          </span>
          {!single && applied.length > 0 && (
            <Button variant="invisible" size="sm" className="shrink-0 px-1.5 text-muted-foreground" aria-label="Clear the commands chosen" title="Clear the commands chosen" disabled={running} onClick={() => setChosen(new Set())}>
              <XIcon />
            </Button>
          )}
        </span>
        <div className="flex-1" />
        <Button variant="primary" disabled={running} onClick={apply}>
          <PencilIcon /> {applyLabel}…
        </Button>
      </footer>

      <WriteDialog
        open={applyOpen}
        onOpenChange={setApplyOpen}
        missing={missing}
        title={`${applyLabel} to ${plural(fontIds.length, "font")}`}
        description={
          single ? (
            "Undo puts the fonts written over back as they were. What was checked on them is then checked again, on the new outlines."
          ) : (
            <>
              {commands.filter((c) => chosenSet.has(c.id)).map((c) => c.title).join(", ")}. In the order of the list, each font saved once; Undo puts the fonts
              written over back as they were.
            </>
          )
        }
        folder={folder.path}
        copiesName="outlines"
        action={uncheckedFonts.length ? "Apply anyway" : "Apply"}
        secondary={
          uncheckedFonts.length > 0 && (
            <Button
              onClick={() => {
                setApplyOpen(false)
                void check(false, applied)
              }}
            >
              Check first
            </Button>
          )
        }
        notes={(copies) => (
          <>
            {hinted > 0 && (
              <Banner variant="warning">
                {hinted === 1 ? "1 of these fonts is hinted" : `${hinted} of these fonts are hinted`}: the changed glyphs lose their hinting. Hint the fonts again
                afterwards.
              </Banner>
            )}
            {state.waiting > 0 && !copies && <Banner variant="warning">Edits wait for Write in {plural(state.waiting, "font")}: it puts them on top of these changes.</Banner>}
          </>
        )}
        onWrite={(outputDir, save) => {
          setApplyOpen(false)
          setReport(null)
          applying.current = true
          void call(() => api.outlinesApply(applied, fontIds, outputDir, save.reorderTables, save.stamp)).then((s) => {
            // Refused: no report comes.
            if (!s) applying.current = false
          })
        }}
        onError={(text) => setReport({ text, error: true, undo: false })}
      >
        {uncheckedFonts.length > 0 && (
          <Banner variant="warning">
            {uncheckedFonts.length === 1 ? "1 font was" : `${uncheckedFonts.length} fonts were`} not checked with {single ? "this command: it runs" : "these commands: they run"} on{" "}
            {uncheckedFonts.length === 1 ? "it" : "them"} all the same, and only a font {single ? "it changes" : "they change"} is saved. Check first to see what changes.
          </Banner>
        )}
      </WriteDialog>
      <MissingDialog missing={noCheck ? { title: "No command is chosen", text: noCommand, action: showCommands } : null} onClose={() => setNoCheck(false)} />
    </div>
  )
}

/** The cells of a font: its file, and the commands that change it or what the command opened does to it. */
function FontCells(props: {
  font: FontFile
  /** The file as the row shows it: its name alone when the group is its folder. */
  name: string
  /** What the check found, by command: undefined when no command was checked on the font. */
  results: Record<string, OutlinesResult> | undefined
  changing: OutlinesCommand[]
  /** The commands Apply runs, the others in grey; null where it runs one at a time. */
  chosen: Set<string> | null
  focus: OutlinesCommand | null
  onCommand: (id: string) => void
}) {
  const { font: f, results, focus } = props
  const result = focus ? results?.[focus.id] : undefined
  const untouched = focus ? Boolean(result) && result?.status !== "needed" && result?.status !== "error" : Boolean(results) && props.changing.length === 0
  const error = Object.values(results ?? {}).some((r) => r.status === "error")
  return (
    <>
      <FontCell header className="flex min-w-0 items-center gap-1.5 px-3">
        <span className={cn("truncate", untouched && "text-muted-foreground")} title={f.file}>
          {props.name}
        </span>
        {error && (
          <span className="grid shrink-0 place-items-center text-destructive" role="img" aria-label="A command failed" title="A command failed in this font: open it in the panel to see why">
            <XCircleIcon />
          </span>
        )}
      </FontCell>
      <FontCell className="flex min-w-0 items-center gap-1 self-stretch overflow-hidden px-3">
        {focus ? (
          <CommandEffect command={focus} result={result} />
        ) : !results ? (
          <span className="text-muted-foreground">Not checked</span>
        ) : props.changing.length === 0 ? (
          <span className="text-muted-foreground">Nothing to change</span>
        ) : (
          <LabelGroup
            labels={props.changing.map((c) => {
              const n = results[c.id]?.items.length ?? 0
              return {
                id: c.id,
                text: shortTitle(c),
                variant: !props.chosen || props.chosen.has(c.id) ? "attention" : "secondary",
                title: `${c.title}${unitOf(c, n) ? `: ${unitOf(c, n)}` : ""}${!props.chosen || props.chosen.has(c.id) ? "" : " (not chosen)"}. Show what it changes in each font`,
                onSelect: () => props.onCommand(c.id),
              }
            })}
          />
        )}
      </FontCell>
    </>
  )
}

/** What the command opened does to one font: how many glyphs (or names, mappings) and which, or why nothing. */
function CommandEffect({ command: c, result }: { command: OutlinesCommand; result: OutlinesResult | undefined }) {
  if (!result) return <span className="text-muted-foreground">Not checked</span>
  if (result.status === "n/a") return <span className="truncate text-muted-foreground">Not for this font: {result.reason}</span>
  if (result.status === "missing") return <span className="truncate text-muted-foreground">{result.reason}</span>
  if (result.status === "ok") return <span className="text-muted-foreground">Nothing to change</span>
  const error = result.status === "error"
  const n = result.items.length
  const text = error ? (result.messages[0] ?? "Failed") : n ? result.items.slice(0, 12).join(", ") + (n > 12 ? "…" : "") : (result.messages[0] ?? "Changes")
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={[...result.messages, n ? result.items.slice(0, 200).join(", ") : ""].filter(Boolean).join("\n")}>
      {error ? <XCircleIcon className="shrink-0 text-destructive" /> : <AlertIcon className="shrink-0 text-attention" />}
      {!error && unitOf(c, n) && <Counter className="shrink-0">{unitOf(c, n)}</Counter>}
      <span className={cn("truncate", error ? "text-destructive" : n > 0 && !isRanges(c) && "font-mono text-xs")}>{text}</span>
    </span>
  )
}

/**
 * Under the command opened in the panel: what it changes in the font shown in the table, item
 * by item, and a glyph before and after (a click on a glyph draws it).
 */
function GlyphsOf(props: { command: OutlinesCommand; font: FontFile | null; result: OutlinesResult | undefined; params: Record<string, unknown> }) {
  const { command: c, font, result } = props
  const drawable = c.unit === "glyph" && c.id !== "font.remove-glyphs"
  const items = result?.status === "needed" ? result.items : NO_ITEMS
  const [name, setName] = useState<string | null>(null)
  const [drawing, setDrawing] = useState<GlyphDrawings | "loading" | string | null>(null)
  // The drawings enlarged, in a dialog in the middle of the window.
  const [large, setLarge] = useState(false)
  // Another font or command, or new results: the first glyph changed is drawn.
  const glyph = drawable && items.length ? (name && items.includes(name) ? name : items[0]) : null
  const fontId = font?.id ?? null
  const paramsKey = JSON.stringify(props.params)
  useEffect(() => {
    if (glyph === null || fontId === null) {
      setDrawing(null)
      return
    }
    let live = true
    setDrawing("loading")
    api
      .outlinesGlyph(fontId, c.id, glyph)
      .then((d) => {
        if (live) setDrawing(d)
      })
      .catch((e) => {
        if (live) setDrawing(message(e))
      })
    return () => {
      live = false
    }
  }, [glyph, fontId, c.id, paramsKey])

  if (!font) return null
  if (!result) return <p className="text-xs text-muted-foreground">Not checked on {font.file}. Check its box and press Check to see what it changes.</p>
  if (result.status !== "needed")
    return (
      <p className="text-xs text-muted-foreground">
        {result.status === "error" ? <span className="text-destructive">{result.messages.join(" ")}</span> : `${font.file}: ${result.status === "ok" ? "nothing to change" : result.reason}.`} Click a font in the table to see what this
        command changes in it.
      </p>
    )
  return (
    <section className="grid gap-2">
      <div className="flex min-w-0 items-center gap-1">
        <h3 className="min-w-0 flex-1 truncate text-xs font-semibold text-muted-foreground" title={font.file}>
          In {font.file}
          {unitOf(c, items.length) && <span className="font-normal"> · {unitOf(c, items.length)}</span>}
        </h3>
        {glyph && (
          <Button variant="invisible" size="sm" className="-my-1 shrink-0 px-1.5 text-muted-foreground" aria-label="Enlarge the drawings" title="Enlarge the drawings (or double click on one)" onClick={() => setLarge(true)}>
            <ScreenFullIcon />
          </Button>
        )}
      </div>
      {glyph &&
        (drawing === "loading" || drawing === null ? (
          <div className="grid h-40 place-items-center rounded-md border bg-background text-muted-foreground">Drawing…</div>
        ) : typeof drawing === "string" ? (
          <div className="rounded-md border border-danger-border bg-danger-muted px-3 py-2 text-destructive">{drawing}</div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <GlyphView title="Now" d={drawing.before} other={drawing.after} upm={drawing.upm} onEnlarge={() => setLarge(true)} />
            <GlyphView title="After" d={drawing.after} other={drawing.before} upm={drawing.upm} after onEnlarge={() => setLarge(true)} />
          </div>
        ))}
      {glyph && <GlyphDialog open={large} onOpenChange={setLarge} command={c} font={font} glyph={glyph} glyphs={items} onGlyph={setName} drawing={drawing} />}
      {items.length > 0 && (
        <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
          {items.slice(0, 200).map((g) =>
            drawable ? (
              <button
                key={g}
                onClick={() => setName(g)}
                aria-pressed={glyph === g}
                className={cn("rounded-md border bg-background px-1.5 py-0.5 font-mono text-xs hover:bg-accent", glyph === g && "border-primary")}
              >
                {g}
              </button>
            ) : (
              <span key={g} className={cn("rounded-md border bg-background px-1.5 py-0.5 text-xs select-text", !isRanges(c) && "font-mono")}>
                {g}
              </span>
            ),
          )}
          {items.length > 200 && <span className="px-1 text-xs text-muted-foreground">and {items.length - 200} more</span>}
        </div>
      )}
      {result.messages.map((m, i) => (
        <div key={i} className="text-xs text-muted-foreground select-text">
          {m}
        </div>
      ))}
    </section>
  )
}
const NO_ITEMS: string[] = []

/**
 * The drawings of a glyph, Now and After, as large as the window lets them be: opened with a
 * double click on one of them. The arrows go to the glyph before and after, of those changed.
 */
function GlyphDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  command: OutlinesCommand
  font: FontFile
  glyph: string
  glyphs: string[]
  onGlyph: (name: string) => void
  drawing: GlyphDrawings | "loading" | string | null
}) {
  const { glyphs, drawing } = props
  const at = glyphs.indexOf(props.glyph)
  const go = (by: number) => {
    const next = glyphs[at + by]
    if (next !== undefined) props.onGlyph(next)
  }
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {/* Two squares side by side: as wide as twice the height the window leaves them. */}
      <DialogContent
        className="sm:max-w-none"
        style={{ width: "min(calc(100vw - 2rem), 72rem, calc((100dvh - 14rem) * 2))" }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
          e.preventDefault()
          go(e.key === "ArrowLeft" ? -1 : 1)
        }}
      >
        <DialogHeader>
          <DialogTitle className="font-mono">{props.glyph}</DialogTitle>
          <DialogDescription>
            {props.command.title} in {props.font.file}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {drawing === "loading" || drawing === null ? (
            <div className="grid aspect-[2/1] place-items-center text-muted-foreground">Drawing…</div>
          ) : typeof drawing === "string" ? (
            <div className="rounded-md border border-danger-border bg-danger-muted px-3 py-2 text-destructive">{drawing}</div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <GlyphView title="Now" d={drawing.before} other={drawing.after} upm={drawing.upm} />
              <GlyphView title="After" d={drawing.after} other={drawing.before} upm={drawing.upm} after />
            </div>
          )}
        </DialogBody>
        <DialogFooter className="items-center">
          <span className="flex-1 text-xs text-muted-foreground">
            Glyph {at + 1} of {glyphs.length} changed
          </span>
          <Button disabled={at <= 0} title="The glyph before (Left arrow)" onClick={() => go(-1)}>
            <ChevronLeftIcon /> Previous
          </Button>
          <Button disabled={at >= glyphs.length - 1} title="The glyph after (Right arrow)" onClick={() => go(1)}>
            Next <ChevronRightIcon />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A glyph in a square around its outline: on-curve points as squares, off-curve as circles; new points in attention. */
function GlyphView(props: { title: string; d: GlyphDrawing | null; other: GlyphDrawing | null; upm: number; after?: boolean; onEnlarge?: () => void }) {
  const { d, other } = props
  const enlarge = props.onEnlarge && { onDoubleClick: props.onEnlarge, title: "Double click to enlarge", className: "cursor-zoom-in rounded-md border bg-background" }
  if (!d)
    return (
      <figure className="rounded-md border bg-background">
        <figcaption className="border-b bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground">{props.title}</figcaption>
        <div className="grid aspect-square place-items-center text-muted-foreground">No glyph</div>
      </figure>
    )
  const pts = [...d.pts, ...(other?.pts ?? [])]
  const xs = [0, d.adv, ...pts.map((p) => p[0])]
  const ys = [0, ...pts.map((p) => p[1])]
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys, props.upm * 0.5)
  const size = Math.max(maxX - minX, maxY - minY) * 1.15 || props.upm
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const r = size / 110
  const known = new Set((other?.pts ?? []).map((p) => `${p[0]},${p[1]}`))
  return (
    <figure className="rounded-md border bg-background" {...enlarge}>
      <figcaption className="rounded-t-md border-b bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground">
        {props.title} · {plural(d.pts.length, "point")}
      </figcaption>
      <svg viewBox={`${cx - size / 2} ${-(cy + size / 2)} ${size} ${size}`} className="block aspect-square w-full">
        <line x1={cx - size} x2={cx + size} y1={0} y2={0} className="stroke-border" strokeWidth={r / 2} />
        <line x1={0} x2={0} y1={-(cy + size)} y2={-(cy - size)} className="stroke-border-muted" strokeWidth={r / 2} />
        <line x1={d.adv} x2={d.adv} y1={-(cy + size)} y2={-(cy - size)} className="stroke-border-muted" strokeWidth={r / 2} />
        <g transform="scale(1,-1)">
          <path d={d.d} className="fill-neutral-muted stroke-foreground" strokeWidth={r / 2.5} fillRule="evenodd" />
          {d.pts.map(([x, y, on], i) => {
            const fresh = props.after && other && !known.has(`${x},${y}`)
            const cls = fresh ? "fill-attention-emphasis stroke-attention-emphasis" : "fill-background stroke-primary"
            return on ? (
              <rect key={i} x={x - r} y={y - r} width={r * 2} height={r * 2} className={cls} strokeWidth={r / 3} />
            ) : (
              <circle key={i} cx={x} cy={y} r={r * 0.8} className={cls} strokeWidth={r / 3} />
            )
          })}
        </g>
      </svg>
    </figure>
  )
}

/** How an Apply went, in a line. */
function outcome(report: OutlinesReport): ReportMessage {
  const parts = [report.saved ? `${report.saved} of ${plural(report.total, "font")} changed` : "Nothing to change"]
  if (report.cancelled) parts.push("stopped")
  if (report.failed) parts.push(`${report.failed} failed`)
  return { text: parts.join(" · "), error: report.failed > 0, undo: report.saved > 0 && report.overwrite }
}
