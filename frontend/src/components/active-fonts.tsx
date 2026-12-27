import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { BroadcastIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Counter } from "@/components/ui/badge"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ProgressBar } from "@/components/progress"
import type { ReportMessage } from "@/components/report-bar"
import { api, type ActiveFont, type ActiveProgress, type ActiveState, type Snapshot } from "@/lib/api"

type ActiveFonts = {
  fonts: ActiveFont[]
  /** Those of the open folder, by id. */
  ids: Set<number>
  /** Fonts are being activated or deactivated: how far it is, once it takes a moment. */
  running: boolean
  progress: ActiveProgress | null
  /** Activate or deactivate fonts of the open folder; says how it went. */
  set: (ids: number[], on: boolean) => Promise<ReportMessage | null>
  /** Deactivate these files, of any folder; without them, every font. */
  drop: (paths?: string[]) => Promise<void>
}
const Context = createContext<ActiveFonts | null>(null)
export const useActiveFonts = () => useContext(Context)!

/** The fonts that the other apps can use while FontThings is open, of any folder. */
export function ActiveFontsProvider({ snap, children }: { snap: Snapshot | null; children: ReactNode }) {
  const [state, setState] = useState<ActiveState | null>(null)
  // Another folder, or fonts written: which rows are active is asked again.
  useEffect(() => {
    if (snap) api.activeState().then(setState, () => {})
  }, [snap])
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<ActiveProgress | null>(null)
  useEffect(() => {
    if (!running) {
      setProgress(null)
      return
    }
    const timer = setInterval(() => void api.activeProgress().then((p) => p?.total && setProgress(p), () => {}), 150)
    return () => clearInterval(timer)
  }, [running])
  const run = useCallback(async (call: () => Promise<ActiveState>) => {
    setRunning(true)
    try {
      const s = await call()
      setState(s)
      return s.report
    } finally {
      setRunning(false)
    }
  }, [])
  const set = useCallback((ids: number[], on: boolean) => run(() => api.activeSet(ids, on)), [run])
  const drop = useCallback(async (paths?: string[]) => void (await run(() => api.activeDrop(paths))), [run])
  const value = useMemo(() => {
    const fonts = state?.fonts ?? []
    return { fonts, ids: new Set(fonts.flatMap((f) => (f.id === null ? [] : [f.id]))), running, progress, set, drop }
  }, [state, running, progress, set, drop])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

/** How far an activation is: its words go in a narrow window, the bar stays. */
function Progress({ progress, narrow }: { progress: ActiveProgress; narrow?: string }) {
  const text = `${progress.title}… ${progress.done} of ${progress.total}`
  return (
    <span className="flex shrink-0 items-center gap-2 whitespace-nowrap tabular-nums" title={text}>
      <span className={narrow}>{text}</span>
      <ProgressBar done={progress.done} total={progress.total} label={progress.title} className="w-20" />
    </span>
  )
}

/** In the header while some font is active, whatever folder or tool is open: the list, to deactivate them. */
export function ActiveFontsButton() {
  const { fonts, running, progress, drop } = useActiveFonts()
  const [open, setOpen] = useState(false)
  // With the last font the button goes, and the list with it.
  useEffect(() => {
    if (!fonts.length) setOpen(false)
  }, [fonts.length])
  if (!fonts.length) return progress && <Progress progress={progress} narrow="max-[1099px]:hidden" />
  const folders = [...new Set(fonts.map((f) => f.folder))]
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {progress && !open && <Progress progress={progress} narrow="max-[1199px]:hidden" />}
      <Button title="The fonts that the other apps can use now" aria-label={`Active fonts: ${fonts.length}`} onClick={() => setOpen(true)}>
        <BroadcastIcon className="text-success" /> <span className="max-[1099px]:hidden">Active</span> <Counter>{fonts.length}</Counter>
      </Button>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Active fonts</DialogTitle>
          <DialogDescription>The other apps can use them without installing them, until FontThings is closed. An app that doesn't show them may need to be restarted.</DialogDescription>
        </DialogHeader>
        <DialogBody className="p-0">
          {folders.map((folder) => {
            const here = fonts.filter((f) => f.folder === folder)
            return (
              <section key={folder} aria-label={folder}>
                <div className="flex h-9 items-center gap-2 border-b bg-muted pr-2 pl-4">
                  <span className="truncate font-semibold" title={folder}>
                    {folder}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{here.length}</span>
                  <div className="flex-1" />
                  {folders.length > 1 && (
                    <Button size="sm" variant="invisible" disabled={running} aria-label={`Deactivate the fonts of ${folder}`} onClick={() => void drop(here.map((f) => f.path))}>
                      Deactivate
                    </Button>
                  )}
                </div>
                {here.map((f) => (
                  <div key={f.path} className="flex h-9 items-center gap-3 border-b pr-2 pl-4">
                    <span className="min-w-0 flex-1 truncate" title={f.path}>
                      {f.family} {f.style}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{f.file}</span>
                    <Button size="sm" variant="invisible" disabled={running} aria-label={`Deactivate ${f.file}`} onClick={() => void drop([f.path])}>
                      Deactivate
                    </Button>
                  </div>
                ))}
              </section>
            )
          })}
        </DialogBody>
        <DialogFooter>
          {progress && (
            <span className="mr-auto self-center">
              <Progress progress={progress} />
            </span>
          )}
          <DialogClose asChild>
            <Button>Close</Button>
          </DialogClose>
          <Button variant="primary" disabled={running} onClick={() => void drop()}>
            Deactivate all
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
