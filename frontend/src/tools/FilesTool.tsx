import { useCallback, useEffect, useMemo, useState } from "react"
import { AlertIcon, ArrowRightIcon, FileMovedIcon, SidebarCollapseIcon, XIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ChoiceField, FormField } from "@/components/form-field"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FontCell, FontTable, nextSort, useFontTable } from "@/components/font-table"
import { UndoRedo } from "@/components/undo-redo"
import { Select } from "@/components/ui/select"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { FontFilters, useFontGroups, useFontView } from "@/components/font-view"
import { MissingDialog, noFontShown, type Missing } from "@/components/write-dialog"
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
  const view = useFontView()
  const [onlyChanged, setOnlyChanged] = useState(() => localStorage.getItem("fontthings.files.only") === "1")
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.files.panel-open") !== "0")
  const [confirm, setConfirm] = useState<number[] | null>(null)
  const [why, setWhy] = useState<Missing | null>(null)
  const [toast, setToast] = useState<{ text: string; error: boolean; undo: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [sortBy, setSortBy] = useState<{ id: string; desc: boolean }>({ id: "file", desc: false })
  const setMode = (m: Mode) => {
    setModeState(m)
    localStorage.setItem("fontthings.files.mode", m)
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
  const columns = COLUMNS[mode]
  const fonts = useMemo(() => {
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
      .filter(view.matches)
      .sort((a, b) => (sortBy.desc ? -1 : 1) * text(a, sortBy.id).localeCompare(text(b, sortBy.id), undefined, { numeric: true }) || a.file.localeCompare(b.file))
  }, [folder.fonts, view.matches, onlyChanged, changes, sortBy, state, mode])

  const { groups, rows: ordered, fileOf } = useFontGroups(fonts)
  // The selection is the one of the other tools: here only the fonts that change count.
  const table = useFontTable({ all: folder.fonts, rows: ordered, selectable: changes })
  const { focused, selectedIds } = table
  const chosen = (selectedIds.length ? selectedIds : fonts.map((f) => f.id)).filter(changes)
  const taken = mode === "names" && !nothingOn ? fonts.filter((f) => state?.plan[String(f.id)]?.status === "exists").length : 0
  const verb = !options || mode === "dates" ? "" : options.rename && options.folders ? "Rename and move" : options.rename ? "Rename" : "Move"
  // Never "Rename 0 fonts".
  const count = chosen.length ? plural(chosen.length, "font") : "the fonts"
  const action = mode === "names" ? `${verb || "Move"} ${count}` : `Set the dates of ${count}`
  const blocked = state?.blocked ?? null

  const apply = async (ids: number[]) => {
    setConfirm(null)
    setBusy(true)
    try {
      const s = await api.filesApply(mode, ids)
      setState(s)
      setError(null)
      view.setSelected(new Set())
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

  if (!state || !options) return <div className="grid h-full place-items-center text-muted-foreground">{error ?? "Reading the fonts…"}</div>

  const whyNot = blocked ?? (nothingOn ? "Turn on Rename the files or Put them in folders" : null)
  const scope = `${plural(selectedIds.length || fonts.length, "font")} ${selectedIds.length ? "selected" : "shown"}`
  /** Every font of the folder again: no filter, and not only the ones that change. */
  const showAll = () => {
    view.clearFilters()
    setOnlyChanged(false)
    localStorage.setItem("fontthings.files.only", "0")
  }
  /** Why nothing can be applied: said by a dialog when the button is clicked. */
  const missing = ((): Missing | null => {
    if (!folder.fonts.length) return { title: "No fonts", text: "The folder has no fonts." }
    if (blocked) return { variant: "warning", title: mode === "names" ? "The files can't move now" : "The dates can't change now", text: `${blocked}.` }
    if (nothingOn)
      return { title: "Nothing to do", text: "Turn on Rename the files or Put them in folders, in the options.", action: panelOpen ? undefined : { label: "Show the options", run: () => showPanel(true) } }
    if (!selectedIds.length && !fonts.length) return noFontShown(showAll)
    if (!chosen.length)
      return mode === "names"
        ? {
            title: "Nothing to rename or move",
            text: `None of the ${scope} changes its name or its folder.${taken ? ` ${taken === 1 ? "The name of 1 font is" : `The names of ${taken} fonts are`} taken: the Becomes column says by what.` : ""}`,
          }
        : { title: "Nothing to change", text: `The files of the ${scope} have the dates of the fonts already.` }
    return null
  })()
  const start = () => (missing ? setWhy(missing) : setConfirm(chosen))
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
        <FontFilters fonts={folder.fonts} group />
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
        <UndoRedo undo={state.undo} redo={state.redo} disabled={busy || Boolean(blocked)} onTravel={(back) => void travel(back)} narrow="max-[1439px]:hidden" />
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
        <FontTable
          table={table}
          columns={columns.map((c, i) => ({ ...c, fill: c.id === "becomes", end: i === columns.length - 1 }))}
          widthsKey={`fontthings.files.columns.${mode}`}
          sort={sortBy}
          onSort={(id) => setSortBy((s) => nextSort(s, id))}
          commands={
            <Button variant="invisible" className="shrink-0" disabled={busy} onClick={start}>
              <FileMovedIcon /> {action}
            </Button>
          }
          whyOthers={(n) => `${plural(n, "selected font")} ${n === 1 ? "doesn't" : "don't"} change`}
          whyNot={(f) => unchangedText(f.id)}
          groups={groups?.map((g) => ({ ...g, note: plural(g.fonts.length, "font") }))}
          onOpen={() => showPanel(true)}
          empty={
            <>
              {folder.fonts.length ? "No font shown." : "The folder has no fonts."}{" "}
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
          cells={(f) => {
            const p = state.plan[String(f.id)]
            const d = state.dates[String(f.id)]
            const on = changes(f.id)
            const grey = !on && "text-muted-foreground"
            return (
              <>
                <FontCell header className={cn("truncate px-3", grey)} title={f.file}>
                  {fileOf(f)}
                </FontCell>
                {mode === "names" ? (
                  <>
                    <FontCell className="flex min-w-0 items-center gap-1.5 px-3">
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
                    </FontCell>
                    <FontCell className={cn("truncate px-3", grey)}>{f.format}</FontCell>
                    <FontCell className={cn("truncate px-3", grey)}>{f.family}</FontCell>
                    <FontCell className={cn("truncate px-3", grey)}>{f.style}</FontCell>
                    <FontCell className={cn("truncate px-3 tabular-nums", grey)}>{f.version}</FontCell>
                  </>
                ) : (
                  <>
                    <FontCell className={cn("truncate px-3 tabular-nums", grey)}>{d?.modified_now}</FontCell>
                    <FontCell className={cn("truncate px-3 tabular-nums", grey)}>{on ? d?.modified : "No change"}</FontCell>
                    <FontCell className="truncate px-3 text-muted-foreground tabular-nums">{d?.created}</FontCell>
                    <FontCell className="truncate px-3 text-muted-foreground">{f.format}</FontCell>
                  </>
                )}
              </>
            )
          }}
        />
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
        <Button variant="primary" disabled={busy} onClick={start}>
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

      <MissingDialog missing={why} onClose={() => setWhy(null)} />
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
              <FormField className="mt-3" label="Name from" disabled={!o.rename} title="font-renamer -s" help={`${source?.help}. A variable font is always named Family[axes].`}>
                <Select value={String(o.source)} disabled={!o.rename || props.busy} onChange={(e) => props.onOption("source", Number(e.target.value))}>
                  {state.sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </Select>
              </FormField>
            </section>
            <section className="mt-5 border-t pt-4">
              <ToggleSwitch className="w-full justify-between" checked={o.folders} disabled={props.busy} onCheckedChange={(v) => props.onOption("folders", v)}>
                <span className="font-semibold">Put them in folders</span>
              </ToggleSwitch>
              <p className="mt-1 text-xs text-muted-foreground">A folder for each family, in the open folder. Also by:</p>
              <div className="mt-3 grid gap-2.5">
                {FOLDER_OPTIONS.map((f) => (
                  <ChoiceField
                    key={f.key}
                    control={<Checkbox className="mt-0.5" checked={o[f.key]} disabled={!o.folders || props.busy} onCheckedChange={(v) => props.onOption(f.key, v === true)} />}
                    label={f.label}
                    help={f.help}
                    disabled={!o.folders}
                    title={f.flag}
                  />
                ))}
                <ChoiceField
                  className="mt-1 border-t pt-3"
                  control={<Checkbox className="mt-0.5" checked={o.delete_empty} disabled={props.busy} onCheckedChange={(v) => props.onOption("delete_empty", v === true)} />}
                  label="Delete the folders left empty"
                  help="Only inside the open folder"
                  title="-d"
                />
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
