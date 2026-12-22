import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AlertIcon, CheckCircleIcon, ChecklistIcon, ChevronLeftIcon, ChevronRightIcon, PencilIcon, RedoIcon, ScreenFullIcon, SidebarCollapseIcon, SyncIcon, UndoIcon, XCircleIcon, XIcon } from "@primer/octicons-react"
import { FontFilters, useFontGroups, useFontView } from "@/components/font-view"
import { FontCell, FontTable, useFontTable } from "@/components/font-table"
import { OperationsPanel } from "@/components/operations-panel"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { Badge, Counter } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { JobBar } from "@/components/job-bar"
import { OutputTarget, SaveChoicesFields, useSaveChoices, type SaveChoices } from "@/components/save-options"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api, type FontFile, type Folder, type GlyphDrawing, type GlyphDrawings, type OutlinesCommand, type OutlinesResult, type OutlinesState } from "@/lib/api"
import { cn } from "@/lib/utils"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** How an item of a command is counted: "3 glyphs", "1 mapping". */
const unitOf = (c: OutlinesCommand, n: number) => (c.unit === "font" ? "" : plural(n, c.unit))

/** The short name of a command in a cell of the table. */
const shortTitle = (c: OutlinesCommand) => c.title.replace(/^Remove glyphs$/, "Remove").replace(/ \(.*\)$/, "")

/**
 * Outlines and glyphs: the fonts of the folder in a table, as in Fix, with what the commands
 * checked change in each one; the commands, grouped, in the panel. The commands chosen are checked
 * on copies of the selected fonts (or of all those shown; only what was not checked yet) and
 * applied in the order of the list; each Apply is one step of Undo.
 */
export function OutlinesTool(props: { folder: Folder; onChanged: () => void; onShowLog: () => void }) {
  const { folder, onChanged, onShowLog } = props
  const [state, setState] = useState<OutlinesState | null>(null)
  // The commands whose box is checked: the ones Check and Apply run.
  const [chosenSet, setChosen] = useState<Set<string>>(new Set())
  // The command opened in the panel: the table shows what it does to each font.
  const [focusId, setFocusId] = useState<string | null>(null)
  const [applyOpen, setApplyOpen] = useState(false)
  const view = useFontView()
  const [onlyChanging, setOnlyChanging] = useState(() => localStorage.getItem("fontthings.outlines.only") === "1")
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.outlines.panel-open") !== "0")
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.outlines.panel-open", open ? "1" : "0")
  }
  const [toast, setToast] = useState<{ text: string; error: boolean; undo: boolean } | null>(null)
  const running = Boolean(state?.job?.running)
  const lastReport = useRef<OutlinesState["report"]>(null)

  const call = useCallback(
    async (fn: () => Promise<OutlinesState>) => {
      try {
        const s = await fn()
        setState(s)
        return s
      } catch (e) {
        setToast({ text: message(e), error: true, undo: false })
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

  // The message after an Apply: how it went, and Undo.
  useEffect(() => {
    const report = state?.report
    if (!report || report === lastReport.current) return
    lastReport.current = report
    const failed = report.failed ? ` · ${report.failed} failed` : ""
    const text = report.saved ? `${report.saved} of ${plural(report.total, "font")} changed${failed}` : `Nothing to change${failed}`
    setToast({ text, error: report.failed > 0, undo: report.saved > 0 && report.overwrite })
  }, [state?.report])

  useEffect(() => {
    if (!toast || toast.error) return
    const timer = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(timer)
  }, [toast])

  const travel = useCallback(
    async (back: boolean) => {
      setToast(null)
      if (await call(back ? api.outlinesUndo : api.outlinesRedo)) onChanged()
    },
    [call, onChanged],
  )

  // Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z, not while typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return
      const key = e.key.toLowerCase()
      if (key === "z" && !e.shiftKey && state?.undo) {
        e.preventDefault()
        void travel(true)
      } else if ((key === "y" || (key === "z" && e.shiftKey)) && state?.redo) {
        e.preventDefault()
        void travel(false)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [state?.undo, state?.redo, travel])

  const commands = useMemo(() => state?.catalog ?? [], [state])
  const resultOf = useCallback((fontId: number, id: string): OutlinesResult | undefined => state?.results[String(fontId)]?.[id], [state])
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
  const chosen = commands.filter((c) => chosenSet.has(c.id)).map((c) => c.id)

  // Check and Apply go to the selected fonts, or with none selected to all those shown.
  const targetIds = useMemo(() => (selectedIds.length ? selectedIds : rows.map((f) => f.id)), [selectedIds, rows])
  const needed = (id: string) => targetIds.filter((f) => resultOf(f, id)?.status === "needed")
  /** The fonts of the target on which a command was not checked yet. */
  const notChecked = (id: string) => targetIds.filter((f) => !resultOf(f, id))
  // Apply goes to the fonts that a chosen command changes, and to those where one was not checked.
  const fontIds = [...new Set(chosen.flatMap((id) => [...needed(id), ...notChecked(id)]))].sort((a, b) => a - b)
  const changingFonts = new Set(chosen.flatMap(needed)).size
  const uncheckedFonts = [...new Set(chosen.flatMap(notChecked))]
  const uncheckedCommands = chosen.filter((id) => notChecked(id).length)
  const check = (again = false) =>
    chosen.length ? call(() => api.outlinesCheck(chosen, targetIds, again)) : setToast({ text: "Check the box of the commands to check first.", error: false, undo: false })
  const apply = () => (chosen.length ? setApplyOpen(true) : setToast({ text: "Check the box of the commands to apply first.", error: false, undo: false }))

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">Reading the commands…</div>
  const anyChecked = Object.keys(state.results).length > 0
  const where = selectedIds.length ? "selected" : "shown"

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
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
        {/* In a narrow window the buttons keep only their icon, so that the row fits. */}
        <Button aria-label="Undo" disabled={running || !state.undo} title={state.undo ? `Undo: ${state.undo} (Ctrl+Z)` : "Nothing to undo"} onClick={() => travel(true)}>
          <UndoIcon /> <span className="max-[1599px]:hidden">Undo</span>
        </Button>
        <Button aria-label="Redo" disabled={running || !state.redo} title={state.redo ? `Redo: ${state.redo} (Ctrl+Y)` : "Nothing to redo"} onClick={() => travel(false)}>
          <RedoIcon /> <span className="max-[1599px]:hidden">Redo</span>
        </Button>
        {running ? null : !chosen.length ? (
          <Button variant="primary" disabled title="Check the box of the commands to check: only those run, on the fonts selected or shown">
            <ChecklistIcon /> Check
          </Button>
        ) : uncheckedFonts.length ? (
          <Button variant="primary" title={`The commands checked run on copies of the fonts ${where} in memory: nothing is written until you apply`} onClick={() => check()}>
            <ChecklistIcon /> Check {plural(uncheckedCommands.length, "command")}
            <span className="max-[1439px]:hidden">on {plural(uncheckedFonts.length, "font")}</span>
          </Button>
        ) : (
          <Button disabled={!targetIds.length} title={`Run the commands checked again on the fonts ${where}`} aria-label="Check again" onClick={() => check(true)}>
            <SyncIcon /> <span className="max-[1199px]:hidden">Check again</span>
          </Button>
        )}
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Commands" title="The commands, their options and what they do (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="max-[1199px]:hidden">Commands</span>
        </Button>
      </div>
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
          Nothing checked yet. Check the box of the commands to try, then Check: they run on copies of the fonts in memory, and nothing is written until you apply.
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
              : { id: "changes", title: "Changes", width: 420, end: true, tip: "The commands that change each font, of those checked on it; those not chosen are grey" },
          ]}
          widthsKey="fontthings.outlines.widths"
          commands={
            <>
              <Button variant="invisible" className="shrink-0" disabled={running} onClick={() => check(!uncheckedFonts.length)} title="Run the commands checked on copies of the selected fonts in memory">
                <ChecklistIcon /> Check {plural(selectedIds.length, "font")}
              </Button>
              <Button variant="invisible" className="shrink-0" disabled={running} onClick={apply}>
                <PencilIcon /> Apply {plural(chosen.length, "command")}…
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
            const checked = g.fonts.filter((f) => state.results[String(f.id)]).length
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
              results={state.results[String(f.id)]}
              changing={changing(f.id)}
              chosen={chosenSet}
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
                  onClick={() => {
                    view.clearFilters()
                    setOnlyChanging(false)
                    localStorage.setItem("fontthings.outlines.only", "0")
                  }}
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
            subtitle={`${plural(commands.length, "command")} · applied in the order of the list`}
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
            chosen={chosenSet}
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

      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="flex min-w-0 items-center gap-1">
          <span className="truncate text-muted-foreground">
            {plural(chosen.length, "command")} chosen
            {chosen.length > 0 && ` · ${plural(changingFonts, "font")} ${where} will change${uncheckedFonts.length ? ` · ${uncheckedFonts.length} not checked` : ""}`}
          </span>
          {chosen.length > 0 && (
            <Button variant="invisible" size="sm" className="shrink-0 px-1.5 text-muted-foreground" aria-label="Clear the commands chosen" title="Clear the commands chosen" disabled={running} onClick={() => setChosen(new Set())}>
              <XIcon />
            </Button>
          )}
        </span>
        <div className="flex-1" />
        <Button variant="primary" disabled={running} title={chosen.length ? undefined : "Check the box of the commands to apply"} onClick={apply}>
          <PencilIcon /> Apply {plural(chosen.length, "command")}…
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
            <button className="shrink-0 rounded-sm font-semibold underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-white" onClick={() => travel(true)}>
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

      <ApplyDialog
        open={applyOpen}
        onOpenChange={setApplyOpen}
        folder={folder}
        commands={commands.filter((c) => chosenSet.has(c.id))}
        fontIds={fontIds}
        unchecked={uncheckedFonts.length}
        shown={targetIds.length}
        where={where}
        onCheckFirst={() => {
          setApplyOpen(false)
          void check()
        }}
        waiting={state.waiting}
        onApply={(outputDir, save) => {
          setApplyOpen(false)
          void call(() => api.outlinesApply(chosen, fontIds, outputDir, save.reorderTables, save.stamp))
        }}
        onError={(text) => setToast({ text, error: true, undo: false })}
      />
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
  chosen: Set<string>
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
      <FontCell className="flex min-w-0 items-center gap-1 overflow-hidden px-3">
        {focus ? (
          <CommandEffect command={focus} result={result} />
        ) : !results ? (
          <span className="text-muted-foreground">Not checked</span>
        ) : props.changing.length === 0 ? (
          <span className="text-muted-foreground">Nothing to change</span>
        ) : (
          props.changing.map((c) => {
            const n = results[c.id]?.items.length ?? 0
            return (
              <button
                key={c.id}
                className="shrink-0 rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                title={`${c.title}${unitOf(c, n) ? `: ${unitOf(c, n)}` : ""}${props.chosen.has(c.id) ? "" : " (not chosen)"}. Show what it changes in each font`}
                onClick={(e) => {
                  e.stopPropagation()
                  props.onCommand(c.id)
                }}
              >
                <Badge variant={props.chosen.has(c.id) ? "attention" : "secondary"} className="hover:bg-accent">
                  {shortTitle(c)}
                </Badge>
              </button>
            )
          })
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
      <span className={cn("truncate", error ? "text-destructive" : n > 0 && "font-mono text-xs")}>{text}</span>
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
              <span key={g} className="rounded-md border bg-background px-1.5 py-0.5 font-mono text-xs select-text">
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

const joinPath = (folder: string, name: string) => folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name

/** Where the changed fonts go, and what to know first: hinting lost, edits waiting in Fonts. */
function ApplyDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  folder: Folder
  commands: OutlinesCommand[]
  fontIds: number[]
  /** The fonts on which a chosen command was not checked: Apply runs it on them all the same. */
  unchecked: number
  /** How many fonts are selected, or shown with none selected. */
  shown: number
  where: "selected" | "shown"
  onCheckFirst: () => void
  waiting: number
  onApply: (outputDir: string | null, save: SaveChoices) => void
  onError: (message: string) => void
}) {
  const [copies, setCopies] = useState(false)
  const [outputDir, setOutputDir] = useState("")
  const [save, setSave] = useSaveChoices()
  useEffect(() => {
    if (props.open) setOutputDir((d) => d || joinPath(props.folder.path, "outlines"))
  }, [props.open, props.folder.path])
  const ids = new Set(props.fontIds)
  const contours = props.commands.some((c) => c.group === "Contours")
  const hinted = contours ? props.folder.fonts.filter((f) => ids.has(f.id) && f.hinting).length : 0
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Apply {plural(props.commands.length, "command")} to {plural(props.fontIds.length, "font")}
          </DialogTitle>
          <DialogDescription>
            {props.commands.map((c) => c.title).join(", ")}. In the order of the list, each font saved once; Undo puts the fonts written over back as they
            were.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-3">
          {props.fontIds.length === 0 && (
            <div className="flex items-start gap-2 rounded-md border px-3 py-2">
              <CheckCircleIcon className="mt-0.5 size-4 shrink-0 text-success" />
              <span>Nothing to change: the check found nothing for these commands in the {plural(props.shown, "font")} {props.where}.</span>
            </div>
          )}
          {props.unchecked > 0 && (
            <div className="flex items-start gap-2 rounded-md border border-attention-border bg-attention-muted px-3 py-2">
              <AlertIcon className="mt-0.5 size-4 shrink-0 text-attention" />
              <span>
                {props.unchecked === 1 ? "1 font was" : `${props.unchecked} fonts were`} not checked with these commands: they run on{" "}
                {props.unchecked === 1 ? "it" : "them"} all the same, and only a font they change is saved. Check first to see what changes.
              </span>
            </div>
          )}
          <OutputTarget copies={copies} onCopies={setCopies} folder={outputDir} onFolder={setOutputDir} onError={props.onError} copiesNote="the subfolders are kept" />
          {hinted > 0 && (
            <div className="flex items-start gap-2 rounded-md border border-attention-border bg-attention-muted px-3 py-2">
              <AlertIcon className="mt-0.5 size-4 shrink-0 text-attention" />
              <span>
                {hinted === 1 ? "1 of these fonts is hinted" : `${hinted} of these fonts are hinted`}: the changed glyphs lose their hinting. Hint the fonts again
                afterwards.
              </span>
            </div>
          )}
          {props.waiting > 0 && !copies && (
            <div className="flex items-start gap-2 rounded-md border border-attention-border bg-attention-muted px-3 py-2">
              <AlertIcon className="mt-0.5 size-4 shrink-0 text-attention" />
              <span>Fonts has edits waiting for {plural(props.waiting, "font")}: its Write puts them on top of these changes.</span>
            </div>
          )}
          <SaveChoicesFields className="border-t pt-3" value={save} onChange={setSave} />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>{props.fontIds.length ? "Cancel" : "Close"}</Button>
          </DialogClose>
          {props.unchecked > 0 && <Button onClick={props.onCheckFirst}>Check first</Button>}
          {props.fontIds.length > 0 && (
            <Button variant="primary" disabled={copies && !outputDir.trim()} onClick={() => props.onApply(copies ? outputDir.trim() : null, save)}>
              {props.unchecked > 0 ? "Apply anyway" : "Apply"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
