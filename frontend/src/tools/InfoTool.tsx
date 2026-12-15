import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { ChevronDown, RefreshCw, Search, Square, TriangleAlert, Undo2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { api, isBrowserMode, type Folder, type InfoColumn, type InfoRow, type InfoState, type InfoValue } from "@/lib/api"
import { cn } from "@/lib/utils"

const stored = (key: string) => localStorage.getItem(`fontthings.info.${key}`)
const store = (key: string, value: string) => localStorage.setItem(`fontthings.info.${key}`, value)
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const joinPath = (folder: string, name: string) => folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The width of a column: by the kind of its values, wide enough for its title. */
const MIN_WIDTH: Record<InfoColumn["kind"], number> = { flag: 72, int: 96, text: 112, choice: 220 }
const width = (c: InfoColumn) => `${Math.max(numeric(c) ? 80 : MIN_WIDTH[c.kind], Math.ceil(c.label.length * 7.6) + 28)}px`
/** Numbers are right-aligned: the integers, and the menus of numbers (the OS/2 version). */
const numeric = (c: InfoColumn) => c.kind === "int" || (c.kind === "choice" && c.choices.every(([, label]) => /^\d+$/.test(label)))

/**
 * Font info: the values of the font tables, one row per font. An edit waits until Write; the
 * table shows each value now and after writing, computed on a copy of the font.
 */
export function InfoTool(props: {
  folder: Folder
  /** Where the tabs of the tables go: the header of the window. */
  nav: HTMLElement | null
  /** Fonts were written: the folder and the log changed. */
  onChanged: () => void
  onShowLog: () => void
}) {
  const { folder, onChanged, onShowLog } = props
  const [tab, setTab] = useState(() => stored("tab") ?? "OS/2")
  useEffect(() => {
    store("tab", tab)
  }, [tab])
  const [state, setState] = useState<InfoState | null>(null)
  const [filter, setFilter] = useState("")
  const [grouped, setGrouped] = useState(() => stored("grouped") !== "0")
  useEffect(() => {
    store("grouped", grouped ? "1" : "0")
  }, [grouped])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const anchor = useRef<number | null>(null)
  const [editing, setEditing] = useState<{ id: number; key: string } | null>(null)
  const [writeOpen, setWriteOpen] = useState(false)
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null)
  useEffect(() => {
    if (!toast || toast.error) return
    const t = setTimeout(() => setToast(null), 2500)
    return () => clearTimeout(t)
  }, [toast])

  const call = useCallback(async (action: () => Promise<InfoState>) => {
    try {
      setState(await action())
    } catch (e) {
      setToast({ text: message(e), error: true })
    }
  }, [])

  // The values of the tab, read again when the fonts of the folder change.
  useEffect(() => {
    call(() => api.infoState(tab))
  }, [call, tab, folder.path, folder.fonts])
  useEffect(() => {
    setSelected(new Set())
  }, [folder.path])

  // While a recalculation or a write runs, ask how far it is; when a write ends, say how it went.
  const running = Boolean(state?.job?.running)
  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      try {
        const s = await api.infoState(tab)
        setState(s)
        if (s.job?.running) return
        onChanged()
        if (s.job?.kind === "write" && s.report) {
          const r = s.report
          const parts = [`${r.saved} saved`, `${r.unchanged} unchanged`, r.failed ? `${r.failed} failed` : "", r.cancelled ? "stopped" : ""].filter(Boolean)
          setToast({ text: `${r.failed ? "Written, with errors" : "Done"}: ${parts.join(" · ")}${r.failed ? " · see the log" : ""}`, error: r.failed > 0 })
          if (r.failed) onShowLog()
        }
      } catch (e) {
        setToast({ text: message(e), error: true })
      }
    }, 250)
    return () => clearInterval(timer)
  }, [running, tab, onChanged, onShowLog])

  const columns = useMemo(() => state?.columns ?? [], [state])
  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const all = (state?.rows ?? []).filter((r) => !q || r.file.toLowerCase().includes(q) || r.family.toLowerCase().includes(q))
    return grouped ? [...all].sort((a, b) => a.family.localeCompare(b.family) || a.file.localeCompare(b.file)) : all
  }, [state, filter, grouped])

  const nav =
    props.nav &&
    state &&
    createPortal(
      <nav className="ml-3 flex shrink-0 gap-5 self-stretch whitespace-nowrap" aria-label="Font info tables">
        {state.tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setEditing(null)
              setTab(t.id)
            }}
            className={cn(
              "-mb-px flex items-center border-b-2 pb-0.5 outline-none hover:text-foreground focus-visible:text-foreground",
              tab === t.id ? "border-tab font-medium text-foreground" : "border-transparent text-muted-foreground",
            )}
          >
            {t.id}
          </button>
        ))}
      </nav>,
      props.nav,
    )

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">Reading the fonts…</div>

  const current = state.tabs.find((t) => t.id === tab)
  if (!current?.built)
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        {nav}
        <div>
          <h1 className="text-lg font-semibold">{tab}</h1>
          <p className="mt-2">This table is not built yet: it comes in one of the next versions.</p>
          {current?.command && (
            <p className="mt-3 text-xs text-muted-foreground">
              Same as <code className="rounded-sm border bg-muted px-1.5 py-0.5 font-mono">{current.command}</code>
            </p>
          )}
        </div>
      </div>
    )

  // An edit goes to the selected fonts when the font is one of them, else to the font alone.
  const targets = (id: number) => (selected.has(id) ? [...selected] : [id])
  const edit = (row: InfoRow, column: InfoColumn, value: InfoValue) => {
    setEditing(null)
    call(() => api.infoEdit(tab, targets(row.id), column.key, value))
  }
  const ids = [...selected]
  const changedCells = state.rows.reduce((n, r) => n + (r.after ? columns.filter((c) => r.after![c.key] !== r.values[c.key]).length : 0), 0)
  const changedFonts = state.rows.filter((r) => r.after && columns.some((c) => r.after![c.key] !== r.values[c.key])).length

  const toggle = (id: number, shift: boolean) => {
    const next = new Set(selected)
    if (shift && anchor.current !== null) {
      const a = rows.findIndex((r) => r.id === anchor.current)
      const b = rows.findIndex((r) => r.id === id)
      const on = !selected.has(id)
      for (const r of rows.slice(Math.min(a, b), Math.max(a, b) + 1)) {
        if (on) next.add(r.id)
        else next.delete(r.id)
      }
    } else if (next.has(id)) next.delete(id)
    else next.add(id)
    anchor.current = id
    setSelected(next)
  }
  const setMany = (list: number[], on: boolean) => {
    const next = new Set(selected)
    for (const id of list) {
      if (on) next.add(id)
      else next.delete(id)
    }
    setSelected(next)
  }
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id))

  const template = `minmax(280px,1fr) ${columns.map(width).join(" ")}`
  const cellClass = (c: InfoColumn) => cn("flex h-full min-w-0 items-center px-3", c.kind === "flag" ? "justify-center" : numeric(c) ? "justify-end" : "justify-start")

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {nav}
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <div className="relative w-72">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by file or family" className="h-8 pl-8" />
        </div>
        <Button variant={grouped ? "selected" : "outline"} size="sm" aria-pressed={grouped} onClick={() => setGrouped(!grouped)}>
          Group by family
        </Button>
        <div className="flex-1" />
        {state.recalcs.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" disabled={running}>
                <RefreshCw /> Recalculate <ChevronDown className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                {ids.length ? `For the ${plural(ids.length, "selected font")}` : "For all the fonts"}
              </DropdownMenuLabel>
              {state.recalcs.map((r) => (
                <DropdownMenuItem key={r.id} onSelect={() => call(() => api.infoRecalc(tab, ids, r.id))}>
                  {r.title}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={running || !state.edited}
          onClick={() => call(() => api.infoReset(tab, ids.length ? ids : null))}
          title={ids.length ? "Drop the edits of the selected fonts" : "Drop all the edits"}
        >
          <Undo2 /> Reset edits
        </Button>
      </div>
      {state.job?.running && (
        <div className="flex h-9 shrink-0 items-center gap-3 border-b px-4">
          <span className="shrink-0">{state.job.kind === "write" ? "Writing" : "Recalculating"}…</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-[width]" style={{ width: `${(100 * state.job.done) / Math.max(1, state.job.total)}%` }} />
          </div>
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {state.job.done} of {plural(state.job.total, "font")}
          </span>
          <Button variant="ghost" size="sm" onClick={() => call(() => api.infoCancel(tab))}>
            <Square /> Stop
          </Button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        <div className="sticky top-0 z-20 grid h-9 min-w-fit border-b bg-background font-medium text-muted-foreground" style={{ gridTemplateColumns: template }}>
          <div className="sticky left-0 z-10 flex items-center gap-3 bg-background px-3">
            <Checkbox checked={allOn} onCheckedChange={(v) => setMany(rows.map((r) => r.id), v === true)} aria-label="Select all" />
            File
          </div>
          {columns.map((c) => (
            <div key={c.key} className={cellClass(c)} title={c.help || (c.recalc ? "Recalculated only: use Recalculate" : undefined)}>
              <span className="truncate">{c.label}</span>
            </div>
          ))}
        </div>
        {rows.length === 0 && <div className="px-4 py-6 text-muted-foreground">{state.rows.length ? "No font matches the filter." : "No fonts in this folder."}</div>}
        {rows.map((r, i) => {
          const family = grouped && (i === 0 || rows[i - 1].family !== r.family)
          const familyIds = family ? rows.filter((g) => g.family === r.family).map((g) => g.id) : []
          const on = selected.has(r.id)
          return (
            <Fragment key={r.id}>
              {family && (
                // As wide as the rows, with the name always in view when the table scrolls sideways.
                <div className="grid h-9 min-w-fit border-b bg-muted" style={{ gridTemplateColumns: template }}>
                  <div className="sticky left-0 z-10 flex items-center gap-3 bg-muted px-3 whitespace-nowrap">
                    <Checkbox checked={familyIds.every((id) => selected.has(id))} onCheckedChange={(v) => setMany(familyIds, v === true)} aria-label={`Select ${r.family}`} />
                    <span className="font-semibold">{r.family || "No family name"}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{plural(familyIds.length, "font")}</span>
                  </div>
                </div>
              )}
              <div data-file={r.file} className={cn("group grid h-9 min-w-fit border-b", on ? "bg-selection" : "bg-background hover:bg-accent")} style={{ gridTemplateColumns: template }}>
                <div className={cn("sticky left-0 z-10 flex min-w-0 items-center gap-3 px-3", on ? "bg-selection" : "bg-background group-hover:bg-accent")}>
                  <Checkbox
                    checked={on}
                    onClick={(e) => {
                      e.preventDefault()
                      toggle(r.id, e.shiftKey)
                    }}
                    aria-label={`Select ${r.file}`}
                  />
                  <span className="truncate" title={r.file}>
                    {r.file}
                  </span>
                  {(r.error || r.messages.length > 0) && (
                    <span title={[r.error, ...r.messages].filter(Boolean).join("\n")} className={r.error ? "text-destructive" : "text-[#9a6700] dark:text-[#d29922]"}>
                      <TriangleAlert className="size-4" />
                    </span>
                  )}
                </div>
                {columns.map((c) => (
                  <Cell
                    key={c.key}
                    column={c}
                    row={r}
                    className={cellClass(c)}
                    disabled={running}
                    editing={editing?.id === r.id && editing.key === c.key}
                    onStartEdit={() => setEditing({ id: r.id, key: c.key })}
                    onCancel={() => setEditing(null)}
                    onSet={(v) => edit(r, c, v)}
                  />
                ))}
              </div>
            </Fragment>
          )
        })}
      </div>

      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="text-muted-foreground">Click a value to edit it; with fonts selected, the edit goes to all of them</span>
        {ids.length > 0 && (
          <span className="flex items-center gap-1 text-muted-foreground">
            {plural(ids.length, "font")} selected
            <button className="rounded-sm p-0.5 hover:bg-accent" onClick={() => setSelected(new Set())} aria-label="Clear the selection" title="Clear the selection">
              <X className="size-3.5" />
            </button>
          </span>
        )}
        <span className="text-muted-foreground">
          {changedCells ? `${plural(changedCells, "value")} changed in ${plural(changedFonts, "font")}` : "No changes"}
        </span>
        <div className="flex-1" />
        <Button disabled={running || !state.edited} onClick={() => setWriteOpen(true)}>
          Write {plural(state.edited, "changed font")}…
        </Button>
      </footer>

      <WriteDialog
        open={writeOpen}
        onOpenChange={setWriteOpen}
        folder={folder}
        count={state.edited}
        onWrite={(outputDir) => {
          setWriteOpen(false)
          call(() => api.infoWrite(tab, outputDir))
        }}
        onError={(m) => setToast({ text: m, error: true })}
      />

      {toast && (
        <div
          role="status"
          className={cn(
            "absolute bottom-16 left-1/2 z-50 flex max-w-xl -translate-x-1/2 items-center gap-3 rounded-md px-4 py-2 shadow-lg",
            toast.error ? "bg-destructive text-white" : "bg-foreground text-background",
          )}
        >
          <span className="select-text">{toast.text}</span>
          {toast.error && (
            <button onClick={() => setToast(null)} aria-label="Close">
              <X className="size-4" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** A value as the table shows it. */
function show(column: InfoColumn, value: InfoValue, changed = false): string {
  if (value === null || value === undefined) return "—"
  if (column.kind === "flag") return value ? "✓" : changed ? "–" : ""
  if (column.kind === "choice") return column.choices.find(([v]) => v === value)?.[1] ?? String(value)
  return String(value)
}

/** A value of a font: now, or now → after when an edit changes it; click to edit it. */
function Cell(props: {
  column: InfoColumn
  row: InfoRow
  className: string
  disabled: boolean
  editing: boolean
  onStartEdit: () => void
  onCancel: () => void
  onSet: (value: InfoValue) => void
}) {
  const { column, row } = props
  const now = row.values[column.key] ?? null
  const after = row.after ? (row.after[column.key] ?? null) : now
  const changed = row.after !== null && after !== now
  const mono = column.kind === "int" || column.kind === "text" || numeric(column)
  const content = changed ? (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className={cn("truncate text-muted-foreground", mono && "font-mono text-xs")}>{show(column, now, true)}</span>
      <span className="text-muted-foreground">→</span>
      <span className="size-1.5 shrink-0 rounded-full bg-primary" />
      <span className={cn("truncate font-semibold", mono && "font-mono text-xs")}>{show(column, after, true)}</span>
    </span>
  ) : (
    <span className={cn("truncate", mono && "font-mono text-xs", now === null && "text-muted-foreground")}>{show(column, now)}</span>
  )
  const editable = column.editable && now !== null && !props.disabled
  const title = !column.editable ? "Recalculated only: use Recalculate" : column.set_only && after ? "Set Italic or Bold to clear it" : undefined

  if (!editable)
    return (
      <div data-key={column.key} className={cn(props.className, "cursor-default")} title={title}>
        {content}
      </div>
    )

  if (column.kind === "flag")
    return (
      <button
        data-key={column.key}
        className={cn(props.className, "outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring")}
        title={title ?? (after ? "Click to clear" : "Click to set")}
        onClick={() => {
          if (column.set_only && after) return
          props.onSet(!after)
        }}
      >
        {content}
      </button>
    )

  if (column.kind === "choice")
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button data-key={column.key} className={cn(props.className, "outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring")}>
            {content}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {column.choices.map(([value, label]) => (
            <DropdownMenuItem
              key={value}
              // The OS/2 version only goes up.
              disabled={column.key === "os2.version" && typeof now === "number" && value < now}
              onSelect={() => props.onSet(value)}
            >
              <span className={cn(value === after && "font-semibold")}>{label}</span>
              {value === now && <span className="ml-auto text-xs text-muted-foreground">now</span>}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )

  if (props.editing) return <EditBox column={column} value={after} className={props.className} onCancel={props.onCancel} onSet={props.onSet} />
  return (
    <button data-key={column.key} className={cn(props.className, "outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring")} title={column.help} onClick={props.onStartEdit}>
      {content}
    </button>
  )
}

/** A number or a text typed in the cell: Enter sets it, Escape leaves it. */
function EditBox(props: { column: InfoColumn; value: InfoValue; className: string; onCancel: () => void; onSet: (value: InfoValue) => void }) {
  const [text, setText] = useState(String(props.value ?? ""))
  const done = useRef(false)
  const commit = () => {
    if (done.current) return
    done.current = true
    const t = text.trim()
    if (t === String(props.value ?? "")) return props.onCancel()
    if (props.column.kind === "int") {
      const n = Number(t)
      if (!t || !Number.isInteger(n)) return props.onCancel()
      return props.onSet(n)
    }
    props.onSet(t)
  }
  return (
    <div data-key={props.column.key} className={cn(props.className, "px-1")}>
      <input
        autoFocus
        className="h-7 w-full rounded-sm border border-ring bg-background px-2 text-right font-mono text-xs outline-none"
        value={text}
        inputMode={props.column.kind === "int" ? "numeric" : undefined}
        maxLength={props.column.kind === "text" ? 4 : undefined}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit()
          if (e.key === "Escape") {
            done.current = true
            props.onCancel()
          }
        }}
      />
    </div>
  )
}

/** Where the edited fonts go: over the fonts, or copies in a folder. */
function WriteDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  folder: Folder
  count: number
  onWrite: (outputDir: string | null) => void
  onError: (message: string) => void
}) {
  const [copies, setCopies] = useState(false)
  const [outputDir, setOutputDir] = useState("")
  useEffect(() => {
    if (props.open) setOutputDir((d) => d || joinPath(props.folder.path, "edited"))
  }, [props.open, props.folder.path])
  const browse = async () => {
    try {
      const picked = await api.pickOutputFolder()
      if (picked) setOutputDir(picked)
    } catch (e) {
      props.onError(message(e))
    }
  }
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Write {plural(props.count, "changed font")}</DialogTitle>
          <DialogDescription>
            The edits are written with the operations of ftcli, in the same order for every font, and each font is saved once. The dialog closes at once:
            the progress is shown on the page, and the report in the log.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <label className="flex items-center gap-2.5">
            <input type="radio" name="target" className="size-4 accent-primary" checked={!copies} onChange={() => setCopies(false)} />
            Overwrite the fonts
          </label>
          <label className="flex items-center gap-2.5">
            <input type="radio" name="target" className="size-4 accent-primary" checked={copies} onChange={() => setCopies(true)} />
            Save copies in a folder (the subfolders are kept)
          </label>
          <div className={cn("ml-6.5 flex gap-2", !copies && "opacity-50")}>
            <Input className="h-8 font-mono text-xs" value={outputDir} disabled={!copies} onChange={(e) => setOutputDir(e.target.value)} />
            {!isBrowserMode() && (
              <Button variant="outline" size="sm" disabled={!copies} onClick={browse}>
                Browse…
              </Button>
            )}
          </div>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button disabled={copies && !outputDir.trim()} onClick={() => props.onWrite(copies ? outputDir.trim() : null)}>
            Write
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
