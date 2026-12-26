import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ChevronLeftIcon, ChevronRightIcon, CopyIcon, ScreenFullIcon, SidebarCollapseIcon, TriangleDownIcon, XIcon } from "@primer/octicons-react"
import { FontFilters, useFontGroups, useFontView } from "@/components/font-view"
import { FontCell, FontTable, useFontTable } from "@/components/font-table"
import { ChoiceField, FormField } from "@/components/form-field"
import { JobBar } from "@/components/job-bar"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { UndoRedo } from "@/components/undo-redo"
import { WriteDialog, noFontShown, type Missing } from "@/components/write-dialog"
import { Badge, Counter } from "@/components/ui/badge"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuChoice, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { LabelGroup } from "@/components/ui/label-group"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { api, type FeaturesPreview, type FeaturesState, type FontFile, type Folder, type OutlinesReport } from "@/lib/api"
import { cn } from "@/lib/utils"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The features in words; the stylistic sets and the character variants are counted by nameOf. */
const NAMES: Record<string, string> = {
  aalt: "Access all alternates",
  c2sc: "Small caps from capitals",
  calt: "Contextual alternates",
  case: "Case-sensitive forms",
  ccmp: "Glyph composition",
  dlig: "Discretionary ligatures",
  dnom: "Denominators",
  frac: "Fractions",
  hist: "Historical forms",
  liga: "Standard ligatures",
  lnum: "Lining figures",
  locl: "Localized forms",
  numr: "Numerators",
  onum: "Old-style figures",
  ordn: "Ordinals",
  pnum: "Proportional figures",
  rvrn: "Required variation alternates",
  salt: "Stylistic alternates",
  sinf: "Scientific inferiors",
  smcp: "Small caps",
  subs: "Subscript",
  sups: "Superscript",
  swsh: "Swash",
  titl: "Titling",
  tnum: "Tabular figures",
  zero: "Slashed zero",
}
const SETS = Array.from({ length: 20 }, (_, i) => `ss${String(i + 1).padStart(2, "0")}`)
const isSet = (tag: string) => SETS.includes(tag)
const nameOf = (tag: string) => NAMES[tag] ?? (isSet(tag) ? `Stylistic set ${Number(tag.slice(2))}` : /^cv\d\d$/.test(tag) ? `Character variant ${Number(tag.slice(2))}` : "Other feature")
/** Why a tag typed can't be one. */
const tagProblem = (tag: string) => (/^[\x21-\x7e]{1,4}$/.test(tag) ? null : "A tag has up to 4 characters: letters without accents and numbers.")

/**
 * Features: the substitution features of the fonts, and a copy of them under another tag for the
 * applications that don't support the original one. The table shows what the copy does to each
 * font before it runs; each one is a step of Undo.
 */
export function FeaturesTool(props: { folder: Folder; onChanged: () => void; onShowLog: () => void }) {
  const { folder, onChanged, onShowLog } = props
  const [state, setState] = useState<FeaturesState | null>(null)
  const [old, setOld] = useState<string[]>([])
  // The tag chosen or typed; null is the first set free in all the fonts.
  const [target, setTarget] = useState<string | null>(null)
  const [other, setOther] = useState(false)
  const [uiName, setUiName] = useState("")
  const [removeOld, setRemoveOld] = useState(false)
  // The text of the preview; empty, what the features change in the font.
  const [sample, setSample] = useState("")
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.features.panel-open") !== "0")
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.features.panel-open", open ? "1" : "0")
  }
  const [writeOpen, setWriteOpen] = useState(false)
  const [report, setReport] = useState<ReportMessage | null>(null)
  const [width, setWidth] = usePanelWidth("fontthings.features.panel")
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

  // A copy says how it went when its report comes, once: the state keeps the report after the bar is closed.
  const applying = useRef(false)
  useEffect(() => {
    if (!applying.current || !state?.report) return
    applying.current = false
    setReport(outcome(state.report))
    // Copied: the table shows the features of the fonts, with the new one, and doesn't offer to copy them again to the next free set.
    if (state.report.saved && state.report.overwrite) setOld([])
  }, [state])

  const travel = async (back: boolean) => {
    setReport(null)
    if (await call(back ? api.featuresUndo : api.featuresRedo)) onChanged()
  }

  const shown = useMemo(() => folder.fonts.filter(view.matches).sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true })), [folder.fonts, view.matches])
  const { groups, rows, fileOf } = useFontGroups(shown)
  const table = useFontTable({ all: folder.fonts, rows })
  const targets = table.selectedIds.length ? table.selectedIds : rows.map((f) => f.id)
  const where = table.selectedIds.length ? "selected" : "shown"

  const tagsOf = (id: number) => (state?.fonts[String(id)]?.features ?? []).map((f) => f.tag)
  /** How many of the fonts have each feature, and the names those give it. */
  const counts = new Map<string, { fonts: number; names: Set<string> }>()
  /** The sets of GPOS: not free, though the copy can't take them. */
  const positioned = new Set(targets.flatMap((id) => state?.fonts[String(id)]?.taken ?? []))
  for (const id of targets)
    for (const f of state?.fonts[String(id)]?.features ?? []) {
      const c = counts.get(f.tag) ?? { fonts: 0, names: new Set<string>() }
      c.fonts++
      if (f.name) c.names.add(f.name)
      counts.set(f.tag, c)
    }
  const present = [...counts.keys()].sort()
  // Proposed: the first stylistic set that none of these fonts has, so that it is the same in all of them.
  const free = SETS.find((t) => !counts.has(t) && !positioned.has(t))
  const auto = target === null
  const tag = target ?? free ?? ""
  const takenIn = counts.get(tag)?.fonts ?? 0

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">Reading the features…</div>

  /** What the copy does to a font: the features copied, or why nothing. */
  const effectOf = (id: number): { from: string[]; reason?: string } => {
    const tags = tagsOf(id)
    const error = state.fonts[String(id)]?.error
    if (error) return { from: [], reason: `Its features can't be read: ${error}` }
    const from = old.filter((t) => tags.includes(t))
    if (!tags.length) return { from: [], reason: "No substitution features" }
    if (!from.length) return { from, reason: `Without ${old.join(" and ")}` }
    if (!tag || (other && tagProblem(tag))) return { from: [], reason: other ? "The new tag is missing" : "No set is free in all the fonts" }
    if (tags.includes(tag)) return { from: [], reason: `Already has ${tag}` }
    return { from }
  }
  const changing = old.length ? targets.filter((id) => effectOf(id).from.length) : []
  const missing: Missing | null = !old.length
    ? { title: "No feature is chosen", text: "Choose the features to copy: the menu lists those of the fonts.", action: panelOpen ? undefined : { label: "Show the options", run: () => showPanel(true) } }
    : !targets.length
      ? noFontShown(view.clearFilters)
      : other && tagProblem(tag)
        ? { title: "The new tag is missing", text: tagProblem(tag) }
      : !tag
        ? { title: "No stylistic set is free", text: `Each of the 20 sets is taken in at least one of the ${plural(targets.length, "font")} ${where}. Select the fonts of one family, or choose the set to use in New tag.` }
      : !changing.length
        ? { title: "Nothing to copy", text: `None of the ${plural(targets.length, "font")} ${where} has ${old.join(" or ")} without already having ${tag}.` }
        : null
  const toggle = (t: string) => setOld(old.includes(t) ? old.filter((o) => o !== t) : [...old, t].sort())

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div data-region="toolbar" className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <FontFilters fonts={folder.fonts} group />
        <div className="flex-1" />
        <UndoRedo undo={state.undo} redo={state.redo} disabled={running} onTravel={(back) => void travel(back)} narrow="max-[1439px]:hidden" />
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Options" title="What to copy, and under which tag (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="max-[1199px]:hidden">Options</span>
        </Button>
      </div>
      {state.job?.running && (
        <JobBar
          doing="Copying"
          job={state.job}
          stop={{ title: "Stop copying?", kept: "The fonts already saved stay, and Undo puts them back.", current: "The one being changed is finished first.", left: "{n} are not changed.", button: "Stop" }}
          onPause={(paused) => call(() => api.featuresPause(paused))}
          onStop={() => call(api.featuresCancel)}
        />
      )}

      <div className="flex min-h-0 flex-1">
        <FontTable
          table={table}
          columns={[
            { id: "file", title: "File", width: 260 },
            old.length
              ? {
                  id: "features",
                  width: 420,
                  end: true,
                  tip: "What the copy does to each font. Esc shows the features again",
                  title: (
                    <span className="flex min-w-0 items-center gap-1 text-foreground">
                      <span className="truncate">What changes</span>
                      <Button
                        variant="invisible"
                        size="sm"
                        className="-my-1 px-1.5 text-muted-foreground"
                        aria-label="Show the features"
                        title="Choose no feature, and show those of each font again (Esc)"
                        onClick={(e) => {
                          e.stopPropagation()
                          setOld([])
                        }}
                      >
                        <XIcon />
                      </Button>
                    </span>
                  ),
                }
              : { id: "features", title: "Features", width: 420, end: true, tip: "The substitution features of each font (GSUB). Click one to copy it" },
          ]}
          widthsKey="fontthings.features.widths"
          commands={
            <Button variant="invisible" className="shrink-0" disabled={running} onClick={() => setWriteOpen(true)}>
              <CopyIcon /> Copy features…
            </Button>
          }
          onEscape={() => {
            if (!old.length) return false
            setOld([])
            return true
          }}
          onOpen={() => showPanel(true)}
          groups={groups?.map((g) => ({ ...g, note: plural(g.fonts.length, "font") }))}
          cells={(f) => {
            const effect = effectOf(f.id)
            return (
              <>
                <FontCell header className="flex min-w-0 items-center px-3">
                  <span className={cn("truncate", old.length > 0 && !effect.from.length && "text-muted-foreground")} title={f.file}>
                    {fileOf(f)}
                  </span>
                </FontCell>
                <FontCell className="flex min-w-0 items-center gap-1.5 self-stretch overflow-hidden px-3">
                  {!old.length ? (
                    tagsOf(f.id).length ? (
                      <LabelGroup
                        labels={(state.fonts[String(f.id)]?.features ?? []).map((t) => ({
                          id: t.tag,
                          text: t.tag,
                          variant: "secondary",
                          title: `${nameOf(t.tag)}${t.name ? ` (${t.name})` : ""}. Copy it`,
                          onSelect: () => {
                            setOld([t.tag])
                            showPanel(true)
                          },
                        }))}
                      />
                    ) : (
                      <span className="truncate text-muted-foreground" title={effect.reason}>
                        {effect.reason}
                      </span>
                    )
                  ) : effect.reason ? (
                    <span className="truncate text-muted-foreground" title={effect.reason}>
                      {effect.reason}
                    </span>
                  ) : (
                    <>
                      <span className="truncate">{effect.from.join(" + ")}</span>
                      <span className="text-muted-foreground">→</span>
                      <Badge variant="attention">{tag}</Badge>
                      {removeOld ? (
                        <span className="truncate text-muted-foreground">{effect.from.join(" and ")} removed</span>
                      ) : (
                        effect.from.length < old.length && <span className="truncate text-muted-foreground">without {old.filter((t) => !effect.from.includes(t)).join(" and ")}</span>
                      )}
                    </>
                  )}
                </FontCell>
              </>
            )
          }}
          empty={
            <>
              {folder.fonts.length ? "No font shown." : "The folder has no fonts."}{" "}
              {folder.fonts.length > 0 && (
                <button className="text-primary hover:underline" onClick={view.clearFilters}>
                  Show every font
                </button>
              )}
            </>
          }
        />
        {panelOpen && (
          <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label="Copy features">
            <PanelResizer width={width} onResize={setWidth} />
            <div className="flex shrink-0 items-start gap-2 border-b px-4 pt-3 pb-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold">Copy features</h2>
                <p className="text-xs text-muted-foreground">Under another tag, for the apps that don't support the original. Word, for one, has the stylistic sets but not the small caps of the font.</p>
              </div>
              <Button variant="invisible" size="sm" className="px-1.5 text-muted-foreground" aria-label="Close" title="Close the panel" onClick={() => showPanel(false)}>
                <XIcon />
              </Button>
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-y-auto p-4">
              <FormField as="div" className="grid-cols-[minmax(0,1fr)]" label="Features to copy" help="Several become one: Word turns on one stylistic set at a time.">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button className="w-full justify-between">
                      <span className={cn("min-w-0 truncate font-normal", !old.length && "text-muted-foreground")}>{old.length ? old.map((t) => `${nameOf(t)} (${t})`).join(", ") : "Choose…"}</span>
                      <TriangleDownIcon />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="max-h-96 w-(--radix-dropdown-menu-trigger-width) overflow-y-auto">
                    {present.map((t) => (
                      <DropdownMenuChoice key={t} multiple checked={old.includes(t)} onSelect={() => toggle(t)}>
                        <span className="w-9 shrink-0 text-muted-foreground">{t}</span>
                        {/* The name the fonts give it, when they all give the same: a set can be another thing in each family. */}
                        <span className="truncate" title={[...counts.get(t)!.names].join(", ") || undefined}>
                          {counts.get(t)!.names.size === 1 ? [...counts.get(t)!.names][0] : nameOf(t)}
                        </span>
                        {counts.get(t)!.names.size > 1 && <span className="shrink-0 text-xs text-muted-foreground">{counts.get(t)!.names.size} names</span>}
                        <Counter className="ml-auto">{counts.get(t)!.fonts}</Counter>
                      </DropdownMenuChoice>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </FormField>

              <FormField as="div" className="grid-cols-[minmax(0,1fr)]" label="New tag" help={other ? undefined : !tag ? "Each set is taken in at least one of these fonts: select one family, or choose a set." : takenIn ? `${plural(counts.get(tag)!.fonts, "font has", "fonts have")} it already: ${counts.get(tag)!.fonts === 1 ? "it stays" : "they stay"} as ${counts.get(tag)!.fonts === 1 ? "it is" : "they are"}.` : `Free in ${targets.length === 1 ? "the font" : `all the ${targets.length} fonts`} ${where}.`}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button className="w-full justify-between">
                      <span className="min-w-0 truncate font-normal">{other ? "Other" : auto ? (tag ? `First free set (${tag})` : "No set is free") : `${nameOf(tag)} (${tag})`}</span>
                      <TriangleDownIcon />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="max-h-96 w-(--radix-dropdown-menu-trigger-width) overflow-y-auto">
                    <DropdownMenuChoice
                      checked={auto && !other}
                      onSelect={() => {
                        setOther(false)
                        setTarget(null)
                      }}
                    >
                      <span className="w-9 shrink-0 text-muted-foreground">{free}</span>
                      <span className="truncate">First free set</span>
                    </DropdownMenuChoice>
                    <DropdownMenuSeparator />
                    {SETS.map((t) => (
                      <DropdownMenuChoice
                        key={t}
                        checked={!other && !auto && t === tag}
                        onSelect={() => {
                          setOther(false)
                          setTarget(t)
                        }}
                      >
                        <span className="w-9 shrink-0 text-muted-foreground">{t}</span>
                        <span className="truncate">{nameOf(t)}</span>
                        {(counts.has(t) || positioned.has(t)) && <span className="ml-auto text-xs text-muted-foreground">{counts.has(t) ? `taken in ${plural(counts.get(t)!.fonts, "font")}` : "taken by positioning"}</span>}
                      </DropdownMenuChoice>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuChoice checked={other} onSelect={() => {
                        setOther(true)
                        setTarget("")
                      }}>
                      Other…
                    </DropdownMenuChoice>
                  </DropdownMenuContent>
                </DropdownMenu>
                {other && <Input className="mt-1" autoFocus maxLength={4} value={target ?? ""} aria-label="Tag" placeholder="salt" onChange={(e) => setTarget(e.target.value)} />}
                {other && <span className={cn("text-xs", target && tagProblem(target) ? "text-destructive" : "text-muted-foreground")}>{(target && tagProblem(target)) || "Up to 4 characters."}</span>}
              </FormField>

              {isSet(tag) && (
                <FormField label="Name shown" help={`Apps such as InDesign show it in the place of "${nameOf(tag)}". Empty: no name.`}>
                  <Input value={uiName} placeholder={old.length ? old.map(nameOf)[0] : "Small caps"} onChange={(e) => setUiName(e.target.value)} />
                </FormField>
              )}

              <ChoiceField
                control={<Checkbox className="mt-0.5" checked={removeOld} onCheckedChange={(v) => setRemoveOld(v === true)} />}
                label={old.length === 1 ? "Remove the original feature" : "Remove the original features"}
                help="Only the copy stays."
              />
              {removeOld && <Banner variant="warning">{lost(old)}</Banner>}

              {old.length > 0 && table.focused && <Preview font={table.focused} fonts={rows} onFont={table.setFocusId} tags={old.filter((t) => tagsOf(table.focused!.id).includes(t))} asked={old} tag={other && tagProblem(tag) ? "" : tag} sample={sample} onSample={setSample} />}
            </div>
          </aside>
        )}
      </div>

      <ReportBar report={report} onClose={() => setReport(null)} onUndo={state.undo ? () => void travel(true) : undefined} onShowLog={onShowLog} />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="truncate text-muted-foreground">{old.length ? (changing.length ? `${plural(changing.length, "font")} to change of ${targets.length} ${where}` : `Nothing to copy in the ${plural(targets.length, "font")} ${where}`) : "Choose the features to copy"}</span>
        <div className="flex-1" />
        <Button variant="primary" disabled={running} onClick={() => setWriteOpen(true)}>
          <CopyIcon /> Copy features…
        </Button>
      </footer>

      <WriteDialog
        open={writeOpen}
        onOpenChange={setWriteOpen}
        missing={missing}
        title={`Copy ${old.join(" and ")} to ${tag} in ${plural(changing.length, "font")}`}
        description="Undo puts the fonts written over back as they were."
        folder={folder.path}
        copiesName="features"
        action="Copy features"
        notes={(copies) => (
          <>
            {removeOld && <Banner variant="warning">{lost(old)}</Banner>}
            {state.waiting > 0 && !copies && <Banner variant="warning">Edits wait for Write in {plural(state.waiting, "font")}: it puts them on top of these changes.</Banner>}
          </>
        )}
        onWrite={(outputDir, save) => {
          setWriteOpen(false)
          setReport(null)
          applying.current = true
          void call(() => api.featuresApply(old, tag, isSet(tag) ? uiName : "", removeOld, changing, outputDir, save.reorderTables, save.stamp)).then((s) => {
            // Refused: no report comes.
            if (!s) applying.current = false
          })
        }}
        onError={(text) => setReport({ text, error: true, undo: false })}
      />
    </div>
  )
}

/** What removing the features takes away from the applications that support them. */
function lost(tags: string[]) {
  if (!tags.length) return "The apps that support the original features, such as InDesign, will no longer find them in these fonts."
  const names = tags.map((t) => `${nameOf(t)} (${t})`).join(" and ")
  return `The apps that support ${names}, such as InDesign, will no longer find ${tags.length === 1 ? "it" : "them"} in these fonts. Documents that use ${tags.length === 1 ? "it" : "them"} change.`
}

/** How a copy went, in a line. */
function outcome(report: OutlinesReport): ReportMessage {
  const parts = [report.saved ? `${report.saved} of ${plural(report.total, "font")} changed` : "Nothing to change"]
  if (report.cancelled) parts.push("stopped")
  if (report.failed) parts.push(`${report.failed} failed`)
  return { text: parts.join(" · "), error: report.failed > 0, undo: report.saved > 0 && report.overwrite }
}

type PreviewProps = {
  font: FontFile
  fonts: FontFile[]
  onFont: (id: number) => void
  /** The features to copy that the font has, and all of them. */
  tags: string[]
  asked: string[]
  tag: string
  sample: string
  onSample: (text: string) => void
}

/** What the features change in the font clicked, or a text typed: without them and with the new one on; a double click shows it large. */
function Preview(props: PreviewProps) {
  const { font, sample } = props
  const [drawn, setDrawn] = useState<FeaturesPreview | null>(null)
  const [large, setLarge] = useState(false)
  const key = props.tags.join(",")
  useEffect(() => {
    let live = true
    if (!key) return setDrawn(null)
    api
      .featuresDraw(font.id, sample, key.split(","))
      .then((d) => live && setDrawn(d))
      .catch(() => live && setDrawn(null))
    return () => {
      live = false
    }
  }, [font, sample, key])
  const more = drawn ? drawn.lines.length > 1 : false
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 border-t pt-4">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 font-semibold">Preview</h3>
        <Button variant="invisible" size="sm" className="-my-1 px-1.5 text-muted-foreground" aria-label="Enlarge the preview" title="Enlarge the preview (or double click on it)" onClick={() => setLarge(true)}>
          <ScreenFullIcon />
        </Button>
      </div>
      <SampleField {...props} drawn={drawn} />
      <div className="cursor-zoom-in rounded-md border p-3" title="Double click to enlarge" onDoubleClick={() => setLarge(true)}>
        <Drawn {...props} drawn={drawn} lines={1} />
        {more && <p className="mt-2 text-xs text-muted-foreground">Enlarge it to see more.</p>}
      </div>
      <PreviewDialog {...props} open={large} onOpenChange={setLarge} drawn={drawn} />
    </div>
  )
}

/** The text of the preview: empty, it is what the features change in the font. */
function SampleField(props: PreviewProps & { drawn: FeaturesPreview | null }) {
  const { sample, drawn } = props
  const help = sample ? (
    <span className="text-xs text-muted-foreground">
      <button type="button" className="text-primary hover:underline" onClick={() => props.onSample("")}>
        Show what changes
      </button>{" "}
      in {props.font.file}
    </span>
  ) : drawn?.count ? (
    `${plural(drawn.count, "character or combination changes", "characters or combinations change")} in ${props.font.file}.`
  ) : (
    props.font.file
  )
  return (
    <FormField label="Text" as="div" help={help}>
      <Input value={sample} aria-label="Text of the preview" placeholder="What changes in this font" onChange={(e) => props.onSample(e.target.value)} />
    </FormField>
  )
}

/** The preview as large as the window lets it be. The arrows go to the font before and after, in the order of the table. */
function PreviewDialog(props: PreviewProps & { open: boolean; onOpenChange: (open: boolean) => void; drawn: FeaturesPreview | null }) {
  const { font, fonts, drawn } = props
  const at = fonts.findIndex((f) => f.id === font.id)
  const go = (by: number) => {
    const next = at < 0 ? undefined : fonts[at + by]
    if (next) props.onFont(next.id)
  }
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        className="sm:max-w-none"
        style={{ width: "min(calc(100vw - 2rem), 60rem)" }}
        onKeyDown={(e) => {
          if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.target instanceof HTMLInputElement) return
          e.preventDefault()
          go(e.key === "ArrowLeft" ? -1 : 1)
        }}
      >
        <DialogHeader>
          <DialogTitle>{font.file}</DialogTitle>
          <DialogDescription>{props.asked.map((t) => `${nameOf(t)} (${t})`).join(" and ")}</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <SampleField {...props} drawn={drawn} />
          <Drawn {...props} drawn={drawn} large />
          {drawn?.more && <p className="text-xs text-muted-foreground">Only the first lines are shown: type a text to see others.</p>}
        </DialogBody>
        <DialogFooter className="items-center">
          <span className="flex-1 text-xs text-muted-foreground">
            Font {at + 1} of {fonts.length} shown
          </span>
          <Button disabled={at <= 0} title="The font before (Left arrow)" onClick={() => go(-1)}>
            <ChevronLeftIcon /> Previous
          </Button>
          <Button disabled={at < 0 || at >= fonts.length - 1} title="The font after (Right arrow)" onClick={() => go(1)}>
            Next <ChevronRightIcon />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The lines of a preview, each without the features and with the new one, at the same size; or why there is nothing to draw. */
function Drawn(props: PreviewProps & { drawn: FeaturesPreview | null; lines?: number; large?: boolean }) {
  const { drawn, large } = props
  const why = !props.tags.length
    ? `This font doesn't have ${props.asked.join(" or ")}.`
    : !drawn
      ? "Drawing…"
      : !drawn.lines.length
        ? "No character changes by itself: the font may already have these forms, or they depend on the text around. Type a text to try."
        : null
  if (why || !drawn) return <p className="text-xs text-muted-foreground">{why}</p>
  const lines = drawn.lines.slice(0, props.lines)
  return (
    <div className="grid gap-4">
      {lines.map((line, i) => {
        const width = Math.max(line.before.width, line.after.width, 1)
        const same = line.before.ids.join() === line.after.ids.join()
        return (
          <div key={i} className="grid gap-2">
            {(["before", "after"] as const).map((side) => {
              const d = line[side]
              return (
                <div key={side} className="grid gap-1">
                  {(i === 0 || line.language) && (
                    <span className="text-xs text-muted-foreground">
                      {side === "before" ? "Now" : `With ${props.tag || "the copy"} on`}
                      {line.language && ` (language ${line.language})`}
                    </span>
                  )}
                  <svg viewBox={`0 ${-d.upm} ${width} ${d.upm * 1.35}`} className={cn("w-full fill-foreground", large ? "max-h-20" : "max-h-14")} preserveAspectRatio="xMinYMid meet" aria-hidden>
                    {d.glyphs.map(([path, x, y], n) => (
                      <path key={n} d={path} transform={`translate(${x} ${-y}) scale(1 -1)`} />
                    ))}
                  </svg>
                </div>
              )
            })}
            {same && <span className="text-xs text-muted-foreground">These features change nothing in this text.</span>}
          </div>
        )
      })}
    </div>
  )
}
