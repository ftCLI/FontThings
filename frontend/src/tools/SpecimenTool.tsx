import { useEffect, useMemo, useState } from "react"
import { AlertIcon, BrowserIcon, DeviceDesktopIcon, DeviceMobileIcon, DownloadIcon, LinkExternalIcon, SyncIcon, XIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import { Select } from "@/components/ui/select"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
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

type Toast = { text: string; error: boolean }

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
  const [toast, setToast] = useState<Toast | null>(null)
  const [exported, setExported] = useState<SpecimenExported[]>([])
  const [updating, setUpdating] = useState(false)
  const [width, setWidth] = usePanelWidth("fontthings.specimen.panel")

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

  useEffect(() => {
    if (!toast || toast.error) return
    const timer = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(timer)
  }, [toast])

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
    try {
      const r = await api.specimenUpdate(
        exportFolder,
        items.map((e) => e.name),
      )
      setToast({ text: `${r.outcome} in ${exportFolder}`, error: false })
    } catch (e) {
      setToast({ text: `Not updated: ${e instanceof Error ? e.message : String(e)}`, error: true })
    } finally {
      setUpdating(false)
      readExported(exportFolder)
    }
  }

  if (!state) return null
  if (!families.length) return <div className="p-6 text-muted-foreground">The folder has no fonts.</div>

  return (
    <div className="relative flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          <Select className="w-56" value={name} onChange={(e) => chooseFamily(e.target.value)} aria-label="Family">
            {families.map((f) => (
              <option key={f.name}>{f.name}</option>
            ))}
          </Select>
          <span className="truncate text-muted-foreground">
            {shown.length} of {fonts.length} fonts
          </span>
          <div className="flex-1" />
          <div className="segmented" role="radiogroup" aria-label="Width of the preview">
            {(
              [
                ["desktop", "Desktop", DeviceDesktopIcon],
                ["phone", "Phone", DeviceMobileIcon],
              ] as const
            ).map(([id, label, Icon]) => (
              <button key={id} role="radio" aria-checked={device === id} data-on={device === id} onClick={() => setDevice(id)}>
                <span>
                  <Icon />
                  <span data-text={label}>{label}</span>
                </span>
              </button>
            ))}
          </div>
          <Button disabled={!src} title="Open the preview in the browser" onClick={() => src && void api.specimenOpen(src)}>
            <LinkExternalIcon /> Open in browser
          </Button>
          <Button variant="primary" disabled={!shown.length} title={shown.length ? undefined : "Choose at least one font"} onClick={() => setExporting(true)}>
            <DownloadIcon /> Export…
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
      <aside className="relative max-w-[50%] shrink-0 border-l" style={{ width }} aria-label="Specimen">
        <PanelResizer width={width} onResize={setWidth} />
        <div className="h-full overflow-y-auto px-5 py-4">
          <h2 className="text-base font-semibold">Specimen</h2>
          <p className="mt-1 text-muted-foreground">
            The web page of the family, as Export saves it: it changes here as you choose. It shows the font files: edits waiting in Fonts are not in it until they are written.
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
                <label key={id} className="flex items-start gap-2.5">
                  <Checkbox className="mt-0.5" checked={sections.includes(id)} onCheckedChange={(v) => toggle(id, v === true)} />
                  <span className="min-w-0">
                    {SECTIONS[id]?.title ?? id}
                    <span className="block text-xs text-muted-foreground">
                      {id === "languages" && !state.languages ? "Needs Hyperglot: install foundrytools-cli[specimen]" : SECTIONS[id]?.hint}
                    </span>
                  </span>
                </label>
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
      <ExportDialog
        open={exporting}
        onOpenChange={setExporting}
        state={state}
        family={name}
        fontIds={shown.map((f) => f.id)}
        base={{ sections, sample_text: sample.trim() || SAMPLE, theme }}
        folder={exportFolder ?? state.folder}
        onDone={(t, where) => {
          setToast(t)
          if (where) localStorage.setItem(folderKey(folder.path), where)
          void api.specimenState().then(setState)
          if (where) readExported(where)
        }}
      />
      {toast && (
        <div
          role="status"
          className={cn(
            "absolute bottom-6 left-1/2 z-50 flex max-w-xl -translate-x-1/2 items-center gap-3 rounded-md px-4 py-2 shadow-[var(--floating-shadow)]",
            toast.error ? "bg-danger-emphasis text-white" : "bg-bar text-white",
          )}
        >
          <span className="select-text">{toast.text}</span>
          <button
            className="shrink-0 rounded-sm font-semibold underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-white"
            onClick={() => {
              setToast(null)
              onShowLog()
            }}
          >
            Show log
          </button>
          {toast.error && (
            <button onClick={() => setToast(null)} aria-label="Close">
              <XIcon className="size-4" />
            </button>
          )}
        </div>
      )}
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
  onDone: (toast: Toast, folder?: string) => void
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

  const nothing = !web && !pdf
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
            <label className="flex items-start gap-2.5">
              <Checkbox className="mt-0.5" checked={web} disabled={running} onCheckedChange={(v) => setWeb(v === true)} />
              <span>
                Web page
                <span className="block text-xs text-muted-foreground">index.html and the fonts in WOFF2, ready for any web host.</span>
              </span>
            </label>
            <label className="flex items-start gap-2.5" title={state.pdf ? undefined : "Needs Typst: install foundrytools-cli[specimen]"}>
              <Checkbox className="mt-0.5" checked={pdf && state.pdf} disabled={running || !state.pdf} onCheckedChange={(v) => setPdf(v === true)} />
              <span className={cn(!state.pdf && "text-muted-foreground")}>
                PDF
                <span className="block text-xs text-muted-foreground">
                  {state.pdf ? "A technical document: glyph map, features, character sets, tables, vertical metrics." : "Needs Typst: install foundrytools-cli[specimen]"}
                </span>
              </span>
            </label>
          </div>
          <div className="grid gap-2 border-t pt-3">
            <span className="font-semibold">Specimens</span>
            <label className="flex items-start gap-2.5" title="ftcli utils build-specimen">
              <Radio className="mt-0.5" name="specimen-groups" checked={!perFont} disabled={running} onChange={() => setPerFont(false)} />
              <span>
                One for the family
                <span className="block text-xs text-muted-foreground">Every style in one page and one PDF; the glyphs, features and tables of the PDF are those of the regular style.</span>
              </span>
            </label>
            <label className="flex items-start gap-2.5" title="ftcli utils build-specimen --per-font">
              <Radio className="mt-0.5" name="specimen-groups" checked={perFont} disabled={running} onChange={() => setPerFont(true)} />
              <span>
                One per font
                <span className="block text-xs text-muted-foreground">A page and a PDF for each font chosen, in a folder named after its file.</span>
              </span>
            </label>
          </div>
          <label className="grid gap-1 border-t pt-3">
            <span className="font-semibold">Folder</span>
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
          </label>
          <div className={cn("grid gap-2 border-t pt-3", !web && "opacity-60")}>
            <span className="font-semibold">Fonts of the web page</span>
            <label className="flex items-start gap-2.5">
              <Radio className="mt-0.5" name="specimen-fonts" checked={!subset} disabled={running || !web} onChange={() => setSubset(false)} />
              <span>
                Whole fonts
                <span className="block text-xs text-muted-foreground">Every glyph shows, and anyone can save the WOFF2 from the page.</span>
              </span>
            </label>
            <label className="flex items-start gap-2.5">
              <Radio className="mt-0.5" name="specimen-fonts" checked={subset} disabled={running || !web} onChange={() => setSubset(true)} />
              <span>
                Only what the page shows
                <span className="block text-xs text-muted-foreground">Subset to the characters of the page and the glyphs their features reach; typed text outside them falls back.</span>
              </span>
            </label>
            <label className="flex items-start gap-2.5" title="ftcli converter ft2wf --obfuscate-names">
              <Checkbox className="mt-0.5" checked={obfuscate} disabled={running || !web} onCheckedChange={(v) => setObfuscate(v === true)} />
              <span>
                Hide the names
                <span className="block text-xs text-muted-foreground">As ft2wf --obfuscate-names: a font saved from the page can't be installed with its name.</span>
              </span>
            </label>
            <label className="flex items-start gap-2.5" title="ftcli utils build-specimen --no-glyph-view, when off">
              <Checkbox className="mt-0.5" checked={glyphView} disabled={running || !web} onCheckedChange={(v) => setGlyphView(v === true)} />
              <span>
                Glyph view
                <span className="block text-xs text-muted-foreground">The outlines of every glyph: points, components, anchors. Without it the page is about four times lighter.</span>
              </span>
            </label>
          </div>
          <label className="flex items-center gap-2.5 border-t pt-3">
            <Checkbox checked={zip} disabled={running} onCheckedChange={(v) => setZip(v === true)} />
            {perFont ? "Also save each one as a ZIP" : "Also save it as a ZIP"}
          </label>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button disabled={running}>Cancel</Button>
          </DialogClose>
          <Button variant="primary" disabled={running || nothing} title={nothing ? "Choose the web page, the PDF or both" : undefined} onClick={() => void run()}>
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
