import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AlertIcon, ArrowRightIcon, FileMovedIcon, RedoIcon, SearchIcon, SidebarCollapseIcon, UndoIcon, XIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { HeaderCell, gridColumns, headerRowClass, useColumnWidths } from "@/components/ui/data-table"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { FormatMenu, isVariable, kindOf } from "@/components/format-menu"
import { api, type FilesOptions, type FilesReport, type FilesState, type FontFile, type Folder } from "@/lib/api"
import { cn } from "@/lib/utils"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

type Mode = "names" | "dates"
const MODES: { id: Mode; title: string }[] = [
  { id: "names", title: "Names and folders" },
  { id: "dates", title: "Dates" },
]
type Column = { id: string; title: string; width: number; tip?: string }
const COLUMNS: Record<Mode, Column[]> = {
  names: [
    { id: "file", title: "File", width: 240 },
    { id: "becomes", title: "Becomes", width: 300 },
    { id: "format", title: "Format", width: 76 },
    { id: "family", title: "Family", width: 130 },
    { id: "style", title: "Style", width: 100 },
    { id: "version", title: "Revision", width: 80, tip: "head.fontRevision" },
  ],
  dates: [
    { id: "file", title: "File", width: 240 },
    { id: "now", title: "File modified", width: 170 },
    { id: "becomes", title: "Becomes", width: 170, tip: "head.modified" },
    { id: "created", title: "Created (head)", width: 170, tip: "head.created: the creation date of the file on Windows" },
    { id: "format", title: "Format", width: 76 },
  ],
}

const FOLDER_OPTIONS: { key: "manufacturer" | "revision" | "extension"; label: string; help: string; flag: string }[] = [
  { key: "manufacturer", label: "Manufacturer", help: "A folder for each manufacturer (name ID 8) above the families", flag: "-m" },
  { key: "revision", label: "Revision", help: "The folder of the family carries the revision: “Family v1.000”", flag: "-rev" },
  { key: "extension", label: "Extension", help: "A folder for each kind of file in the family: otf, ttf, woff2", flag: "-e" },
]

/** `ftcli utils font-renamer`, `font-organizer` and `sync-timestamps` on the fonts of the open folder. */
export function FilesTool(props: { folder: Folder; onChanged: () => void; onShowLog: () => void }) {
  const { folder, onChanged, onShowLog } = props
  const [state, setState] = useState<FilesState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem("fontthings.files.mode") === "dates" ? "dates" : "names"))
  const [filter, setFilter] = useState("")
  const [kinds, setKinds] = useState<Set<string>>(new Set())
  const [axes, setAxes] = useState<"variable" | "static" | null>(null)
  const [onlyChanged, setOnlyChanged] = useState(() => localStorage.getItem("fontthings.files.only") === "1")
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.files.panel-open") !== "0")
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [focusId, setFocusId] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<number[] | null>(null)
  const [toast, setToast] = useState<{ text: string; error: boolean; undo: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [sortBy, setSortBy] = useState<{ id: string; desc: boolean }>({ id: "file", desc: false })
  const setMode = (m: Mode) => {
    setModeState(m)
    localStorage.setItem("fontthings.files.mode", m)
    setSelected(new Set())
    setSortBy({ id: "file", desc: false })
  }
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.files.panel-open", open ? "1" : "0")
  }

  const call = useCallback(async (fn: () => Promise<FilesState>) => {
    try {
      setState(await fn())
      setError(null)
      return true
    } catch (e) {
      setError(message(e))
      return false
    }
  }, [])

  // Again when the fonts of the folder change: another tool wrote them, or they were moved.
  const fontsKey = folder.fonts.map((f) => f.file).join("\n")
  useEffect(() => {
    api.filesState().then(setState).catch((e) => setError(message(e)))
  }, [folder.path, fontsKey])

  useEffect(() => {
    if (!toast || toast.error) return
    const timer = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(timer)
  }, [toast])

  const options = state?.options
  const nothingOn = mode === "names" && Boolean(options) && !options?.rename && !options?.folders
  const changes = useCallback(
    (id: number) => (mode === "names" ? !nothingOn && state?.plan[String(id)]?.status === "move" : state?.dates[String(id)]?.status === "move"),
    [mode, state, nothingOn],
  )
  // A new plan (other options, other fonts): the fonts that no longer change drop out of the selection.
  useEffect(() => {
    setSelected((sel) => {
      const kept = [...sel].filter(changes)
      return kept.length === sel.size ? sel : new Set(kept)
    })
  }, [changes])

  const columns = COLUMNS[mode]
  const widths = useColumnWidths(`fontthings.files.columns.${mode}`, Object.fromEntries(columns.map((c) => [c.id, c.width])))
  const template = { gridTemplateColumns: gridColumns([40, ...columns.map((c) => (c.id === "becomes" ? { width: widths.width(c.id), fill: true as const } : widths.width(c.id)))]) }

  const fonts = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
    const text = (f: FontFile, key: string) => {
      const p = state?.plan[String(f.id)]
      const d = state?.dates[String(f.id)]
      if (key === "becomes") return mode === "names" ? (p?.to ?? "") : (d?.modified ?? "")
      if (key === "now") return d?.modified_now ?? ""
      if (key === "created") return d?.created ?? ""
      return String(f[key as keyof FontFile] ?? "")
    }
    return folder.fonts
      .filter((f) => !onlyChanged || changes(f.id))
      .filter((f) => (!kinds.size || kinds.has(kindOf(f))) && (!axes || isVariable(f) === (axes === "variable")))
      .filter((f) => words.every((w) => `${f.file} ${f.format} ${f.family} ${f.style}`.toLowerCase().includes(w)))
      .sort((a, b) => (sortBy.desc ? -1 : 1) * text(a, sortBy.id).localeCompare(text(b, sortBy.id), undefined, { numeric: true }) || a.file.localeCompare(b.file))
  }, [folder.fonts, filter, onlyChanged, kinds, axes, changes, sortBy, state, mode])

  const focused = fonts.find((f) => f.id === focusId) ?? fonts[0] ?? null
  const selectedIds = [...selected].filter((id) => changes(id) && folder.fonts.some((f) => f.id === id))
  const chosen = (selectedIds.length ? selectedIds : fonts.map((f) => f.id)).filter(changes)
  const taken = mode === "names" && !nothingOn ? fonts.filter((f) => state?.plan[String(f.id)]?.status === "exists").length : 0
  const verb = !options || mode === "dates" ? "" : options.rename && options.folders ? "Rename and move" : options.rename ? "Rename" : "Move"
  const action = mode === "names" ? `${verb || "Move"} ${plural(chosen.length, "font")}` : `Set the dates of ${plural(chosen.length, "font")}`
  const blocked = state?.blocked ?? null

  const select = (ids: number[], on: boolean) => {
    const next = new Set(selectedIds)
    for (const id of ids.filter(changes)) {
      if (on) next.add(id)
      else next.delete(id)
    }
    setSelected(next)
  }

  // The table and its keys, as in Fonts.
  const list = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)
  const ranged = useRef(false)
  const between = (a: number, b: number) => {
    const [from, to] = [fonts.findIndex((f) => f.id === a), fonts.findIndex((f) => f.id === b)]
    return from < 0 || to < 0 ? [b] : fonts.slice(Math.min(from, to), Math.max(from, to) + 1).map((f) => f.id)
  }
  const move = (step: number, extend = false) => {
    if (!fonts.length) return
    const at = focused ? fonts.findIndex((f) => f.id === focused.id) : -1
    const next = fonts[Math.min(fonts.length - 1, Math.max(0, at + step))]
    if (extend) {
      anchor.current ??= focused?.id ?? next.id
      setSelected(new Set(between(anchor.current, next.id).filter(changes)))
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
      move(e.key === "Home" ? -fonts.length : fonts.length, e.shiftKey)
    } else if (e.key.toLowerCase() === "a" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      done()
      setSelected(new Set(fonts.map((f) => f.id).filter(changes)))
    } else if (e.key === "Escape" && selected.size) {
      done()
      anchor.current = null
      setSelected(new Set())
    } else if (inList && focused && e.key === "Enter") {
      done()
      showPanel(true)
    } else if (inList && focused && e.key === " ") {
      done()
      anchor.current = focused.id
      select([focused.id], !selectedIds.includes(focused.id))
    }
  }

  const apply = async (ids: number[]) => {
    setConfirm(null)
    setBusy(true)
    try {
      const s = await api.filesApply(mode, ids)
      setState(s)
      setError(null)
      setSelected(new Set())
      onChanged()
      if (s.report) setToast(outcome(s.report))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  /** Undo and Redo; the keys do the same (Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z). */
  const travel = async (back: boolean) => {
    if (busy || blocked || !(back ? state?.undo : state?.redo)) return
    setBusy(true)
    setToast(null)
    if (await call(back ? api.filesUndo : api.filesRedo)) onChanged()
    setBusy(false)
  }
  const travelNow = useRef(travel)
  travelNow.current = travel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const key = e.key.toLowerCase()
      const back = key === "z" && !e.shiftKey
      if (!back && !(key === "y" || (key === "z" && e.shiftKey))) return
      // In a text field the keys take back what was typed; under a dialog they do nothing.
      const at = e.target as HTMLElement | null
      if (at && (at.tagName === "INPUT" || at.tagName === "TEXTAREA" || at.isContentEditable)) return
      if (document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      void travelNow.current(back)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  if (!state || !options) return <div className="grid h-full place-items-center text-muted-foreground">{error ?? "Reading the fonts…"}</div>
  const selectable = fonts.filter((f) => changes(f.id))
  const allShown = selectable.length > 0 && selectable.every((f) => selectedIds.includes(f.id))
  const someShown = selectable.some((f) => selectedIds.includes(f.id))
  const canApply = !busy && !blocked && chosen.length > 0
  const whyNot = blocked ?? (nothingOn ? "Turn on Rename the files or Put them in folders" : null)
  const unchangedText = (id: number) => {
    if (mode === "dates") return "The file has the dates of the font already"
    if (nothingOn) return "Turn on Rename the files or Put them in folders"
    const p = state.plan[String(id)]
    return p?.status === "exists" ? `${p.reason}: it is not moved` : "Already named and placed this way"
  }
  const changeText = options.rename && options.folders ? "name or folder" : options.rename ? "name" : "folder"

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <div className="segmented" role="radiogroup" aria-label="What changes">
          {MODES.map((m) => (
            <button key={m.id} role="radio" aria-checked={mode === m.id} data-on={mode === m.id} onClick={() => setMode(m.id)}>
              <span>
                <span data-text={m.title}>{m.title}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="mx-2 h-5 w-px shrink-0 bg-border" />
        <div className="relative w-72 min-w-28 shrink">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Filter by file, family, style or format" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter fonts" />
        </div>
        <FormatMenu fonts={folder.fonts} kinds={kinds} onKinds={setKinds} axes={axes} onAxes={setAxes} />
        <ToggleSwitch
          className="ml-2"
          checked={onlyChanged}
          onCheckedChange={(v) => {
            setOnlyChanged(v)
            localStorage.setItem("fontthings.files.only", v ? "1" : "0")
          }}
        >
          Only changed
        </ToggleSwitch>
        <div className="flex-1" />
        {/* In a narrow window the buttons keep only their icon, so that the row fits. */}
        <Button aria-label="Undo" disabled={busy || Boolean(blocked) || !state.undo} onClick={() => travel(true)} title={state.undo ? `Undo: ${state.undo} (Ctrl+Z)` : "Nothing to undo"}>
          <UndoIcon /> <span className="max-[1199px]:hidden">Undo</span>
        </Button>
        <Button aria-label="Redo" disabled={busy || Boolean(blocked) || !state.redo} onClick={() => travel(false)} title={state.redo ? `Redo: ${state.redo} (Ctrl+Y)` : "Nothing to redo"}>
          <RedoIcon /> <span className="max-[1199px]:hidden">Redo</span>
        </Button>
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Options" title="The options and the font shown (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="max-[1199px]:hidden">Options</span>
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
      {blocked && (
        <div className="flex items-center gap-2 border-b border-attention-border bg-attention-muted px-4 py-2">
          <AlertIcon className="shrink-0 text-attention" />
          <span className="flex-1">{blocked}.</span>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <div ref={list} tabIndex={0} onKeyDown={onListKey} className="group/list min-w-0 flex-1 overflow-auto outline-none" role="grid" aria-label="Fonts">
          <div className="sticky top-0 z-10 grid" style={template}>
            <div className={cn(headerRowClass, "col-span-full grid")} style={template}>
              <div className="grid place-items-center">
                <Checkbox checked={allShown ? true : someShown ? "indeterminate" : false} disabled={!selectable.length} onCheckedChange={() => select(selectable.map((f) => f.id), !allShown)} aria-label="Select all fonts shown" />
              </div>
              {selectedIds.length ? (
                // The commands of the selection take the place of the column titles.
                <div className="col-span-full col-start-2 flex min-w-0 items-center gap-1 px-3 text-foreground">
                  <span className="font-semibold whitespace-nowrap">{selectedIds.length} selected</span>
                  <Button variant="invisible" size="sm" className="mr-1 shrink-0 px-1.5 text-muted-foreground" title="Clear selection" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
                    <XIcon />
                  </Button>
                  <Button variant="invisible" className="shrink-0" disabled={!canApply} title={whyNot ?? undefined} onClick={() => setConfirm(chosen)}>
                    <FileMovedIcon /> {action}
                  </Button>
                </div>
              ) : (
                columns.map((c, i) => (
                  <HeaderCell
                    key={c.id}
                    title={c.tip}
                    line={i === columns.length - 1 ? "none" : "right"}
                    sorted={sortBy.id === c.id && (sortBy.desc ? "desc" : "asc")}
                    onSort={() => setSortBy((s) => ({ id: c.id, desc: s.id === c.id ? !s.desc : false }))}
                    resize={i === columns.length - 1 ? undefined : widths.resize(c.id)}
                  >
                    {c.title}
                  </HeaderCell>
                ))
              )}
            </div>
          </div>
          {fonts.length === 0 && (
            <div className="px-4 py-6 text-muted-foreground">
              {folder.fonts.length ? "No font shown." : "The folder has no fonts."}{" "}
              {folder.fonts.length > 0 && (
                <button
                  className="text-primary hover:underline"
                  onClick={() => {
                    setFilter("")
                    setKinds(new Set())
                    setAxes(null)
                    setOnlyChanged(false)
                    localStorage.setItem("fontthings.files.only", "0")
                  }}
                >
                  Show every font
                </button>
              )}
            </div>
          )}
          {fonts.map((f) => {
            const p = state.plan[String(f.id)]
            const d = state.dates[String(f.id)]
            const on = changes(f.id)
            const isSel = selectedIds.includes(f.id)
            const grey = !on && "text-muted-foreground"
            return (
              <div
                key={f.id}
                data-font={f.id}
                onMouseDown={(e) => e.shiftKey && e.preventDefault()}
                onClick={(e) => {
                  setFocusId(f.id)
                  if ((e.target as HTMLElement).closest("button,input,[role=checkbox]")) return
                  if (e.shiftKey && anchor.current !== null) select(between(anchor.current, f.id), true)
                  else if (e.ctrlKey || e.metaKey || e.shiftKey) {
                    select([f.id], !isSel)
                    anchor.current = f.id
                  }
                }}
                className={cn(
                  "group relative grid h-9 items-center border-b hover:bg-accent",
                  isSel && "bg-selection hover:bg-selection",
                  focused?.id === f.id && "before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary",
                  focused?.id === f.id &&
                    "after:pointer-events-none after:absolute after:inset-0 group-focus-visible/list:after:outline-2 group-focus-visible/list:after:-outline-offset-2 group-focus-visible/list:after:outline-ring group-focus-visible/list:after:outline-solid",
                )}
                style={template}
              >
                <div
                  className="grid h-full place-items-center"
                  onClickCapture={(e) => {
                    ranged.current = e.shiftKey
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Checkbox
                    checked={isSel}
                    disabled={!on}
                    title={on ? undefined : unchangedText(f.id)}
                    onCheckedChange={(v) => {
                      select(ranged.current && anchor.current !== null ? between(anchor.current, f.id) : [f.id], v === true)
                      if (!ranged.current || anchor.current === null) anchor.current = f.id
                      ranged.current = false
                    }}
                    aria-label="Select this font"
                  />
                </div>
                <span className={cn("truncate px-3", grey)} title={f.file}>
                  {f.file}
                </span>
                {mode === "names" ? (
                  <>
                    <span className="flex min-w-0 items-center gap-1.5 px-3">
                      {!p || p.status === "same" || nothingOn ? (
                        <span className="truncate text-muted-foreground">No change</span>
                      ) : (
                        <>
                          <span className={cn("truncate", p.status === "exists" && "text-muted-foreground line-through")} title={p.to}>
                            {p.to}
                          </span>
                          {p.status === "exists" && (
                            <span className="grid shrink-0 place-items-center text-attention" role="img" aria-label="Not moved" title={`${p.reason}: this font is not moved`}>
                              <AlertIcon />
                            </span>
                          )}
                        </>
                      )}
                    </span>
                    <span className={cn("truncate px-3", grey)}>{f.format}</span>
                    <span className={cn("truncate px-3", grey)}>{f.family}</span>
                    <span className={cn("truncate px-3", grey)}>{f.style}</span>
                    <span className={cn("truncate px-3 tabular-nums", grey)}>{f.version}</span>
                  </>
                ) : (
                  <>
                    <span className={cn("truncate px-3 tabular-nums", grey)}>{d?.modified_now}</span>
                    <span className={cn("truncate px-3 tabular-nums", grey)}>{on ? d?.modified : "No change"}</span>
                    <span className="truncate px-3 text-muted-foreground tabular-nums">{d?.created}</span>
                    <span className="truncate px-3 text-muted-foreground">{f.format}</span>
                  </>
                )}
              </div>
            )
          })}
        </div>
        {panelOpen && (
          <FilesPanel
            state={state}
            mode={mode}
            font={focused}
            busy={busy}
            onOption={(name, value) => call(() => api.filesSetOption(name, value))}
            onReset={() => call(api.filesReset)}
          />
        )}
      </div>

      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground">
          {nothingOn
            ? whyNot
            : `${plural(chosen.length, "font")} ${selectedIds.length ? "selected" : "shown"} ${mode === "names" ? `change ${changeText}` : "get the dates of the font"}`}
          {taken > 0 && ` · ${plural(taken, "font")} not moved: the name is taken`}
        </span>
        <div className="flex-1" />
        <Button variant="primary" disabled={!canApply} title={whyNot ?? undefined} onClick={() => setConfirm(chosen)}>
          <FileMovedIcon /> {action}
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
            <button
              className="shrink-0 rounded-sm font-semibold underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-white"
              onClick={() => {
                setToast(null)
                void travel(true)
              }}
            >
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

      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{action}?</DialogTitle>
            <DialogDescription>In {folder.name}. Undo puts them back.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <div className="max-h-72 overflow-auto rounded-md border text-xs">
              {(confirm ?? []).map((id) => {
                const f = folder.fonts.find((x) => x.id === id)
                if (!f) return null
                const to = mode === "names" ? state.plan[String(id)]?.to : state.dates[String(id)]?.modified
                return (
                  <div key={id} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-b px-3 py-1.5 last:border-b-0">
                    <span className="truncate text-muted-foreground" title={f.file}>
                      {f.file}
                    </span>
                    <ArrowRightIcon className="size-3 text-muted-foreground" />
                    <span className="truncate" title={to}>
                      {to}
                    </span>
                  </div>
                )
              })}
            </div>
            {mode === "names" && taken > 0 && (
              <p className="mt-3 flex gap-1.5 text-xs text-attention">
                <AlertIcon className="mt-px size-3 shrink-0" /> {taken === 1 ? "A font whose name is taken stays where it is." : `${taken} fonts whose name is taken stay where they are.`}
              </p>
            )}
            {mode === "names" && options.delete_empty && <p className="mt-3 text-xs text-muted-foreground">The folders left empty are deleted.</p>}
            {mode === "dates" && <p className="mt-3 text-xs text-muted-foreground">Their folders get the oldest and the newest dates of their fonts. The fonts are not changed.</p>}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button variant="primary" onClick={() => confirm && apply(confirm)}>
              {action}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** How a step went, for the message of 5 s (an error stays until closed). */
function outcome(report: FilesReport): { text: string; error: boolean; undo: boolean } {
  if (!report.changed && !report.failed) return { text: "Nothing to change", error: false, undo: false }
  const parts = [`${report.changed} of ${plural(report.total, "font")} ${report.what}`]
  if (report.failed) parts.push(`${report.failed} failed`)
  return { text: parts.join(" · "), error: report.failed > 0, undo: report.changed > 0 }
}

/** The font clicked and the options. */
function FilesPanel(props: { state: FilesState; mode: Mode; font: FontFile | null; busy: boolean; onOption: (name: keyof FilesOptions, value: unknown) => void; onReset: () => void }) {
  const { state, mode, font } = props
  const [width, setWidth] = usePanelWidth("fontthings.files.panel")
  const o = state.options
  const p = font ? state.plan[String(font.id)] : undefined
  const d = font ? state.dates[String(font.id)] : undefined
  const source = state.sources.find((s) => s.id === o.source)
  return (
    <aside className="relative max-w-[50%] shrink-0 border-l" style={{ width }} aria-label="Options">
      <PanelResizer width={width} onResize={setWidth} />
      <div className="h-full overflow-y-auto px-5 py-4">
        {font && (
          <section className="mb-4 border-b pb-4">
            <h2 className="truncate text-base font-semibold select-text" title={font.file}>
              {font.file.split("/").pop()}
            </h2>
            <p className="mt-1 text-muted-foreground">
              {font.format} · {font.family} {font.style}
            </p>
            {mode === "names" ? (
              !p || p.status === "same" || (!o.rename && !o.folders) ? (
                <p className="mt-2 text-muted-foreground">Already named and placed this way.</p>
              ) : (
                <>
                  <p className="mt-2 flex items-start gap-1.5 select-text">
                    <ArrowRightIcon className="mt-0.5 shrink-0 text-muted-foreground" />
                    <span className={cn("min-w-0 break-all", p.status === "exists" && "text-muted-foreground line-through")}>{p.to}</span>
                  </p>
                  {p.status === "exists" && (
                    <p className="mt-2 flex gap-1.5 text-xs text-attention">
                      <AlertIcon className="mt-px size-3 shrink-0" /> {p.reason}: this font is not moved. Another source of the name, or a folder by revision or extension, can tell them apart.
                    </p>
                  )}
                  {p.note && <p className="mt-2 text-xs text-muted-foreground">{p.note}.</p>}
                </>
              )
            ) : (
              d && (
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs select-text">
                  <dt className="text-muted-foreground">File modified</dt>
                  <dd className="tabular-nums">{d.status === "move" && d.modified_now !== d.modified ? `${d.modified_now} → ${d.modified}` : d.modified_now}</dd>
                  {d.created_now !== null && (
                    <>
                      <dt className="text-muted-foreground">File created</dt>
                      <dd className="tabular-nums">{d.created_now !== d.created ? `${d.created_now} → ${d.created}` : d.created_now}</dd>
                    </>
                  )}
                  <dt className="text-muted-foreground" title="head.modified">
                    Modified (head)
                  </dt>
                  <dd className="tabular-nums">{d.modified}</dd>
                  <dt className="text-muted-foreground" title="head.created">
                    Created (head)
                  </dt>
                  <dd className="tabular-nums">{d.created}</dd>
                </dl>
              )
            )}
          </section>
        )}

        {mode === "names" ? (
          <>
            <section>
              <ToggleSwitch className="w-full justify-between" checked={o.rename} disabled={props.busy} onCheckedChange={(v) => props.onOption("rename", v)}>
                <span className="font-semibold">Rename the files</span>
              </ToggleSwitch>
              <label className="mt-3 grid gap-1" title="font-renamer -s">
                <span className={cn("font-semibold", !o.rename && "text-muted-foreground")}>Name from</span>
                <Select value={String(o.source)} disabled={!o.rename || props.busy} onChange={(e) => props.onOption("source", Number(e.target.value))}>
                  {state.sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </Select>
                <span className="text-xs text-muted-foreground">{source?.help}. A variable font is always named Family[axes].</span>
              </label>
            </section>
            <section className="mt-5 border-t pt-4">
              <ToggleSwitch className="w-full justify-between" checked={o.folders} disabled={props.busy} onCheckedChange={(v) => props.onOption("folders", v)}>
                <span className="font-semibold">Put them in folders</span>
              </ToggleSwitch>
              <p className="mt-1 text-xs text-muted-foreground">A folder for each family, in the open folder. Also by:</p>
              <div className="mt-3 grid gap-2.5">
                {FOLDER_OPTIONS.map((f) => (
                  <label key={f.key} className="flex items-start gap-2.5" title={f.flag}>
                    <Checkbox className="mt-0.5" checked={o[f.key]} disabled={!o.folders || props.busy} onCheckedChange={(v) => props.onOption(f.key, v === true)} />
                    <span>
                      <span className={cn(!o.folders && "text-muted-foreground")}>{f.label}</span>
                      <span className="block text-xs text-muted-foreground">{f.help}</span>
                    </span>
                  </label>
                ))}
                <label className="mt-1 flex items-start gap-2.5 border-t pt-3" title="-d">
                  <Checkbox className="mt-0.5" checked={o.delete_empty} disabled={props.busy} onCheckedChange={(v) => props.onOption("delete_empty", v === true)} />
                  <span>
                    Delete the folders left empty
                    <span className="block text-xs text-muted-foreground">Only inside the open folder</span>
                  </span>
                </label>
              </div>
            </section>
            <div className="mt-4 flex justify-end">
              <Button variant="invisible" size="sm" disabled={props.busy} onClick={props.onReset} title="The options of ftcli">
                Reset
              </Button>
            </div>
          </>
        ) : (
          <section>
            <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Dates</h3>
            <p className="text-xs text-muted-foreground">
              Each file gets the modified date written in its head table{state.windows ? ", and its creation date" : ""}. Each folder gets the oldest and the newest dates of its fonts. The fonts are not changed.
              {!state.windows && " The creation date of a file can be set on Windows only."}
            </p>
          </section>
        )}
        <section className="mt-5 border-t pt-4">
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Same as</h3>
          <code className="block font-mono text-xs break-words whitespace-pre-wrap select-text">{mode === "dates" ? "ftcli utils sync-timestamps -r FOLDER" : state.command || "Nothing: turn on one of the two"}</code>
        </section>
      </div>
    </aside>
  )
}
