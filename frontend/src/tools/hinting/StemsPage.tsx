import { useCallback, useEffect, useMemo, useState } from "react"
import { ChevronLeftIcon, ChevronRightIcon, TriangleDownIcon } from "@primer/octicons-react"
import { useFontView } from "@/components/font-view"
import { PendingFooter, PendingUndoRedo, usePending } from "@/components/pending"
import { ReportBar } from "@/components/report-bar"
import { Toolbar } from "@/components/toolbar"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select } from "@/components/ui/select"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { api, type Folder, type StemsChoice, type StemsState } from "@/lib/api"
import { message } from "@/tools/features/common"
import { FontPicker } from "@/tools/fonts/GlyphsPage"
import type { Sample } from "./preview"
import { StemsView } from "./StemsView"
import { startFrom } from "./stems"
import { ZonesView } from "./ZonesView"

type Tab = "stems" | "zones"
const TAB = "fontthings.stems.tab"
/** What was measured, of which font and of which of its glyphs. */
type Loaded = { id: number; whole: boolean; curves: boolean; data: StemsState }

/**
 * Zones and stems of a PostScript font, chosen with a click on what its glyphs measure: how wide
 * their stems are (two histograms) and where they end (the zones). A font at a time, with no list
 * of the files. It opens with the values of the font; what is chosen waits for the shared Write.
 */
export function StemsPage(props: { folder: Folder; onShowLog: () => void }) {
  const { folder } = props
  const view = useFontView()
  const waiting = usePending()
  const { version, refresh: readPending } = waiting
  const fonts = useMemo(
    () => folder.fonts.filter((f) => f.outlines === "PostScript" && !f.variable).sort((a, b) => a.family.localeCompare(b.family) || a.file.localeCompare(b.file, undefined, { numeric: true })),
    [folder.fonts],
  )
  const font = fonts.find((f) => f.id === view.focusId) ?? fonts[0] ?? null
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem(TAB) === "zones" ? "zones" : "stems"))
  const [whole, setWhole] = useState(false)
  const [curves, setCurves] = useState(false)
  // Until something is chosen in a font, the switch is only of the page.
  const [hint, setHint] = useState<boolean | null>(null)
  const [sample, setSample] = useState<Sample>({ text: "Hamburgefonstiv", size: 14 })
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const id = font?.id

  useEffect(() => {
    if (id === undefined) return
    let live = true
    api.stemsState(id, whole, curves).then(
      (data) => live && data && setLoaded({ id, whole, curves, data }),
      (e) => live && setError(message(e)),
    )
    return () => {
      live = false
    }
  }, [id, whole, curves, version, folder])

  const data = loaded && loaded.id === id ? loaded.data : null
  const measuring = Boolean(loaded && loaded.id === id && (loaded.whole !== whole || loaded.curves !== curves))
  const busy = waiting.running || measuring
  const again = data ? (data.changed ? data.choice.hint : (hint ?? data.choice.hint)) : true

  const choose = useCallback(
    (choice: StemsChoice) => {
      if (id === undefined || busy) return
      setError(null)
      // Drawn at once; what it means (the problems, what waits) comes with the answer.
      setLoaded((l) => (l && l.id === id ? { ...l, data: { ...l.data, choice } } : l))
      api.stemsChoose(id, choice, whole, curves).then(
        (chosen) => {
          setLoaded((l) => (l && l.id === id ? { ...l, data: { ...l.data, ...chosen } } : l))
          readPending()
        },
        (e) => setError(message(e)),
      )
    },
    [id, whole, curves, busy, readPending],
  )

  if (!font)
    return (
      <div className="grid h-full place-items-center p-8">
        <div className="grid max-w-lg justify-items-center gap-2 text-center">
          <h2 className="text-base font-semibold">No static PostScript font in this folder</h2>
          <p className="text-muted-foreground">Zones and stems are values of the PostScript fonts (OTF, and the WOFF and WOFF2 made from them). The TrueType ones are hinted by Commands, which needs none. Make static fonts from a variable one with Variable fonts.</p>
        </div>
      </div>
    )

  const at = fonts.indexOf(font)
  const go = (by: number) => view.setFocusId(fonts[at + by].id)
  const pick = (next: StemsChoice) => choose({ ...next, hint: again })
  const from = (values: StemsChoice | null, what: Tab | "both") => data && pick(startFrom(data.choice, values, what))
  const pickTab = (t: Tab) => {
    setTab(t)
    localStorage.setItem(TAB, t)
  }
  const empty = data && !data.changed && data.now.std_h === null && data.now.std_v === null && !data.now.zones.length
  const left = folder.fonts.length - fonts.length
  // What is wrong in the font itself is no mistake of who looks at it, and a font with nothing has a notice of its own.
  const problems = !data || empty ? [] : data.problems.map((p) => ({ ...p, stops: p.stops && data.changed }))
  const sharedProps = data && { data, problems, choice: data.choice, disabled: busy, onChoose: pick }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar>
        <FontPicker fonts={fonts} font={font} onPick={view.setFocusId} />
        <div className="-ml-1 flex">
          <Button variant="invisible" className="px-2" disabled={at === 0} aria-label="Previous font" title="Previous font" onClick={() => go(-1)}>
            <ChevronLeftIcon />
          </Button>
          <Button variant="invisible" className="px-2" disabled={at === fonts.length - 1} aria-label="Next font" title="Next font" onClick={() => go(1)}>
            <ChevronRightIcon />
          </Button>
        </div>
        <SegmentedControl
          aria-label="What to choose"
          value={tab}
          onChange={pickTab}
          segments={[
            { value: "stems", label: "Stems" },
            { value: "zones", label: "Zones" },
          ]}
        />
        <Select className="min-w-44 shrink" value={whole ? "all" : "letters"} onChange={(e) => setWhole(e.target.value === "all")} aria-label="Glyphs measured" title="The glyphs measured: the letters and the figures say how the font is drawn, all of them can take some seconds">
          <option value="letters">Letters and figures</option>
          <option value="all">All glyphs</option>
        </Select>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button disabled={!data || busy} title="Take the values measured, or those the font has">
              Start from <TriangleDownIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>Start from</DropdownMenuLabel>
            <DropdownMenuItem disabled={!data?.found} onSelect={() => from(data!.found, tab)}>
              {tab === "stems" ? "Measured stems" : "Measured zones"}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!data?.found} onSelect={() => from(data!.found, "both")}>
              Measured zones and stems
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => from(data!.now, tab)}>{tab === "stems" ? "Stems in the font" : "Zones in the font"}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => from(null, tab)}>{tab === "stems" ? "No stems" : "No zones"}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ToggleSwitch
          className="ml-2"
          checked={again}
          disabled={!data || busy}
          title="The hints of the glyphs were made for the old values: Write makes them again with the new ones"
          onCheckedChange={(on) => {
            setHint(on)
            if (data?.changed) choose({ ...data.choice, hint: on })
          }}
        >
          Hint the glyphs again
        </ToggleSwitch>
        <div className="flex-1" />
        <PendingUndoRedo disabled={measuring} />
      </Toolbar>
      {empty && (
        <Banner
          flush
          actions={
            data.found && (
              <Button disabled={busy} onClick={() => from(data.found, "both")}>
                Start from the measured values
              </Button>
            )
          }
        >
          This font has no zones nor stems: without them it can't be hinted. {data.found ? "Choose them with a click, or start from what its glyphs measure." : `They can't be measured here (${data.why}): choose them with a click.`}
        </Banner>
      )}
      <div className="min-h-0 flex-1" aria-busy={!data || measuring}>
        {!sharedProps ? (
          <Measuring key={font.id} />
        ) : tab === "stems" ? (
          <StemsView key={font.id} {...sharedProps} curves={curves} onCurves={setCurves} />
        ) : (
          <ZonesView key={font.id} {...sharedProps} font={font} fonts={fonts} onFont={view.setFocusId} version={version} sample={sample} onSample={setSample} />
        )}
      </div>
      <ReportBar report={error ? { text: error, error: true } : waiting.report} onClose={() => (error ? setError(null) : waiting.closeReport())} onUndo={waiting.undo ? () => waiting.travel(true) : undefined} onShowLog={props.onShowLog} />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground" role="status" title={left > 0 ? "The TrueType fonts have none, and the values of a variable font aren't changed here" : undefined}>
          {measuring ? whole ? "Measuring every glyph…" : "Measuring the glyphs…" : left > 0 ? `${fonts.length} of ${folder.fonts.length} fonts: only the static PostScript ones have zones and stems` : ""}
        </span>
        <PendingFooter part="stems" />
      </footer>
    </div>
  )
}

/** Most fonts are measured in less than a second: only then it says so. */
function Measuring() {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 500)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div role="status" className="grid h-full place-items-center text-muted-foreground">
      {late && "Measuring the glyphs…"}
    </div>
  )
}
