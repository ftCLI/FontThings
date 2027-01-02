import { useMemo, useRef, useState, type KeyboardEvent } from "react"
import { PlusIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { Token } from "@/components/ui/token"
import { cn } from "@/lib/utils"
import { plural } from "@/tools/features/common"
import { countWidths, NEAR, standard, stemsOf, toggleWidth, widthOf, type Way } from "./stems"
import { GlyphStrip, Legend, markOf, Problem, useSize, type ViewProps } from "./stems-parts"
import { WidthBox } from "./WidthBox"

const WAYS = { h: "Horizontal stems", v: "Vertical stems" } as const
type Look = { way: Way; width: number }

/** How wide the stems of the glyphs are: a histogram for the horizontal ones and one for the vertical ones, and the glyphs behind the bar looked at. */
export function StemsView(props: ViewProps & { curves: boolean; onCurves: (on: boolean) => void }) {
  const { data, choice } = props
  const [chosen, setChosen] = useState<Look>(() => ({ way: "v", width: choice.std_v ?? mostCommon(countWidths(data.glyphs, "v")) }))
  // Under the pointer: only while it is there, so that the strip can be reached without crossing other bars.
  const [over, setOver] = useState<Look | null>(null)
  const look = over ?? chosen
  const behind = useMemo(
    () => data.glyphs.map((glyph) => ({ glyph, bands: glyph[look.way].filter((s) => widthOf(s) === look.width) })).filter((g) => g.bands.length),
    [data.glyphs, look.way, look.width],
  )
  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="flex shrink-0 items-center px-4 pt-2">
        <ToggleSwitch checked={props.curves} disabled={props.disabled} title="Measure the round strokes too (the sides of o, the top of e). Off, only the strokes with straight sides, as ftcli does" onCheckedChange={props.onCurves}>
          Include curved stems
        </ToggleSwitch>
        <Legend />
      </div>
      {(["h", "v"] as const).map((way) => (
        <Histogram key={way} {...props} way={way} look={look.way === way ? look.width : null} onLook={(width) => setChosen({ way, width })} onOver={(width) => setOver(width === null ? null : { way, width })} />
      ))}
      <div className="shrink-0 border-t px-4 pt-2 pb-1">
        <GlyphStrip
          title={`${look.width} units`}
          text={`${look.way === "h" ? "horizontal" : "vertical"}, ${behind.length ? `in ${plural(behind.length, "glyph")}` : "no glyph has a stem this wide"}`}
          glyphs={behind}
          way={look.way}
          data={data}
        />
      </div>
    </div>
  )
}

const mostCommon = (counts: Map<number, number>) => [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 80

function Histogram(props: ViewProps & { way: Way; look: number | null; onLook: (width: number) => void; onOver: (width: number | null) => void }) {
  const { data, choice, way, disabled, look } = props
  const [box, size] = useSize()
  const [adding, setAdding] = useState(false)
  // Enter and Esc give the keyboard back to the button; a click elsewhere takes it there.
  const back = useRef(false)
  const counts = useMemo(() => countWidths(data.glyphs, way), [data.glyphs, way])
  const { std, snap } = stemsOf(choice, way)
  const now = stemsOf(data.now, way)
  const found = data.found && stemsOf(data.found, way)
  const total = [...counts.values()].reduce((a, b) => a + b, 0)
  const near = [...counts].reduce((n, [w, k]) => n + (snap.some((v) => Math.abs(w - v) <= NEAR) ? k : 0), 0)

  // The widths in sight: around the standard one of the font, as many as can be clicked.
  const center = now.std ?? found?.std ?? mostCommon(counts)
  const marked = [...now.snap, ...(found?.snap ?? []), ...snap]
  const first = Math.max(1, Math.min(Math.round(center * 0.45), ...marked) - 1)
  const last = Math.max(Math.min(Math.round(center * 2.1), first + Math.floor(size.w / 9)), ...marked) + 1
  const widths = Array.from({ length: last - first + 1 }, (_, i) => first + i)
  const most = Math.max(1, ...widths.map((w) => counts.get(w) ?? 0))
  const outside = [...counts].reduce((n, [w, k]) => n + (w < first || w > last ? k : 0), 0)
  const column = size.w / widths.length
  const step = column * 10 < 32 ? 50 : 10
  // One of the bars takes the keyboard: the one looked at, or the standard.
  const entry = look !== null && look >= first && look <= last ? look : (std ?? center)
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = Number((e.target as HTMLElement).dataset.width)
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: first, End: last }[e.key]
    if (to === undefined || to < first || to > last) return
    e.preventDefault()
    e.currentTarget.querySelector<HTMLElement>(`[data-width="${to}"]`)?.focus()
    props.onLook(to)
  }
  return (
    <section className="flex min-h-44 flex-1 flex-col px-4 pt-2" aria-label={WAYS[way]}>
      <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold">{WAYS[way]}</h2>
        {snap.map((w) => (
          <Token
            key={w}
            disabled={disabled}
            onPick={w === std ? undefined : () => props.onChoose(standard(choice, way, w))}
            title={w === std ? `The standard width, ${way === "h" ? "StdHW" : "StdVW"}: the stems near it get the same pixels` : `Make ${w} the standard width`}
            removeLabel={`Remove ${w}`}
            onRemove={() => props.onChoose(toggleWidth(choice, way, w))}
          >
            {w === std ? <span className="font-semibold">{w} standard</span> : w}
          </Token>
        ))}
        {adding ? (
          <WidthBox
            name={`Width of the ${WAYS[way].toLowerCase()} to add`}
            max={data.upm}
            check={(n) => (snap.includes(n) ? `${n} is chosen already` : null)}
            onKeys={(keys) => (back.current = keys)}
            onCancel={() => setAdding(false)}
            onSet={(n) => {
              props.onLook(n)
              props.onChoose(toggleWidth(choice, way, n))
            }}
          />
        ) : (
          <Button
            variant="invisible"
            className="px-2"
            disabled={disabled}
            autoFocus={back.current}
            title="Type a width, also one that no stem has"
            onClick={() => {
              back.current = false
              setAdding(true)
            }}
          >
            <PlusIcon /> Add width
          </Button>
        )}
        <span className="text-muted-foreground tabular-nums">{snap.length ? `${near} of ${plural(total, "stem")} within ${NEAR} units` : "Click a bar: the first one is the standard width"}</span>
        <Problem problems={props.problems} about={way === "h" ? "horizontal" : "vertical"} />
      </div>
      <div ref={box} role="group" aria-label={`Widths of the ${WAYS[way].toLowerCase()}`} className="relative min-h-0 flex-1" onKeyDown={onKeyDown} onPointerLeave={() => props.onOver(null)}>
        <div className="absolute inset-x-0 bottom-7 border-b" />
        {size.w > 0 &&
          widths.map((w, i) => {
            const n = counts.get(w) ?? 0
            const on = snap.includes(w)
            const close = !on && snap.some((v) => Math.abs(w - v) <= NEAR)
            const mark = markOf(now.snap.includes(w), found?.snap.includes(w) ?? false)
            return (
              <button
                key={w}
                type="button"
                role="checkbox"
                aria-checked={on}
                aria-label={`${w} units, ${plural(n, "stem")}${w === std ? ", standard" : ""}${now.snap.includes(w) ? ", in the font" : ""}`}
                title={`${w} units: ${plural(n, "stem")}${now.snap.includes(w) ? "\nIn the font" : ""}${found?.snap.includes(w) ? "\nMeasured" : ""}`}
                data-width={w}
                tabIndex={w === entry ? 0 : -1}
                aria-disabled={disabled}
                className={cn("absolute inset-y-0 rounded-sm outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring", w === look && "bg-accent")}
                style={{ left: `${(100 * i) / widths.length}%`, width: `${100 / widths.length}%` }}
                onPointerEnter={() => props.onOver(w)}
                onFocus={() => props.onLook(w)}
                onClick={() => {
                  props.onLook(w)
                  if (!disabled) props.onChoose(toggleWidth(choice, way, w))
                }}
              >
                <span className="absolute inset-x-0 top-6 bottom-7 flex items-end justify-center">
                  {(n > 0 || on) && (
                    <span className={cn("relative w-[calc(100%-2px)] max-w-8 rounded-t-sm", on ? "bg-done-emphasis" : close ? "bg-done-emphasis/50" : "bg-muted-foreground/45")} style={{ height: `max(2px, ${(100 * n) / most}%)` }}>
                      {on && <span className={cn("absolute bottom-full left-1/2 z-10 -translate-x-1/2 rounded-sm bg-background/80 px-0.5 tabular-nums", w === std ? "text-sm font-bold" : "text-xs")}>{w}</span>}
                    </span>
                  )}
                </span>
                {mark ? (
                  <span aria-hidden className="absolute bottom-3.5 left-1/2 -translate-x-1/2 text-xs leading-none text-foreground">
                    {mark}
                  </span>
                ) : null}
                {w % step === 0 && <span className="absolute bottom-0 left-1/2 -translate-x-1/2 text-xs leading-none text-muted-foreground tabular-nums">{w}</span>}
              </button>
            )
          })}
        {outside > 0 && <span className="pointer-events-none absolute top-0 right-0 text-xs text-muted-foreground tabular-nums">{plural(outside, "stem")} out of this range</span>}
      </div>
    </section>
  )
}
