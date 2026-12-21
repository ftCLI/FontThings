import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertIcon,
  CheckCircleIcon,
  CheckIcon,
  ChecklistIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DashIcon,
  FileDirectoryIcon,
  RowsIcon,
  SearchIcon,
  TriangleDownIcon,
  SidebarCollapseIcon,
  SyncIcon,
  ToolsIcon,
  XCircleIcon,
  XIcon,
} from "@primer/octicons-react"
import { Badge, Counter } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { HeaderCell, gridColumns, headerRowClass, useColumnWidths } from "@/components/ui/data-table"
import { JobBar } from "@/components/job-bar"
import { ParamInput } from "@/components/param-input"
import { FormatMenu, isVariable, kindOf } from "@/components/format-menu"
import { OutputTarget, SaveChoicesFields, useSaveChoices, type SaveChoices } from "@/components/save-options"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { api, type Fix, type FixReport, type FixResult, type FixState, type FontFile, type Folder } from "@/lib/api"
import { cn } from "@/lib/utils"

type GroupBy = "family" | "folder" | "none"
const GROUP_BY: { id: GroupBy; title: string }[] = [
  { id: "family", title: "Family" },
  { id: "folder", title: "Folder" },
  { id: "none", title: "No groups" },
]
/** The folder of a font, relative to the open one ("" for the open folder itself). */
const folderOf = (f: FontFile) => (f.file.includes("/") ? f.file.slice(0, f.file.lastIndexOf("/")) : "")
const nameOf = (f: FontFile) => f.file.slice(f.file.lastIndexOf("/") + 1)

/** Primer's ActionMenu with a single choice: how the rows of the table are grouped. */
function GroupByMenu(props: { value: GroupBy; folders: number; onChange: (g: GroupBy) => void }) {
  const current = GROUP_BY.find((g) => g.id === props.value)!
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label={`Group by: ${current.title}`} title="Group the fonts by family, by the folder they are in, or not at all">
          <RowsIcon /> <span className="max-[1199px]:hidden">Group by:</span> <span className="font-semibold">{current.title}</span>
          <TriangleDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel>Group by</DropdownMenuLabel>
        {GROUP_BY.map((g) => (
          <DropdownMenuItem key={g.id} onSelect={() => props.onChange(g.id)}>
            <CheckIcon className={cn("text-foreground", g.id !== props.value && "invisible")} />
            <span className="flex-1">{g.title}</span>
            {g.id === "folder" && <Counter>{props.folders}</Counter>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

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
export function FixTool(props: { folder: Folder; onChanged: () => void; onError: (message: string) => void }) {
  const { folder, onChanged, onError } = props
  const [state, setState] = useState<FixState | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [focusFix, setFocusFix] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [focusId, setFocusId] = useState<number | null>(null)
  const [filter, setFilter] = useState("")
  const [kinds, setKinds] = useState<Set<string>>(new Set())
  const [axes, setAxes] = useState<"variable" | "static" | null>(null)
  const [groupBy, setGroupBy] = useState<GroupBy>(() => (localStorage.getItem("fontthings.fix.group") as GroupBy | null) ?? (folder.fonts.some((f) => f.file.includes("/")) ? "folder" : "family"))
  const [onlyToFix, setOnlyToFix] = useState(() => localStorage.getItem("fontthings.fix.only") === "1")
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.fix.panel-open") !== "0")
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.fix.panel-open", open ? "1" : "0")
  }
  const [applyOpen, setApplyOpen] = useState(false)
  const running = Boolean(state?.job?.running)
  const lastResults = useRef<FixState["results"]>(null)

  const call = useCallback(
    async (fn: () => Promise<FixState>) => {
      try {
        setState(await fn())
      } catch (e) {
        onError(e instanceof Error ? e.message : String(e))
      }
    },
    [onError],
  )

  // Nothing is checked until asked: with many fonts a check takes a while.
  useEffect(() => {
    api
      .fixState()
      .then(setState)
      .catch((e) => onError(e instanceof Error ? e.message : String(e)))
  }, [folder.path, onError])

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

  const byId = useMemo(() => new Map(folder.fonts.map((f) => [f.id, f])), [folder.fonts])
  const shown = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
    return folder.fonts
      .filter((f) => !onlyToFix || !state?.results?.[String(f.id)] || neededBy(f.id).length > 0)
      .filter((f) => (!kinds.size || kinds.has(kindOf(f))) && (!axes || isVariable(f) === (axes === "variable")))
      .filter((f) => words.every((w) => `${f.file} ${f.format} ${f.family} ${f.style}`.toLowerCase().includes(w)))
      .sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true }))
  }, [folder.fonts, filter, onlyToFix, kinds, axes, state, neededBy])
  // The groups (families, folders, or one group of all), with their fonts shown: the rows of the table.
  const groups = useMemo(() => {
    if (groupBy === "none") return [{ key: "", fonts: shown }]
    const by = new Map<string, FontFile[]>()
    for (const f of shown) {
      const key = groupBy === "folder" ? folderOf(f) : f.family
      by.set(key, [...(by.get(key) ?? []), f])
    }
    return [...by].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([key, fonts]) => ({ key, fonts }))
  }, [shown, groupBy])
  const rows = useMemo(() => groups.flatMap((g) => g.fonts), [groups])
  const focused = rows.find((f) => f.id === focusId) ?? null
  const fixFocused = fixes.find((f) => f.id === focusFix) ?? null

  const selectedIds = [...selected].filter((id) => byId.has(id))
  // The fonts the fixes go to: the selected ones, or with none selected all those shown, where a chosen fix is needed.
  const target = (selectedIds.length ? selectedIds : rows.map((f) => f.id)).filter((id) => [...chosen].some((fix) => resultOf(id, fix)?.status === "needed"))

  const select = (ids: number[], on: boolean) => {
    const next = new Set(selectedIds)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    setSelected(next)
  }
  // The table and its keys, as in the other tools.
  const list = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)
  const ranged = useRef(false)
  const between = (a: number, b: number) => {
    const [from, to] = [rows.findIndex((f) => f.id === a), rows.findIndex((f) => f.id === b)]
    return from < 0 || to < 0 ? [b] : rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((f) => f.id)
  }
  const move = (step: number, extend = false) => {
    if (!rows.length) return
    const at = focused ? rows.findIndex((f) => f.id === focused.id) : -1
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + step))]
    if (extend) {
      anchor.current ??= focused?.id ?? next.id
      setSelected(new Set(between(anchor.current, next.id)))
    }
    setFocusId(next.id)
    list.current?.querySelector(`[data-font="${next.id}"]`)?.scrollIntoView({ block: "nearest" })
  }
  const onListKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const at = e.target as HTMLElement
    if (at.tagName === "INPUT" || at.tagName === "TEXTAREA" || at.closest('[role="menu"]')) return
    const inList = at === e.currentTarget
    const done = () => {
      e.preventDefault()
      if (!inList) e.currentTarget.focus()
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      done()
      if (!e.shiftKey) anchor.current = null
      move(e.key === "ArrowDown" ? 1 : -1, e.shiftKey)
    } else if (e.key === "Home" || e.key === "End") {
      done()
      if (!e.shiftKey) anchor.current = null
      move(e.key === "Home" ? -rows.length : rows.length, e.shiftKey)
    } else if (e.key.toLowerCase() === "a" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      done()
      setSelected(new Set(rows.map((f) => f.id)))
    } else if (e.key === "Escape" && (selected.size || focusFix)) {
      done()
      anchor.current = null
      if (selected.size) setSelected(new Set())
      else setFocusFix(null)
    } else if (inList && focused && e.key === "Enter") {
      done()
      showPanel(true)
    } else if (inList && focused && e.key === " ") {
      done()
      anchor.current = focused.id
      select([focused.id], !selectedIds.includes(focused.id))
    }
  }

  const widths = useColumnWidths("fontthings.fix.widths", { file: 260, needed: 420 })
  const template = { gridTemplateColumns: gridColumns([40, widths.width("file"), widths.width("needed")]) }

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">Reading the fixes…</div>
  const unchecked = state.results && !state.stale ? state.unchecked.length : 0
  const allShown = rows.length > 0 && rows.every((f) => selectedIds.includes(f.id))
  const someShown = rows.some((f) => selectedIds.includes(f.id))
  const applyLabel = `Apply ${plural(chosen.size, "fix", "fixes")} to ${plural(target.length, "font")}`
  const checkButton = running ? null : !state.results ? (
    <Button variant="primary" disabled={!folder.fonts.length} onClick={() => call(() => api.fixCheck())}>
      <ChecklistIcon /> Check {plural(folder.fonts.length, "font")}
    </Button>
  ) : unchecked ? (
    <Button variant="primary" onClick={() => call(() => api.fixCheck())}>
      <SyncIcon /> Check {plural(unchecked, "font")} not checked
    </Button>
  ) : (
    <Button variant={state.stale ? "primary" : "default"} onClick={() => call(() => api.fixCheck())} title="Run every fix again on copies of the fonts in memory">
      <SyncIcon /> <span className="max-[1199px]:hidden">Check again</span>
    </Button>
  )

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <div className="relative w-72 min-w-28 shrink">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Filter by file, family, style or format" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter fonts" />
        </div>
        <FormatMenu fonts={folder.fonts} kinds={kinds} onKinds={setKinds} axes={axes} onAxes={setAxes} />
        <GroupByMenu
          value={groupBy}
          folders={new Set(folder.fonts.map(folderOf)).size}
          onChange={(g) => {
            setGroupBy(g)
            localStorage.setItem("fontthings.fix.group", g)
          }}
        />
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
      {state.report && !running && <ReportBar report={state.report} />}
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
        <div ref={list} tabIndex={0} onKeyDown={onListKey} className="group/list min-w-0 flex-1 overflow-auto outline-none" role="grid" aria-label="Fonts">
          <div className="sticky top-0 z-10 grid" style={template}>
            <div className={cn(headerRowClass, "col-span-full grid")} style={template}>
              <div className="grid place-items-center">
                <Checkbox
                  checked={allShown ? true : someShown ? "indeterminate" : false}
                  disabled={!rows.length}
                  onCheckedChange={() => select(rows.map((f) => f.id), !allShown)}
                  aria-label="Select all fonts shown"
                />
              </div>
              {selectedIds.length ? (
                <div className="col-span-full col-start-2 flex min-w-0 items-center gap-1 px-3 text-foreground">
                  <span className="font-semibold whitespace-nowrap">{selectedIds.length} selected</span>
                  <Button variant="invisible" size="sm" className="mr-1 shrink-0 px-1.5 text-muted-foreground" title="Clear selection" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
                    <XIcon />
                  </Button>
                  <Button variant="invisible" className="shrink-0" disabled={running} onClick={() => call(() => api.fixCheck(selectedIds))} title="Run every fix on copies of the selected fonts in memory">
                    <ChecklistIcon /> Check {plural(selectedIds.length, "font")}
                  </Button>
                  <Button variant="invisible" className="shrink-0" disabled={running || !state.results || !chosen.size || !target.length} onClick={() => setApplyOpen(true)}>
                    <ToolsIcon /> {applyLabel}…
                  </Button>
                </div>
              ) : (
                <>
                  <HeaderCell line="right" resize={widths.resize("file")}>
                    File
                  </HeaderCell>
                  {fixFocused ? (
                    <HeaderCell line="none" title="What this fix changes in each font. Esc shows every fix again.">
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
                    </HeaderCell>
                  ) : (
                    <HeaderCell line="none" title="The fixes each font needs; those not chosen are grey">
                      Fixes needed
                    </HeaderCell>
                  )}
                </>
              )}
            </div>
          </div>
          {rows.length === 0 && (
            <div className="px-4 py-6 text-muted-foreground">
              {folder.fonts.length ? (onlyToFix ? "No font shown needs a fix." : "No font shown.") : "The folder has no fonts."}{" "}
              {folder.fonts.length > 0 && (
                <button
                  className="text-primary hover:underline"
                  onClick={() => {
                    setFilter("")
                    setKinds(new Set())
                    setAxes(null)
                    setOnlyToFix(false)
                    localStorage.setItem("fontthings.fix.only", "0")
                  }}
                >
                  Show every font
                </button>
              )}
            </div>
          )}
          {groups.map((g) => {
            const notChecked = (fonts: FontFile[]) => (state.results ? fonts.filter((f) => !state.results?.[String(f.id)]).length : 0)
            const toFix = g.fonts.filter((f) => neededBy(f.id).length > 0).length
            return (
              <div key={g.key}>
                {groupBy !== "none" && <GroupRow
                  template={template}
                  folder={groupBy === "folder"}
                  root={folder.path.split(/[\\/]/).pop() ?? ""}
                  name={g.key}
                  ids={g.fonts.map((f) => f.id)}
                  note={[toFix ? `${toFix} to fix` : g.fonts.some((f) => state.results?.[String(f.id)]) ? "nothing to fix" : "", notChecked(g.fonts) ? `${notChecked(g.fonts)} not checked` : ""].filter(Boolean).join(" · ")}
                  selected={selected}
                  onSelect={select}
                />}
                {g.fonts.map((f) => (
                  <FontRow
                    key={f.id}
                    font={f}
                    name={groupBy === "folder" ? nameOf(f) : f.file}
                    template={template}
                    checked={Boolean(state.results?.[String(f.id)])}
                    needed={neededBy(f.id)}
                    chosen={chosen}
                    focusFix={fixFocused}
                    result={fixFocused ? resultOf(f.id, fixFocused.id) : undefined}
                    error={fixes.some((x) => resultOf(f.id, x.id)?.status === "error")}
                    selected={selectedIds.includes(f.id)}
                    focused={focused?.id === f.id}
                    onFix={(id) => {
                      setFocusFix(id)
                      showPanel(true)
                    }}
                    onClick={(e) => {
                      setFocusId(f.id)
                      if ((e.target as HTMLElement).closest("button,input,[role=checkbox]")) return
                      if (e.shiftKey && anchor.current !== null) select(between(anchor.current, f.id), true)
                      else if (e.ctrlKey || e.metaKey || e.shiftKey) {
                        select([f.id], !selectedIds.includes(f.id))
                        anchor.current = f.id
                      }
                    }}
                    onCheckCapture={(shift) => (ranged.current = shift)}
                    onCheck={(on) => {
                      select(ranged.current && anchor.current !== null ? between(anchor.current, f.id) : [f.id], on)
                      if (!ranged.current || anchor.current === null) anchor.current = f.id
                      ranged.current = false
                    }}
                  />
                ))}
              </div>
            )
          })}
        </div>
        {panelOpen && (
          <FixesPanel
            state={state}
            fixes={fixes}
            fontCount={Object.keys(state.results ?? {}).length}
            total={folder.fonts.length}
            fontsNeeding={fontsNeeding}
            chosen={chosen}
            onChosen={setChosen}
            focus={fixFocused}
            onFocus={setFocusFix}
            running={running}
            onParam={(fix, name, value) => call(() => api.fixSetParam(fix, name, value))}
            onClose={() => showPanel(false)}
          />
        )}
      </div>

      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground">
          {!state.results
            ? `${plural(folder.fonts.length, "font")} · not checked`
            : `${plural(target.length, "font")} ${selectedIds.length ? "selected" : "shown"} to fix · ${plural(chosen.size, "fix", "fixes")} chosen`}
        </span>
        <div className="flex-1" />
        <Button variant="primary" disabled={running || !state.results || !chosen.size || !target.length} onClick={() => setApplyOpen(true)}>
          <ToolsIcon /> {applyLabel}…
        </Button>
      </footer>

      <ApplyDialog
        open={applyOpen}
        onOpenChange={setApplyOpen}
        folder={folder}
        fixes={fixes.filter((f) => chosen.has(f.id))}
        fontCount={target.length}
        onApply={(outputDir, save) => {
          setApplyOpen(false)
          // Fixes in the order of the list.
          call(() => api.fixApply(fixes.filter((f) => chosen.has(f.id)).map((f) => f.id), target, outputDir, save.reorderTables, save.stamp))
        }}
        onError={onError}
      />
    </div>
  )
}

/** The row of a group (a family, or a folder with its path): its fonts, how many need a fix; its check box selects them all. */
function GroupRow(props: { template: React.CSSProperties; folder: boolean; root: string; name: string; ids: number[]; note: string; selected: Set<number>; onSelect: (ids: number[], on: boolean) => void }) {
  const title = props.folder ? (props.name ? `${props.root}/${props.name}` : props.root) : props.name || "No family name"
  const on = props.ids.filter((id) => props.selected.has(id)).length
  return (
    <div className="grid h-9 items-center border-b bg-muted" style={props.template}>
      <div className="grid h-full place-items-center">
        <Checkbox checked={on === props.ids.length ? true : on ? "indeterminate" : false} onCheckedChange={(v) => props.onSelect(props.ids, v === true)} aria-label={`Select ${title}`} />
      </div>
      <div className="col-span-full col-start-2 flex min-w-0 items-center gap-2 px-3">
        {props.folder && <FileDirectoryIcon className="shrink-0 text-muted-foreground" />}
        <span className="truncate font-semibold" title={title}>
          {title}
        </span>
        <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          {plural(props.ids.length, "font")}
          {props.note && ` · ${props.note}`}
        </span>
      </div>
    </div>
  )
}

/**
 * A font: the fixes it needs (a click on one opens it in the panel), or, with a fix opened, what
 * that fix changes in it. A font the opened fix doesn't touch is grey.
 */
function FontRow(props: {
  font: FontFile
  /** The file as the row shows it: its name alone when the group is its folder. */
  name: string
  template: React.CSSProperties
  checked: boolean
  needed: Fix[]
  chosen: Set<string>
  focusFix: Fix | null
  result: FixResult | undefined
  error: boolean
  selected: boolean
  focused: boolean
  onFix: (id: string) => void
  onClick: (e: React.MouseEvent) => void
  onCheckCapture: (shift: boolean) => void
  onCheck: (on: boolean) => void
}) {
  const { font: f, result } = props
  const untouched = props.checked && (props.focusFix ? result?.status !== "needed" && result?.status !== "error" : props.needed.length === 0)
  return (
    <div
      data-font={f.id}
      onMouseDown={(e) => e.shiftKey && e.preventDefault()}
      onClick={props.onClick}
      className={cn(
        "group relative grid h-9 items-center border-b hover:bg-accent",
        props.selected && "bg-selection hover:bg-selection",
        props.focused && "before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary",
        props.focused &&
          "after:pointer-events-none after:absolute after:inset-0 group-focus-visible/list:after:outline-2 group-focus-visible/list:after:-outline-offset-2 group-focus-visible/list:after:outline-ring group-focus-visible/list:after:outline-solid",
      )}
      style={props.template}
    >
      <div className="grid h-full place-items-center" onClickCapture={(e) => props.onCheckCapture(e.shiftKey)} onClick={(e) => e.stopPropagation()}>
        <Checkbox checked={props.selected} onCheckedChange={(v) => props.onCheck(v === true)} aria-label="Select this font" />
      </div>
      <span className="flex min-w-0 items-center gap-1.5 px-3">
        <span className={cn("truncate", untouched && "text-muted-foreground")} title={f.file}>
          {props.name}
        </span>
        {props.error && (
          <span className="grid shrink-0 place-items-center text-destructive" role="img" aria-label="A fix failed" title="A fix failed in this font: open it in the panel to see why">
            <XCircleIcon />
          </span>
        )}
      </span>
      <span className="flex min-w-0 items-center gap-1 overflow-hidden px-3">
        {!props.checked ? (
          <span className="text-muted-foreground">Not checked</span>
        ) : props.focusFix ? (
          <FixEffect result={result} />
        ) : props.needed.length === 0 ? (
          <span className="text-muted-foreground">Nothing to fix</span>
        ) : (
          props.needed.map((fix) => (
            <button
              key={fix.id}
              className="shrink-0 rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
              title={`${fix.title}${props.chosen.has(fix.id) ? "" : " (not chosen)"}: show what it changes in each font`}
              onClick={(e) => {
                e.stopPropagation()
                props.onFix(fix.id)
              }}
            >
              <Badge variant={props.chosen.has(fix.id) ? "attention" : "secondary"} className="hover:bg-accent">
                {shortTitle(fix)}
              </Badge>
            </button>
          ))
        )}
      </span>
    </div>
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

/**
 * The fixes, in groups of one level: a title and the count of the fixes needed, closed when none
 * is needed. The fixes needed come first. A click on a fix opens it: its options, what it does,
 * and in the table what it changes in each font.
 */
function FixesPanel(props: {
  state: FixState
  fixes: Fix[]
  fontCount: number
  /** The fonts of the folder: more than fontCount when some are not checked. */
  total: number
  fontsNeeding: (fixId: string) => number[]
  chosen: Set<string>
  onChosen: (s: Set<string>) => void
  focus: Fix | null
  onFocus: (id: string | null) => void
  running: boolean
  onParam: (fix: string, name: string, value: unknown) => void
  onClose: () => void
}) {
  const { state, fixes, chosen } = props
  const [width, setWidth] = usePanelWidth("fontthings.fix.panel")
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const checked = Boolean(state.results)
  const count = (fix: Fix) => props.fontsNeeding(fix.id).length
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (fix: Fix) => words.every((w) => `${fix.title} ${fix.name} ${fix.summary}`.toLowerCase().includes(w))
  const needed = fixes.filter((f) => count(f) > 0).length
  const groups = GROUPS.map((g) => ({
    title: g.title,
    fixes: g.names
      .map((n) => fixes.find((f) => f.name === n))
      .filter((f): f is Fix => Boolean(f))
      .filter(matches)
      .sort((a, b) => Number(count(b) > 0) - Number(count(a) > 0)),
  }))
  const known = new Set(GROUPS.flatMap((g) => g.names))
  const others = fixes.filter((f) => !known.has(f.name)).filter(matches)
  if (others.length) groups.push({ title: "Other fixes", fixes: others })
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen)
    if (on) next.add(id)
    else next.delete(id)
    props.onChosen(next)
  }
  return (
    // No more than half of the window, whatever the width asked for.
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label="Fixes">
      <PanelResizer width={width} onResize={setWidth} />
      <div className="flex shrink-0 items-start gap-2 border-b px-4 pt-3 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Fixes</h2>
          <p className="text-xs text-muted-foreground">
            {checked ? `${needed} of ${fixes.length} needed · ${chosen.size} chosen` : `${fixes.length} fixes · check the fonts to see which ones they need`}
          </p>
        </div>
        <Button variant="invisible" size="sm" className="px-1.5 text-muted-foreground" aria-label="Close" title="Close the panel" onClick={props.onClose}>
          <XIcon />
        </Button>
      </div>
      <div className="shrink-0 border-b px-4 py-3">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Find a fix" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a fix" />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {groups.map((g) => {
          if (!g.fixes.length) return null
          const inNeed = g.fixes.filter((f) => count(f) > 0).length
          const isOpen = open[g.title] ?? (words.length > 0 || !checked || inNeed > 0)
          const Chevron = isOpen ? ChevronDownIcon : ChevronRightIcon
          return (
            <section key={g.title}>
              <button
                className="sticky top-0 z-10 flex h-8 w-full items-center gap-1.5 border-b bg-muted px-3 text-left text-xs font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                aria-expanded={isOpen}
                onClick={() => setOpen({ ...open, [g.title]: !isOpen })}
              >
                <Chevron className="size-4 shrink-0" />
                <span className="flex-1">{g.title}</span>
                {checked && (inNeed ? <Counter>{inNeed} needed</Counter> : <span className="font-normal">nothing to fix</span>)}
              </button>
              {isOpen &&
                g.fixes.map((fix) => (
                  <FixItem
                    key={fix.id}
                    fix={fix}
                    state={state}
                    count={checked ? count(fix) : null}
                    fontCount={props.fontCount}
                    total={props.total}
                    chosen={chosen.has(fix.id)}
                    open={props.focus?.id === fix.id}
                    running={props.running}
                    onChoose={(on) => toggle(fix.id, on)}
                    onOpen={() => props.onFocus(props.focus?.id === fix.id ? null : fix.id)}
                    onParam={(name, value) => props.onParam(fix.id, name, value)}
                  />
                ))}
            </section>
          )
        })}
        {groups.every((g) => !g.fixes.length) && <p className="px-4 py-3 text-muted-foreground">No fix has these words.</p>}
      </div>
    </aside>
  )
}

/** A fix of the panel: its box, its name, how many fonts need it; opened, its options and what it does. */
function FixItem(props: {
  fix: Fix
  state: FixState
  count: number | null
  fontCount: number
  /** The fonts of the folder: more than fontCount when some are not checked. */
  total: number
  chosen: boolean
  open: boolean
  running: boolean
  onChoose: (on: boolean) => void
  onOpen: () => void
  onParam: (name: string, value: unknown) => void
}) {
  const { fix, state, count } = props
  const params = fix.params.filter((p) => state.params[fix.id]?.[p.name] !== p.default)
  const command = ["ftcli fix", fix.name, ...params.map((p) => (p.type === "bool" ? p.flag : `${p.flag} ${state.params[fix.id]?.[p.name]}`)), "FOLDER"].join(" ")
  const errors = Object.values(state.results ?? {}).filter((r) => r[fix.id]?.status === "error").length
  return (
    <div className={cn("border-b", props.open && "bg-selection")}>
      <div className="flex cursor-default items-start gap-2.5 px-4 py-2 hover:bg-accent" onClick={props.onOpen}>
        <Checkbox
          className="mt-0.5"
          checked={props.chosen}
          disabled={props.running}
          aria-label={`Apply ${fix.title}`}
          onClick={(e) => e.stopPropagation()}
          onCheckedChange={(v) => props.onChoose(v === true)}
        />
        <div className="min-w-0 flex-1">
          <div className={cn("truncate", props.open && "font-semibold")} title={`ftcli fix ${fix.name}`}>
            {fix.title}
          </div>
          {props.open && <div className="text-xs text-muted-foreground">{fix.summary}</div>}
        </div>
        <span className="flex shrink-0 items-center gap-1">
          {errors > 0 && <Badge variant="danger">{plural(errors, "error")}</Badge>}
          {count === null ? null : count > 0 ? (
            <Badge variant="attention">
              {count} of {props.fontCount}{props.fontCount < props.total ? " checked" : ""}
            </Badge>
          ) : (
            errors === 0 && <CheckCircleIcon className="text-success" aria-label="Nothing to fix" />
          )}
        </span>
      </div>
      {props.open && (
        <div className="grid gap-3 px-4 pb-3 pl-10">
          {fix.scope.length > 0 && (
            <div className="flex gap-1">
              {fix.scope.map((s) => (
                <Badge key={s} variant="secondary">
                  {s} only
                </Badge>
              ))}
            </div>
          )}
          {fix.params.map((p) => (
            <ParamInput key={p.name} param={p} value={state.params[fix.id]?.[p.name]} disabled={props.running} onChange={(v) => props.onParam(p.name, v)} />
          ))}
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-default text-foreground hover:underline">What it does</summary>
            <div className="mt-1 grid gap-1 select-text">
              {fix.description.map((d, i) =>
                d.startsWith("• ") ? (
                  <p key={i} className="flex gap-1.5 pl-1">
                    <span>•</span>
                    <span>{d.slice(2)}</span>
                  </p>
                ) : (
                  <p key={i} className={cn(/:$/.test(d) && "mt-1 font-semibold text-foreground")}>
                    {d}
                  </p>
                ),
              )}
              <p className="mt-1 font-semibold text-foreground">Same as</p>
              <code className="font-mono break-words">{command}</code>
            </div>
          </details>
          {count !== null && count > 0 && <p className="text-xs text-muted-foreground">The table shows what it changes in each font.</p>}
        </div>
      )}
    </div>
  )
}


function ReportBar({ report }: { report: FixReport }) {
  const parts = [`${report.saved} saved`, `${report.unchanged} unchanged`, report.failed ? `${report.failed} failed` : "", report.cancelled ? "stopped" : ""].filter(Boolean)
  return (
    <details className={cn("shrink-0 border-b px-4 py-2", report.failed ? "bg-danger-muted" : "bg-muted")}>
      <summary className="cursor-default">
        <span className="font-medium">Fix applied:</span> {parts.join(" · ")}
      </summary>
      <div className="mt-2 max-h-48 overflow-auto">
        {report.fonts.map((f) => (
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
        ))}
      </div>
    </details>
  )
}

const joinPath = (folder: string, name: string) => folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name

/** Where the fixed fonts go: over the originals or as copies in a folder. */
function ApplyDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  folder: Folder
  fixes: Fix[]
  fontCount: number
  onApply: (outputDir: string | null, save: SaveChoices) => void
  onError: (message: string) => void
}) {
  const [copies, setCopies] = useState(false)
  const [outputDir, setOutputDir] = useState("")
  const [save, setSave] = useSaveChoices()
  useEffect(() => {
    if (props.open) setOutputDir((d) => d || joinPath(props.folder.path, "fixed"))
  }, [props.open, props.folder.path])
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Apply {plural(props.fixes.length, "fix", "fixes")} to {plural(props.fontCount, "font")}
          </DialogTitle>
          <DialogDescription>
            {props.fixes.map((f) => f.title).join(", ")}. Each font is fixed in the order of the list and saved once; a font that no fix changes is left
            as it is.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-3">
          <OutputTarget copies={copies} onCopies={setCopies} folder={outputDir} onFolder={setOutputDir} onError={props.onError} copiesNote="the subfolders are kept" />
          <SaveChoicesFields className="border-t pt-3" value={save} onChange={setSave} />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" disabled={copies && !outputDir.trim()} onClick={() => props.onApply(copies ? outputDir.trim() : null, save)}>
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
