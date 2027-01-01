import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { FileDirectoryIcon, TriangleDownIcon, XIcon } from "@primer/octicons-react"
import { StemhistIcon } from "@/components/app-icon"
import { BackButton } from "@/components/back-button"
import { HelpMenu } from "@/components/help"
import { LeaveDialog, UNKNOWN, type Leaving, type LeaveWords, type Losing } from "@/components/leave-dialog"
import { NoFonts } from "@/components/no-fonts"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { ThemeSwitch } from "@/components/theme-switch"
import { useFit } from "@/components/toolbar"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { WritingProgress } from "@/components/writing-progress"
import { api, isBrowserMode, ready, type From } from "@/lib/api"
import { HELP_LINKS, STEMHIST_SHORTCUTS, withoutOpen } from "@/lib/shortcuts"
import { useWindowKeys } from "@/lib/use-window-keys"
import { message, plural } from "@/tools/features/common"
import { stemhist, type Stemhist } from "@/tools/stemhist/api"
import { StemsEditor } from "@/tools/stemhist/StemsEditor"
import { WriteStems } from "@/tools/stemhist/WriteStems"

const LEAVE: Record<"open" | "quit", LeaveWords> = {
  open: { title: "Open other fonts", doing: "opening other fonts", go: "Open other fonts", drop: "Open others and drop them" },
  quit: { title: "Close OTF Stemhist", doing: "closing the window", go: "Close", drop: "Close and drop them", quits: true },
}

/**
 * OTF Stemhist: the zones and the stem widths of PostScript fonts, on a screen of its own in
 * FontThings (`from`: its folder, whose fonts it works on, and the way back), or alone with the command `otf-stemhist`. Its fonts, its Write and its Undo are its own.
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
        const r = s.report
        if (!r) return
        const parts = [`${r.saved} saved`, r.failed.length ? `${r.failed.length} failed` : "", r.cancelled ? "stopped" : ""].filter(Boolean).join(" · ")
        // There is no log here: each reason is said.
        setReport(r.failed.length ? { text: `Written, with errors: ${parts}. ${r.failed.join(" ")}`, error: true } : { text: `Done: ${parts}`, undo: r.saved > 0 && r.overwrite })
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
  const fonts = useMemo(() => [...(state?.fonts ?? [])].sort((a, b) => a.family.localeCompare(b.family) || a.file.localeCompare(b.file, undefined, { numeric: true })), [state?.fonts])
  const font = fonts.find((f) => f.id === fontId) ?? fonts[0]
  const header = useFit<HTMLElement>()
  const skipped = state?.skipped ?? []
  /** In FontThings, the others of its folder. */
  const left = from ? from.folder.fonts - fonts.length : skipped.length

  return (
    <div className="flex h-full flex-col">
      <header ref={header} className="flex h-[52px] shrink-0 items-center gap-3 border-b px-4">
        {from && <BackButton onBack={from.onBack} />}
        <StemhistIcon className="size-7 shrink-0" />
        <h1 className="shrink-0 text-base font-semibold whitespace-nowrap">OTF Stemhist</h1>
        <div className="flex-1" />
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
      <main className="min-h-0 flex-1">
        {state && !font && (from ? <NoFonts icon={<StemhistIcon className="mb-3 size-12" />} folder={from.folder} none="No static PostScript font" needs="OTF Stemhist works on static fonts with PostScript outlines, as in most OTF files." onBack={from.onBack} /> : <StartScreen busy={busy} error={report?.error ? report.text : null} onFonts={openFonts} onFolder={openFolder} onPath={(path) => void open(() => stemhist.open([path]))} />)}
        {state && font && (
          <StemsEditor state={state} fonts={fonts} font={font} onFont={setFontId} version={version} running={running} onChanged={refresh} onTravel={travel} setError={setError}>
            {(measuring) => (
              <>
                <ReportBar report={report} onClose={() => setReport(null)} onUndo={state.undo ? () => travel(true) : undefined} />
                <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
                  {running && state.job ? (
                    <WritingProgress {...state.job} onStop={() => void stemhist.cancel().catch(fail)} />
                  ) : (
                    <>
                      <span role="status" className="min-w-0 truncate text-muted-foreground" title={left ? `Only static PostScript fonts have zones and stems.${skipped.length ? ` Left out: ${skipped.slice(0, 12).join(", ")}${skipped.length > 12 ? "…" : ""}` : ""}` : undefined}>
                        {[measuring, state.changed.length ? `${plural(state.changed.length, "font")} to change` : "", left ? `${plural(left, from ? "font" : "file")} left out: not static PostScript fonts` : ""].filter(Boolean).join(" · ")}
                      </span>
                      <div className="flex-1" />
                      <Button variant="primary" onClick={() => setWriting(true)}>
                        Write…
                      </Button>
                    </>
                  )}
                </footer>
              </>
            )}
          </StemsEditor>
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
      <LeaveDialog leaving={leaving} unknown="An error keeps OTF Stemhist from telling if something waits for Write: if it does, it is dropped. To be sure, cancel and click Write: it lists the changes." onClose={() => setLeaving(null)} />
    </div>
  )
}

function StartScreen(props: { busy: boolean; error: string | null; onFonts: () => void; onFolder: () => void; onPath: (path: string) => void }) {
  const [path, setPath] = useState("")
  return (
    <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center px-6 py-10 text-center">
      <StemhistIcon className="mb-3 size-12" />
      <h2 className="text-xl font-semibold">Open PostScript fonts</h2>
      <p className="mt-2 text-muted-foreground">Choose the zones and the stem widths of static OTF fonts with a click on what their glyphs measure. Nothing is written until you click Write.</p>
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
