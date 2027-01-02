import { Activity, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { FileDirectoryIcon, TriangleDownIcon, XIcon } from "@primer/octicons-react"
import { StemhistIcon } from "@/components/app-icon"
import { BackButton } from "@/components/back-button"
import { HelpMenu } from "@/components/help"
import { LeaveDialog, UNKNOWN, type Leaving, type LeaveWords, type Losing } from "@/components/leave-dialog"
import { JobBar } from "@/components/job-bar"
import { NoFonts } from "@/components/no-fonts"
import { PageTabs } from "@/components/page-tabs"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { ThemeSwitch } from "@/components/theme-switch"
import { useFit } from "@/components/toolbar"
import { UndoRedo } from "@/components/undo-redo"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { api, isBrowserMode, ready, type From } from "@/lib/api"
import { HELP_LINKS, STEMHIST_SHORTCUTS, withoutOpen } from "@/lib/shortcuts"
import { useWindowKeys } from "@/lib/use-window-keys"
import { message, plural } from "@/tools/features/common"
import { stemhist, type Stemhist } from "@/tools/stemhist/api"
import { Compare } from "@/tools/stemhist/Compare"
import { FontsList, TABS, type Tab } from "@/tools/stemhist/FontsList"
import { RecalculateDialog } from "@/tools/stemhist/RecalculateDialog"
import { HintsDialog } from "@/tools/stemhist/hints"
import { StemsEditor } from "@/tools/stemhist/StemsEditor"
import { useEnds } from "@/tools/stemhist/use-ends"
import { WriteStems } from "@/tools/stemhist/WriteStems"
import type { Looked } from "@/tools/stemhist/ZonesView"

const LEAVE: Record<"open" | "quit", LeaveWords> = {
  open: { title: "Open other fonts", doing: "opening other fonts", go: "Open other fonts", drop: "Open others and drop them" },
  quit: { title: "Close OTF hinting", doing: "closing the window", go: "Close", drop: "Close and drop them", quits: true },
}

const TAB = "fontthings.stems.tab"
/** Its pages, in the header as those of the tools of FontThings. */
const PAGES = [
  { id: "font", title: "One font" },
  { id: "compare", title: "Compare" },
]
const LIST_OPEN = "fontthings.stems.list"
/** Under this width, in px, the list starts closed: it would leave little room for the drawings. */
const NARROW = 1000
/** The reasons, each said but not all of them when they are many. */
const some = (reasons: string[], n = 5) => reasons.slice(0, n).join(" ") + (reasons.length > n ? ` And ${reasons.length - n} more.` : "")

/** How a write or a recalculation went. */
function reportOf(r: NonNullable<Stemhist["report"]>): ReportMessage {
  if (r.kind !== "write") {
    if (r.cancelled) return { text: "Stopped: no font changed" }
    const text = r.changed ? `${r.changed} of ${plural(r.total, "font")} changed: ${r.kind === "hints" ? "they wait" : "the new values wait"} for Write` : r.failed.length ? "No font changed" : r.kind === "hints" ? "Nothing to change" : "Nothing to change: the fonts have these values"
    return r.failed.length ? { text: `${text}. ${r.failed.length} failed: ${some(r.failed)}`, error: true, undo: r.changed > 0 } : { text, undo: r.changed > 0 }
  }
  const parts = [`${r.saved} saved`, r.unchanged ? `${r.unchanged} with no overlapping stems, left as ${r.unchanged === 1 ? "it was" : "they were"}` : "", r.failed.length ? `${r.failed.length} failed` : "", r.cancelled ? "stopped" : ""].filter(Boolean).join(" · ")
  // There is no log here: each reason is said.
  return r.failed.length ? { text: `Written, with errors: ${parts}. ${some(r.failed)}`, error: true } : { text: `Done: ${parts}`, undo: r.saved > 0 && r.overwrite }
}

/**
 * OTF hinting: the zones and the stem widths of PostScript fonts, on a screen of its own in
 * FontThings (`from`: its folder, whose fonts it works on, and the way back), or alone with the command `otf-hinting`. Its fonts, its Write and its Undo are its own.
 */
export default function StemhistApp({ from }: { from?: From }) {
  const [state, setState] = useState<Stemhist | null>(null)
  const [fontId, setFontId] = useState<number | null>(null)
  /** Goes up when the fonts are others: written, put back, opened. */
  const [version, setVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [report, setReport] = useState<ReportMessage | null>(null)
  const [writing, setWriting] = useState(false)
  const fail = useCallback((e: unknown) => setReport({ text: message(e), error: true }), [])
  const setError = useCallback((text: string | null) => setReport(text === null ? null : { text, error: true }), [])
  /** The answers in the order they were asked: one that comes late would put back what was there before an Undo. */
  const asked = useRef(0)
  const last = useRef(0)
  const take = useCallback(async (answer: Promise<Stemhist>): Promise<Stemhist | null> => {
    const mine = ++asked.current
    const s = await answer
    if (mine < last.current) return null
    last.current = mine
    setState(s)
    return s
  }, [])
  const refresh = useCallback(() => void take(stemhist.state()).catch(fail), [take, fail])

  // At the start, and each time FontThings shows this screen: it can ask for another font, and have written these.
  useEffect(
    () =>
      void ready()
        .then(stemhist.initial)
        .then((s) => {
          setState(s)
          setVersion((v) => v + 1)
          setNotice(s.notice)
          if (s.show !== null) setFontId(s.show)
        }, fail),
    [fail],
  )

  const inside = !!from
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  useEffect(() => {
    // In FontThings the window asks, for every tool.
    if (inside) return
    const ask = () => {
      stemhist.quitAsked().then(
        (u) => (u.fonts || u.writing ? setLeaving({ ...u, words: LEAVE.quit, go: stemhist.quit }) : void stemhist.quit()),
        () => setLeaving({ ...UNKNOWN, words: LEAVE.quit, go: stemhist.quit }),
      )
    }
    window.addEventListener("fontthings:quit", ask)
    return () => window.removeEventListener("fontthings:quit", ask)
  }, [inside])

  /** Other fonts in the place of these: what waits is asked about first. */
  const open = async (pick: () => Promise<Stemhist | null>) => {
    const go = async () => {
      setBusy(true)
      try {
        const s = await pick()
        if (!s) return
        setState(s)
        setFontId(null)
        setNotice(null)
        setReport(null)
        setVersion((v) => v + 1)
      } catch (e) {
        fail(e)
      } finally {
        setBusy(false)
      }
    }
    const u: Losing = await stemhist.unsaved().catch(() => UNKNOWN)
    if (u.unknown || u.fonts || u.writing) setLeaving({ ...u, words: LEAVE.open, go })
    else await go()
  }
  const openFonts = () => void open(stemhist.pickFonts)
  const openFolder = () => void open(stemhist.pickFolder)
  useWindowKeys(from ? null : openFonts, busy)

  const running = state?.job?.running === true
  useEffect(() => {
    if (!running) return
    // One question at a time.
    let timer = 0
    let live = true
    const ask = async () => {
      try {
        const s = await take(stemhist.state())
        if (!live) return
        if (!s || s.job?.running) return void (timer = window.setTimeout(ask, 250))
        setVersion((v) => v + 1)
        if (s.report) setReport(reportOf(s.report))
      } catch (e) {
        if (!live) return
        fail(e)
        timer = window.setTimeout(ask, 250)
      }
    }
    timer = window.setTimeout(ask, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [running, take, fail])

  const travel = useCallback(
    (back: boolean) => {
      setReport(null)
      take(stemhist.travel(back)).then(() => setVersion((v) => v + 1), fail)
    },
    [take, fail],
  )
  const fonts = useMemo(() => [...(state?.fonts ?? [])].sort((a, b) => a.family.localeCompare(b.family) || a.place[0] - b.place[0] || Number(a.place[1]) - Number(b.place[1]) || a.file.localeCompare(b.file, undefined, { numeric: true })), [state?.fonts])
  const font = fonts.find((f) => f.id === fontId) ?? fonts[0]
  const opened = (state?.folder ?? "") + (state?.fonts ?? []).map((f) => f.file).join("|")
  const [tab, setTab] = useState<Tab>(() => TABS.find((t) => t.value === localStorage.getItem(TAB))?.value ?? "stems")
  const pickTab = (t: Tab) => {
    setTab(t)
    localStorage.setItem(TAB, t)
  }
  const [listChosen, setListChosen] = useState(() => localStorage.getItem(LIST_OPEN))
  // Until it is opened or closed by hand: with one font, or little room, there is no list.
  const listOpen = listChosen ? listChosen === "open" : fonts.length > 1 && window.innerWidth >= NARROW
  const showList = (open: boolean) => {
    const value = open ? "open" : "closed"
    setListChosen(value)
    localStorage.setItem(LIST_OPEN, value)
  }
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [comparing, setComparing] = useState(false)
  const [recalculating, setRecalculating] = useState(false)
  const [hinting, setHinting] = useState(false)
  const [looked, setLooked] = useState<Looked | null>(null)
  // The ids of other fonts opened are the same numbers.
  const was = useRef(opened)
  if (was.current !== opened) {
    was.current = opened
    setSelected(new Set())
    setComparing(false)
  }
  const ends = useEnds(fonts, opened, version, tab === "zones" && (listOpen || comparing))
  const shownId = font?.id ?? null
  const selection = useMemo(() => ({ selected, setSelected, focusId: shownId, setFocusId: setFontId }), [selected, shownId])
  const changed = useMemo(() => new Set(state?.changed), [state?.changed])
  const wrong = useMemo(() => new Map(state?.wrong.map((w) => [w.id, w.text])), [state?.wrong])
  const header = useFit<HTMLElement>()
  /** Enter on a font of Compare: its page, with the keyboard on the tab, as the table goes. */
  const toFont = () => {
    setComparing(false)
    setTimeout(() => header.current?.querySelector<HTMLElement>("[aria-current=page]")?.focus())
  }
  const skipped = state?.skipped ?? []
  /** In FontThings, the others of its folder. */
  const left = from ? from.folder.fonts - fonts.length : skipped.length

  const list = { fonts, selection, tab, ends, changed, wrong, height: tab === "zones" ? (looked?.height ?? null) : null, running, onRecalculate: () => (tab === "hints" ? setHinting(true) : setRecalculating(true)) }
  const newHints = fonts.filter((f) => f.hints === "new").length
  /** The bars at the bottom, with what is being measured. */
  const bars = (measuring: string) => (
    <>
      <ReportBar report={report} onClose={() => setReport(null)} onUndo={state?.undo ? () => travel(true) : undefined} />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span role="status" className="min-w-0 truncate text-muted-foreground" title={left ? `Only static PostScript fonts are for this tool: TrueType ones are in TTF hinting.${skipped.length ? ` Left out: ${skipped.slice(0, 12).join(", ")}${skipped.length > 12 ? "…" : ""}` : ""}` : undefined}>
          {[measuring, changed.size ? `${plural(changed.size, "font")} to change${newHints ? (newHints === changed.size ? ", with new hints" : `, ${newHints} with new hints`) : ""}` : "", left ? `${plural(left, from ? "font" : "file")} left out: not static PostScript fonts` : ""].filter(Boolean).join(" · ")}
        </span>
        <div className="flex-1" />
        <Button variant="primary" disabled={running} onClick={() => setWriting(true)}>
          Write…
        </Button>
      </footer>
    </>
  )

  return (
    <div className="flex h-full flex-col">
      <header ref={header} className="flex h-[52px] shrink-0 items-center gap-3 border-b px-4">
        {from && <BackButton onBack={from.onBack} />}
        <StemhistIcon className="size-7 shrink-0" />
        <h1 className="shrink-0 text-base font-semibold whitespace-nowrap">OTF hinting</h1>
        {font ? <PageTabs label="OTF hinting pages" pages={PAGES} current={comparing ? "compare" : "font"} onPick={(id) => setComparing(id === "compare")} /> : <div className="flex-1" />}
        <ThemeSwitch />
        <HelpMenu shortcuts={from ? withoutOpen(STEMHIST_SHORTCUTS) : STEMHIST_SHORTCUTS} links={HELP_LINKS} onOpenLink={(url) => void api.openLink(url).catch(fail)} />
        {!from && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button disabled={busy || running}>
                <FileDirectoryIcon /> Open <TriangleDownIcon className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={openFonts}>Open fonts…</DropdownMenuItem>
              <DropdownMenuItem onSelect={openFolder}>Open folder…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>
      {notice && (
        <Banner
          flush
          actions={
            <Button variant="invisible" size="sm" className="px-1.5" onClick={() => setNotice(null)} aria-label="Close" title="Close">
              <XIcon />
            </Button>
          }
        >
          {notice}
        </Banner>
      )}
      {state?.job && running && (
        <JobBar
          doing={state.job.kind === "write" ? "Writing" : "Measuring"}
          job={state.job}
          stop={
            state.job.kind !== "write"
              ? { title: "Stop measuring?", kept: "The values of every font stay as they were, also of those measured so far.", current: "", left: "", button: "Stop" }
              : { title: "Stop writing?", kept: "The fonts already saved stay.", current: "The one being written is finished first.", left: "{n} are not written: their changes still wait.", button: "Stop" }
          }
          // What they answer is not taken: the end of the work, with its report, is for the questions above.
          onPause={(paused) => void stemhist.pause(paused).catch(fail)}
          onStop={() => void stemhist.cancel().catch(fail)}
        />
      )}
      <main className="min-h-0 flex-1">
        {state && !font && (from ? <NoFonts icon={<StemhistIcon className="mb-3 size-12" />} folder={from.folder} none="No static PostScript font" needs="OTF hinting works on static fonts with PostScript outlines, as in most OTF files." onBack={from.onBack} /> : <StartScreen busy={busy} error={report?.error ? report.text : null} onFonts={openFonts} onFolder={openFolder} onPath={(path) => void open(() => stemhist.open([path]))} />)}
        {state && font && (
          <>
            {comparing && (
              <div className="flex h-full flex-col">
                <div className="min-h-0 flex-1">
                  <Compare {...list} onTab={pickTab} onFont={toFont} travel={<UndoRedo undo={state.undo} redo={state.redo} disabled={running} onTravel={travel} />} />
                </div>
                {bars("")}
              </div>
            )}
            {/* Hidden while the fonts are compared: what was chosen there stays. */}
            <Activity mode={comparing ? "hidden" : "visible"}>
              <div className="flex h-full">
                {listOpen && <FontsList {...list} onClose={() => showList(false)} />}
                <div className="min-w-0 flex-1">
                  <StemsEditor
                    state={state}
                    fonts={fonts}
                    font={font}
                    onFont={setFontId}
                    tab={tab}
                    onTab={pickTab}
                    onList={listOpen ? null : () => showList(true)}
                    selected={selected.size}
                    onRecalculate={list.onRecalculate}
                    looked={looked}
                    onLooked={setLooked}
                    version={version}
                    running={running}
                    onChanged={refresh}
                    onTravel={travel}
                    setError={setError}
                  >
                    {bars}
                  </StemsEditor>
                </div>
              </div>
            </Activity>
          </>
        )}
      </main>
      {state && font && (
        <WriteStems
          open={writing}
          state={state}
          font={font}
          onClose={() => setWriting(false)}
          onError={setError}
          onWrite={(...args) => {
            setWriting(false)
            setReport(null)
            take(stemhist.write(...args)).catch(fail)
          }}
        />
      )}
      <RecalculateDialog
        open={recalculating}
        count={selected.size || fonts.length}
        selected={selected.size > 0}
        onClose={() => setRecalculating(false)}
        onRecalculate={(options) => {
          setRecalculating(false)
          setReport(null)
          take(stemhist.recalculate(selected.size ? [...selected] : null, options)).catch(fail)
        }}
      />
      <HintsDialog
        open={hinting}
        fonts={selected.size ? fonts.filter((f) => selected.has(f.id)) : fonts}
        selected={selected.size > 0}
        onClose={() => setHinting(false)}
        onChange={(ids, form) => {
          setHinting(false)
          setReport(null)
          take(stemhist.changeHints(ids, form.hints, form.fix_stems, form.tolerance, form.drop)).catch(fail)
        }}
      />
      <LeaveDialog leaving={leaving} unknown="An error keeps OTF hinting from telling if something waits for Write: if it does, it is dropped. To be sure, cancel and click Write: it lists the changes." onClose={() => setLeaving(null)} />
    </div>
  )
}

function StartScreen(props: { busy: boolean; error: string | null; onFonts: () => void; onFolder: () => void; onPath: (path: string) => void }) {
  const [path, setPath] = useState("")
  return (
    <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center px-6 py-10 text-center">
      <StemhistIcon className="mb-3 size-12" />
      <h2 className="text-xl font-semibold">Open PostScript fonts</h2>
      <p className="mt-2 text-muted-foreground">Choose the zones and the stem widths of static OTF fonts with a click on what their glyphs measure, and hint them. Nothing is written until you click Write.</p>
      <div className="mt-5 flex gap-2">
        <Button variant="primary" size="lg" disabled={props.busy} onClick={props.onFonts}>
          Open fonts…
        </Button>
        <Button size="lg" disabled={props.busy} onClick={props.onFolder}>
          Open folder…
        </Button>
      </div>
      {isBrowserMode() && (
        // Browser mode has no file dialog: the path is typed.
        <form
          className="mt-3 flex w-[28rem] gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (path.trim()) props.onPath(path.trim())
          }}
        >
          <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="Font or folder path (browser mode)" />
          <Button type="submit" disabled={props.busy || !path.trim()}>
            Open
          </Button>
        </form>
      )}
      {props.error && (
        <p role="alert" className="mt-3 text-destructive select-text">
          {props.error}
        </p>
      )}
    </div>
  )
}
