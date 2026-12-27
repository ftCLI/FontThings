import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { SidebarCollapseIcon } from "@primer/octicons-react"
import { FontFilters, useFontGroups, useFontView } from "@/components/font-view"
import { FontCell, FontTable, useFontTable, type FontColumn, type FontTableState } from "@/components/font-table"
import { JobBar } from "@/components/job-bar"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { UndoRedo } from "@/components/undo-redo"
import { WriteDialog, type Missing } from "@/components/write-dialog"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { api, type FeaturesState, type FontFeatures, type FontFile, type Folder } from "@/lib/api"
import { cn } from "@/lib/utils"
import { message, outcome, plural } from "./common"
import { ComparePage, useComparison } from "./ComparePage"
import { CopyPage, noCopies, type CopyChoice } from "./CopyPage"
import { LanguagesPage } from "./LanguagesPage"
import { NamesPage } from "./NamesPage"

export type FeaturesPage = "copy" | "names" | "languages" | "compare"

/** What the pages of Features share: the fonts and their features, the panel, how a command runs. */
export type FeaturesPageProps = {
  /** What was read of a font. */
  read: (id: number) => FontFeatures
  table: FontTableState<FontFile>
  rows: FontFile[]
  /** The fonts a command goes to: the selected ones or, with none selected, those shown. */
  targets: number[]
  /** "selected" or "shown". */
  where: string
  clearFilters: () => void
  running: boolean
  panelOpen: boolean
  showPanel: (open: boolean) => void
  /** The text of the previews; empty, what changes in the font. */
  sample: string
  onSample: (text: string) => void
  /** The table, the panel, the footer and the dialog of a page. */
  frame: (page: PageFrame) => ReactNode
}

export type PageFrame = {
  /** The column of the page, after File. */
  column: Omit<FontColumn, "id" | "width" | "end">
  /** What the command does to a font: `off` when nothing (its file is grey). */
  cell: (font: FontFile) => { off: boolean; content: ReactNode }
  /** Esc in the table; false when there is nothing to leave. */
  onEscape: () => boolean
  panel: ReactNode
  footer: string
  /** The command of the page: its name and icon, and the dialog it opens. None: the page only shows. */
  command?: { label: string; icon: ReactNode; missing: Missing | null; title: string; copiesName: string; note?: ReactNode }
  onWrite?: (outputDir: string | null, reorderTables: boolean, stamp: boolean) => Promise<FeaturesState>
  /** The fonts were changed: what was chosen for them is done. */
  onDone?: () => void
}

/**
 * Features, in three pages: copies of the substitution features under another tag, for the
 * applications that don't support the original one; the names of the stylistic sets; the features
 * some languages are without. A fourth one compares the fonts of a family and changes nothing. The table shows what the command of the page does to each font
 * before it runs; each one is a step of Undo.
 */
export function FeaturesTool(props: { folder: Folder; onChanged: () => void; onShowLog: () => void; page: FeaturesPage; onPage: (page: string) => void; /** Before the filters: what another page puts there. */ mode?: ReactNode }) {
  const { folder, onChanged, onShowLog } = props
  const [state, setState] = useState<FeaturesState | null>(null)
  // Kept here, and not in the pages, so that what is chosen in one stays while another is open.
  const [copies, setCopies] = useState<CopyChoice>(noCopies)
  const [names, setNames] = useState<Record<string, string>>({})
  const [languages, setLanguages] = useState<Set<string>>(new Set())
  const [sample, setSample] = useState("")
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.features.panel-open") !== "0")
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.features.panel-open", open ? "1" : "0")
  }
  const [writeOpen, setWriteOpen] = useState(false)
  const [report, setReport] = useState<ReportMessage | null>(null)
  const view = useFontView()
  const running = Boolean(state?.job?.running)

  const call = useCallback(async (fn: () => Promise<FeaturesState>) => {
    try {
      const s = await fn()
      setState(s)
      return s
    } catch (e) {
      setReport({ text: message(e), error: true, undo: false })
      return null
    }
  }, [])

  // The features are read again with the folder: another tool may have written the fonts.
  useEffect(() => {
    void call(api.featuresState)
  }, [folder, call])

  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      const s = await api.featuresState()
      setState(s)
      if (!s.job?.running) onChanged()
    }, 250)
    return () => clearInterval(timer)
  }, [running, onChanged])

  // A command says how it went when its report comes, once: the state keeps the report after the bar is closed.
  const applying = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (!applying.current || !state?.report) return
    // Saved over the fonts: what was chosen is done, and isn't offered again.
    if (state.report.saved && state.report.overwrite) applying.current()
    applying.current = null
    setReport(outcome(state.report))
  }, [state])

  const travel = async (back: boolean) => {
    setReport(null)
    if (await call(back ? api.featuresUndo : api.featuresRedo)) onChanged()
  }

  const comparison = useComparison(folder, props.page === "compare" && !running, (e) => setReport({ text: message(e), error: true, undo: false }))
  const [differentOnly, setDifferentOnly] = useState(false)
  const different = props.page === "compare" && differentOnly ? comparison.different : null
  const shown = useMemo(() => folder.fonts.filter((f) => view.matches(f) && (!different || different.has(f.id))).sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true })), [folder.fonts, view.matches, different])
  const { groups, rows, fileOf } = useFontGroups(shown)
  const table = useFontTable({ all: folder.fonts, rows })

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">Reading the features…</div>

  const panelLabel = props.page === "compare" ? "Details" : "Options"
  const frame = (page: PageFrame) => (
    <div className="relative flex h-full min-h-0 flex-col">
      <div data-region="toolbar" className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        {props.mode}
        <FontFilters fonts={folder.fonts} group />
        <div className="flex-1" />
        {/* Compare only shows: nothing there to take back, and no options. */}
        {props.page !== "compare" && <UndoRedo undo={state.undo} redo={state.redo} disabled={running} onTravel={(back) => void travel(back)} narrow="max-[1439px]:hidden" />}
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label={panelLabel} title={props.page === "compare" ? "How the font differs from its family (Enter)" : "The options of the command (Enter)"} onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="max-[1199px]:hidden">{panelLabel}</span>
        </Button>
      </div>
      {state.job?.running && (
        <JobBar
          doing="Changing"
          job={state.job}
          stop={{ title: "Stop changing the fonts?", kept: "The fonts already saved stay, and Undo puts them back.", current: "The one being changed is finished first.", left: "{n} are not changed.", button: "Stop" }}
          onPause={(paused) => call(() => api.featuresPause(paused))}
          onStop={() => call(api.featuresCancel)}
        />
      )}

      <div className="flex min-h-0 flex-1">
        <FontTable
          table={table}
          columns={[
            { id: "file", title: "File", width: 260 },
            { id: "features", width: 420, end: true, ...page.column },
          ]}
          widthsKey="fontthings.features.widths"
          commands={
            page.command && (
              <Button variant="invisible" className="shrink-0" disabled={running} onClick={() => setWriteOpen(true)}>
                {page.command.icon} {page.command.label}…
              </Button>
            )
          }
          onEscape={page.onEscape}
          onOpen={() => showPanel(true)}
          groups={groups?.map((g) => ({ ...g, note: plural(g.fonts.length, "font") }))}
          cells={(f) => {
            const { off, content } = page.cell(f)
            return (
              <>
                <FontCell header className="flex min-w-0 items-center px-3">
                  <span className={cn("truncate", off && "text-muted-foreground")} title={f.file}>
                    {fileOf(f)}
                  </span>
                </FontCell>
                <FontCell className="flex min-w-0 items-center gap-1.5 self-stretch overflow-hidden px-3">
                  {typeof content === "string" ? (
                    <span className="truncate text-muted-foreground" title={content}>
                      {content}
                    </span>
                  ) : (
                    content
                  )}
                </FontCell>
              </>
            )
          }}
          empty={
            <>
              {folder.fonts.length ? "No font shown." : "The folder has no fonts."}{" "}
              {folder.fonts.length > 0 && (
                <button
                  className="text-primary hover:underline"
                  onClick={() => {
                    view.clearFilters()
                    setDifferentOnly(false)
                  }}
                >
                  Show every font
                </button>
              )}
            </>
          }
        />
        {panelOpen && page.panel}
      </div>

      <ReportBar report={report} onClose={() => setReport(null)} onUndo={state.undo ? () => void travel(true) : undefined} onShowLog={onShowLog} />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="truncate text-muted-foreground">{page.footer}</span>
        <div className="flex-1" />
        {page.command && (
          <Button variant="primary" disabled={running} onClick={() => setWriteOpen(true)}>
            {page.command.icon} {page.command.label}…
          </Button>
        )}
      </footer>

      {page.command && page.onWrite && (
        <WriteDialog
          open={writeOpen}
          onOpenChange={setWriteOpen}
          missing={page.command.missing}
          title={page.command.title}
          description="Undo puts the fonts written over back as they were."
          folder={folder.path}
          copiesName={page.command.copiesName}
          action={page.command.label}
          notes={(toFolder) => (
            <>
              {page.command?.note}
              {state.waiting > 0 && !toFolder && <Banner variant="warning">Edits wait for Write in {plural(state.waiting, "font")}: it puts them on top of these changes.</Banner>}
            </>
          )}
          onWrite={(outputDir, save) => {
            setWriteOpen(false)
            setReport(null)
            applying.current = page.onDone ?? null
            void call(() => page.onWrite!(outputDir, save.reorderTables, save.stamp)).then((s) => {
              // Refused: no report comes.
              if (!s) applying.current = null
            })
          }}
          onError={(text) => setReport({ text, error: true, undo: false })}
        />
      )}
    </div>
  )

  const targets = table.selectedIds.length ? table.selectedIds : rows.map((f) => f.id)
  const shared: FeaturesPageProps = {
    read: (id) => state.fonts[String(id)] ?? { features: [], taken: [], languages: [], error: "" },
    table,
    rows,
    targets,
    where: table.selectedIds.length ? "selected" : "shown",
    clearFilters: view.clearFilters,
    running,
    panelOpen,
    showPanel,
    sample,
    onSample: setSample,
    frame,
  }
  if (props.page === "names") return <NamesPage {...shared} edits={names} onEdits={setNames} />
  if (props.page === "languages") return <LanguagesPage {...shared} chosen={languages} onChosen={setLanguages} />
  if (props.page === "compare") return <ComparePage {...shared} fonts={folder.fonts} comparison={comparison} only={differentOnly} onOnly={setDifferentOnly} onNames={() => props.onPage("names")} />
  return <CopyPage {...shared} choice={copies} onChoice={setCopies} />
}
