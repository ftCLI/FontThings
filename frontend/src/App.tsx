import { useCallback, useEffect, useRef, useState } from "react"
import { ChevronDown, FolderOpen, Monitor, Moon, PanelLeftClose, PanelLeftOpen, SquareTerminal, Sun, Trash2, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { AppIcon } from "@/components/app-icon"
import { api, isBrowserMode, ready, type Folder, type LogEntry, type Snapshot } from "@/lib/api"
import { setThemeMode, themeMode, type ThemeMode } from "@/lib/theme"
import { cn } from "@/lib/utils"
import { SECTIONS, TOOLS, toolById, type Tool, type ToolId } from "@/tools"
import { FixTool } from "@/tools/FixTool"
import { FontsTool } from "@/tools/FontsTool"
import { InfoTool } from "@/tools/InfoTool"
import { NamingTool } from "@/tools/NamingTool"

const stored = (key: string) => localStorage.getItem(`fontthings.${key}`)
const store = (key: string, value: string) => localStorage.setItem(`fontthings.${key}`, value)

export default function App() {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tool, setTool] = useState<ToolId>(() => toolById(stored("tool") ?? "")?.id ?? "fonts")
  useEffect(() => {
    store("tool", tool)
  }, [tool])
  const [collapsed, setCollapsed] = useState(() => stored("sidebar") === "collapsed")
  useEffect(() => {
    store("sidebar", collapsed ? "collapsed" : "open")
  }, [collapsed])
  const [logOpen, setLogOpen] = useState(false)
  /** A slot in the header, after the tool's name: a tool with pages puts its tabs there. */
  const [toolNav, setToolNav] = useState<HTMLElement | null>(null)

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

  /** Opens a folder; with a tool, that tool is shown once the folder is open. */
  const open = async (recursive: boolean, then?: ToolId) => {
    const s = await run(() => api.pickFolder(recursive))
    if (s?.folder && then) setTool(then)
  }
  const openPath = (path: string, recursive: boolean) => run(() => api.open(path, recursive))
  // For the tools: the folder changed (fonts written), or something failed.
  const refresh = useCallback(() => {
    api.snapshot().then(setSnap, (e) => setError(String(e)))
  }, [])
  const showError = useCallback((message: string) => setError(message), [])
  const showLog = useCallback(() => setLogOpen(true), [])

  const folder = snap?.folder ?? null
  const current = toolById(tool) ?? TOOLS[0]

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-3 border-b px-4">
        <AppIcon className="size-7 shrink-0" />
        <div className="flex min-w-0 items-center gap-2 text-[15px]">
          <span className="font-semibold">FontThings</span>
          {folder && (
            <>
              <span className="text-muted-foreground">/</span>
              <span className="truncate">{current.title}</span>
            </>
          )}
        </div>
        {folder && <div ref={setToolNav} className="flex min-w-0 self-stretch" />}
        <div className="flex-1" />
        <ThemeSwitch />
        {folder && (
          <>
            <span className="flex min-w-0 max-w-[18rem] items-center gap-1.5 px-1" title={folder.path}>
              <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{folder.name}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">· {countFonts(folder.fonts.length)}</span>
            </span>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => run(api.close)} title="Close this folder and go back to the start screen">
              <X /> Close folder
            </Button>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={busy}>
              Open folder… <ChevronDown className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => open(false)}>Open folder…</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open(true)}>Open folder and subfolders…</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {!folder ? (
        <div className="min-h-0 flex-1 overflow-auto">
          {!loading && <StartScreen busy={busy} error={error} onOpen={open} onOpenPath={openPath} />}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <Sidebar current={tool} badges={{ fix: folder.fixes_needed || 0 }} collapsed={collapsed} logOpen={logOpen} onPick={setTool} onCollapse={() => setCollapsed(!collapsed)} onLog={() => setLogOpen(!logOpen)} />
          <main className="flex min-w-0 flex-1 flex-col">
            {error && (
              <div className="flex items-center gap-2 border-b border-destructive/30 bg-destructive/5 px-4 py-2 text-destructive">
                <span className="flex-1 select-text">{error}</span>
                <Button variant="ghost" size="sm" onClick={() => setError(null)} aria-label="Dismiss">
                  <X />
                </Button>
              </div>
            )}
            {folder.errors.length > 0 && (
              <details className="mx-4 mt-3 rounded-md border border-destructive/30 px-3 py-1.5 text-xs text-destructive">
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
              {current.id === "fonts" ? (
                <FontsTool folder={folder} busy={busy} onReload={() => run(api.reload)} />
              ) : current.id === "fix" ? (
                <FixTool folder={folder} onChanged={refresh} onError={showError} />
              ) : current.id === "naming" ? (
                <NamingTool folder={folder} nav={toolNav} onChanged={refresh} onShowLog={showLog} />
              ) : current.id === "info" ? (
                <InfoTool folder={folder} nav={toolNav} onChanged={refresh} onShowLog={showLog} />
              ) : (
                <ToolPage tool={current} folder={folder} />
              )}
            </div>
            {logOpen && <LogPanel log={snap?.log ?? []} onClear={() => run(api.clearLog)} onClose={() => setLogOpen(false)} />}
          </main>
        </div>
      )}
    </div>
  )
}

const countFonts = (n: number) => `${n} font${n === 1 ? "" : "s"}`

function StartScreen(props: {
  busy: boolean
  error: string | null
  onOpen: (recursive: boolean, then?: ToolId) => void
  onOpenPath: (path: string, recursive: boolean) => void
}) {
  const [path, setPath] = useState("")
  return (
    <div className="mx-auto flex min-h-full max-w-[1000px] flex-col items-center justify-center px-6 py-10 text-center">
      <FolderOpen className="mb-3 size-9 text-muted-foreground" strokeWidth={1.5} />
      <h1 className="text-[22px] font-semibold">Open a fonts folder</h1>
      <p className="mt-2 text-muted-foreground">
        Every tool works on the fonts of the open folder.
        <br />
        Nothing is written to the fonts until you apply or write.
      </p>
      <div className="mt-5 flex gap-2">
        <Button size="lg" disabled={props.busy} onClick={() => props.onOpen(false)}>
          Open folder…
        </Button>
        <Button size="lg" variant="outline" disabled={props.busy} onClick={() => props.onOpen(true)}>
          Open folder and subfolders…
        </Button>
      </div>
      {isBrowserMode() && (
        // Browser mode has no folder dialog: the path is typed.
        <form
          className="mt-3 flex w-[28rem] gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (path.trim()) props.onOpenPath(path.trim(), false)
          }}
        >
          <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="Folder path (browser mode)" />
          <Button type="submit" variant="outline" disabled={props.busy || !path.trim()}>
            Open
          </Button>
        </form>
      )}
      {props.error && <p className="mt-3 text-destructive select-text">{props.error}</p>}
      <div className="mt-8 grid w-full grid-cols-5 gap-3 text-left">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            disabled={props.busy}
            onClick={() => props.onOpen(false, t.id)}
            title={`Open a folder and start with ${t.title}`}
            className="rounded-md border px-3.5 py-3 text-left outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex items-center gap-2 font-medium">
              <t.icon className="size-4 shrink-0" strokeWidth={1.75} />
              {t.title}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">{t.summary}</div>
          </button>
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
  onCollapse: () => void
  onLog: () => void
}) {
  const { collapsed } = props
  const item = "flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
  return (
    <nav className={cn("flex shrink-0 flex-col border-r bg-background", collapsed ? "w-[52px]" : "w-[208px]")} aria-label="Tools">
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
        {SECTIONS.map((s) => (
          <div key={s.title} className="mb-3">
            {collapsed ? (
              <div className="mx-2 mb-1.5 border-t first:hidden" />
            ) : (
              <div className="px-2.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{s.title}</div>
            )}
            {s.tools.map((t) => (
              <button
                key={t.id}
                onClick={() => props.onPick(t.id)}
                title={collapsed ? t.title : undefined}
                aria-current={props.current === t.id ? "page" : undefined}
                className={cn(item, collapsed && "justify-center px-0", "relative", props.current === t.id && "bg-accent font-medium")}
              >
                {props.current === t.id && <span className="absolute top-1.5 bottom-1.5 -left-2 w-[3px] rounded-r bg-tab" />}
                <t.icon className="size-4 shrink-0" strokeWidth={1.75} />
                {!collapsed && <span className="flex-1 truncate text-left">{t.title}</span>}
                {!!props.badges[t.id] &&
                  (collapsed ? (
                    <span className="absolute top-1 right-1.5 size-2 rounded-full bg-[#d4a72c]" />
                  ) : (
                    <Badge variant="attention" className="px-1.5 tabular-nums">
                      {props.badges[t.id]}
                    </Badge>
                  ))}
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="border-t px-2 py-2">
        <button onClick={props.onLog} title={collapsed ? "Log" : undefined} className={cn(item, collapsed && "justify-center px-0", props.logOpen && "bg-pressed")}>
          <SquareTerminal className="size-4 shrink-0" strokeWidth={1.75} />
          {!collapsed && "Log"}
        </button>
        <button onClick={props.onCollapse} title={collapsed ? "Expand panel" : undefined} className={cn(item, collapsed && "justify-center px-0")}>
          {collapsed ? <PanelLeftOpen className="size-4 shrink-0" strokeWidth={1.75} /> : <PanelLeftClose className="size-4 shrink-0" strokeWidth={1.75} />}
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
        <tool.icon className="mb-3 size-8 text-muted-foreground" strokeWidth={1.5} />
        <h1 className="text-lg font-semibold">{tool.title}</h1>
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
  warning: "text-[#9a6700] dark:text-[#d29922]",
  error: "text-destructive",
}

/** What the tools did, newest last, under the open tool. */
function LogPanel(props: { log: LogEntry[]; onClear: () => void; onClose: () => void }) {
  // Keep the newest entry in view. Scroll the list itself: scrollIntoView would also scroll the
  // page, and it returns a promise in recent Chromium (WebView2), which an effect must not return.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [props.log.length])
  return (
    <section className="flex h-[200px] shrink-0 flex-col border-t" aria-label="Log">
      <div className="flex h-9 items-center gap-2 border-b px-4">
        <span className="font-medium">Log</span>
        <span className="text-xs text-muted-foreground tabular-nums">{props.log.length}</span>
        <div className="flex-1" />
        <Button variant="ghost" size="sm" onClick={props.onClear} disabled={!props.log.length}>
          <Trash2 /> Clear
        </Button>
        <Button variant="ghost" size="sm" onClick={props.onClose} aria-label="Close the log">
          <X />
        </Button>
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-auto px-4 py-2 font-mono text-xs leading-5 select-text">
        {props.log.length === 0 && <div className="font-sans text-muted-foreground">Nothing yet.</div>}
        {props.log.map((e, i) => (
          <div key={i} className={cn("flex gap-3", LEVEL_CLASS[e.level])}>
            <span className="shrink-0 text-muted-foreground">{e.time}</span>
            <span className="break-all">{e.text}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

const THEMES: [ThemeMode, string, typeof Sun][] = [
  ["system", "System", Monitor],
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
]

/** Light, dark or as the system: three small buttons joined in one frame. */
function ThemeSwitch() {
  const [mode, setMode] = useState<ThemeMode>(themeMode)
  return (
    <div className="flex h-8 overflow-hidden rounded-md border" role="radiogroup" aria-label="Theme">
      {THEMES.map(([value, label, Icon]) => (
        <button
          key={value}
          role="radio"
          aria-checked={mode === value}
          title={`${label} theme`}
          onClick={() => {
            setThemeMode(value)
            setMode(value)
          }}
          className={cn(
            "grid w-8 place-items-center text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            mode === value && "bg-pressed text-foreground",
          )}
        >
          <Icon className="size-4" />
        </button>
      ))}
    </div>
  )
}
