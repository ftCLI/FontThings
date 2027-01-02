import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { ChevronLeftIcon, ChevronRightIcon, SidebarExpandIcon, TriangleDownIcon } from "@primer/octicons-react"
import { FontPicker } from "@/components/font-picker"
import { Toolbar } from "@/components/toolbar"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select } from "@/components/ui/select"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { UndoRedo } from "@/components/undo-redo"
import { message } from "@/tools/features/common"
import type { Sample } from "@/tools/hinting/preview"
import { stemhist, type Stemhist, type StemhistFont, type StemsChoice, type StemsState } from "./api"
import { RecalculateButton, type Tab } from "./FontsList"
import { StemsView } from "./StemsView"
import { startFrom } from "./stems"
import { ZonesView, type Looked } from "./ZonesView"

/** What was measured, of which font and of which of its glyphs. */
type Loaded = { id: number; whole: boolean; curves: boolean; data: StemsState }

/**
 * The font shown: how wide its stems are (two histograms) and where
 * its glyphs end (the zones). It opens with the values of the font; what is chosen waits for Write.
 */
export function StemsEditor(props: {
  state: Stemhist
  fonts: StemhistFont[]
  font: StemhistFont
  onFont: (id: number) => void
  tab: Tab
  onTab: (tab: Tab) => void
  /** Shows the list of the fonts; null when it is in sight, and the fonts are chosen there. */
  onList: (() => void) | null
  /** How many fonts are selected, and the command on them: its button is here when the list, which has it, is closed. */
  selected: number
  onRecalculate: () => void
  /** The height looked at in the zones. */
  looked: Looked | null
  onLooked: (looked: Looked) => void
  version: number
  running: boolean
  /** What waits is other than before. */
  onChanged: () => void
  onTravel: (back: boolean) => void
  setError: (text: string | null) => void
  /** The bars at the bottom, with what is being measured. */
  children: (measuring: string) => ReactNode
}) {
  const { state, fonts, font, onFont, tab, version, onChanged, setError } = props
  const [whole, setWhole] = useState(false)
  const [curves, setCurves] = useState(false)
  // Until something is chosen in a font, the switch is only of the page.
  const [hint, setHint] = useState<boolean | null>(null)
  const [sample, setSample] = useState<Sample>({ text: "Hamburgefonstiv", size: 14 })
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const id = font.id
  // The ids of other fonts opened are the same numbers: nothing of those before is shown.
  const opened = state.folder + state.fonts.map((f) => f.file).join("|")
  const was = useRef(opened)
  if (was.current !== opened) {
    was.current = opened
    if (loaded) setLoaded(null)
  }

  /** The last font asked for. */
  const asked = useRef<number | null>(null)
  useEffect(() => {
    let live = true
    const now = asked.current === null || asked.current === id
    asked.current = id
    const ask = () =>
      void stemhist.stems(id, whole, curves).then(
        (data) => live && data && setLoaded({ id, whole, curves, data }),
        (e) => live && setError(message(e)),
      )
    // Going through the list with the keys, only the font they stop on is measured.
    const timer = now ? 0 : window.setTimeout(ask, 150)
    if (now) ask()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id, whole, curves, version, setError])

  const data = loaded && loaded.id === id ? loaded.data : null
  const measuring = Boolean(loaded && loaded.id === id && (loaded.whole !== whole || loaded.curves !== curves))
  const busy = props.running || measuring
  const again = data ? (data.changed ? data.choice.hint : (hint ?? data.choice.hint)) : true

  const choose = useCallback(
    (choice: StemsChoice) => {
      if (busy) return
      setError(null)
      // Drawn at once; what it means (the problems, what waits) comes with the answer.
      setLoaded((l) => (l && l.id === id ? { ...l, data: { ...l.data, choice } } : l))
      stemhist.choose(id, choice, whole, curves).then(
        (chosen) => {
          setLoaded((l) => (l && l.id === id ? { ...l, data: { ...l.data, ...chosen } } : l))
          onChanged()
        },
        (e) => setError(message(e)),
      )
    },
    [id, whole, curves, busy, onChanged, setError],
  )

  const at = fonts.indexOf(font)
  const go = (by: number) => onFont(fonts[at + by].id)
  const pick = (next: StemsChoice) => choose({ ...next, hint: again })
  const hintAgain = (on: boolean) => {
    setHint(on)
    if (data?.changed) choose({ ...data.choice, hint: on })
  }
  const from = (values: StemsChoice | null, what: Tab | "both") => data && pick(startFrom(data.choice, values, what))
  const empty = data && !data.changed && data.now.std_h === null && data.now.std_v === null && !data.now.zones.length
  // What is wrong in the font itself is no mistake of who looks at it, and a font with nothing has a notice of its own.
  const problems = !data || empty ? [] : data.problems.map((p) => ({ ...p, stops: p.stops && data.changed }))
  const sharedProps = data && { data, problems, choice: data.choice, disabled: busy, onChoose: pick }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar>
        {props.onList && (
          <>
            <Button variant="invisible" className="-ml-2 px-2" aria-label="Show the list of the fonts" title="Show the list of the fonts" onClick={props.onList}>
              <SidebarExpandIcon />
            </Button>
            <FontPicker fonts={fonts} font={font} onPick={onFont} />
            <div className="-ml-1 flex">
              <Button variant="invisible" className="px-2" disabled={at === 0} aria-label="Previous font" title="Previous font" onClick={() => go(-1)}>
                <ChevronLeftIcon />
              </Button>
              <Button variant="invisible" className="px-2" disabled={at === fonts.length - 1} aria-label="Next font" title="Next font" onClick={() => go(1)}>
                <ChevronRightIcon />
              </Button>
            </div>
          </>
        )}
        <SegmentedControl
          aria-label="What to choose"
          value={tab}
          onChange={props.onTab}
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
          aria-label="Hint the glyphs again"
          title="The hints of the glyphs were made for the old values: Write makes them again with the new ones"
          onCheckedChange={hintAgain}
        >
          <span>Hint<span className="fit-3:hidden"> the glyphs</span> again</span>
        </ToggleSwitch>
        <div className="flex-1" />
        <UndoRedo undo={state.undo} redo={state.redo} disabled={busy} onTravel={props.onTravel} />
        {props.onList && <RecalculateButton selected={props.selected} running={props.running} onClick={props.onRecalculate} />}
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
          <ZonesView key={font.id} {...sharedProps} font={font} fonts={fonts} onFont={onFont} version={version} sample={sample} onSample={setSample} onHint={() => hintAgain(true)} looked={props.looked} onLooked={props.onLooked} />
        )}
      </div>
      {props.children(measuring ? (whole ? "Measuring every glyph…" : "Measuring the glyphs…") : "")}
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
