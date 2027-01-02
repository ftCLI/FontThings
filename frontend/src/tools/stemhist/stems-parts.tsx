import { useEffect, useId, useRef, useState } from "react"
import { AlertIcon } from "@primer/octicons-react"
import type { StemsChoice, StemsGlyph, StemsProblem, StemsState } from "./api"
import { cn } from "@/lib/utils"

/** What both views work on. */
export type ViewProps = { data: StemsState; problems: StemsProblem[]; choice: StemsChoice; disabled: boolean; onChoose: (choice: StemsChoice) => void }

/** The size of an element, as it changes. */
export function useSize() {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = box.current!
    const seen = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  return [box, size] as const
}

/** The first thing wrong in a part of the page: in red when it can't be written like this. */
export function Problem({ problems, about }: { problems: StemsProblem[]; about: StemsProblem["about"] }) {
  const mine = problems.filter((p) => p.about === about)
  const first = mine.find((p) => p.stops) ?? mine[0]
  return (
    <span role="status" className={cn("flex min-w-0 items-center gap-1.5", first?.stops ? "text-destructive" : "text-attention")}>
      {first && (
        <>
          <AlertIcon className="shrink-0" />
          <span className="truncate" title={mine.map((p) => p.text).join("\n")}>
            {first.text}
          </span>
        </>
      )}
    </span>
  )
}

/** The marks of the values of the font and of the measured ones, as the charts draw them. */
export const Legend = () => (
  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
    <span aria-hidden>▲</span> in the font <span aria-hidden className="ml-2">△</span> measured
  </span>
)
export const markOf = (now: boolean, found: boolean) => (now ? "▲" : found ? "△" : "")

/** The most glyphs drawn in the strip: more than one looks at. */
const MOST = 80

/**
 * The glyphs behind what the pointer or the keyboard is on, each with its stem or its edge in
 * purple. `bands`: from where to where, with the glyph made upright when they stand (`way` v).
 */
export function GlyphStrip(props: { title: string; text: string; glyphs: { glyph: StemsGlyph; bands: [number, number][] }[]; way: "h" | "v"; /** The band over the whole line, not only in the glyph. */ open?: boolean; data: StemsState }) {
  const { data, glyphs } = props
  const id = useId()
  const top = data.upm * 0.82
  const height = data.upm * 1.1
  const skew = Math.tan((-data.angle * Math.PI) / 180)
  return (
    <section className="grid min-w-0 content-start gap-1" aria-label={props.title}>
      <p className="truncate">
        <span className="font-semibold tabular-nums">{props.title}</span> <span className="text-muted-foreground">{props.text}</span>
      </p>
      <div className="flex h-32 gap-1.5 overflow-x-auto overflow-y-hidden" tabIndex={glyphs.length ? 0 : undefined} role="group" aria-label="Glyphs">
        {glyphs.slice(0, MOST).map(({ glyph: g, bands }, i) => {
          const width = Math.max(g.width, data.upm * 0.12)
          return (
            <figure key={g.name} className="shrink-0 text-center text-xs text-muted-foreground" title={g.name}>
              <svg viewBox={`${-data.upm * 0.03} ${-top} ${width + data.upm * 0.06} ${height}`} className="h-24 w-auto" aria-hidden>
                <clipPath id={`${id}${i}`}>
                  <path d={g.d} />
                </clipPath>
                <g transform="scale(1,-1)">
                  <path d={g.d} className="fill-muted-foreground" fillOpacity={0.45} />
                  <g clipPath={props.open ? undefined : `url(#${id}${i})`}>
                    {bands.map(([low, high]) =>
                      props.way === "v" ? (
                        <rect key={low} x={low} width={high - low} y={-data.upm} height={data.upm * 3} transform={`matrix(1 0 ${skew} 1 0 0)`} className="fill-done-emphasis" />
                      ) : (
                        <rect key={low} x={-data.upm} width={data.upm * 4} y={low} height={high - low} className="fill-done-emphasis" fillOpacity={props.open ? 0.7 : 1} />
                      ),
                    )}
                  </g>
                </g>
              </svg>
              <figcaption className="max-w-24 truncate">{g.name}</figcaption>
            </figure>
          )
        })}
        {glyphs.length > MOST && <span className="shrink-0 self-center px-2 text-muted-foreground">and {(glyphs.length - MOST).toLocaleString("en")} more</span>}
      </div>
    </section>
  )
}
