import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react"
import { PlusIcon, ScreenFullIcon, XIcon } from "@primer/octicons-react"
import { FormField } from "@/components/form-field"
import { NumberField } from "@/components/number-field"
import { StepsDialog } from "@/components/steps-dialog"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Token } from "@/components/ui/token"
import type { HintingPixels } from "@/lib/api"
import { cn } from "@/lib/utils"
import { plural } from "@/tools/features/common"
import { EditMark } from "@/tools/info/Cell"
import { Bitmap, DRAWN_BY, EverySize, SIZES, usePreview, type Sample } from "@/tools/hinting/preview"
import { stemhist, type StemhistFont, type StemsGlyph, type StemsState, type StemsZone } from "./api"
import { clickHeight, endsOf, flatOf, heightsOf, putZone, zoneAt, zoneName, zoneText } from "./stems"
import { GlyphStrip, Legend, markOf, Problem, useSize, type ViewProps } from "./stems-parts"

/** The letters of the drawing: what ends at the baseline, the x-height, the capitals, the ascenders and the descenders. */
const WORD = "pHdx5"
/** The height of the name of a zone in the drawing. */
const NAME = 18
/** What the font will be: nothing is in the file before Write. */
const AFTER = "After Write"
/** The height of a line of the list of the heights. */
const LINE = 18

type PreviewProps = { font: StemhistFont; fonts: StemhistFont[]; onFont: (id: number) => void; version: number; sample: Sample; onSample: (sample: Sample) => void; /** Write hints the glyphs too. */ onHint: () => void }

/** The height looked at, and the name of its zone. */
export type Looked = { height: number; name: string }

/** Where the glyphs end: some letters with the zones over them, the heights around the one looked at, the glyphs that end there and a text at a small size. */
export function ZonesView(props: ViewProps & PreviewProps & { /** What was looked at in the font before: this one opens on the same zone. */ looked: Looked | null; onLooked: (looked: Looked) => void }) {
  const { data, choice, disabled, onLooked } = props
  const heights = useMemo(() => heightsOf(data.glyphs), [data.glyphs])
  const letters = useMemo(() => endsOf(data.glyphs), [data.glyphs])
  const [focus, setFocus] = useState(() => {
    const named = (name?: string) => choice.zones.find((z) => zoneName(z, letters) === name)
    const z = named(props.looked?.name) ?? named("x-height") ?? choice.zones[0]
    return z ? flatOf(z) : 0
  })
  /** The height in the middle of the list: it stays while its lines are clicked. */
  const [middle, setMiddle] = useState(focus)
  const zone = zoneAt(choice.zones, focus)
  const name = zone && zoneName(zone, letters)
  useEffect(() => onLooked({ height: focus, name: name ?? "" }), [focus, name, onLooked])
  const [typed, setTyped] = useState<Typed | null>(null)
  const look = (y: number) => {
    setFocus(y)
    setMiddle(y)
    setTyped(null)
  }
  // After the form the keyboard goes back to the zone, or to the button that opened it.
  const back = useRef<string | null>(null)
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (typed || !back.current) return
    page.current?.querySelector<HTMLElement>(back.current)?.focus()
    back.current = null
  }, [typed])
  const close = (to: string) => {
    back.current = to
    setTyped(null)
  }
  const click = (y: number) => {
    setFocus(y)
    setTyped(null)
    if (!disabled) props.onChoose(clickHeight(choice, y, data))
  }
  const ends = (heights.get(focus) ?? []).map((glyph) => ({ glyph, bands: [[focus - data.upm / 200, focus + data.upm / 200]] as [number, number][] }))
  return (
    <div ref={page} className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="grid min-h-80 flex-1 grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-6 px-4 pt-2 pb-3">
        <section className="flex min-h-0 flex-col" aria-label="Zones">
          <div className="flex min-h-8 flex-wrap items-center gap-x-3">
            <h2 className="text-base font-semibold">Zones</h2>
            <Button variant="invisible" className="px-2" disabled={disabled} title="Type the two edges of a new zone" data-add-zone onClick={() => setTyped({ of: null })}>
              <PlusIcon /> Add zone
            </Button>
            {props.problems.every((p) => p.about !== "zones") && <span className="text-muted-foreground">{choice.zones.length ? `${plural(choice.zones.length, "zone")}: click one to look at it` : "Click a height to look at it"}</span>}
            <Problem problems={props.problems} about="zones" />
            <Legend />
          </div>
          <Overview data={data} zones={choice.zones} heights={heights} focus={focus} onLook={look} />
        </section>
        <section className="flex min-h-0 flex-col" aria-label="Heights">
          <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold">{typed && !typed.of ? "New zone" : zone ? zoneName(zone, letters) : `Height ${focus}`}</h2>
            {zone && !typed && (
              <Token
                disabled={disabled}
                className="group"
                title={`Type the two edges (${zone.kind === "bottom" ? "OtherBlues" : "BlueValues"})`}
                onPick={() => setTyped({ of: zone })}
                removeLabel="Remove this zone"
                onRemove={() => props.onChoose({ ...choice, zones: choice.zones.filter((z) => z !== zone) })}
              >
                <span className="flex items-center gap-1.5">
                  {zoneText(zone)}
                  <EditMark />
                </span>
              </Token>
            )}
          </div>
          {typed && (
            <Edges
              key={typed.of ? zoneText(typed.of) : "new"}
              typed={typed}
              zones={choice.zones}
              upm={data.upm}
              disabled={disabled}
              onCancel={() => close(typed.of ? ZONE : ADD)}
              onSet={(low, high) => {
                if (!typed.of || low !== typed.of.low || high !== typed.of.high) props.onChoose(putZone(choice, typed.of, low, high, data))
                look(low)
                close(ZONE)
              }}
            />
          )}
          <p className="truncate pb-1 text-xs text-muted-foreground">{typed ? "Or click a height" : !zone ? "Click a bar to start a zone" : zone.low === zone.high ? "Click the height where the round glyphs end" : "Click a height to move an edge"}</p>
          <Heights data={data} zones={choice.zones} heights={heights} focus={focus} middle={middle} disabled={disabled} onMiddle={setMiddle} onFocus={(y) => (setFocus(y), setTyped(null))} onClick={click} />
        </section>
      </div>
      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(18rem,26rem)] gap-6 border-t px-4 pt-2 pb-2">
        <GlyphStrip title={`Height ${focus}`} text={ends.length ? `${plural(ends.length, "glyph")} ${ends.length === 1 ? "ends" : "end"} here` : "no glyph ends here"} glyphs={ends} way="h" open data={data} />
        <Pixels {...props} />
      </div>
    </div>
  )
}

/** The zone whose edges are typed, or a new one. */
type Typed = { of: StemsZone | null }
/** Where the keyboard goes after the form. */
const ZONE = "[data-slot=token] button"
const ADD = "[data-add-zone]"

/** The two edges of a zone typed by hand: of one there is, or of a new one. What the font can't have is a problem said by the page, as for the heights clicked. */
function Edges(props: { typed: Typed; zones: StemsZone[]; upm: number; disabled: boolean; onCancel: () => void; onSet: (low: number, high: number) => void }) {
  const { of } = props.typed
  const [edges, setEdges] = useState({ low: of?.low ?? null, high: of?.high ?? null })
  const [wrong, setWrong] = useState<{ low?: string; high?: string }>({})
  const limits = { kind: "int" as const, min: -props.upm, max: 2 * props.upm }
  // A text that is no height: its field says why.
  const unfinished = useRef({ low: false, high: false })
  const set = ({ low, high }: { low: number | null; high: number | null }) => {
    if (low === null || high === null) return setWrong({ [low === null ? "low" : "high"]: "Type a height" })
    if (low > high) return setWrong({ high: `${low} or more` })
    const over = props.zones.find((z) => !(of && z.low === of.low && z.high === of.high) && z.low <= high && z.high >= low)
    if (over) return setWrong({ low: `Over the zone ${zoneText(over)}` })
    props.onSet(low, high)
  }
  const field = (edge: "low" | "high") => (
    <FormField label={edge === "low" ? "Lower edge" : "Upper edge"}>
      <NumberField
        autoFocus={edge === "low"}
        limits={limits}
        increment={1}
        disabled={props.disabled}
        value={edges[edge]}
        onChange={(n) => setEdges((e) => ({ ...e, [edge]: n }))}
        onProblem={(problem) => (unfinished.current[edge] = problem)}
        onEnter={(n) => !unfinished.current[edge === "low" ? "high" : "low"] && set({ ...edges, [edge]: n })}
      >
        {wrong[edge] && (
          <span role="alert" className="text-xs text-destructive">
            {wrong[edge]}
          </span>
        )}
      </NumberField>
    </FormField>
  )
  return (
    <div
      role="group"
      aria-label={of ? "Edges of the zone" : "New zone"}
      // In a narrow window the buttons go under the fields.
      className="@container mb-2"
      onInput={() => setWrong({})}
      onKeyDown={(e) => e.key === "Escape" && props.onCancel()}
    >
      <div className="grid grid-cols-2 items-start gap-2 @3xs:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]">
        {field("low")}
        {field("high")}
        <Button className="@3xs:mt-6" disabled={props.disabled} onClick={() => !unfinished.current.low && !unfinished.current.high && set(edges)}>
          {of ? "Set" : "Add"}
        </Button>
        <Button variant="invisible" className="justify-self-start px-2 @3xs:mt-6" aria-label="Cancel" title="Cancel (Esc)" onClick={props.onCancel}>
          <XIcon />
        </Button>
      </div>
    </div>
  )
}

/** Some letters with the zones over them, and on the right how many glyphs end at each height. A click looks at the nearest height where some do. */
function Overview(props: { data: StemsState; zones: StemsState["choice"]["zones"]; heights: Map<number, StemsGlyph[]>; focus: number; onLook: (y: number) => void }) {
  const { data, zones, heights, focus } = props
  const ends = useMemo(() => endsOf(data.glyphs), [data.glyphs])
  const [box, { w, h }] = useSize()
  const letters = [...WORD].flatMap((c) => data.glyphs.find((g) => g.code === c.codePointAt(0)) ?? [])
  const drawn = letters.length ? letters : data.glyphs.slice(0, WORD.length)
  const top = Math.max(data.upm * 0.6, ...drawn.map((g) => g.high), ...zones.map((z) => z.high)) + data.upm * 0.07
  const bottom = Math.min(0, ...drawn.map((g) => g.low), ...zones.map((z) => z.low)) - data.upm * 0.04
  const k = h / (top - bottom)
  const Y = (y: number) => (top - y) * k
  const names = 184
  const counts = Math.min(72, w * 0.12)
  let x = names
  const word = drawn.flatMap((glyph) => {
    const at = x
    // One too wide for the room left is skipped; the first is always there.
    if (at > names && at + glyph.width * k > w - counts - 12) return []
    x += glyph.width * k
    return [{ glyph, at }]
  })
  // The heights so near that they would cover each other are one bar.
  const bars = new Map<number, number>()
  for (const [y, there] of heights) bars.set(Math.round((y * k) / 4), (bars.get(Math.round((y * k) / 4)) ?? 0) + there.length)
  const most = Math.max(1, ...bars.values())
  const click = (e: MouseEvent<HTMLDivElement>) => {
    const y = top - (e.clientY - e.currentTarget.getBoundingClientRect().top) / k
    // The nearest height, and among those as near the one of more glyphs.
    const near = [...heights].map(([at, there]) => [Math.abs(at - y) * k - Math.min(6, there.length), at]).sort((a, b) => a[0] - b[0])[0]
    props.onLook(near && near[0] < 14 ? near[1] : Math.round(y))
  }
  // The name of a zone stands next to it, with a line that gets there when the others push it away.
  const labels = zones.map((zone) => ({ zone, at: (Y(zone.low) + Y(zone.high)) / 2, y: 0 }))
  labels.forEach((l, i) => (l.y = Math.min(l.at, h - NAME / 2, i ? labels[i - 1].y - NAME : Infinity)))
  for (let i = labels.length - 1; i >= 0; i--) labels[i].y = Math.max(labels[i].y, i === labels.length - 1 ? NAME / 2 : labels[i + 1].y + NAME)
  return (
    <div ref={box} className="relative min-h-0 flex-1 cursor-crosshair overflow-hidden" onClick={click}>
      {h > 0 && (
        <svg width={w} height={h} className="block" aria-hidden>
          {word.map(({ glyph, at }) => (
            <path key={glyph.name} d={glyph.d} transform={`translate(${at} ${Y(0)}) scale(${k} ${-k})`} className="fill-muted-foreground" fillOpacity={0.45} />
          ))}
          {[...bars].map(([at, n]) => (
            <rect key={at} x={w - counts} y={Y((at * 4) / k) - 1.5} width={Math.max(2, Math.sqrt(n / most) * counts)} height={3} rx={1.5} className="fill-muted-foreground" fillOpacity={0.45} />
          ))}
          {zones.map((z) => (
            <rect key={z.low} x={names - 10} width={Math.max(0, w - names + 10)} y={Y(z.high)} height={Math.max(2, (z.high - z.low) * k)} className="fill-done-emphasis" fillOpacity={focus >= z.low && focus <= z.high ? 0.8 : 0.35} />
          ))}
          {labels.map(({ zone: z, at, y }) => (
            <path key={`${z.low} ${z.high}`} d={`M${names - 30} ${y}L${names - 12} ${at}`} className="stroke-muted-foreground" strokeOpacity={0.6} fill="none" />
          ))}
          {data.now.zones.map((z) => (
            <path key={`${z.low} ${z.high}`} d={`M${w - counts - 4} ${Y((z.low + z.high) / 2)}l-9 -5v10z`} className="fill-foreground" />
          ))}
        </svg>
      )}
      {h > 0 &&
        labels.map(({ zone: z, y }) => {
          const on = focus >= z.low && focus <= z.high
          return (
            <button
              key={`${z.low} ${z.high}`}
              type="button"
              aria-pressed={on}
              className={cn("absolute left-0 max-w-[154px] truncate rounded-sm px-1 text-left text-xs tabular-nums outline-none hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring", on ? "font-semibold" : "text-muted-foreground")}
              style={{ top: y - NAME / 2, height: NAME }}
              onClick={(e) => {
                e.stopPropagation()
                props.onLook(z.low)
              }}
            >
              {zoneName(z, ends)} {zoneText(z)}
            </button>
          )
        })}
    </div>
  )
}

/** The heights around the one looked at, a line for each unit: how many glyphs end there, and which. A click moves the zones. */
function Heights(props: { data: StemsState; zones: StemsState["choice"]["zones"]; heights: Map<number, StemsGlyph[]>; focus: number; middle: number; disabled: boolean; onMiddle: (y: number) => void; onFocus: (y: number) => void; onClick: (y: number) => void }) {
  const { data, zones, heights, focus, middle } = props
  const ends = useMemo(() => endsOf(data.glyphs), [data.glyphs])
  const [box, { h }] = useSize()
  const n = Math.max(0, Math.floor(h / LINE))
  const highest = middle + Math.floor(n / 2)
  const lines = Array.from({ length: n }, (_, i) => highest - i)
  const most = Math.max(1, ...lines.map((y) => heights.get(y)?.length ?? 0))
  const entry = lines.includes(focus) ? focus : middle
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = Number((e.target as HTMLElement).dataset.height)
    const to = { ArrowUp: at + 1, ArrowDown: at - 1, PageUp: at + 10, PageDown: at - 10 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    const list = e.currentTarget
    if (!lines.includes(to)) props.onMiddle(to)
    props.onFocus(to)
    requestAnimationFrame(() => list.querySelector<HTMLElement>(`[data-height="${to}"]`)?.focus())
  }
  return (
    <div ref={box} role="group" aria-label="Heights where the glyphs end" className="min-h-0 flex-1 overflow-hidden" onKeyDown={onKeyDown} onWheel={(e) => props.onMiddle(middle - Math.sign(e.deltaY) * 3)}>
      {lines.map((y) => {
        const there = heights.get(y) ?? []
        const zone = zoneAt(zones, y)
        const edge = Boolean(zone && (y === zone.low || y === zone.high))
        const mark = markOf(
          data.now.zones.some((z) => z.low === y || z.high === y),
          data.found?.zones.some((z) => z.low === y || z.high === y) ?? false,
        )
        const letters = there.flatMap((g) => (g.code !== null && g.code > 32 ? [String.fromCodePoint(g.code)] : [])).join(" ")
        return (
          <button
            key={y}
            type="button"
            role="checkbox"
            aria-checked={edge}
            aria-disabled={props.disabled}
            aria-label={`Height ${y}, ${plural(there.length, "glyph")}${zone ? `, in the zone ${zoneName(zone, ends)}` : ""}`}
            data-height={y}
            tabIndex={y === entry ? 0 : -1}
            className={cn(
              "flex w-full items-center gap-2 text-left text-xs outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring",
              zone && "bg-done-muted",
            )}
            style={{ height: LINE }}
            onClick={() => props.onClick(y)}
          >
            <span className={cn("w-10 shrink-0 text-right tabular-nums", edge ? "font-bold" : "text-muted-foreground", !edge && !there.length && y % 5 !== 0 && "invisible")}>{y}</span>
            <span className="w-3 shrink-0 text-center text-foreground" aria-hidden>
              {mark}
            </span>
            <span className={cn("h-3 shrink-0 rounded-r-sm", edge ? "bg-done-emphasis" : "bg-muted-foreground/45")} style={{ width: there.length || edge ? `max(3px, ${(40 * there.length) / most}%)` : 0 }} />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{letters || (there.length ? there.map((g) => g.name).join(" ") : "")}</span>
          </button>
        )
      })}
    </div>
  )
}

/** A text at a small size, in the font and with what is chosen: what the zones are for. */
function Pixels(props: ViewProps & PreviewProps) {
  const { data, choice, font, sample, onSample } = props
  const [large, setLarge] = useState(false)
  const stopped = data.problems.some((p) => p.stops)
  const sizes = large ? SIZES : [sample.size]
  // With hints or without them is another drawing: until it is made, that of before would say "the same pixels".
  const drawn = usePreview<HintingPixels & { sizes: number[] }>(`${font.id} ${data.hints}`, JSON.stringify([choice, data.changed, sample.text, sizes]), props.version, props.disabled || (stopped && data.changed), async () => {
    const d = await stemhist.pixels(font.id, sample.text, sizes)
    return d && { ...d, sizes }
  })
  const pixels = drawn?.data
  const at = pixels ? Math.max(0, pixels.sizes.indexOf(sample.size)) : 0
  const saying = (when: string, size: number) => `${sample.text.trim() || "The first characters"}, ${when}, at ${size} px`
  const field = <Input className="min-w-0 flex-1" value={sample.text} maxLength={60} onChange={(e) => onSample({ ...sample, text: e.target.value })} aria-label="Text of the preview" />
  const waits = stopped && data.changed ? "Drawn again when the zones and the stems can be written." : null
  // The zones do nothing by themselves: the hints of the glyphs take them.
  const unhinted = data.changed && !waits && !data.hinted && data.hints === "keep" && (
    <div className="flex min-w-0 items-center gap-2">
      <p className="min-w-0 text-xs text-muted-foreground">As now: the zones work only with hints, and this font has none.</p>
      <Button size="sm" className="shrink-0" disabled={props.disabled} title="Write hints the glyphs too, with the zones and the stems chosen" onClick={props.onHint}>
        Hint the glyphs
      </Button>
    </div>
  )
  return (
    <section className="grid min-w-0 content-start gap-1" aria-label="Preview">
      <div className="flex gap-2">
        {field}
        <Select value={sample.size} onChange={(e) => onSample({ ...sample, size: Number(e.target.value) })} aria-label="Size of the preview" title="The size of the text, in pixels">
          {SIZES.map((s) => (
            <option key={s} value={s}>
              {s} px
            </option>
          ))}
        </Select>
        <Button variant="invisible" className="px-2" aria-label="Every size" title="Every size, large" onClick={() => setLarge(true)}>
          <ScreenFullIcon />
        </Button>
      </div>
      {drawn?.error ? (
        <Banner variant="critical">{drawn.error}</Banner>
      ) : (
        <div className="grid h-24 grid-cols-[4.25rem_minmax(0,1fr)] content-start items-center gap-x-2 overflow-hidden">
          {pixels && (
            <>
              <span className="text-xs text-muted-foreground">Now</span>
              <Bitmap image={pixels.now[at]} zoom={2} alt={saying("now", pixels.sizes[at])} />
              {data.changed && (
                <>
                  <span className="text-xs text-muted-foreground">{AFTER}</span>
                  {waits ? <span className="text-xs text-muted-foreground">{waits}</span> : unhinted || <Bitmap image={pixels.after[at]} zoom={2} alt={saying(AFTER.toLowerCase(), pixels.sizes[at])} />}
                </>
              )}
            </>
          )}
        </div>
      )}
      {data.changed && !waits && !unhinted && pixels && (
        <p className="truncate text-xs text-muted-foreground">
          {{ new: "With new hints", keep: "With the hints it has, made for the old values", fix: "With its stems fixed", remove: "Without hints" }[data.hints]}
          {pixels.now[at].src === pixels.after[at].src && " · the same pixels at this size"}
        </p>
      )}
      <StepsDialog open={large} onOpenChange={setLarge} title={font.file} description="Zones and stems, at small sizes" width="64rem" noun="font" of="with zones and stems" steps={props.fonts.map((f) => f.id)} current={font.id} onStep={props.onFont}>
        <FormField label="Text">{field}</FormField>
        {waits ? <p className="text-muted-foreground">{waits}</p> : pixels && pixels.sizes.length === SIZES.length ? <EverySize data={pixels} after={AFTER} saying={saying} /> : <div role="status" className="grid h-[28rem] place-items-center text-muted-foreground">Drawing…</div>}
        {unhinted}
        <p className="text-xs text-muted-foreground">{DRAWN_BY}</p>
      </StepsDialog>
    </section>
  )
}
