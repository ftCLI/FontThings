import { useEffect, useMemo, useState } from "react"
import { AlertIcon, BrowserIcon, DeviceDesktopIcon, DeviceMobileIcon, DownloadIcon, LinkExternalIcon, SidebarCollapseIcon, SyncIcon, XIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ChoiceField, FormField } from "@/components/form-field"
import { MissingDialog } from "@/components/write-dialog"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import { Select } from "@/components/ui/select"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { api, type Folder, type SpecimenExported, type SpecimenExportOptions, type SpecimenState } from "@/lib/api"
import { cn } from "@/lib/utils"

/** The sections of the web page (ids of its `sections` setting), with what each shows. */
const SECTIONS: Record<string, { title: string; hint: string }> = {
  tester: { title: "Type tester", hint: "Editable text, size, leading, tracking, axes, features" },
  styles: { title: "Styles", hint: "Every font of the family, a click tries it" },
  waterfall: { title: "Waterfall", hint: "The sample from 96 to 12 px" },
  text: { title: "Text", hint: "Paragraphs at 20, 16 and 12 px" },
  glyphs: { title: "Glyphs", hint: "The characters by Unicode block, and the glyph view" },
  features: { title: "OpenType features", hint: "Each feature with a sample, on and off" },
  languages: { title: "Languages", hint: "The languages the characters cover" },
  info: { title: "Information", hint: "Designer, version, license from the name table" },
}
const SAMPLE = "Sphinx of black quartz, judge my vow"
const fileName = (file: string) => file.split("/").pop() ?? file
/** Where the last Export of a folder went: Update looks there for specimens older than the fonts. */
const folderKey = (path: string) => `fontthings.specimen.folder:${path}`

export function SpecimenTool({ folder, onShowLog }: { folder: Folder; onShowLog: () => void }) {
  const [state, setState] = useState<SpecimenState | null>(null)
  const [family, setFamily] = useState(() => localStorage.getItem("fontthings.specimen.family") ?? "")
  const [off, setOff] = useState<Set<number>>(new Set())
  const [sections, setSections] = useState<string[]>([])
  const [sample, setSample] = useState("")
  const [theme, setTheme] = useState<"light" | "dark">("light")
  const [device, setDevice] = useState<"desktop" | "phone">("desktop")
  const [page, setPage] = useState<{ family: string; url: string | null } | null>(null)
  const [building, setBuilding] = useState(false)
  const [buildError, setBuildError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [noFonts, setNoFonts] = useState(false)
  const [report, setReport] = useState<ReportMessage | null>(null)
  const [exported, setExported] = useState<SpecimenExported[]>([])
  const [updating, setUpdating] = useState(false)
  const [width, setWidth] = usePanelWidth("fontthings.specimen.panel")
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.specimen.panel-open") !== "0")
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.specimen.panel-open", open ? "1" : "0")
  }

  useEffect(() => {
    void api.specimenState().then((s) => {
      setState(s)
      setSections((now) => (now.length ? now : s.sections))
    })
  }, [folder])

  // The specimens exported before, in the folder of the last Export: those older than the fonts.
  const exportFolder = state ? (localStorage.getItem(folderKey(folder.path)) ?? state.folder) : null
  const readExported = (where: string) => {
    void api
      .specimenExported(where)
      .then((r) => setExported(r.specimens))
      .catch(() => setExported([]))
  }
  useEffect(() => {
    if (exportFolder) readExported(exportFolder)
  }, [exportFolder, folder])

  const families = state?.families ?? []
  const current = families.find((f) => f.name === family) ?? families[0]
  const name = current?.name ?? ""
  const fonts = useMemo(() => (current ? current.fonts.map((id) => folder.fonts[id]).filter(Boolean) : []), [current, folder.fonts])
  const shown = fonts.filter((f) => !off.has(f.id))

  // The page of the family: built when asked (it can take a while), then only its address
  // changes. A page built before, and still current, shows at once.
  const [asked, setAsked] = useState<string | null>(null)
  useEffect(() => {
    if (!name) return
    let stale = false
    const build = asked === name
    setBuildError(null)
    if (build) setBuilding(true)
    api
      .specimenPreview(name, build)
      .then((r) => {
        if (!stale) setPage({ family: name, url: r.url })
      })
      .catch((e: unknown) => {
        if (!stale) setBuildError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (stale) return
        setBuilding(false)
        if (build) setAsked(null)
      })
    return () => {
      stale = true
    }
  }, [name, folder, asked])
  const buildPreview = () => setAsked(name)

  const query = new URLSearchParams({ theme, sections: sections.join(","), sample: sample.trim() || SAMPLE, fonts: shown.map((f) => fileName(f.file)).join("/") })
  const src = page && page.family === name && page.url ? `${page.url}?${query}` : null
  const waiting = page !== null && page.family === name && !page.url
  const chooseFamily = (value: string) => {
    setFamily(value)
    setOff(new Set())
    localStorage.setItem("fontthings.specimen.family", value)
  }
  const toggle = (id: string, on: boolean) => setSections((state?.sections ?? []).filter((s) => (s === id ? on : sections.includes(s))))

  const outdated = exported.filter((e) => e.outdated)
  const mine = outdated.filter((e) => e.family === name)
  const update = async (items: SpecimenExported[]) => {
    if (!exportFolder) return
    setUpdating(true)
    setReport(null)
    try {
      const r = await api.specimenUpdate(
        exportFolder,
        items.map((e) => e.name),
      )
      setReport({ text: `${r.outcome} in ${exportFolder}`, error: false })
    } catch (e) {
      setReport({ text: `Not updated: ${e instanceof Error ? e.message : String(e)}`, error: true })
    } finally {
      setUpdating(false)
      readExported(exportFolder)
    }
  }

  if (!state) return null
  if (!families.length) return <div className="p-6 text-muted-foreground">The folder has no fonts.</div>

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div data-region="toolbar" className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
            <Select className="w-56 min-w-0 shrink" value={name} onChange={(e) => chooseFamily(e.target.value)} aria-label="Family">
              {families.map((f) => (
                <option key={f.name}>{f.name}</option>
              ))}
            </Select>
            <div className="flex-1" />
            <div className="segmented" role="radiogroup" aria-label="Width of the preview">
              {(
                [
                  ["desktop", "Desktop", DeviceDesktopIcon],
                  ["phone", "Phone", DeviceMobileIcon],
                ] as const
              ).map(([id, label, Icon]) => (
                // In a narrow window the buttons of the toolbar keep only their icon.
                <button key={id} role="radio" aria-checked={device === id} data-on={device === id} aria-label={label} title={`The preview as wide as a ${id}`} onClick={() => setDevice(id)}>
                  <span>
                    <Icon />
                    <span data-text={label} className="max-[1439px]:hidden">
                      {label}
                    </span>
                  </span>
                </button>
              ))}
            </div>
            <Button disabled={!src} aria-label="Open in browser" title="Open the preview in the browser" onClick={() => src && void api.specimenOpen(src)}>
              <LinkExternalIcon /> <span className="max-[1439px]:hidden">Open in browser</span>
            </Button>
            <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Options" title="The fonts, the text, the sections and the theme of the specimen" onClick={() => showPanel(!panelOpen)}>
              <SidebarCollapseIcon className="-scale-x-100" /> <span className="max-[1439px]:hidden">Options</span>
            </Button>
          </div>
          {outdated.length > 0 && (
            <div className="flex items-center gap-2 border-b border-attention-border bg-attention-muted px-4 py-2">
              <AlertIcon className="shrink-0 text-attention" />
              <span className="min-w-0 flex-1 truncate" title={exportFolder ?? undefined}>
                {mine.length > 0
                  ? `The specimen of ${name} exported in ${exportFolder} is older than its fonts.`
                  : `${outdated.length} exported ${outdated.length === 1 ? "specimen is" : "specimens are"} older than ${outdated.length === 1 ? "its" : "their"} fonts (${[...new Set(outdated.map((e) => e.family))].join(", ")}).`}
              </span>
              {mine.length > 0 && (
                <Button size="sm" disabled={updating} title="Export it again, with the options it was exported with" onClick={() => void update(mine)}>
                  {updating ? <SyncIcon className="animate-spin" /> : <SyncIcon />} Update
                </Button>
              )}
              {outdated.length > mine.length && (
                <Button size="sm" disabled={updating} title="Export again every specimen older than its fonts, each with its options" onClick={() => void update(outdated)}>
                  {updating && mine.length === 0 ? <SyncIcon className="animate-spin" /> : null} Update all ({outdated.length})
                </Button>
              )}
            </div>
          )}
          <div className="relative min-h-0 flex-1 overflow-auto bg-muted p-4">
            {buildError ? (
              <div className="mx-auto mt-8 flex max-w-xl items-start gap-2 rounded-md border border-danger-border bg-danger-muted p-4">
                <AlertIcon className="mt-0.5 shrink-0 text-destructive" />
                <span className="select-text">The specimen could not be built: {buildError}</span>
              </div>
            ) : src ? (
              <iframe key={page?.url} title={`${name} specimen`} src={src} className={cn("mx-auto block h-full rounded-md border bg-background", device === "phone" ? "w-[390px]" : "w-full")} />
            ) : waiting && !building ? (
              <div className="mx-auto mt-16 flex max-w-md flex-col items-center gap-3 text-center">
                <BrowserIcon size={24} className="text-muted-foreground" />
                <h3 className="text-base font-semibold">Preview of {name}</h3>
                <p className="text-muted-foreground">
                  The page is built from the font files, with the outlines of every glyph: for a large family it can take a while. Export doesn't need it.
                </p>
                <Button onClick={buildPreview}>
                  <SyncIcon /> Build the preview
                </Button>
              </div>
            ) : null}
            {building && (
              <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-muted-foreground">
                <SyncIcon className="animate-spin" /> Building the specimen of {name}…
              </div>
            )}
          </div>
        </div>
        {panelOpen && (
          <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label="Specimen">
            <PanelResizer width={width} onResize={setWidth} />
            <div className="flex shrink-0 items-start gap-2 border-b px-4 pt-3 pb-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold">Specimen</h2>
                <p className="text-xs text-muted-foreground">The web page of the family, as Export saves it</p>
              </div>
              <Button variant="invisible" size="sm" className="px-1.5 text-muted-foreground" aria-label="Close" title="Close the panel" onClick={() => showPanel(false)}>
                <XIcon />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              <p className="text-muted-foreground">
                It changes here as you choose. It shows the font files: edits waiting for Write are not in it until they are written.
              </p>

              <section className="mt-4 border-t pt-4">
                <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Fonts</h3>
                <div className="grid gap-1.5">
                  {fonts.map((f) => (
                    <label key={f.id} className="flex items-center gap-2.5" title={f.file}>
                      <Checkbox
                        checked={!off.has(f.id)}
                        onCheckedChange={(v) => {
                          const next = new Set(off)
                          if (v === true) next.delete(f.id)
                          else next.add(f.id)
                          setOff(next)
                        }}
                      />
                      <span className="min-w-0 flex-1 truncate">{f.style}</span>
                      <span className="text-xs text-muted-foreground">{f.format}</span>
                    </label>
                  ))}
                </div>
              </section>

              <section className="mt-4 border-t pt-4">
                <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Sample text</h3>
                <Input value={sample} onChange={(e) => setSample(e.target.value)} placeholder={SAMPLE} aria-label="Sample text" />
                <p className="mt-1 text-xs text-muted-foreground">Used by the tester, Styles and the waterfall (and the styles of the PDF). Visitors can type their own.</p>
              </section>

              <section className="mt-4 border-t pt-4">
                <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Sections</h3>
                <div className="grid gap-2">
                  {state.sections.map((id) => (
                    <ChoiceField
                      key={id}
                      control={<Checkbox className="mt-0.5" checked={sections.includes(id)} onCheckedChange={(v) => toggle(id, v === true)} />}
                      label={SECTIONS[id]?.title ?? id}
                      help={id === "languages" && !state.languages ? "Needs Hyperglot: install foundrytools-cli[specimen]" : SECTIONS[id]?.hint}
                    />
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">For the web page: the PDF has all its sections.</p>
              </section>

              <section className="mt-4 border-t pt-4">
                <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Page</h3>
                <div className="flex items-center gap-3">
                  <span className="flex-1">Theme</span>
                  <div className="segmented" role="radiogroup" aria-label="Theme of the page">
                    {(["light", "dark"] as const).map((t) => (
                      <button key={t} role="radio" aria-checked={theme === t} data-on={theme === t} onClick={() => setTheme(t)}>
                        <span>
                          <span data-text={t === "light" ? "Light" : "Dark"}>{t === "light" ? "Light" : "Dark"}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">The one the page opens with: visitors can switch.</p>
              </section>
            </div>
          </aside>
        )}
      </div>

      <ReportBar report={report} onClose={() => setReport(null)} onShowLog={onShowLog} log="always" />
      {/* The command of the tool is at the bottom right, as in the other tools. */}
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground" title={exportFolder ?? undefined}>
          {shown.length} of {fonts.length} {fonts.length === 1 ? "font" : "fonts"} of {name} in the specimen
          {exportFolder ? ` · Export saves in ${exportFolder}` : ""}
        </span>
        <div className="flex-1" />
        <Button variant="primary" onClick={() => (shown.length ? setExporting(true) : setNoFonts(true))}>
          <DownloadIcon /> Export…
        </Button>
      </footer>
      <MissingDialog
        missing={
          noFonts
            ? {
                title: "No font is chosen",
                text: `Check at least one font of ${name} in the Fonts list of the panel: the specimen shows the fonts checked.`,
                action: { label: `Choose ${fonts.length === 1 ? "the font" : `all ${fonts.length} fonts`}`, run: () => setOff(new Set()) },
              }
            : null
        }
        onClose={() => setNoFonts(false)}
      />
      <ExportDialog
        open={exporting}
        onOpenChange={setExporting}
        state={state}
        family={name}
        fontIds={shown.map((f) => f.id)}
        base={{ sections, sample_text: sample.trim() || SAMPLE, theme }}
        folder={exportFolder ?? state.folder}
        onDone={(t, where) => {
          setReport(t)
          if (where) localStorage.setItem(folderKey(folder.path), where)
          void api.specimenState().then(setState)
          if (where) readExported(where)
        }}
      />
    </div>
  )
}

type Base = Pick<SpecimenExportOptions, "sections" | "sample_text" | "theme">

function ExportDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  state: SpecimenState
  family: string
  fontIds: number[]
  base: Base
  /** Where the last Export went (the default folder the first time). */
  folder: string
  onDone: (report: ReportMessage, folder?: string) => void
}) {
  const { state } = props
  const [web, setWeb] = useState(true)
  const [pdf, setPdf] = useState(false)
  const [folder, setFolder] = useState(props.folder)
  const [subset, setSubset] = useState(false)
  const [obfuscate, setObfuscate] = useState(false)
  const [glyphView, setGlyphView] = useState(true)
  const [zip, setZip] = useState(false)
  const [perFont, setPerFont] = useState(false)
  const [running, setRunning] = useState(false)
  useEffect(() => {
    setFolder(props.folder)
  }, [props.folder])

  const nothing = !web && !(pdf && state.pdf)
  // Export asked with nothing to save: the choice says so, the button stays.
  const [asked, setAsked] = useState(false)
  const run = async () => {
    setRunning(true)
    try {
      const where = folder.trim() || state.folder
      const r = await api.specimenExport(props.family, props.fontIds, where, {
        ...props.base,
        web,
        pdf: pdf && state.pdf,
        glyph_view: glyphView,
        subset,
        obfuscate_names: obfuscate,
        zip,
        per_font: perFont,
      })
      const what = [web && "the web page", pdf && state.pdf && "the PDF"].filter(Boolean).join(" and ")
      const of = perFont ? `of each of the ${props.fontIds.length} fonts` : `of ${props.family}`
      props.onDone({ text: `Saved ${what} ${of} in ${r.folder}`, error: false }, where)
      props.onOpenChange(false)
    } catch (e) {
      props.onDone({ text: `Not saved: ${e instanceof Error ? e.message : String(e)}`, error: true })
    } finally {
      setRunning(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={(open) => !running && props.onOpenChange(open)}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Export the specimen of {props.family}</DialogTitle>
          <DialogDescription>
            {props.fontIds.length} {props.fontIds.length === 1 ? "font" : "fonts"}, {perFont ? "each in a folder named after its file" : "in a folder named after the family"}. The font files are not changed.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-3">
          <div className="grid gap-2">
            <span className="font-semibold">What to save</span>
            <ChoiceField control={<Checkbox className="mt-0.5" checked={web} disabled={running} onCheckedChange={(v) => setWeb(v === true)} />} label="Web page" help="index.html and the fonts in WOFF2, ready for any web host." />
            <ChoiceField control={<Checkbox className="mt-0.5" checked={pdf && state.pdf} disabled={running || !state.pdf} onCheckedChange={(v) => setPdf(v === true)} />} label="PDF" help={state.pdf ? "A technical document: glyph map, features, character sets, tables, vertical metrics." : "Needs Typst: install foundrytools-cli[specimen]"} disabled={!state.pdf} title={state.pdf ? undefined : "Needs Typst: install foundrytools-cli[specimen]"} />
            {asked && nothing && (
              <span role="alert" className="text-xs text-destructive">
                Choose the web page{state.pdf ? ", the PDF or both" : ""}: there is nothing to save.
              </span>
            )}
          </div>
          <div className="grid gap-2 border-t pt-3">
            <span className="font-semibold">Specimens</span>
            <ChoiceField control={<Radio className="mt-0.5" name="specimen-groups" checked={!perFont} disabled={running} onChange={() => setPerFont(false)} />} label="One for the family" help="Every style in one page and one PDF; the glyphs, features and tables of the PDF are those of the regular style." title="ftcli utils build-specimen" />
            <ChoiceField control={<Radio className="mt-0.5" name="specimen-groups" checked={perFont} disabled={running} onChange={() => setPerFont(true)} />} label="One per font" help="A page and a PDF for each font chosen, in a folder named after its file." title="ftcli utils build-specimen --per-font" />
          </div>
          <FormField label="Folder" className="border-t pt-3">
            <div className="flex gap-2">
              <Input className="font-mono text-xs" value={folder} disabled={running} onChange={(e) => setFolder(e.target.value)} aria-label="Folder" />
              <Button
                disabled={running}
                onClick={async () => {
                  const picked = await api.pickOutputFolder()
                  if (picked) setFolder(picked)
                }}
              >
                Browse…
              </Button>
            </div>
          </FormField>
          <div className={cn("grid gap-2 border-t pt-3", !web && "opacity-60")}>
            <span className="font-semibold">Fonts of the web page</span>
            <ChoiceField control={<Radio className="mt-0.5" name="specimen-fonts" checked={!subset} disabled={running || !web} onChange={() => setSubset(false)} />} label="Whole fonts" help="Every glyph shows, and anyone can save the WOFF2 from the page." />
            <ChoiceField control={<Radio className="mt-0.5" name="specimen-fonts" checked={subset} disabled={running || !web} onChange={() => setSubset(true)} />} label="Only what the page shows" help="Subset to the characters of the page and the glyphs their features reach; typed text outside them falls back." />
            <ChoiceField control={<Checkbox className="mt-0.5" checked={obfuscate} disabled={running || !web} onCheckedChange={(v) => setObfuscate(v === true)} />} label="Hide the names" help="As ft2wf --obfuscate-names: a font saved from the page can't be installed with its name." title="ftcli converter ft2wf --obfuscate-names" />
            <ChoiceField control={<Checkbox className="mt-0.5" checked={glyphView} disabled={running || !web} onCheckedChange={(v) => setGlyphView(v === true)} />} label="Glyph view" help="The outlines of every glyph: points, components, anchors. Without it the page is about four times lighter." title="ftcli utils build-specimen --no-glyph-view, when off" />
          </div>
          <ChoiceField
            className="border-t pt-3"
            control={<Checkbox className="mt-0.5" checked={zip} disabled={running} onCheckedChange={(v) => setZip(v === true)} />}
            label={perFont ? "Also save each one as a ZIP" : "Also save it as a ZIP"}
          />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button disabled={running}>Cancel</Button>
          </DialogClose>
          <Button variant="primary" disabled={running} onClick={() => (nothing ? setAsked(true) : void run())}>
            {running ? (
              <>
                <SyncIcon className="animate-spin" /> Exporting…
              </>
            ) : (
              "Export"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
