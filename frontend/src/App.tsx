import { useCallback, useEffect, useRef, useState } from "react"
import { FileDirectoryIcon, FileDirectoryOpenFillIcon, LinkExternalIcon, SidebarCollapseIcon, SidebarExpandIcon, TerminalIcon, TrashIcon, TriangleDownIcon, XIcon } from "@primer/octicons-react"
import { Badge, Counter } from "@/components/ui/badge"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { AppIcon } from "@/components/app-icon"
import { api, isBrowserMode, ready, type Folder, type LogEntry, type Opening, type Snapshot } from "@/lib/api"
import { cn } from "@/lib/utils"
import { ActiveFontsButton, ActiveFontsProvider } from "@/components/active-fonts"
import { PendingProvider } from "@/components/pending"
import { MissingDialog, type Missing } from "@/components/write-dialog"
import { LeaveDialog, UNKNOWN, type Leaving, type LeaveWords, type Losing } from "@/components/leave-dialog"
import { ThemeSwitch } from "@/components/theme-switch"
import { OpeningProgress, useOpening } from "@/components/progress"
import { FontViewProvider } from "@/components/font-view"
import { useFit } from "@/components/toolbar"
import { HelpMenu } from "@/components/help"
import { useWindowKeys } from "@/lib/use-window-keys"
import { HELP_LINKS, SHORTCUTS } from "@/lib/shortcuts"
import { type OwnWindow, SECTIONS, TOOLS, toolById, type Tool, type ToolId, WINDOWS } from "@/tools"
import { ConverterTool } from "@/tools/ConverterTool"
import { FixTool } from "@/tools/FixTool"
import { MetricsTool } from "@/tools/MetricsTool"
import { FilesTool } from "@/tools/FilesTool"
import { FeaturesTool, type FeaturesPage } from "@/tools/features/FeaturesTool"
import { HintingTool } from "@/tools/hinting/HintingTool"
import { OutlinesTool } from "@/tools/OutlinesTool"
import { SpecimenTool } from "@/tools/SpecimenTool"
import { PageTabs } from "@/components/page-tabs"
import { FontsTool } from "@/tools/FontsTool"
import { GlyphsPage } from "@/tools/fonts/GlyphsPage"
import { FontFeatures } from "@/tools/fonts/FontFeatures"
import type { InfoPageId } from "@/tools/info/pages"
import { NamingTool } from "@/tools/NamingTool"

const stored = (key: string) => localStorage.getItem(`fontthings.${key}`)
const store = (key: string, value: string) => localStorage.setItem(`fontthings.${key}`, value)

export default function App() {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tool, setTool] = useState<ToolId>("fonts")
  /** The page open in each tool with pages; without one, its first. */
  const [pages, setPages] = useState<Partial<Record<ToolId, string>>>({})
  /** The fix to show in Check, or the command in Glyph set, asked by another tool. */
  const [focusFix, setFocusFix] = useState<string | undefined>()
  const go = useCallback((to: { tool: ToolId; page?: string; focus?: string }) => {
    setFocusFix(to.focus)
    setTool(to.tool)
    if (to.page) setPages((p) => ({ ...p, [to.tool]: to.page }))
  }, [])
  /** A folder just opened shows its fonts, whatever was open before, unless a tool was chosen for it. */
  const opened = useCallback((then?: ToolId) => {
    setPages({})
    setTool(then ?? "fonts")
  }, [])
  const [collapsed, setCollapsed] = useState(() => stored("sidebar") === "collapsed")
  useEffect(() => {
    store("sidebar", collapsed ? "collapsed" : "open")
  }, [collapsed])
  const [logOpen, setLogOpen] = useState(false)

  const run = useCallback(async (call: () => Promise<Snapshot | null>) => {
    setBusy(true)
    setError(null)
    try {
      const s = await call()
      if (s) setSnap(s)
      return s
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return null
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    ready()
      .then(() => run(api.initial))
      .finally(() => setLoading(false))
  }, [run])

  // What leaves the open folder (closing it, opening another one, closing the window) asks first
  // when work would be lost: the edits that wait for Write, or a write that runs.
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  const leave = async (how: Leave, go: () => void | Promise<unknown>) => {
    const u: Losing = await api.unsaved().catch(() => UNKNOWN)
    if (u.unknown || u.fonts || u.writing) setLeaving({ ...u, words: LEAVE[how], go })
    else void go()
  }
  useEffect(() => {
    // The window was asked to close while work would be lost: it stays open, and this asks.
    const ask = () => {
      api.quitAsked().then(
        (u) => (u.fonts || u.writing ? setLeaving({ ...u, words: LEAVE.quit, go: api.quit }) : void api.quit()),
        () => setLeaving({ ...UNKNOWN, words: LEAVE.quit, go: api.quit }),
      )
    }
    window.addEventListener("fontthings:quit", ask)
    return () => window.removeEventListener("fontthings:quit", ask)
  }, [])

  /** Opens a folder, on Fonts; with a tool, that tool is shown once the folder is open. */
  const open = (recursive: boolean, then?: ToolId) =>
    leave("open", async () => {
      const s = await run(() => api.pickFolder(recursive))
      if (s?.folder) opened(then)
    })
  const openPath = async (path: string, recursive: boolean) => {
    const s = await run(() => api.open(path, recursive))
    if (s?.folder) opened()
  }
  useWindowKeys(() => void open(false), busy)
  // For the tools: the folder changed (fonts written), or something failed.
  const refresh = useCallback(() => {
    api.snapshot().then(setSnap, (e) => setError(String(e)))
  }, [])
  // OTF Stemhist and Variable Font Explorer write fonts of the folder from their windows: back in this one they are read again.
  const writes = useRef(0)
  useEffect(() => {
    const back = () => {
      api.outsideWrites().then((n) => {
        if (n !== writes.current) refresh()
        writes.current = n
      }, () => {})
    }
    window.addEventListener("focus", back)
    return () => window.removeEventListener("focus", back)
  }, [refresh])
  const shown = useRef<number | null>(null)
  const [notOpened, setNotOpened] = useState<Missing | null>(null)
  const openVariable = async (again = false) => {
    const { status } = await api.openVariable(shown.current, again)
    if (status === "missing") setNotOpened({ title: "Variable Font Explorer isn't installed", text: "It is another app: FontThings starts it by its command, variable-font-explorer. Install it, then click here again." })
    if (status === "open")
      setNotOpened({
        title: "Variable Font Explorer is already open",
        text: "It has a window of its own. Open another one for fonts that aren't there.",
        action: { label: "Open another window", run: () => void openVariable(true).catch((e) => setError(e instanceof Error ? e.message : String(e))) },
      })
  }
  const openWindow = (id: OwnWindow["id"]) =>
    void (id === "variable" ? openVariable() : api.openStemhist(shown.current).then(({ url }) => void (url && window.open(url, "stemhist")))).catch((e) =>
      setError(e instanceof Error ? e.message : String(e)),
    )
  const showLog = useCallback(() => setLogOpen(true), [])

  const folder = snap?.folder ?? null
  const header = useFit<HTMLElement>()
  const opening = useOpening(busy)
  const current = toolById(tool) ?? TOOLS[0]
  const page = pages[tool] ?? current.pages?.[0].id
  const setPage = useCallback((id: string) => setPages((p) => ({ ...p, [tool]: id })), [tool])
  const shared = folder && { folder, onChanged: refresh, onShowLog: showLog }
  /** A page of the values of the fonts: Fonts shows them all, the others change those of a topic. */
  const values = (id: InfoPageId) => shared && <FontsTool key={id} page={id} {...shared} busy={busy} onReload={() => run(api.reload)} onGo={go} />

  return (
    // Of the whole window: the fonts stay active when the folder is closed.
    <ActiveFontsProvider snap={snap}>
    <div className="flex h-full flex-col">
      <header ref={header} className="flex h-[52px] shrink-0 items-center gap-3 border-b px-4">
        <AppIcon className="size-7 shrink-0" />
        <div className="flex shrink-0 items-center gap-2 text-base whitespace-nowrap">
          <span className="font-semibold">FontThings</span>
          {folder && (
            <>
              <span className="text-muted-foreground">/</span>
              <span className="truncate">{current.title}</span>
            </>
          )}
        </div>
        {folder && current.pages ? <PageTabs key={tool} label={`${current.title} pages`} pages={current.pages} current={page!} onPick={setPage} /> : <div className="flex-1" />}
        <ActiveFontsButton />
        <ThemeSwitch />
        <HelpMenu shortcuts={SHORTCUTS} links={HELP_LINKS} onOpenLink={(url) => void api.openLink(url).catch((e) => setError(e instanceof Error ? e.message : String(e)))} />
        {folder && (
          <>
            <span className="flex min-w-24 max-w-[18rem] items-center gap-1.5 overflow-hidden px-1 fit-4:hidden" title={folder.path}>
              <FileDirectoryOpenFillIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{folder.name}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums fit-1:hidden">· {countFonts(folder.fonts.length)}</span>
            </span>
            <Button disabled={busy} aria-label="Close folder" onClick={() => leave("close", () => run(api.close))} title="Close this folder and go back to the start screen">
              <XIcon /> <span className="fit-2:hidden">Close folder</span>
            </Button>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button disabled={busy} aria-label="Open folder">
              <FileDirectoryIcon className="hidden fit-3:block" /> <span className="fit-3:hidden">Open folder…</span> <TriangleDownIcon className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => open(false)}>Open folder…</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open(true)}>Open folder and subfolders…</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {folder && opening && <OpeningProgress opening={opening} strip />}
      {!folder ? (
        <div className="min-h-0 flex-1 overflow-auto">
          {(!loading || opening) && <StartScreen busy={busy} opening={opening} error={error} onOpen={open} onOpenPath={openPath} onWindow={openWindow} />}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <Sidebar current={tool} badges={{ check: folder.fixes_needed || 0 }} collapsed={collapsed} logOpen={logOpen} onPick={(id) => go({ tool: id })} onWindow={openWindow} onCollapse={() => setCollapsed(!collapsed)} onLog={() => setLogOpen(!logOpen)} />
          <main className="flex min-w-0 flex-1 flex-col">
            {error && (
              <Banner
                flush
                variant="critical"
                actions={
                  <Button variant="invisible" size="sm" className="px-1.5" onClick={() => setError(null)} aria-label="Close" title="Close">
                    <XIcon />
                  </Button>
                }
              >
                {error}
              </Banner>
            )}
            {folder.errors.length > 0 && (
              <details className="mx-4 mt-3 rounded-md border border-danger-border px-3 py-1.5 text-xs text-destructive">
                <summary>
                  {folder.errors.length} file{folder.errors.length === 1 ? "" : "s"} with a font extension could not be read
                </summary>
                <div className="mt-1 max-h-24 overflow-auto select-text">
                  {folder.errors.map((e) => (
                    <div key={e}>{e}</div>
                  ))}
                </div>
              </details>
            )}
            <div className="min-h-0 flex-1">
              {/* What the tools share about the fonts: the filters, the groups, the selection. */}
              <FontViewProvider key={folder.path} folder={folder} shown={shown}>
                <PendingProvider folder={folder} onChanged={refresh} onShowLog={showLog}>
                {tool === "fonts" ? (
                  page === "glyphs" ? <GlyphsPage folder={folder} focus={focusFix} /> : page === "features" ? <FontFeatures {...shared!} onGo={go} /> : values("values")
                ) : tool === "check" ? (
                  <FixTool {...shared!} focus={focusFix} onGo={go} />
                ) : tool === "names" ? (
                  page === "info" || page === "all" ? (
                    values(page)
                  ) : (
                    <NamingTool {...shared!} page={page as "names" | "rules"} onPage={setPage} onAllNames={() => setPage("all")} />
                  )
                ) : tool === "metrics" ? (
                  page === "heights" ? values("heights") : <MetricsTool {...shared!} />
                ) : tool === "outlines" ? (
                  <OutlinesTool key="outlines" part="outlines" {...shared!} />
                ) : tool === "glyphs" ? (
                  <OutlinesTool key="glyphs" part="glyphs" focus={focusFix} {...shared!} />
                ) : tool === "hinting" ? (
                  <HintingTool {...shared!} />
                ) : tool === "features" ? (
                  <FeaturesTool {...shared!} page={page as FeaturesPage} onPage={setPage} />
                ) : tool === "converter" ? (
                  <ConverterTool {...shared!} />
                ) : tool === "specimen" ? (
                  <SpecimenTool folder={folder} onShowLog={showLog} />
                ) : tool === "files" ? (
                  <FilesTool {...shared!} />
                ) : (
                  <ToolPage tool={current} folder={folder} />
                )}
                </PendingProvider>
              </FontViewProvider>
            </div>
            {logOpen && <LogPanel log={snap?.log ?? []} onClear={() => run(api.clearLog)} onClose={() => setLogOpen(false)} />}
          </main>
        </div>
      )}
      <MissingDialog missing={notOpened} onClose={() => setNotOpened(null)} />
      <LeaveDialog leaving={leaving} unknown="An error keeps FontThings from telling if some changes wait for Write: if there are, they are dropped. To be sure, cancel and click Write in Names and style: it lists them." onClose={() => setLeaving(null)} />
    </div>
    </ActiveFontsProvider>
  )
}

/** How the open folder is left. */
type Leave = "close" | "open" | "quit"
const LEAVE: Record<Leave, LeaveWords> = {
  close: { title: "Close the folder", doing: "closing the folder", go: "Close the folder", drop: "Close and drop them" },
  open: { title: "Open another folder", doing: "opening another folder", go: "Open another folder", drop: "Open another and drop them" },
  quit: { title: "Quit FontThings", doing: "quitting", go: "Quit", drop: "Quit and drop them", quits: true },
}

const countFonts = (n: number) => `${n} font${n === 1 ? "" : "s"}`

function StartScreen(props: {
  busy: boolean
  opening: Opening | null
  error: string | null
  onOpen: (recursive: boolean, then?: ToolId) => void
  onOpenPath: (path: string, recursive: boolean) => void
  onWindow: (id: OwnWindow["id"]) => void
}) {
  const [path, setPath] = useState("")
  return (
    <div className="mx-auto flex min-h-full max-w-[1000px] flex-col items-center justify-center px-6 py-10 text-center">
      <FileDirectoryOpenFillIcon size={24} className="mb-3 size-9 text-muted-foreground" />
      <h1 className="text-xl font-semibold">Open a fonts folder</h1>
      <p className="mt-2 text-muted-foreground">
        Every tool works on the fonts of the open folder.
        <br />
        Nothing is written to the fonts until you apply or write.
      </p>
      {props.opening ? (
        <OpeningProgress opening={props.opening} />
      ) : (
        <div className="mt-5 flex gap-2">
          <Button variant="primary" size="lg" disabled={props.busy} onClick={() => props.onOpen(false)}>
            Open folder…
          </Button>
          <Button size="lg" disabled={props.busy} onClick={() => props.onOpen(true)}>
            Open folder and subfolders…
          </Button>
        </div>
      )}
      {isBrowserMode() && !props.opening && (
        // Browser mode has no folder dialog: the path is typed.
        <form
          className="mt-3 flex w-[28rem] gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (path.trim()) props.onOpenPath(path.trim(), false)
          }}
        >
          <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="Folder path (browser mode)" />
          <Button type="submit" disabled={props.busy || !path.trim()}>
            Open
          </Button>
        </form>
      )}
      {props.error && <p className="mt-3 text-destructive select-text">{props.error}</p>}
      <div className="mt-8 grid w-full grid-cols-5 gap-3 text-left">
        {TOOLS.filter((t) => t.ready).map((t) => (
          <button
            key={t.id}
            disabled={props.busy}
            onClick={() => props.onOpen(false, t.id)}
            title={`Open a folder and start with ${t.title}`}
            className="rounded-md border px-3.5 py-3 text-left outline-none hover:bg-button-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
          >
            <div className="flex items-center gap-2 font-medium">
              <t.icon className="size-4 shrink-0" />
              {t.title}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">{t.summary}</div>
          </button>
        ))}
        {WINDOWS.map((w) => (
        <button
          key={w.id}
          disabled={props.busy}
          onClick={() => props.onWindow(w.id)}
          title={w.about}
          className="rounded-md border px-3.5 py-3 text-left outline-none hover:bg-button-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
        >
          <div className="flex items-center gap-2 font-medium">
            <w.icon className="size-4 shrink-0" />
            {w.title}
            <LinkExternalIcon className="ml-auto text-muted-foreground" />
          </div>
          <div className="mt-1 text-xs text-muted-foreground">{w.summary}</div>
        </button>
        ))}
        {/* The tools not built yet come last and open nothing: what the app will do, not what it does. */}
        {TOOLS.filter((t) => !t.ready).map((t) => (
          <div key={t.id} className="flex flex-col justify-center rounded-md border border-dashed px-3.5 py-3 text-muted-foreground">
            <div className="flex items-center gap-2 font-medium">
              <t.icon className="size-4 shrink-0" />
              <span className="flex-1 truncate">{t.title}</span>
              <Badge variant="secondary">Soon</Badge>
            </div>
            <div className="mt-1 text-xs">{t.summary}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Sidebar(props: {
  current: ToolId
  /** A number on a tool (the fixes needed), shown when it is not 0. */
  badges: Partial<Record<ToolId, number>>
  collapsed: boolean
  logOpen: boolean
  onPick: (id: ToolId) => void
  onWindow: (id: OwnWindow["id"]) => void
  onCollapse: () => void
  onLog: () => void
}) {
  const { collapsed } = props
  const nameOf = (t: Tool) => `${t.title}${t.ready ? "" : " (soon)"}`
  const item =
    "flex h-8 w-full items-center gap-2 rounded-md px-2 outline-none hover:bg-accent active:bg-invisible-active focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring [&_svg]:text-muted-foreground"
  return (
    <nav className={cn("flex shrink-0 flex-col border-r bg-background", collapsed ? "w-[52px]" : "w-[232px]")} aria-label="Tools">
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
        {SECTIONS.map((s) => (
          <div key={s.title} className="mb-3">
            {collapsed ? (
              <div className="mx-2 mb-1.5 border-t first:hidden" />
            ) : (
              <div className="px-2 py-1.5 text-xs leading-[18px] font-semibold text-muted-foreground">{s.title}</div>
            )}
            {s.tools.map((t) => (
              <button
                key={t.id}
                onClick={() => props.onPick(t.id)}
                title={collapsed ? nameOf(t) : undefined}
                aria-label={collapsed ? nameOf(t) : undefined}
                aria-current={props.current === t.id ? "page" : undefined}
                className={cn(item, collapsed && "justify-center px-0", "relative", props.current === t.id && "bg-nav-selected font-semibold hover:bg-accent")}
              >
                {props.current === t.id && <span className="absolute top-1 bottom-1 -left-2 w-1 rounded-md bg-primary" />}
                <t.icon className="size-4 shrink-0" />
                {!collapsed && <span className={cn("flex-1 truncate text-left", !t.ready && "text-muted-foreground")}>{t.title}</span>}
                {!collapsed && !t.ready && <Badge variant="secondary">Soon</Badge>}
                {!!props.badges[t.id] &&
                  (collapsed ? (
                    <span className="absolute top-1 right-1.5 size-2 rounded-full bg-attention-emphasis" />
                  ) : (
                    <Counter>{props.badges[t.id]}</Counter>
                  ))}
              </button>
            ))}
            {s.windows?.map((w) => (
              <button key={w.id} onClick={() => props.onWindow(w.id)} title={collapsed ? `${w.title} (its own window)` : "Opens in its own window"} aria-label={collapsed ? w.title : undefined} className={cn(item, collapsed && "justify-center px-0")}>
                <w.icon className="size-4 shrink-0" />
                {!collapsed && <span className="flex-1 truncate text-left">{w.title}</span>}
                {!collapsed && <LinkExternalIcon className="shrink-0" />}
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="border-t px-2 py-2">
        <button onClick={props.onLog} title={collapsed ? "Log" : undefined} aria-label={collapsed ? "Log" : undefined} className={cn(item, collapsed && "justify-center px-0", props.logOpen && "bg-pressed")}>
          <TerminalIcon className="size-4 shrink-0" />
          {!collapsed && "Log"}
        </button>
        <button onClick={props.onCollapse} title={collapsed ? "Expand panel" : undefined} aria-label={collapsed ? "Expand panel" : undefined} className={cn(item, collapsed && "justify-center px-0")}>
          {collapsed ? <SidebarExpandIcon className="size-4 shrink-0" /> : <SidebarCollapseIcon className="size-4 shrink-0" />}
          {!collapsed && "Collapse panel"}
        </button>
      </div>
    </nav>
  )
}

/** A tool's page. The tools come one per pull request: until then, what the tool will do. */
function ToolPage({ tool, folder }: { tool: Tool; folder: Folder }) {
  return (
    <div className="grid h-full place-items-center overflow-auto px-6 py-10 text-center">
      <div className="flex max-w-md flex-col items-center">
        <tool.icon size={24} className="mb-3 size-8 text-muted-foreground" />
        <h1 className="text-xl font-semibold">{tool.title}</h1>
        <p className="mt-1 text-muted-foreground">{tool.summary}</p>
        <p className="mt-4">This tool is not built yet. It will work on the {countFonts(folder.fonts.length)} of this folder.</p>
        <div className="mt-4 text-xs text-muted-foreground">Same as</div>
        <div className="mt-1 flex flex-wrap justify-center gap-1.5">
          {tool.commands.map((c) => (
            <code key={c} className="rounded-sm border bg-muted px-1.5 py-0.5 font-mono text-xs">
              ftcli {c}
            </code>
          ))}
        </div>
      </div>
    </div>
  )
}

const LEVEL_CLASS: Record<LogEntry["level"], string> = {
  info: "",
  warning: "text-attention",
  error: "text-destructive",
}

/** What the tools did, newest last, under the open tool. */
function LogPanel(props: { log: LogEntry[]; onClear: () => void; onClose: () => void }) {
  // While it is open the log is read every second: a conversion or a fix writes it font by font,
  // and the rest of the page is read again only when the job ends. What the page read last wins
  // until the next reading (Clear, for one, shows at once).
  const [live, setLive] = useState<LogEntry[] | null>(null)
  useEffect(() => {
    setLive(null)
  }, [props.log])
  useEffect(() => {
    const timer = window.setInterval(() => {
      api.log().then(setLive, () => undefined)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])
  const log = live ?? props.log
  // Keep the newest entry in view. Scroll the list itself: scrollIntoView would also scroll the
  // page, and it returns a promise in recent Chromium (WebView2), which an effect must not return.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [log.length])
  return (
    // Primer's box: a grey header with the title in semibold and the X as in dialogs, then the
    // lines in 12 px monospace.
    <section className="flex h-[200px] shrink-0 flex-col border-t" aria-label="Log">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b bg-muted pr-1 pl-4">
        <h2 className="font-semibold">Log</h2>
        <Counter>{log.length}</Counter>
        <div className="flex-1" />
        <Button variant="invisible" onClick={props.onClear} disabled={!log.length}>
          <TrashIcon /> Clear
        </Button>
        <button
          onClick={props.onClose}
          aria-label="Close the log"
          className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring active:bg-invisible-active"
        >
          <XIcon className="size-4" />
        </button>
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-auto px-4 py-2 font-mono text-xs leading-5 select-text">
        {log.length === 0 && <div className="font-sans text-muted-foreground">Nothing yet.</div>}
        {log.map((e, i) => (
          <div key={i} className={cn("flex gap-3", LEVEL_CLASS[e.level])}>
            <span className="shrink-0 text-muted-foreground">{e.time}</span>
            <span className="break-all">{e.text}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
