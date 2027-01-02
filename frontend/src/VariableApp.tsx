import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { FileDirectoryIcon, SidebarExpandIcon, TriangleDownIcon, XIcon } from "@primer/octicons-react"
import { VariableIcon } from "@/components/app-icon"
import { BackButton } from "@/components/back-button"
import { HelpMenu } from "@/components/help"
import { JobBar } from "@/components/job-bar"
import { LeaveDialog, UNKNOWN, type Leaving, type LeaveWords, type Losing } from "@/components/leave-dialog"
import { NoFonts } from "@/components/no-fonts"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { ThemeSwitch } from "@/components/theme-switch"
import { useFit } from "@/components/toolbar"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { api, isBrowserMode, ready, type From } from "@/lib/api"
import { HELP_LINKS, VARIABLE_SHORTCUTS, withoutOpen } from "@/lib/shortcuts"
import { useWindowKeys } from "@/lib/use-window-keys"
import { message, plural } from "@/tools/features/common"
import { variable, type Font, type Groups, type Job, type Kept, type KeptFamily, type Opened } from "@/tools/variable/api"
import type { Run } from "@/tools/variable/export-parts"
import { families, joinable, keptKey, pathOf, type Family } from "@/tools/variable/family"
import { FontsList, TogetherMenu } from "@/tools/variable/FontsList"
import { Workspace } from "@/tools/variable/Workspace"

const LIST_OPEN = "fontthings.variable.list-open"
/** Narrower than this the list starts closed. */
const NARROW = 1000

const LEAVE: Record<"open" | "quit", LeaveWords> = {
  open: { title: "Open other fonts", doing: "opening other fonts", go: "Open other fonts", drop: "Open others and drop them" },
  quit: { title: "Close Variable fonts", doing: "closing the window", go: "Close", drop: "Close and drop them", quits: true },
}
const NONE: Groups = { joined: [], apart: [] }

/** The fonts as the browser draws them, from their bytes: no file stays open. By id, the name of each one. */
function useFaces(fonts: Font[], onRefused: (text: string) => void): Record<number, string> {
  const [drawn, setDrawn] = useState<Record<number, string>>({})
  const given = useRef(new Map<number, { stamp: string; face?: FontFace }>())
  useEffect(() => {
    const all = given.current
    // Those of a folder left: this screen was made again, and its ids start again with it.
    if (!all.size) for (const face of [...document.fonts]) if (/^"?variable-\d/.test(face.family)) document.fonts.delete(face)
    for (const [id, old] of all) {
      if (fonts.some((f) => f.id === id)) continue
      if (old.face) document.fonts.delete(old.face)
      all.delete(id)
    }
    for (const f of fonts) {
      const was = all.get(f.id)
      if (was?.stamp === f.stamp) continue
      // The one of before stays until this one is there.
      all.set(f.id, { stamp: f.stamp, face: was?.face })
      const load = async () => {
        const bytes = Uint8Array.from(atob(await variable.data(f.id)), (c) => c.charCodeAt(0))
        const face = await new FontFace(`variable-${f.id}-${f.stamp}`, bytes).load()
        const now = all.get(f.id)
        if (now?.stamp !== f.stamp) return
        if (now.face) document.fonts.delete(now.face)
        document.fonts.add(face)
        now.face = face
        setDrawn((d) => ({ ...d, [f.id]: face.family }))
      }
      load().catch(() => onRefused(`${f.file} can't be drawn: the browser refuses it.`))
    }
  }, [fonts, onRefused])
  return drawn
}

/** How an export went. */
function outcome(job: Job): ReportMessage {
  const parts = [job.stopped ? "Stopped" : "Exported", plural(job.files, "file"), `in ${job.folder}`]
  const mb = (n: number) => (n / 1e6).toFixed(2)
  const text = [parts.join(" "), job.sizes ? `${mb(job.sizes[0])} MB before, ${mb(job.sizes[1])} MB now` : "", job.replaced ? `${plural(job.replaced, "file")} replaced` : "", ...job.problems].filter(Boolean).join(". ")
  return { text, error: job.problems.length > 0, undo: job.replaced > 0 }
}

/**
 * Variable fonts: the axes and the instances of variable fonts, and the fonts made from them, on a
 * screen of its own in FontThings (`from`: its folder, whose fonts it works on, and the way back), or alone with the command
 * `variable-fonts`. Its fonts, its Write and its Undo are its own.
 */
export default function VariableApp({ from }: { from?: From }) {
  const [fonts, setFonts] = useState<Font[] | null>(null)
  const [shown, setShown] = useState<number | null>(null)
  const [problems, setProblems] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<(ReportMessage & { onUndo?: () => void }) | null>(null)
  const [job, setJob] = useState<Job | null>(null)
  const onReport = useCallback((r: ReportMessage | null, onUndo?: () => void) => setReport(r && { ...r, onUndo }), [])
  const fail = useCallback((e: unknown) => setReport({ text: message(e), error: true }), [])

  // What is remembered: the groups made by hand are state, as they change what is shown.
  const kept = useRef<Kept>({})
  const [groups, setGroups] = useState<Groups>(NONE)
  const groupsNow = useRef(groups)
  const putGroups = useCallback((g: Groups) => setGroups((groupsNow.current = g)), [])
  const keep = useCallback(
    <K extends keyof Kept>(name: K, value: Kept[K]) => {
      kept.current[name] = value
      variable.keep(name, value).catch(fail)
    },
    [fail],
  )
  const grouped = useCallback((fonts: Font[]) => families(fonts, groupsNow.current), [])
  const keptFamily = useCallback((f: Family): KeptFamily => kept.current.families?.[keptKey(f)] ?? {}, [])
  const keepFamily = useCallback((f: Family, more: Partial<KeptFamily>) => keep("families", { ...kept.current.families, [keptKey(f)]: { ...keptFamily(f), ...more } }), [keep, keptFamily])

  const take = useCallback(
    (opened: Opened) => {
      setFonts(opened.fonts)
      setProblems(opened.problems)
      if (opened.fonts.some((x) => x.id === opened.show)) setShown(opened.show)
    },
    [],
  )
  // At the start, and each time FontThings shows this screen: it can ask for other fonts.
  useEffect(
    () =>
      void ready()
        .then(variable.initial)
        .then((s) => {
          kept.current = s.kept
          putGroups(s.kept.groups ?? NONE)
          setNotice(s.notice)
          take(s)
          // FontThings can have written them while this was hidden.
          return variable.fresh()
        })
        .then((o) => o && take(o))
        .catch((e) => {
          setFonts((f) => f ?? [])
          fail(e)
        }),
    [take, fail, putGroups],
  )
  // FontThings or another program can have changed the fonts meanwhile.
  useEffect(() => {
    const look = () => void variable.fresh().then((o) => o && take(o), fail)
    window.addEventListener("focus", look)
    return () => window.removeEventListener("focus", look)
  }, [take, fail])

  const refused = useCallback((text: string) => setProblems((p) => (p.includes(text) ? p : [...p, text])), [])
  const faces = useFaces(useMemo(() => fonts ?? [], [fonts]), refused)

  // The families with changes that wait for Write: leaving their fonts asks first.
  const waiting = useRef(new Map<string, number[]>())
  const [waits, setWaits] = useState<Set<string>>(new Set())
  const onWaiting = useCallback((f: Family, waits: boolean) => {
    if (waiting.current.has(f.key) === waits) return
    if (waits) waiting.current.set(f.key, f.fonts.map((x) => x.id))
    else waiting.current.delete(f.key)
    setWaits(new Set(waiting.current.keys()))
    void variable.waiting([...waiting.current.values()].flat()).catch(() => {})
  }, [])
  const inside = !!from
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  useEffect(() => {
    // In FontThings the window asks, for every tool.
    if (inside) return
    const ask = () => {
      variable.quitAsked().then(
        (u) => (u.fonts || u.writing ? setLeaving({ ...u, words: LEAVE.quit, go: variable.quit }) : void variable.quit()),
        () => setLeaving({ ...UNKNOWN, words: LEAVE.quit, go: variable.quit }),
      )
    }
    window.addEventListener("fontthings:quit", ask)
    return () => window.removeEventListener("fontthings:quit", ask)
  }, [inside])

  /** Other fonts in the place of these: what waits is asked about first. */
  const open = async (pick: () => Promise<Opened | null>) => {
    const go = async () => {
      setBusy(true)
      try {
        const opened = await pick()
        if (!opened) return
        setNotice(null)
        setReport(null)
        setShown(null)
        take(opened)
      } catch (e) {
        fail(e)
      } finally {
        setBusy(false)
      }
    }
    const u: Losing = await variable.unsaved().catch(() => UNKNOWN)
    if (u.unknown || u.fonts || u.writing) setLeaving({ ...u, words: LEAVE.open, go })
    else await go()
  }
  const openFonts = () => void open(variable.pickFonts)
  const openFolder = () => void open(variable.pickFolder)
  const running = job?.running === true
  useWindowKeys(from ? null : openFonts, busy || running)

  const run: Run = useCallback(async (started) => {
    setJob(await started)
    setReport(null)
  }, [])
  useEffect(() => {
    if (!running) return
    // One question at a time.
    let timer = 0
    let live = true
    const ask = async () => {
      try {
        const now = await variable.job()
        if (!live) return
        setJob(now)
        if (now.running) timer = window.setTimeout(ask, 250)
        else
          setReport({
            ...outcome(now),
            onUndo: () =>
              void variable.putBack().then(() => setReport({ text: `${plural(now.replaced, "file")} put back` }), fail),
          })
      } catch (e) {
        if (!live) return
        fail(e)
        timer = window.setTimeout(ask, 1000)
      }
    }
    timer = window.setTimeout(ask, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [running, fail])

  const all = useMemo(() => families(fonts ?? [], groups), [fonts, groups])
  // A family no longer open waits for nothing. Hidden, they all stay: their changes do too.
  useEffect(() => {
    const gone = [...waiting.current.keys()].filter((key) => !all.some((f) => f.key === key))
    if (!gone.length) return
    for (const key of gone) waiting.current.delete(key)
    setWaits(new Set(waiting.current.keys()))
    void variable.waiting([...waiting.current.values()].flat()).catch(() => {})
  }, [all])
  const family = all.find((f) => f.fonts.some((x) => x.id === shown)) ?? all[0]
  const show = (id: number) => {
    if (!family?.fonts.some((x) => x.id === id)) setReport(null)
    setShown(id)
  }
  const [listChosen, setListChosen] = useState(() => localStorage.getItem(LIST_OPEN))
  const showList = (on: boolean) => {
    localStorage.setItem(LIST_OPEN, on ? "1" : "0")
    setListChosen(on ? "1" : "0")
  }
  const listOpen = listChosen ? listChosen === "1" : (fonts?.length ?? 0) > 1 && window.innerWidth >= NARROW
  /** Put the fonts shown in other groups: what waits for Write would be lost, so it goes first. */
  const regroup = (next: Groups, involved: Family[]) => {
    const waits = involved.find((f) => waiting.current.has(f.key))
    if (waits) return setReport({ text: `${waits.label} has changes that wait: write them or take them back first`, error: true })
    putGroups(next)
    keep("groups", next)
    setReport(null)
    setShown(involved[0].fonts[0].id)
  }
  const without = (paths: string[]): Groups => ({ joined: groups.joined.filter((p) => !p.some((x) => paths.includes(x))), apart: groups.apart.filter((p) => !paths.includes(p)) })
  const regroupings = (family: Family): { label: string; run: () => void }[] => {
    const paths = family.fonts.map(pathOf)
    if (paths.length > 1) {
      const g = without(paths)
      return [{ label: "Work on each font alone", run: () => regroup(family.joined ? g : { ...g, apart: [...g.apart, ...paths] }, [family]) }]
    }
    return all
      .filter((f) => joinable(family, f))
      .map((f) => ({
        label: `Work on it with ${f.label === family.label ? f.fonts[0].file : f.label}`,
        run: () => {
          const both = [...paths, pathOf(f.fonts[0])] as [string, string]
          const g = without(both)
          // Those that go together by themselves need nothing more.
          const alone = families([family.fonts[0], f.fonts[0]], g).length === 1
          regroup(alone ? g : { ...g, joined: [...g.joined, both] }, [family, f])
        },
      }))
  }
  const header = useFit<HTMLElement>()

  return (
    <div className="flex h-full flex-col">
      <header ref={header} className="flex h-[52px] shrink-0 items-center gap-3 border-b px-4">
        {from && <BackButton onBack={from.onBack} />}
        <VariableIcon className="size-7 shrink-0" />
        <h1 className="shrink-0 text-base font-semibold whitespace-nowrap">Variable fonts</h1>
        <div className="flex-1" />
        <ThemeSwitch />
        <HelpMenu shortcuts={from ? withoutOpen(VARIABLE_SHORTCUTS) : VARIABLE_SHORTCUTS} links={HELP_LINKS} onOpenLink={(url) => void api.openLink(url).catch(fail)} />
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
      {[notice, ...problems].map(
        (text, n) =>
          text && (
            <Banner
              key={text}
              flush
              variant={n ? "warning" : "info"}
              actions={
                <Button variant="invisible" size="sm" className="px-1.5" onClick={() => (n ? setProblems((p) => p.filter((x) => x !== text)) : setNotice(null))} aria-label="Close" title="Close">
                  <XIcon />
                </Button>
              }
            >
              {text}
            </Banner>
          ),
      )}
      {job && running && (
        <JobBar
          doing="Exporting"
          job={{ done: job.done, total: job.total, running, paused: job.paused, current: job.now }}
          stop={{ title: "Stop exporting?", kept: "The files made stay.", current: "The font being made is finished first.", left: "{n} are not made.", button: "Stop" }}
          onPause={(on) => void variable.pause(on).then(setJob, fail)}
          onStop={() => void variable.stop().catch(fail)}
        />
      )}
      <main className="flex min-h-0 flex-1">
        {family && listOpen && <FontsList families={all} shown={family.fonts.find((x) => x.id === shown)?.id ?? family.fonts[0].id} waiting={waits} others={regroupings} onShow={show} onClose={() => showList(false)} />}
        <div className="flex min-w-0 flex-1 flex-col">
          {fonts && !family && (from ? <NoFonts icon={<VariableIcon className="mb-3 size-12" />} folder={from.folder} none="No variable font" needs="This tool works on the axes and the instances of variable fonts." onBack={from.onBack} /> : <StartScreen busy={busy} error={report?.error ? report.text : null} onFonts={openFonts} onFolder={openFolder} onPath={(path) => void open(() => variable.open([path]))} />)}
          {all.map((f) => (
            <Workspace
              key={f.key}
              family={f}
              faces={faces}
              shown={f === family}
              font={f.fonts.find((x) => x.id === shown) ?? f.fonts[0]}
              onFont={listOpen ? null : show}
              bar={<ReportBar report={report} onClose={() => setReport(null)} onUndo={report?.onUndo} />}
              exporting={running}
              kept={keptFamily}
              onKeep={keepFamily}
              grouped={grouped}
              onFonts={take}
              onWaiting={onWaiting}
              onReport={onReport}
              onExport={run}
            >
              {!listOpen && (
                <>
                  <Button variant="invisible" className="-ml-2 px-2" aria-label="Show the list of the fonts" title="Show the list of the fonts" onClick={() => showList(true)}>
                    <SidebarExpandIcon />
                  </Button>
                  {all.length > 1 ? (
                    <Select className="w-44 min-w-24 shrink" aria-label="Family" value={f.key} onChange={(e) => show(all.find((x) => x.key === e.target.value)!.fonts[0].id)}>
                      {all.map((x) => (
                        <option key={x.key} value={x.key}>
                          {x.label}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <h2 className="min-w-0 truncate text-base font-semibold">{f.label}</h2>
                  )}
                  <TogetherMenu family={f} others={regroupings(f)} />
                </>
              )}
            </Workspace>
          ))}
        </div>
      </main>
      <LeaveDialog leaving={leaving} unknown="An error keeps Variable fonts from telling if something waits for Write: if it does, it is dropped. To be sure, cancel and click Write: it lists the changes." onClose={() => setLeaving(null)} />
    </div>
  )
}

function StartScreen(props: { busy: boolean; error: string | null; onFonts: () => void; onFolder: () => void; onPath: (path: string) => void }) {
  const [path, setPath] = useState("")
  return (
    <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center px-6 py-10 text-center">
      <VariableIcon className="mb-3 size-12" />
      <h2 className="text-xl font-semibold">Open variable fonts</h2>
      <p className="mt-2 text-muted-foreground">See their axes, choose and name their instances, and make static fonts or smaller variable ones. The upright and the italic font of a family are worked on together. Nothing is written until you click Write.</p>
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
