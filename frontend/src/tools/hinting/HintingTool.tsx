import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AlertIcon, HashIcon, SidebarCollapseIcon, XIcon } from "@primer/octicons-react"
import { FontFilters, useFontGroups, useFontView } from "@/components/font-view"
import { FontCell, FontTable, useFontTable } from "@/components/font-table"
import { ChoiceField } from "@/components/form-field"
import { JobBar } from "@/components/job-bar"
import { OperationsPanel } from "@/components/operations-panel"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { Toolbar } from "@/components/toolbar"
import { UndoRedo } from "@/components/undo-redo"
import { WriteDialog, noFontShown, type Missing } from "@/components/write-dialog"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { api, type FontFile, type Folder, type HintingRead, type HintingState } from "@/lib/api"
import { cn } from "@/lib/utils"
import { message, outcome, plural } from "@/tools/features/common"
import { Preview, type Sample } from "./preview"

/** What a command does to a font: `warn` when it can't be made again, `none` when nothing (and why). */
export type Effect = { text: string; kind: "change" | "warn" | "none" }

/** Told from what was read of the font: the command doesn't run. */
function effectOf(id: string, f: FontFile, read: HintingRead | undefined): Effect {
  const nothing = (text: string): Effect => ({ text, kind: "none" })
  // ttfautohint and autohint of AFDKO don't work on them: hint the static fonts made from them.
  if (f.variable) return nothing("Not for variable fonts")
  const postscript = f.outlines === "PostScript"
  const other = f.hinting === "TrueType"
  if (id === "hinting.hint") {
    if (postscript && read && !read.zones) return { text: f.hinting ? "Measures zones, replaces the hints" : "Measures zones, adds hints", kind: "change" }
    if (!f.hinting) return { text: "Adds hints", kind: "change" }
    return other ? { text: "Replaces another tool's hints", kind: "warn" } : { text: "Replaces the hints", kind: "change" }
  }
  if (id === "hinting.remove") {
    if (!f.hinting) return nothing("Has no hints")
    return other ? { text: "Removes another tool's hints", kind: "warn" } : { text: "Removes the hints", kind: "change" }
  }
  if (!postscript) return nothing("Not for TrueType fonts")
  if (id === "hinting.zones") return { text: read && !read.zones ? "Adds zones and stems" : "Measures them again", kind: "change" }
  return f.hinting ? { text: "Merges the stems nearly alike", kind: "change" } : nothing("Has no hints")
}

/** What the font has now, in words. */
const hintingText = (f: FontFile) => (!f.hinting ? "None" : f.hinting === "TrueType" ? "TrueType, other tool" : f.hinting)

/**
 * Hinting: the commands that hint the static fonts or take their hints away, one at a time, as in
 * Outlines. What each does to a font is told without running it; the panel tries the one opened on
 * the font shown and draws it pixel by pixel. Each Apply is one step of Undo.
 */
export function HintingTool(props: { folder: Folder; onChanged: () => void; onShowLog: () => void }) {
  const { folder, onChanged, onShowLog } = props
  const [state, setState] = useState<HintingState | null>(null)
  const [focusId, setFocusId] = useState<string | null>("hinting.hint")
  const [sample, setSample] = useState<Sample>({ text: "Hamburgefonstiv", size: 14 })
  const [onlyBare, setOnlyBare] = useState(false)
  const [applyOpen, setApplyOpen] = useState(false)
  // The user has the permission that the license of some fonts asks for.
  const [allowed, setAllowed] = useState(false)
  const [report, setReport] = useState<ReportMessage | null>(null)
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.hinting.panel-open") !== "0")
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.hinting.panel-open", open ? "1" : "0")
  }
  const view = useFontView()
  const running = Boolean(state?.job?.running)

  const call = useCallback(async (fn: () => Promise<HintingState>) => {
    try {
      const s = await fn()
      setState(s)
      return s
    } catch (e) {
      setReport({ text: message(e), error: true, undo: false })
      return null
    }
  }, [])

  // Read again with the folder: another tool may have written the fonts.
  useEffect(() => {
    void call(api.hintingState)
  }, [folder, call])

  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      const s = await api.hintingState()
      setState(s)
      if (!s.job?.running) onChanged()
    }, 250)
    return () => clearInterval(timer)
  }, [running, onChanged])

  // An Apply says how it went when its report comes, once; with how many fonts the license kept out.
  const applying = useRef<{ kept: number } | null>(null)
  useEffect(() => {
    if (!applying.current || !state?.report) return
    const { kept } = applying.current
    applying.current = null
    const said = outcome(state.report)
    setReport(kept ? { ...said, text: `${said.text} · ${plural(kept, "font")} left as ${kept === 1 ? "it was: its license asks" : "they were: their license asks"} for a permission` } : said)
  }, [state])

  const travel = async (back: boolean) => {
    setReport(null)
    if (await call(back ? api.hintingUndo : api.hintingRedo)) onChanged()
  }

  const shown = useMemo(
    () => folder.fonts.filter((f) => view.matches(f) && (!onlyBare || !f.hinting)).sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true })),
    [folder.fonts, view.matches, onlyBare],
  )
  const { groups, rows, fileOf } = useFontGroups(shown)
  const table = useFontTable({ all: folder.fonts, rows })

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">Reading the commands…</div>

  const effect = (id: string, f: FontFile) => effectOf(id, f, state.fonts[String(f.id)])
  const focused = state.catalog.find((c) => c.id === focusId) ?? null
  const chosen = table.selectedIds.length ? folder.fonts.filter((f) => table.selectedIds.includes(f.id)) : rows
  const where = table.selectedIds.length ? "selected" : "shown"
  const targets = focused ? chosen.filter((f) => effect(focused.id, f).kind !== "none") : []
  const others = targets.filter((f) => focused && effect(focused.id, f).kind === "warn").length
  // Only ttfautohint asks for it.
  const restricted = focused?.id === "hinting.hint" ? targets.filter((f) => f.outlines === "TrueType" && state.fonts[String(f.id)]?.restricted).length : 0
  const bare = folder.fonts.filter((f) => !f.hinting).length
  const applyLabel = focused?.title ?? "Apply a command"
  const showAll = () => {
    view.clearFilters()
    setOnlyBare(false)
  }
  const openApply = () => {
    setAllowed(false)
    setApplyOpen(true)
  }
  const missing = ((): Missing | null => {
    if (!folder.fonts.length) return { title: "No fonts to change", text: "The folder has no fonts." }
    if (!focused)
      return {
        title: "No command is open",
        text: "Open a command in the list: the table shows what it does to each font, and this button runs it.",
        action: panelOpen ? undefined : { label: "Show the commands", run: () => showPanel(true) },
      }
    if (!chosen.length) return noFontShown(showAll)
    if (targets.length) return null
    const why = [...new Set(chosen.map((f) => effect(focused.id, f).text))]
    return {
      title: "Nothing to change",
      text: `${focused.title} does nothing to the ${plural(chosen.length, "font")} ${where}: ${why.map((w) => w.replace(/^./, (c) => c.toLowerCase())).join(", ")}.${chosen.some((f) => f.variable) ? " Hint the static fonts made from a variable one." : ""}`,
    }
  })()

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <Toolbar>
        <FontFilters fonts={folder.fonts} group />
        <ToggleSwitch className="ml-2" checked={onlyBare} onCheckedChange={setOnlyBare}>
          Only not hinted
        </ToggleSwitch>
        <div className="flex-1" />
        <UndoRedo undo={state.undo} redo={state.redo} disabled={running} onTravel={(back) => void travel(back)} />
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Commands" title="The commands, their options and what they do (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="fit-2:hidden">Commands</span>
        </Button>
      </Toolbar>
      {state.job?.running && (
        <JobBar
          doing="Applying"
          job={state.job}
          stop={{ title: "Stop applying?", kept: "The fonts already saved stay, and Undo puts them back.", current: "The one being changed is finished first.", left: "{n} are not changed.", button: "Stop" }}
          onPause={(paused) => call(() => api.hintingPause(paused))}
          onStop={() => call(api.hintingCancel)}
        />
      )}

      <div className="flex min-h-0 flex-1">
        <FontTable
          table={table}
          columns={[
            { id: "file", title: "File", width: 220 },
            { id: "now", title: "Hinting", width: 150, end: !focused, tip: "The hints each font has now, and the tool that made them" },
            // With no command open there is nothing it does.
            ...(focused
              ? [
                  {
                    id: "effect",
                    width: 320,
                    end: true,
                    tip: "What this command does to each font. Esc closes it.",
                    title: (
                      <span className="flex min-w-0 items-center gap-1 text-foreground">
                        <span className="truncate">{focused.title}</span>
                        <Button
                          variant="invisible"
                          size="sm"
                          className="-my-1 px-1.5 text-muted-foreground"
                          aria-label="Close the command"
                          title="Close the command (Esc)"
                          onClick={(e) => {
                            e.stopPropagation()
                            setFocusId(null)
                          }}
                        >
                          <XIcon />
                        </Button>
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
          widthsKey="fontthings.hinting.widths"
          commands={
            <Button variant="invisible" className="shrink-0" disabled={running} onClick={openApply}>
              <HashIcon /> {applyLabel}…
            </Button>
          }
          onOpen={() => showPanel(true)}
          onEscape={() => {
            if (!focusId) return false
            setFocusId(null)
            return true
          }}
          groups={groups?.map((g) => {
            const n = g.fonts.filter((f) => !f.hinting).length
            return { ...g, note: [plural(g.fonts.length, "font"), n ? `${n} not hinted` : ""].filter(Boolean).join(" · ") }
          })}
          cells={(f) => {
            const e = focused ? effect(focused.id, f) : null
            const off = e?.kind === "none"
            return (
              <>
                <FontCell header className="flex min-w-0 items-center px-3">
                  <span className={cn("truncate", off && "text-muted-foreground")} title={f.file}>
                    {fileOf(f)}
                  </span>
                </FontCell>
                <FontCell className={cn("truncate px-3", (off || !f.hinting) && "text-muted-foreground")}>{hintingText(f)}</FontCell>
                {e && (
                  <FontCell className={cn("flex min-w-0 items-center gap-1.5 px-3", off && "text-muted-foreground")}>
                    {e.kind === "warn" && <AlertIcon className="shrink-0 text-attention" />}
                    <span className="truncate" title={e.kind === "warn" ? `${e.text}, maybe made by hand: only Undo gives them back` : e.text}>
                      {e.text}
                    </span>
                  </FontCell>
                )}
              </>
            )
          }}
          empty={
            <>
              {folder.fonts.length ? (onlyBare && !bare ? "Every font is hinted." : "No font shown.") : "The folder has no fonts."}{" "}
              {folder.fonts.length > 0 && (
                <button className="text-primary hover:underline" onClick={showAll}>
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
            subtitle={`${plural(state.catalog.length, "command")} · applied one at a time`}
            widthKey="fontthings.hinting.panel"
            groups={[...new Set(state.catalog.map((c) => c.group))].map((g) => ({ title: g, operations: state.catalog.filter((c) => c.group === g) }))}
            words={(c) => c.cli}
            status={() => ({ checked: false, needed: false })}
            badge={() => null}
            nothing=""
            focusId={focusId}
            onFocus={setFocusId}
            running={running}
            params={state.params}
            onParam={(c, name, value) => call(() => api.hintingSetParam(c, name, value))}
            scope={(s) => (s === "Static" ? "Static fonts" : s)}
            command={(c) => `ftcli ${c.cli} FOLDER`}
            result={(c) =>
              table.focused && (
                <Preview
                  key={c.id}
                  command={c}
                  values={state.params[c.id]}
                  font={table.focused}
                  effect={effect(c.id, table.focused)}
                  fonts={rows.filter((f) => effect(c.id, f).kind !== "none")}
                  onFont={(id) => {
                    table.setFocusId(id)
                    table.shown.current?.show(id)
                  }}
                  busy={running}
                  version={folder}
                  sample={sample}
                  onSample={setSample}
                />
              )
            }
            onClose={() => showPanel(false)}
          />
        )}
      </div>

      <ReportBar report={report} onClose={() => setReport(null)} onUndo={state.undo ? () => void travel(true) : undefined} onShowLog={onShowLog} />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="truncate text-muted-foreground">
          {focused ? `${focused.title}: ${targets.length ? `${plural(targets.length, "font")} ${where}` : `nothing to change in the fonts ${where}`}` : "No command open"}
          {bare > 0 && ` · ${bare} of ${plural(folder.fonts.length, "font")} not hinted`}
        </span>
        <div className="flex-1" />
        <Button variant="primary" disabled={running} onClick={openApply}>
          <HashIcon /> {applyLabel}…
        </Button>
      </footer>

      <WriteDialog
        open={applyOpen}
        onOpenChange={setApplyOpen}
        missing={missing}
        title={`${applyLabel} in ${plural(targets.length, "font")}`}
        description="Undo puts the fonts written over back as they were."
        folder={folder.path}
        copiesName="hinted"
        action="Apply"
        notes={(copies) => state.waiting > 0 && !copies && <Banner variant="warning">Edits wait for Write in {plural(state.waiting, "font")}: it puts them on top of these changes.</Banner>}
        onWrite={(outputDir, save) => {
          setApplyOpen(false)
          setReport(null)
          applying.current = { kept: allowed ? 0 : restricted }
          void call(() =>
            api.hintingApply(
              focused!.id,
              targets.map((f) => f.id),
              allowed,
              outputDir,
              save.reorderTables,
              save.stamp,
            ),
          ).then((s) => {
            // Refused: no report comes.
            if (!s) applying.current = null
          })
        }}
        onError={(text) => setReport({ text, error: true, undo: false })}
      >
        {others > 0 && (
          <Banner variant="warning">
            {others === 1 ? "1 of these fonts has" : `${others} of these fonts have`} hints made with another tool, maybe by hand: no command makes them again. Undo gives them back until the folder is closed.
          </Banner>
        )}
        {restricted > 0 && (
          <ChoiceField
            control={<Checkbox className="mt-0.5" checked={allowed} onCheckedChange={(v) => setAllowed(v === true)} />}
            label="I may modify these fonts"
            help={`The license of ${plural(restricted, "font")} (Embedding: Restricted) asks for the permission of its owner. Without this box ${restricted === 1 ? "it is" : "they are"} left as ${restricted === 1 ? "it is" : "they are"}.`}
          />
        )}
      </WriteDialog>
    </div>
  )
}
