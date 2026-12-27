import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { DashIcon, PlusIcon, ScreenNormalIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import type { GlyphData, GlyphList } from "@/lib/api"
import { cn } from "@/lib/utils"

/** What the drawing shows over the outline: each is a check box of the "Show" menu. */
export const LAYERS = [
  { id: "points", title: "Points and handles" },
  { id: "coordinates", title: "Coordinates" },
  { id: "lines", title: "Metric lines" },
  { id: "anchors", title: "Anchors" },
  { id: "hints", title: "Stems and zones (PostScript)" },
  { id: "fill", title: "Fill" },
] as const
export type Layer = (typeof LAYERS)[number]["id"]

type View = { x: number; y: number; scale: number }

/**
 * A glyph as the file has it, in font units: on-curve points as squares, off-curve ones as
 * circles, an arrow where a contour starts; those of the components are grey. Large (`zoom`), the wheel zooms where the pointer is
 * and a drag moves the drawing.
 */
export function GlyphDrawing(props: {
  glyph: GlyphData
  list: GlyphList
  layers: Set<Layer>
  zoom?: boolean
  /** The component under the pointer in the panel. */
  lit?: number | null
  onEnlarge?: () => void
  className?: string
}) {
  const { glyph: g, list, layers } = props
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View | null>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    const el = box.current!
    const seen = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    seen.observe(el)
    return () => seen.disconnect()
  }, [])

  // At first the whole glyph with its lines; the same scale for every glyph that fits in it.
  const [x0, y0, x1, y1] = g.bounds ?? [0, 0, 0, 0]
  const left = Math.min(0, x0)
  const right = Math.max(g.width, x1)
  const low = Math.min(list.descent, y0)
  const high = Math.max(list.ascent, y1)
  const scale = Math.min((size.w - (layers.has("lines") ? 150 : 48)) / Math.max(right - left, list.upm * 0.5), (size.h - 48) / (high - low))
  const fit: View = { x: (left + right) / 2, y: (low + high) / 2, scale: Math.max(scale, 0.01) }
  const v = view ?? fit
  const X = (x: number) => size.w / 2 + (x - v.x) * v.scale
  const Y = (y: number) => size.h / 2 - (y - v.y) * v.scale

  // Another glyph: the whole of it again.
  useEffect(() => setView(null), [g.gid])

  const zoomBy = (by: number, px = size.w / 2, py = size.h / 2) => {
    const next = Math.min(fit.scale * 64, Math.max(fit.scale / 2, v.scale * by))
    const x = v.x + (px - size.w / 2) / v.scale
    const y = v.y - (py - size.h / 2) / v.scale
    setView({ scale: next, x: x - (px - size.w / 2) / next, y: y + (py - size.h / 2) / next })
  }
  const wheel = useRef(zoomBy)
  wheel.current = zoomBy
  useEffect(() => {
    const el = box.current!
    if (!props.zoom) return
    // Not passive: the wheel zooms, the page must not scroll.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      wheel.current(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [props.zoom])

  const toScreen = `translate(${X(0)} ${Y(0)}) scale(${v.scale} ${-v.scale})`
  const r = props.zoom ? 3.5 : 2.5
  const contours = contoursOf(g)
  return (
    <div
      ref={box}
      className={cn("relative overflow-hidden bg-background", props.zoom ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in", props.className)}
      title={props.zoom ? undefined : "Double click to enlarge"}
      onDoubleClick={props.onEnlarge}
      onPointerMove={(e) => {
        const b = e.currentTarget.getBoundingClientRect()
        setAt({ x: Math.round(v.x + (e.clientX - b.left - size.w / 2) / v.scale), y: Math.round(v.y - (e.clientY - b.top - size.h / 2) / v.scale) })
      }}
      onPointerLeave={() => setAt(null)}
      onPointerDown={(e) => {
        if (!props.zoom || e.button !== 0 || (e.target as HTMLElement).closest("button")) return
        const el = e.currentTarget
        el.setPointerCapture(e.pointerId)
        const from = { px: e.clientX, py: e.clientY, ...v }
        const move = (ev: PointerEvent) => setView({ scale: from.scale, x: from.x - (ev.clientX - from.px) / from.scale, y: from.y + (ev.clientY - from.py) / from.scale })
        const end = () => {
          el.removeEventListener("pointermove", move)
          el.removeEventListener("pointerup", end)
          el.removeEventListener("pointercancel", end)
        }
        el.addEventListener("pointermove", move)
        el.addEventListener("pointerup", end)
        el.addEventListener("pointercancel", end)
      }}
    >
      {size.w > 0 && (
        <svg width={size.w} height={size.h} className="block" role="img" aria-label={`Drawing of ${list.glyphs[g.gid][0]}`}>
          {layers.has("hints") && (
            <>
              {g.zones.map(([a, b], i) => (
                <rect key={`z${i}`} x={0} width={size.w} y={Y(b)} height={Math.max(1, (b - a) * v.scale)} className="fill-attention-muted" />
              ))}
              {g.stems?.v.map(([a, w], i) => <rect key={`v${i}`} y={0} height={size.h} x={X(a)} width={Math.max(1, w * v.scale)} className="fill-accent-muted stroke-accent-border" />)}
              {g.stems?.h.map(([a, w], i) => <rect key={`h${i}`} x={0} width={size.w} y={Y(a + w)} height={Math.max(1, w * v.scale)} className="fill-accent-muted stroke-accent-border" />)}
            </>
          )}
          {/* The two sides of the glyph: its origin and its width. */}
          {[0, g.width].map((x, i) => (
            <line key={i} x1={X(x)} x2={X(x)} y1={0} y2={size.h} className="stroke-border" />
          ))}
          {layers.has("lines") && placed(list.lines, Y).map(({ label, y, text }) => (
            <g key={label}>
              <line x1={0} x2={size.w} y1={Y(y)} y2={Y(y)} className={label === "Baseline" ? "stroke-border-emphasis" : "stroke-border"} />
              <text x={8} y={text} className="fill-muted-foreground text-xs">
                {label} {y !== 0 && <tspan className="tabular-nums">{y}</tspan>}
              </text>
            </g>
          ))}
          <g transform={toScreen}>
            {g.components.length && !g.contours.length ? (
              g.components.map((c, i) => (
                <g key={i} transform={`matrix(${c.at.join(" ")})`}>
                  <path d={c.d} vectorEffect="non-scaling-stroke" className={cn("stroke-foreground", props.lit === i ? "fill-accent-muted stroke-primary" : layers.has("fill") ? "fill-neutral-muted" : "fill-none")} />
                </g>
              ))
            ) : (
              <path d={g.d} vectorEffect="non-scaling-stroke" className={cn("stroke-foreground", layers.has("fill") ? "fill-neutral-muted" : "fill-none")} />
            )}
          </g>
          {layers.has("points") &&
            contours.map(({ points: c, part }, n) => {
              // The points of a component are not of this glyph: they are changed in the glyph it takes.
              const own = part === null || part === props.lit
              const line = own ? "stroke-accent-text" : "stroke-muted-foreground"
              const next = (i: number) => c[(i + 1) % c.length]
              return (
                <g key={n}>
                  {c.map((p, i) => {
                    const q = next(i)
                    // A handle joins a point to its off-curve one; two in a row only in TrueType, where a point is implied between them.
                    return p[2] !== q[2] || (!p[2] && list.truetype) ? <line key={i} x1={X(p[0])} y1={Y(p[1])} x2={X(q[0])} y2={Y(q[1])} className={cn("opacity-60", line)} /> : null
                  })}
                  {c.map((p, i) =>
                    p[2] ? (
                      <rect key={i} x={X(p[0]) - r} y={Y(p[1]) - r} width={r * 2} height={r * 2} className={cn("fill-background", line)} />
                    ) : (
                      <circle key={i} cx={X(p[0])} cy={Y(p[1])} r={r} className={cn("fill-background", line)} />
                    ),
                  )}
                  {c.length > 1 && <Start x={X(c[0][0])} y={Y(c[0][1])} to={[X(c[1][0]), Y(c[1][1])]} size={r * 3} className={own ? "fill-accent-text" : "fill-muted-foreground"} />}
                </g>
              )
            })}
          {layers.has("coordinates") &&
            layers.has("points") &&
            props.zoom &&
            apart(contours.flatMap((c) => c.points), X, Y, size).map(({ p, x, y }, i) => (
              <text key={i} x={x} y={y} className="fill-muted-foreground text-xs tabular-nums">
                {p[0]}, {p[1]}
              </text>
            ))}
          {layers.has("anchors") &&
            g.anchors.map((a, i) => (
              <path key={i} d={`M${X(a.x)} ${Y(a.y) - r * 2}l${r * 2} ${r * 2}l${-r * 2} ${r * 2}l${-r * 2} ${-r * 2}z`} className="fill-background stroke-success" strokeWidth={1.5}>
                <title>{`Anchor ${a.x}, ${a.y} (${a.name})`}</title>
              </path>
            ))}
        </svg>
      )}
      {at && <span className="pointer-events-none absolute right-2 bottom-2 rounded-md border bg-background px-1.5 py-0.5 text-xs text-muted-foreground tabular-nums">{`${at.x}, ${at.y}`}</span>}
      {props.zoom && (
        <div className="absolute top-3 right-3 flex gap-1">
          <Button aria-label="Zoom out" title="Zoom out (or the wheel)" onClick={() => zoomBy(1 / 1.5)}>
            <DashIcon />
          </Button>
          <Button aria-label="Zoom in" title="Zoom in (or the wheel)" onClick={() => zoomBy(1.5)}>
            <PlusIcon />
          </Button>
          <Button aria-label="Fit the window" title="Show the whole glyph" onClick={() => setView(null)}>
            <ScreenNormalIcon />
          </Button>
        </div>
      )}
    </div>
  )
}

/** Every contour a glyph draws: its own, and those of its components (`part`, the place in the list). */
export function contoursOf(g: GlyphData) {
  return [...g.contours.map((points) => ({ points, part: null as number | null })), ...g.components.flatMap((c, part) => c.contours.map((points) => ({ points, part })))]
}

/** The labels of the lines, moved apart when two lines are close (cap height and ascender). */
function placed(lines: [string, number][], Y: (y: number) => number) {
  let last = -Infinity
  return [...lines]
    .sort((a, b) => b[1] - a[1])
    .map(([label, y]) => {
      const text = Math.max(Y(y) - 4, last + 14)
      last = text
      return { label, y, text }
    })
}

/** The points in sight with room for their coordinates: one that would cover another waits for a larger zoom. */
function apart(points: [number, number, 0 | 1][], X: (x: number) => number, Y: (y: number) => number, size: { w: number; h: number }) {
  const put: { p: [number, number, 0 | 1]; x: number; y: number; w: number }[] = []
  // The points on the curve first: they say more than the handles.
  for (const p of [...points].sort((a, b) => b[2] - a[2])) {
    const [x, y, w] = [X(p[0]) + 7, Y(p[1]) - 6, `${p[0]}, ${p[1]}`.length * 7 + 4]
    if (x < -w || x > size.w || y < 0 || y > size.h + 12) continue
    if (put.every((o) => Math.abs(o.y - y) > 13 || x > o.x + o.w || o.x > x + w)) put.push({ p, x, y, w })
  }
  return put
}

/** Where a contour starts, and which way it goes. */
function Start(props: { x: number; y: number; to: [number, number]; size: number; className: string }) {
  const angle = (Math.atan2(props.to[1] - props.y, props.to[0] - props.x) * 180) / Math.PI
  const s = props.size
  return <path transform={`translate(${props.x} ${props.y}) rotate(${angle})`} d={`M${s * 0.6} ${-s * 0.5}L${s * 1.5} 0L${s * 0.6} ${s * 0.5}Z`} className={props.className} />
}
