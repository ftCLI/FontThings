import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertIcon,
  CheckCircleIcon,
  ChecklistIcon,
  DashIcon,
  SidebarCollapseIcon,
  SyncIcon,
  ToolsIcon,
  XCircleIcon,
  XIcon,
} from "@primer/octicons-react"
import { Badge, Counter } from "@/components/ui/badge"
import { LabelGroup } from "@/components/ui/label-group"
import { Button } from "@/components/ui/button"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { FontCell, FontTable, useFontTable } from "@/components/font-table"
import { JobBar } from "@/components/job-bar"
import { OperationsPanel } from "@/components/operations-panel"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { UndoRedo } from "@/components/undo-redo"
import { FontFilters, useFontGroups, useFontView } from "@/components/font-view"
import { MissingDialog, WriteDialog, noFontShown, type Missing } from "@/components/write-dialog"
import { api, type Fix, type FixReport, type FixResult, type FixState, type FontFile, type Folder } from "@/lib/api"
import { cn } from "@/lib/utils"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The groups of the list of fixes (one level: a title, a count, closed when nothing in it is needed). */
const GROUPS: { title: string; names: string[] }[] = [
  { title: "Style and metadata", names: ["fs-selection", "italic-angle", "weight-class", "monospace", "invalid-values"] },
  { title: "Tables and character map", names: ["unwanted-tables", "control-chars", "kern-table", "unhinted-gasp", "integer-ppem-if-hinted"] },
  {
    title: "Glyphs and components",
    names: ["empty-notdef", "nbsp-missing", "nbsp-width", "legacy-accents", "overlaps-bit", "nested-components", "duplicate-components", "transformed-components"],
  },
]

/** The short name of a fix in a cell of the table. */
const shortTitle = (fix: Fix) => fix.title.replace(/ of unhinted fonts$/, "").replace(/^Weight class of variable fonts$/, "Weight class")

/**
 * Check and fix: the fonts of the folder in a table, as in the other tools, with the fixes each
 * one needs; the fixes, grouped, in the panel. The fixes chosen run on the fonts selected (or on
 * all those shown), where they are needed.
 */
export function FixTool(props: {
  folder: Folder
  onChanged: () => void
  onShowLog: () => void
  /** The fix to show at first, asked by another tool. */
  focus?: string
  /** Check the fonts on opening (the button of Problems), but those already checked. */
  checkNow?: boolean
  onCheckStarted?: () => void
}) {
  const { folder, onChanged, onShowLog } = props
  const [state, setState] = useState<FixState | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [focusFix, setFocusFix] = useState<string | null>(props.focus ?? null)
  const view = useFontView()
  const [onlyToFix, setOnlyToFix] = useState(() => localStorage.getItem("fontthings.fix.only") === "1")
  const [panelOpen, setPanelOpen] = useState(() => Boolean(props.focus) || localStorage.getItem("fontthings.fix.panel-open") !== "0")
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.fix.panel-open", open ? "1" : "0")
  }
  const [applyOpen, setApplyOpen] = useState(false)
  const [report, setReport] = useState<{ said: ReportMessage; fonts?: FixReport["fonts"] } | null>(null)
  const [noFonts, setNoFonts] = useState(false)
  const running = Boolean(state?.job?.running)
  const lastResults = useRef<FixState["results"]>(null)

  const showError = useCallback((e: unknown) => setReport({ said: { text: e instanceof Error ? e.message : String(e), error: true } }), [])
  const call = useCallback(
    async (fn: () => Promise<FixState>) => {
      try {
        const s = await fn()
        setState(s)
        return s
      } catch (e) {
        showError(e)
        return null
      }
    },
    [showError],
  )

  // Nothing is checked until asked, here or in Problems: with many fonts a check takes a while.
  const checkNow = useRef(props.checkNow)
  const { onCheckStarted } = props
  useEffect(() => {
    const asked = checkNow.current && folder.fonts.length > 0
    checkNow.current = false
    onCheckStarted?.()
    api
      .fixState()
      .then((s) => {
        setState(s)
        if (asked && !s.job?.running && (!s.results || s.stale || s.unchecked.length > 0)) void call(() => api.fixCheck())
      })
      .catch(showError)
  }, [folder.path, showError])

  // While a check or a fix runs, ask for its progress; when it ends, the folder may have changed.
  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      const s = await api.fixState()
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
    setReport({ said: outcome(state.report), fonts: state.report.fonts })
  }, [state])

  /** Undo and Redo of the last write over the fonts: the folder is read again. */
  const travel = async (back: boolean) => {
    setReport(null)
    await call(back ? api.fixUndo : api.fixRedo)
    onChanged()
  }

  const check = (ids?: number[]) => {
    setReport(null)
    void call(() => api.fixCheck(ids))
  }

  const fixes = useMemo(() => state?.catalog ?? [], [state])
  const resultOf = useCallback((fontId: number, fixId: string): FixResult | undefined => state?.results?.[String(fontId)]?.[fixId], [state])
  const neededBy = useCallback((fontId: number) => fixes.filter((f) => resultOf(fontId, f.id)?.status === "needed"), [fixes, resultOf])
  const fontsNeeding = useCallback((fixId: string) => folder.fonts.filter((f) => resultOf(f.id, fixId)?.status === "needed").map((f) => f.id), [folder.fonts, resultOf])

  // New results: choose the fixes that some font needs.
  useEffect(() => {
    if (!state?.results || state.results === lastResults.current) return
    lastResults.current = state.results
    setChosen(new Set(state.catalog.filter((f) => fontsNeeding(f.id).length > 0).map((f) => f.id)))
  }, [state, fontsNeeding])

  const shown = useMemo(() => {
    return folder.fonts
      .filter((f) => !onlyToFix || !state?.results?.[String(f.id)] || neededBy(f.id).length > 0)
      .filter(view.matches)
      .sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true }))
  }, [folder.fonts, view.matches, onlyToFix, state, neededBy])
  const { groups, rows, fileOf } = useFontGroups(shown)
  const table = useFontTable({ all: folder.fonts, rows })
  const { selectedIds } = table
  const fixFocused = fixes.find((f) => f.id === focusFix) ?? null

  // The fonts the fixes go to: the selected ones, or with none selected all those shown, where a chosen fix is needed.
  const target = (selectedIds.length ? selectedIds : rows.map((f) => f.id)).filter((id) => [...chosen].some((fix) => resultOf(id, fix)?.status === "needed"))

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">Reading the fixes…</div>
  const unchecked = state.results && !state.stale ? state.unchecked.length : 0
  const where = selectedIds.length ? "selected" : "shown"
  // The button never says "0 fixes to 0 fonts": without something to apply it is only "Apply fixes…".
  const applyLabel = chosen.size && target.length ? `Apply ${plural(chosen.size, "fix", "fixes")} to ${plural(target.length, "font")}` : "Apply fixes"
  const neededFixes = fixes.filter((f) => fontsNeeding(f.id).length > 0).map((f) => f.id)
  /** Every font of the folder again: no filter, and not only the ones that change. */
  const showAll = () => {
    view.clearFilters()
    setOnlyToFix(false)
    localStorage.setItem("fontthings.fix.only", "0")
  }
  /** Why Apply has nothing to do: its dialog says it, with the way there. */
  const missing = ((): Missing | null => {
    if (!folder.fonts.length) return { title: "No fonts to fix", text: "The folder has no fonts." }
    if (!state.results)
      return {
        title: "The fonts are not checked yet",
        text: "Check runs every fix on copies of the fonts in memory and shows which ones each font needs. Nothing is written until you apply.",
        action: { label: `Check ${plural(folder.fonts.length, "font")}`, run: () => check() },
      }
    if (!chosen.size) {
      const choose = () => {
        setChosen(new Set(neededFixes))
        showPanel(true)
      }
      return neededFixes.length
        ? { title: "No fix is chosen", text: "Check the box of the fixes to apply, in the list of the fixes.", action: { label: `Choose the ${plural(neededFixes.length, "fix", "fixes")} needed`, run: choose } }
        : { title: "No fix is chosen", text: "The check found nothing to fix in these fonts." }
    }
    if (!selectedIds.length && !rows.length) return noFontShown(showAll)
    if (!target.length) return { title: "Nothing to fix", text: `None of the ${plural(selectedIds.length || rows.length, "font")} ${where} needs the ${chosen.size === 1 ? "fix" : "fixes"} chosen.` }
    return null
  })()
  const checkButton = running ? null : !state.results ? (
    <Button variant="primary" onClick={() => (folder.fonts.length ? check() : setNoFonts(true))}>
      <ChecklistIcon /> Check {folder.fonts.length ? plural(folder.fonts.length, "font") : "the fonts"}
    </Button>
  ) : unchecked ? (
    <Button variant="primary" onClick={() => check()}>
      <SyncIcon /> Check {plural(unchecked, "font")} not checked
    </Button>
  ) : (
    <Button variant={state.stale ? "primary" : "default"} onClick={() => check()} title="Run every fix again on copies of the fonts in memory">
      <SyncIcon /> <span className="max-[1199px]:hidden">Check again</span>
    </Button>
  )

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div data-region="toolbar" className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <FontFilters fonts={folder.fonts} group />
        <ToggleSwitch
          className="ml-2"
          checked={onlyToFix}
          disabled={!state.results}
          onCheckedChange={(v) => {
            setOnlyToFix(v)
            localStorage.setItem("fontthings.fix.only", v ? "1" : "0")
          }}
        >
          Only to fix
        </ToggleSwitch>
        <div className="flex-1" />
        {/* In a narrow window the buttons keep only their icon, so that the row fits. */}
        <UndoRedo undo={state.undo} redo={state.redo} disabled={running && state.job?.kind === "apply"} onTravel={(back) => void travel(back)} narrow="max-[1599px]:hidden" />
        {checkButton}
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Fixes" title="The fixes: choose them, set their options (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="max-[1199px]:hidden">Fixes</span>
        </Button>
      </div>
      {state.job?.running && (
        <JobBar
          doing={state.job.kind === "check" ? "Checking" : "Fixing"}
          job={state.job}
          stop={
            state.job.kind === "check"
              ? { title: "Stop the check?", kept: "The fonts checked so far are not kept: the next check starts again from the first.", current: "", left: "", button: "Stop" }
              : { title: "Stop the fix?", kept: "The fonts already saved stay.", current: "The one being fixed is finished first.", left: "{n} are not fixed.", button: "Stop" }
          }
          onPause={(paused) => call(() => api.fixPause(paused))}
          onStop={() => call(api.fixCancel)}
        />
      )}
      {(state.stale || unchecked > 0 || !state.results) && !running && (
        <div className="shrink-0 border-b border-attention-border bg-attention-muted px-4 py-2">
          {!state.results
            ? "Not checked yet. The check runs every fix on copies of the fonts in memory: nothing is written until you apply."
            : state.stale
              ? "Some options changed after the last check: check again to see their effect."
              : `${plural(unchecked, "font is", "fonts are")} not checked: left out of the last check, or written by another tool after it.`}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <FontTable
          table={table}
          columns={[
            { id: "file", title: "File", width: 260 },
            fixFocused
              ? {
                  id: "needed",
                  width: 420,
                  end: true,
                  tip: "What this fix changes in each font. Esc shows every fix again.",
                  title: (
                      <span className="flex min-w-0 items-center gap-1 text-foreground">
                        <span className="truncate">{fixFocused.title}</span>
                        <Button
                          variant="invisible"
                          size="sm"
                          className="-my-1 px-1.5 text-muted-foreground"
                          aria-label="Show every fix"
                          title="Show every fix (Esc)"
                          onClick={(e) => {
                            e.stopPropagation()
                            setFocusFix(null)
                          }}
                        >
                          <XIcon />
                        </Button>
                      </span>
                  ),
                }
              : { id: "needed", title: "Fixes needed", width: 420, end: true, tip: "The fixes each font needs; those not chosen are grey" },
          ]}
          widthsKey="fontthings.fix.widths"
          commands={
            <>
              <Button variant="invisible" className="shrink-0" disabled={running} onClick={() => check(selectedIds)} title="Run every fix on copies of the selected fonts in memory">
                <ChecklistIcon /> Check {plural(selectedIds.length, "font")}
              </Button>
              <Button variant="invisible" className="shrink-0" disabled={running} onClick={() => setApplyOpen(true)}>
                <ToolsIcon /> {applyLabel}…
              </Button>
            </>
          }
          onOpen={() => showPanel(true)}
          onEscape={() => {
            if (!focusFix) return false
            setFocusFix(null)
            return true
          }}
          groups={groups?.map((g) => {
            const checked = g.fonts.filter((f) => state.results?.[String(f.id)]).length
            const toFix = g.fonts.filter((f) => neededBy(f.id).length > 0).length
            return {
              ...g,
              note: [plural(g.fonts.length, "font"), toFix ? `${toFix} to fix` : checked ? "nothing to fix" : "", state.results && checked < g.fonts.length ? `${g.fonts.length - checked} not checked` : ""].filter(Boolean).join(" · "),
            }
          })}
          cells={(f) => (
            <FontCells
              font={f}
              name={fileOf(f)}
              checked={Boolean(state.results?.[String(f.id)])}
              needed={neededBy(f.id)}
              chosen={chosen}
              focusFix={fixFocused}
              result={fixFocused ? resultOf(f.id, fixFocused.id) : undefined}
              error={fixes.some((x) => resultOf(f.id, x.id)?.status === "error")}
              onFix={(id) => {
                setFocusFix(id)
                showPanel(true)
              }}
            />
          )}
          empty={
            <>
              {folder.fonts.length ? (onlyToFix ? "No font shown needs a fix." : "No font shown.") : "The folder has no fonts."}{" "}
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
            title="Fixes"
            noun="fix"
            subtitle={state.results ? `${fixes.filter((f) => fontsNeeding(f.id).length > 0).length} of ${fixes.length} needed` : `${fixes.length} fixes · check the fonts to see which ones they need`}
            widthKey="fontthings.fix.panel"
            groups={fixGroups(fixes, (f) => fontsNeeding(f.id).length)}
            words={(f) => f.name}
            status={(f) => ({ checked: Boolean(state.results), needed: fontsNeeding(f.id).length > 0 })}
            badge={(f) => {
              if (!state.results) return null
              const count = fontsNeeding(f.id).length
              const checked = Object.keys(state.results).length
              const errors = Object.values(state.results).filter((r) => r[f.id]?.status === "error").length
              return (
                <>
                  {errors > 0 && <Badge variant="danger">{plural(errors, "error")}</Badge>}
                  {count > 0 ? (
                    <Badge variant="attention">
                      {count} of {checked}
                      {checked < folder.fonts.length ? " checked" : ""}
                    </Badge>
                  ) : (
                    errors === 0 && <CheckCircleIcon className="text-success" aria-label="Nothing to fix" />
                  )}
                </>
              )
            }}
            nothing="nothing to fix"
            closeIdle
            chosen={chosen}
            onChosen={setChosen}
            focusId={fixFocused?.id ?? null}
            onFocus={setFocusFix}
            running={running}
            params={state.params}
            onParam={(fix, name, value) => call(() => api.fixSetParam(fix, name, value))}
            scope={(s) => `${s} only`}
            command={(f) => {
              const params = f.params.filter((p) => state.params[f.id]?.[p.name] !== p.default)
              return ["ftcli fix", f.name, ...params.map((p) => (p.type === "bool" ? p.flag : `${p.flag} ${state.params[f.id]?.[p.name]}`)), "FOLDER"].join(" ")
            }}
            details={(f) => fontsNeeding(f.id).length > 0 && <p className="text-xs text-muted-foreground">The table shows what it changes in each font.</p>}
            onClose={() => showPanel(false)}
          />
        )}
      </div>

      <ReportBar
        report={report?.said ?? null}
        onClose={() => setReport(null)}
        onUndo={state.undo ? () => void travel(true) : undefined}
        onShowLog={onShowLog}
        details={report?.fonts && <FixedFonts fonts={report.fonts} />}
      />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground">
          {!state.results
            ? `${plural(folder.fonts.length, "font")} · not checked`
            : `${plural(target.length, "font")} ${where} to fix · ${plural(chosen.size, "fix", "fixes")} chosen`}
        </span>
        <div className="flex-1" />
        <Button variant="primary" disabled={running} onClick={() => setApplyOpen(true)}>
          <ToolsIcon /> {applyLabel}…
        </Button>
      </footer>

      <WriteDialog
        open={applyOpen}
        onOpenChange={setApplyOpen}
        missing={missing}
        title={`Apply ${plural(chosen.size, "fix", "fixes")} to ${plural(target.length, "font")}`}
        description={
          <>
            {fixes.filter((f) => chosen.has(f.id)).map((f) => f.title).join(", ")}. Each font is fixed in the order of the list and saved once; a font that no
            fix changes is left as it is.
          </>
        }
        folder={folder.path}
        copiesName="fixed"
        fontIds={target}
        action="Apply"
        onWrite={(outputDir, save) => {
          setApplyOpen(false)
          // Fixes in the order of the list.
          setReport(null)
          applying.current = true
          void call(() => api.fixApply(fixes.filter((f) => chosen.has(f.id)).map((f) => f.id), target, outputDir, save.reorderTables, save.stamp, save.replace)).then((s) => {
            // Refused: no report comes.
            if (!s) applying.current = false
          })
        }}
        onError={showError}
      />
      <MissingDialog missing={noFonts ? { title: "No fonts to check", text: "The folder has no fonts." } : null} onClose={() => setNoFonts(false)} />
    </div>
  )
}

/** The cells of a font: its file, and the fixes it needs or what the fix opened does to it. */
function FontCells(props: {
  font: FontFile
  /** The file as the row shows it: its name alone when the group is its folder. */
  name: string
  checked: boolean
  needed: Fix[]
  chosen: Set<string>
  focusFix: Fix | null
  result: FixResult | undefined
  error: boolean
  onFix: (id: string) => void
}) {
  const { font: f, result } = props
  const untouched = props.checked && (props.focusFix ? result?.status !== "needed" && result?.status !== "error" : props.needed.length === 0)
  return (
    <>
      <FontCell header className="flex min-w-0 items-center gap-1.5 px-3">
        <span className={cn("truncate", untouched && "text-muted-foreground")} title={f.file}>
          {props.name}
        </span>
        {props.error && (
          <span className="grid shrink-0 place-items-center text-destructive" role="img" aria-label="A fix failed" title="A fix failed in this font: open it in the panel to see why">
            <XCircleIcon />
          </span>
        )}
      </FontCell>
      <FontCell className="flex min-w-0 items-center gap-1 self-stretch overflow-hidden px-3">
        {!props.checked ? (
          <span className="text-muted-foreground">Not checked</span>
        ) : props.focusFix ? (
          <FixEffect result={result} />
        ) : props.needed.length === 0 ? (
          <span className="text-muted-foreground">Nothing to fix</span>
        ) : (
          <LabelGroup
            labels={props.needed.map((fix) => ({
              id: fix.id,
              text: shortTitle(fix),
              variant: props.chosen.has(fix.id) ? "attention" : "secondary",
              title: `${fix.title}${props.chosen.has(fix.id) ? "" : " (not chosen)"}: show what it changes in each font`,
              onSelect: () => props.onFix(fix.id),
            }))}
          />
        )}
      </FontCell>
    </>
  )
}

/** What the fix opened does to one font: the first line of what it reports, the others in the tooltip. */
function FixEffect({ result }: { result: FixResult | undefined }) {
  if (!result) return <span className="text-muted-foreground">Not checked</span>
  if (result.status === "n/a") return <span className="truncate text-muted-foreground">Not for this font: {result.reason}</span>
  if (result.status === "ok") return <span className="text-muted-foreground">Nothing to fix</span>
  const error = result.status === "error"
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={result.messages.join("\n")}>
      {error ? <XCircleIcon className="shrink-0 text-destructive" /> : <AlertIcon className="shrink-0 text-attention" />}
      <span className={cn("truncate", error && "text-destructive")}>{result.messages[0] ?? (error ? "Failed" : "Changes")}</span>
      {result.messages.length > 1 && <Counter>+{result.messages.length - 1}</Counter>}
    </span>
  )
}

/** The fixes by group, in the order of GROUPS, the ones some font needs first; a fix of no group goes in "Other fixes". */
function fixGroups(fixes: Fix[], count: (fix: Fix) => number) {
  const groups = GROUPS.map((g) => ({
    title: g.title,
    operations: g.names
      .map((n) => fixes.find((f) => f.name === n))
      .filter((f): f is Fix => Boolean(f))
      .sort((a, b) => Number(count(b) > 0) - Number(count(a) > 0)),
  }))
  const known = new Set(GROUPS.flatMap((g) => g.names))
  const others = fixes.filter((f) => !known.has(f.name))
  if (others.length) groups.push({ title: "Other fixes", operations: others })
  return groups
}

/** How an Apply went, in a line. */
function outcome(report: FixReport): ReportMessage {
  const parts = [`${report.saved} saved`, `${report.unchanged} unchanged`, report.failed ? `${report.failed} failed` : "", report.cancelled ? "stopped" : ""].filter(Boolean)
  return { text: `Fix applied: ${parts.join(" · ")}`, error: report.failed > 0, undo: report.saved > 0 && report.overwrite }
}

/** How an Apply went, font by font: what each fix did, or why the font was not saved. */
function FixedFonts({ fonts }: { fonts: FixReport["fonts"] }) {
  return fonts.map((f) => (
    <div key={f.file} className="flex gap-2 py-1">
      {f.status === "saved" ? (
        <CheckCircleIcon className="mt-0.5 size-4 shrink-0 text-primary" />
      ) : f.status === "failed" ? (
        <XCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
      ) : (
        <DashIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      )}
      <div className="min-w-0 flex-1 select-text">
        <span>{f.file}</span> <span className="text-xs text-muted-foreground">{f.status}</span>
        {f.status === "saved" && <div className="truncate font-mono text-xs text-muted-foreground">{f.out_file}</div>}
        {f.messages.map((m, i) => (
          <div key={i} className="text-xs text-muted-foreground">
            {m}
          </div>
        ))}
      </div>
    </div>
  ))
}
