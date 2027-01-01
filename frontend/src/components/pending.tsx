import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ArrowRightIcon, ChevronDownIcon, ChevronRightIcon, SquareCircleIcon } from "@primer/octicons-react"
import { useFontView } from "@/components/font-view"
import { ChoiceField } from "@/components/form-field"
import type { ReportMessage } from "@/components/report-bar"
import { SimilarNames } from "@/components/similar-names"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { UndoRedo } from "@/components/undo-redo"
import { WriteDialog } from "@/components/write-dialog"
import { api, type Folder, type Pending, type PendingPart, type PendingReview, type PendingStep } from "@/lib/api"
import { lower, plain, topicLabel } from "@/tools/info/pages"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The parts of a write, in the order of its dialog. */
const PARTS: { id: PendingPart; title: string; help: string; untouched: string; short: string }[] = [
  { id: "edits", title: "Values changed by hand", help: "The edits of Names and style, Metrics and Check.", untouched: "", short: "with edits" },
  { id: "names", title: "New names", help: "The names built with the rules of Names and style.", untouched: "You changed nothing in Build names: these are the names its rules would give.", short: "with new names" },
  { id: "instances", title: "Axes and named instances", help: "The names of the axes and the named instances of the variable fonts, from Variable fonts.", untouched: "", short: "with new named instances" },
  { id: "line", title: "New line height", help: "The line height of the families, from Metrics.", untouched: "You changed nothing in Line height: these are the values its method would give.", short: "with a new line height" },
  { id: "stems", title: "Zones and stems", help: "The zones and the stems chosen in Hinting for the PostScript fonts.", untouched: "", short: "with zones and stems" },
]

/** A change that Undo takes back or Redo makes again, in words. */
function stepText(s: PendingStep | null | undefined): string | null {
  if (!s) return null
  if (s.kind === "write" || s.kind === "names" || s.kind === "line" || s.kind === "instances" || s.kind === "stems") return s.title ?? ""
  const label = topicLabel(s.key ?? "") ?? s.name ?? (s.change === "recalc" ? `Recalculate ${lower(plain(s.title ?? ""))}` : s.title) ?? "Value"
  const n = plural(s.fonts ?? 0, "font")
  if (s.kind === "set") return `${label} of ${n}`
  if (s.kind === "back" || s.kind === "drop") return `${label} taken back in ${n}`
  if (s.kind === "reset") return `Edits taken back in ${n}`
  return `${s.kind === "recalc" ? `Recalculate ${lower(plain(s.title ?? ""))}` : s.title} in ${n}`
}

/** The fonts a page works on: its Write is about them, unless told otherwise in the dialog. */
export type WriteScope = { ids: number[]; label: string }

type Shared = {
  state: Pending | null
  /** Read again what waits: a page calls it after each change of its own. */
  refresh: () => void
  /** Goes up when the fonts or the changes of any page are others (a write, Undo): the pages read theirs again. */
  version: number
  running: boolean
  undo: string | null
  redo: string | null
  travel: (back: boolean) => void
  /** Open the dialog of Write from a page: its part is chosen too. */
  write: (part: PendingPart, onlySelected?: boolean, scope?: WriteScope) => void
  report: ReportMessage | null
  closeReport: () => void
}
const Context = createContext<Shared | null>(null)

/** What waits for Write, whatever page it was made in: one Undo, one Write, one report. */
export function usePending(): Shared {
  const shared = useContext(Context)
  if (!shared) throw new Error("usePending needs a PendingProvider")
  return shared
}

export function PendingProvider(props: { folder: Folder; onChanged: () => void; onShowLog: () => void; children: ReactNode }) {
  const { onChanged, onShowLog, folder } = props
  const [state, setState] = useState<Pending | null>(null)
  const [version, setVersion] = useState(0)
  const [report, setReport] = useState<ReportMessage | null>(null)
  const [asked, setAsked] = useState<{ part: PendingPart; onlySelected: boolean; scope?: WriteScope } | null>(null)
  const measuring = useRef(false)
  const fail = useCallback((e: unknown) => setReport({ text: message(e), error: true }), [])
  const refresh = useCallback(() => {
    api.pending().then((s) => {
      setState(s)
      // The line height was changed and some fonts are others since: measured again, to know what waits.
      if (!s.parts.line.touched || s.measured || measuring.current) return
      measuring.current = true
      const again = async () => {
        let m = await api.metricsMeasure()
        while (m.job?.running) {
          await new Promise((r) => setTimeout(r, 200))
          m = await api.metricsState()
        }
        setState(await api.pending())
      }
      again()
        .catch(() => {})
        .finally(() => (measuring.current = false))
    }, () => {})
  }, [])
  useEffect(() => {
    refresh()
  }, [refresh, folder])
  const running = state?.job?.running === true && state.job.kind === "write"
  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      try {
        const s = await api.pending()
        setState(s)
        if (s.job?.running) return
        onChanged()
        setVersion((v) => v + 1)
        const r = s.report
        if (!r || !("saved" in r)) return
        const parts = [`${r.saved} saved`, r.unchanged ? `${r.unchanged} unchanged` : "", r.failed ? `${r.failed} failed` : "", r.cancelled ? "stopped" : ""].filter(Boolean)
        setReport({ text: `${r.failed ? "Written, with errors" : "Done"}: ${parts.join(" · ")}`, error: r.failed > 0, undo: r.saved > 0 && r.overwrite })
        if (r.failed) onShowLog()
      } catch (e) {
        fail(e)
      }
    }, 250)
    return () => clearInterval(timer)
  }, [running, onChanged, onShowLog, fail])
  const undo = stepText(state?.undo)
  const redo = stepText(state?.redo)
  const travel = useCallback(
    (back: boolean) => {
      const step = back ? state?.undo : state?.redo
      if (!step || running) return
      setReport(null)
      api.pendingTravel(back).then((s) => {
        setState(s)
        setVersion((v) => v + 1)
        if (step.kind === "write") onChanged()
      }, fail)
    },
    [state, running, onChanged, fail],
  )
  const shared = useMemo<Shared>(
    () => ({ state, refresh, version, running, undo, redo, travel, write: (part, onlySelected = false, scope) => setAsked({ part, onlySelected, scope }), report, closeReport: () => setReport(null) }),
    [state, refresh, version, running, undo, redo, travel, report],
  )
  return (
    <Context.Provider value={shared}>
      {props.children}
      <PendingWrite
        part={asked?.part ?? null}
        preselected={asked?.onlySelected ?? false}
        scope={asked?.scope}
        state={state}
        folder={folder}
        onClose={() => setAsked(null)}
        onMeasure={() => {
          setAsked(null)
          // The page reads its fonts again: Line height measures them.
          setVersion((v) => v + 1)
        }}
        onWrite={(...args) => {
          setAsked(null)
          setReport(null)
          api.pendingWrite(...args).then(setState, fail)
        }}
        onError={(text) => setReport({ text, error: true })}
      />
    </Context.Provider>
  )
}

/** Undo and Redo in the toolbar of a page whose changes wait for Write: the same steps in all of them. */
export function PendingUndoRedo(props: { disabled?: boolean; keys?: boolean }) {
  const { undo, redo, running, travel } = usePending()
  return <UndoRedo undo={undo} redo={redo} disabled={props.disabled || running} onTravel={travel} keys={props.keys} />
}

/** The end of the footer of those pages: what waits in all of them (or how far the write is), and Write. */
export function PendingFooter(props: { part: PendingPart; /** Another command of the page, before Write. */ children?: ReactNode; /** The fonts the page works on. */ scope?: WriteScope; disabled?: boolean; /** The page says what waits of its own part itself. */ without?: PendingPart }) {
  const { state, running, write, report } = usePending()
  if (running && state?.job) {
    const { done, total, current } = state.job
    return (
      <>
        <span className="shrink-0">Writing…</span>
        <div className="h-1.5 max-w-80 min-w-20 flex-1 overflow-hidden rounded-full bg-muted" title={current}>
          <div className="h-full bg-primary transition-[width]" style={{ width: `${(100 * done) / Math.max(1, total)}%` }} />
        </div>
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {done} of {plural(total, "font")}
        </span>
        <Button variant="invisible" onClick={() => void api.infoCancel("OS/2").catch(() => {})}>
          <SquareCircleIcon /> Stop
        </Button>
      </>
    )
  }
  // Only what was changed, and what the page is about: names the rules would give are no change made.
  const waits = state ? PARTS.filter((p) => p.id !== props.without && state.parts[p.id].fonts.length && (state.parts[p.id].touched || p.id === props.part)) : []
  const last = state?.last_write
  return (
    <>
      {waits.length > 0 && <span className="min-w-0 truncate text-muted-foreground">{waits.map((p, i) => `${i ? state!.parts[p.id].fonts.length : plural(state!.parts[p.id].fonts.length, "font")} ${p.short}`).join(" · ")}</span>}
      <div className="flex-1" />
      {last && !report && (
        <span className="min-w-0 truncate text-muted-foreground">
          Last write {new Date(last.at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}: {last.saved} saved
        </span>
      )}
      {props.children}
      <Button variant="primary" disabled={props.disabled} onClick={() => write(props.part, false, props.scope)}>
        Write…
      </Button>
    </>
  )
}

const valueText = (v: unknown) => (v === null || v === undefined || v === "" ? "none" : typeof v === "boolean" ? (v ? "On" : "Off") : Array.isArray(v) ? plural(v.length, "value") : String(v))

/** The dialog of Write: which of the changes, in which fonts, what each font gets, and where. */
function PendingWrite(props: {
  part: PendingPart | null
  /** Asked by a command of the selected fonts: only they, at first. */
  preselected: boolean
  scope?: WriteScope
  state: Pending | null
  folder: Folder
  onClose: () => void
  onMeasure: () => void
  onWrite: (parts: PendingPart[], fontIds: number[] | null, outputDir: string | null, reorderTables: boolean, stamp: boolean) => void
  onError: (text: string) => void
}) {
  const { part, state, folder } = props
  const view = useFontView()
  const scope = useMemo(() => (props.scope ? new Set(props.scope.ids) : null), [props.scope])
  // The fonts to write alone: those the page works on, or the selected ones.
  const selected = scope ?? view.selected
  const [chosen, setChosen] = useState<Set<PendingPart>>(new Set())
  const [onlySelected, setOnlySelected] = useState(false)
  const [review, setReview] = useState<PendingReview[] | null>(null)
  const [open, setOpen] = useState<Set<number>>(new Set())
  const [tried, setTried] = useState(false)
  const has = (id: PendingPart) => (state?.parts[id].fonts.length ?? 0) > 0
  const now = useRef(state)
  now.current = state
  useEffect(() => {
    if (!part) return
    const parts = now.current?.parts
    if (parts) setChosen(new Set(PARTS.map((p) => p.id).filter((id) => parts[id].fonts.length > 0 && (parts[id].touched || id === part))))
    setOnlySelected(props.preselected || Boolean(props.scope))
    setTried(false)
    setReview(null)
    let live = true
    api.pendingReview().then((r) => {
      if (!live) return
      setReview(r)
      setOpen(new Set(r.length <= 2 ? r.map((f) => f.id) : []))
    }, () => {})
    return () => {
      live = false
    }
  }, [part]) // eslint-disable-line react-hooks/exhaustive-deps
  const fonts = (review ?? [])
    .filter((f) => !onlySelected || selected.has(f.id))
    .map((f) => ({ ...f, lines: f.lines.filter((l) => chosen.has(l.part)) }))
    .filter((f) => f.lines.length)
    .sort((a, b) => a.file.localeCompare(b.file))
  const collide = chosen.has("names") && state ? state.collisions : []
  /** Zones and stems that a font can't have. */
  const wrong = chosen.has("stems") && state ? state.stems_wrong.filter((w) => !onlySelected || selected.has(w.id)) : []
  /** Names that Word on Windows shows alike: only a warning, and not over the one of the collisions. */
  const similar = chosen.has("names") && state && !collide.length ? state.similar : []
  const problem = !chosen.size ? "Choose what to write." : review && !fonts.length ? props.scope ? `Nothing changes in ${props.scope.label}: the changes that wait are of other fonts.` : "None of the selected fonts changes." : null
  return (
    <WriteDialog
      open={part !== null}
      onOpenChange={(o) => !o && props.onClose()}
      missing={
        !state || PARTS.some((p) => has(p.id) && (p.id === part || state.parts[p.id].touched))
          ? null
          : part === "line" && !state.measured && folder.fonts.length
            ? {
                title: "The fonts are not measured yet",
                text: "The vertical metrics are worked out from the glyphs of every font of a family. Measure the fonts first.",
                action: { label: "Measure the fonts", run: props.onMeasure },
              }
            : PARTS.some((p) => has(p.id))
              ? null
              : {
                  title: "Nothing to write",
                  text: folder.fonts.length ? "No font has changes waiting. What you change in Names and style, Variable fonts, Metrics, Hinting and Check waits here until Write." : "The folder has no fonts.",
                }
      }
      title={review && fonts.length ? `Write ${plural(fonts.length, "font")}` : "Write"}
      description="The changes of all the pages, in one go: each font is saved once, and Undo takes the whole write back."
      folder={folder.path}
      copiesName="edited"
      action="Write"
      onWrite={(outputDir, save) => {
        setTried(true)
        if (problem || collide.length || wrong.length) return
        props.onWrite([...chosen], onlySelected ? [...selected] : null, outputDir, save.reorderTables, save.stamp)
      }}
      onError={props.onError}
    >
      <div className="grid gap-3 border-b pb-4">
        {PARTS.filter((p) => has(p.id)).map((p) => (
          <ChoiceField
            key={p.id}
            control={
              <Checkbox
                className="mt-0.5"
                checked={chosen.has(p.id)}
                onCheckedChange={(v) =>
                  setChosen((c) => {
                    const n = new Set(c)
                    if (v === true) n.add(p.id)
                    else n.delete(p.id)
                    return n
                  })
                }
              />
            }
            label={`${p.title} (${plural(state!.parts[p.id].fonts.length, "font")})`}
            help={state!.parts[p.id].touched ? p.help : p.untouched}
          />
        ))}
        {selected.size > 0 && (!scope || review?.some((f) => !scope.has(f.id))) && (
          <ChoiceField
            className="border-t pt-3"
            control={<Checkbox className="mt-0.5" checked={onlySelected} onCheckedChange={(v) => setOnlySelected(v === true)} />}
            label={props.scope ? `Only ${props.scope.label}` : selected.size === 1 ? "Only the selected font" : `Only the ${selected.size} selected fonts`}
            help="The changes of the others keep waiting."
          />
        )}
        {tried && problem && <Banner variant="critical">{problem}</Banner>}
        {collide.length > 0 && (
          <Banner variant={tried ? "critical" : "warning"}>
            Some fonts would get the same names: change one of them in Build names, or leave the new names out.
            <ul className="mt-1.5 max-h-24 list-disc overflow-auto pl-4 text-xs">
              {collide.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </Banner>
        )}
        {wrong.length > 0 && (
          <Banner variant={tried ? "critical" : "warning"}>
            Some zones and stems can't be written yet: put them right in Hinting, or leave them out.
            <ul className="mt-1.5 max-h-24 list-disc overflow-auto pl-4 text-xs">
              {wrong.map((w) => (
                <li key={w.id}>{w.text}</li>
              ))}
            </ul>
          </Banner>
        )}
        {similar.length > 0 && (
          <Banner variant="warning">
            <SimilarNames names={similar} />
          </Banner>
        )}
      </div>
      <div className="grid gap-2 border-b pb-4">
        <h3 className="text-xs font-semibold">What changes</h3>
        <div className="max-h-56 overflow-y-auto rounded-md border">
          {!review && <p className="px-3 py-2 text-muted-foreground">Reading the changes…</p>}
          {review && !fonts.length && <p className="px-3 py-2 text-muted-foreground">Nothing chosen.</p>}
          {fonts.map((f) => {
            const isOpen = open.has(f.id)
            return (
              <div key={f.id} className="border-b last:border-b-0">
                <button
                  className="flex min-h-10 w-full items-center gap-1.5 px-2 py-1 text-left outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setOpen((s) => {
                      const n = new Set(s)
                      if (!n.delete(f.id)) n.add(f.id)
                      return n
                    })
                  }
                >
                  {isOpen ? <ChevronDownIcon className="shrink-0 text-muted-foreground" /> : <ChevronRightIcon className="shrink-0 text-muted-foreground" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{f.file}</span>
                    {!isOpen && <span className="block truncate text-xs text-muted-foreground">{f.lines.map((l) => l.label).join(", ")}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{plural(f.lines.length, "change")}</span>
                </button>
                {isOpen && (
                  <div className="pb-2">
                    {f.lines.map((l, i) => (
                      <div key={i} className="flex min-h-7 items-center gap-3 pr-3 pl-8">
                        <span className="w-[36%] shrink-0 truncate text-muted-foreground" title={l.label}>
                          {l.label}
                        </span>
                        {(l.old !== null || l.new !== null) && (
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-muted-foreground">{valueText(l.old)}</span>
                            <ArrowRightIcon className="shrink-0 text-muted-foreground" />
                            <span className="truncate font-semibold text-primary" title={valueText(l.new)}>
                              {valueText(l.new)}
                            </span>
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </WriteDialog>
  )
}
