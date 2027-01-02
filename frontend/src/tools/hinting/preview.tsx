import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { ScreenFullIcon } from "@primer/octicons-react"
import { FormField } from "@/components/form-field"
import { StepsDialog } from "@/components/steps-dialog"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { api, type FontFile, type HintingCommand, type HintingPixels, type HintingZones, type PixelImage } from "@/lib/api"
import { cn } from "@/lib/utils"
import { message, plural } from "@/tools/features/common"
import type { Effect } from "./HintingTool"

/** The text drawn and its size in the panel, the same for every command. */
export type Sample = { text: string; size: number }
/** Those of `pixels.SIZES`. */
export const SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 24]
const ZONE_LABEL: Record<string, string> = { ascender: "Ascender", "cap-height": "Cap height", figures: "Figures", "x-height": "x-height", baseline: "Baseline", descender: "Descender" }

type PreviewProps = {
  command: HintingCommand
  values: Record<string, unknown>
  font: FontFile
  effect: Effect
  /** The fonts the command does something to, in the order of the table: the dialog goes through them. */
  fonts: FontFile[]
  onFont: (id: number) => void
  /** While the fonts are written nothing is drawn. */
  busy: boolean
  /** Another one when the fonts may have changed. */
  version: unknown
  sample: Sample
  onSample: (sample: Sample) => void
}

/** What was drawn last: `of` says of which font and options. */
type Drawn<T> = { of: string; data: T | null; error: string }

/**
 * What a command makes of the font shown, asked once the keys stop on it: a preview hints the
 * glyphs again, which can take a second or two. Null while there is none of this font.
 */
export function usePreview<T>(of: string, more: string, version: unknown, off: boolean, load: () => Promise<T | null>) {
  const [drawn, setDrawn] = useState<Drawn<T> | null>(null)
  useEffect(() => {
    if (off) return
    let live = true
    const timer = setTimeout(() => {
      load()
        // Null: a newer one was asked for meanwhile.
        .then((data) => live && data && setDrawn({ of, data, error: "" }))
        .catch((e) => live && setDrawn({ of, data: null, error: message(e) }))
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
    // `of` and `more` say what `load` asks for: the function is another one at each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [of, more, version, off])
  return drawn?.of === of ? drawn : null
}

/** Under the command opened: what it makes of the font shown, or why it does nothing to it. */
export function Preview(props: PreviewProps) {
  const { font, effect } = props
  if (effect.kind === "none")
    return (
      <p className="text-xs text-muted-foreground">
        {font.file}: {effect.text.replace(/^./, (c) => c.toLowerCase())}.
        {font.variable && " The tools that hint them do it for the default style alone, or break the font: hint the static fonts made from it."}
      </p>
    )
  return props.command.id === "hinting.zones" ? <ZonesPreview {...props} /> : <PixelsPreview {...props} />
}

function PixelsPreview(props: PreviewProps) {
  const { command, font, sample, onSample } = props
  const [large, setLarge] = useState(false)
  const sizes = large ? SIZES : [sample.size]
  const of = JSON.stringify([command.id, props.values, font.id])
  const drawn = usePreview<HintingPixels & { sizes: number[] }>(of, JSON.stringify([sample.text, sizes]), props.version, props.busy, async () => {
    const d = await api.hintingPixels(font.id, command.id, sample.text, sizes)
    return d && { ...d, sizes }
  })
  // How wide the panel is: the pixels are as large as they can be, by whole numbers.
  const [width, setWidth] = useState(0)
  // The drawing of the next font waits in a box as high as this one: nothing under it moves.
  const tall = useRef(166)
  const box = useCallback((el: HTMLElement | null) => {
    if (!el) return
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const data = drawn?.data
  const at = data ? Math.max(0, data.sizes.indexOf(sample.size)) : 0
  const now = data?.now[at]
  const after = data?.after[at]
  const zoom = now ? Math.max(1, Math.min(4, Math.floor((width - 18) / now.w))) : 1
  const saying = (when: string, size: number) => `${sample.text.trim() || "The first characters"}, ${when}, at ${size} px`
  const same = Boolean(now && after && now.src === after.src)
  const field = <Input className="min-w-0 flex-1" value={sample.text} maxLength={60} onChange={(e) => onSample({ ...sample, text: e.target.value })} aria-label="Text of the preview" />
  const notOwn = data && !data.own && <p className="text-xs text-muted-foreground">{sample.text.trim() ? "The font has none of these characters: its first ones are drawn." : "Type a text: meanwhile the first characters of the font are drawn."}</p>
  return (
    <section ref={box} className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <Title font={font} onEnlarge={() => setLarge(true)} />
      {drawn?.error ? (
        <Banner variant="critical">{drawn.error}</Banner>
      ) : !now || !after ? (
        <Waiting height={tall.current} />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2" ref={(el) => void (el && (tall.current = el.offsetHeight))}>
          <Figure title={`Now · ${data!.sizes[at]} px`} onEnlarge={() => setLarge(true)}>
            <Bitmap image={now} zoom={zoom} alt={saying("now", data!.sizes[at])} />
          </Figure>
          <Figure title={`${AFTER} · ${data!.sizes[at]} px`} onEnlarge={() => setLarge(true)}>
            <Bitmap image={after} zoom={zoom} alt={saying(AFTER.toLowerCase(), data!.sizes[at])} />
          </Figure>
        </div>
      )}
      <div className="flex gap-2">
        {field}
        <Select value={sample.size} onChange={(e) => onSample({ ...sample, size: Number(e.target.value) })} aria-label="Size of the preview" title="The size of the text, in pixels">
          {SIZES.map((s) => (
            <option key={s} value={s}>
              {s} px
            </option>
          ))}
        </Select>
      </div>
      {notOwn}
      {same && <p className="text-xs text-muted-foreground">These letters stay the same at this size: enlarge the preview to see the others.</p>}
      {data && data.messages.length > 0 && <p className="text-xs text-muted-foreground">{data.messages.join(". ")}.</p>}
      <LargeDialog {...props} open={large} onOpenChange={setLarge}>
        <FormField label="Text">{field}</FormField>
        {notOwn}
        {drawn?.error ? (
          <Banner variant="critical">{drawn.error}</Banner>
        ) : !data || data.sizes.length < SIZES.length ? (
          <Waiting className="h-[28rem]" />
        ) : (
          <EverySize data={data} after={AFTER} saying={saying} />
        )}
        <p className="text-xs text-muted-foreground">{DRAWN_BY}</p>
      </LargeDialog>
    </section>
  )
}

/** What the font will be: nothing is in the file before Apply. */
const AFTER = "After Apply"

export const DRAWN_BY = "Drawn by FreeType, twice as large. Windows uses the hints in its own way; macOS leaves them out."

/** A text at every size of `SIZES`, now and after: side by side, or one under the other where there is little room. */
export const EverySize = ({ data, after, saying }: { data: HintingPixels; /** What the second drawing is: after which command. Null: nothing changes, and there is none. */ after: string | null; saying: (when: string, size: number) => string }) => {
  const line = "grid grid-cols-[2.5rem_4.25rem_minmax(0,1fr)] items-center gap-x-4 @3xl:grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1fr)]"
  const name = "text-xs text-muted-foreground @3xl:hidden"
  return (
    <div className="@container grid gap-2 @3xl:gap-1">
      <div className={cn(line, "hidden text-xs font-semibold text-muted-foreground @3xl:grid")} aria-hidden>
        <span />
        <span>Now</span>
        <span>{after}</span>
      </div>
      {SIZES.map((s, i) => (
        <div key={s} className={line}>
          <span className="text-right text-xs text-muted-foreground tabular-nums">{s} px</span>
          <span className={name}>Now</span>
          <Bitmap image={data.now[i]} zoom={2} alt={saying("now", s)} />
          {after !== null && (
            <>
              <span className={cn(name, "col-start-2")}>{after}</span>
              <Bitmap image={data.after[i]} zoom={2} alt={saying(after.toLowerCase(), s)} />
            </>
          )}
        </div>
      ))}
    </div>
  )
}

function ZonesPreview(props: PreviewProps) {
  const { font } = props
  const [large, setLarge] = useState(false)
  const drawn = usePreview<HintingZones>(JSON.stringify([props.values.keep_zones, font.id]), "", props.version, props.busy, () => api.hintingZones(font.id))
  const data = drawn?.data
  const drawing = data && <ZonesDrawing d={data} />
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <Title font={font} onEnlarge={() => setLarge(true)} />
      {drawn?.error ? (
        <Banner variant="critical">{drawn.error}</Banner>
      ) : !data ? (
        <Waiting className="h-60" />
      ) : (
        <>
          <Figure title="Zones measured" onEnlarge={() => setLarge(true)}>
            {drawing}
          </Figure>
          <ZonesValues d={data} />
        </>
      )}
      <LargeDialog {...props} open={large} onOpenChange={setLarge}>
        {drawn?.error ? <Banner variant="critical">{drawn.error}</Banner> : !data ? <Waiting className="h-96" /> : drawing}
        <p className="text-xs text-muted-foreground">The hints bring the heights of a zone to the same pixel. {data && changedZones(data)}</p>
      </LargeDialog>
    </section>
  )
}

const Title = (props: { font: FontFile; onEnlarge: () => void }) => (
  <div className="flex min-w-0 items-center gap-1">
    <h3 className="min-w-0 flex-1 truncate text-xs font-semibold text-muted-foreground" title={props.font.file}>
      In {props.font.file}
    </h3>
    <Button variant="invisible" size="sm" className="-my-1 shrink-0 px-1.5 text-muted-foreground" aria-label="Enlarge the preview" title="Enlarge the preview (or double click on it)" onClick={props.onEnlarge}>
      <ScreenFullIcon />
    </Button>
  </div>
)

/** Most drawings come before a second: only then it says that it is drawing. */
function Waiting({ className, height }: { className?: string; height?: number }) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 1000)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div role="status" className={cn("grid place-items-center rounded-md border bg-background text-muted-foreground", className)} style={{ height }}>
      {late && "Drawing…"}
    </div>
  )
}

const Figure = (props: { title: string; onEnlarge: () => void; children: ReactNode }) => (
  <figure className="min-w-0 cursor-zoom-in rounded-md border bg-background" onDoubleClick={props.onEnlarge} title="Double click to enlarge">
    <figcaption className="rounded-t-md border-b bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground">{props.title}</figcaption>
    <div className="p-2">{props.children}</div>
  </figure>
)

/** The pixels of a text, each as a square of `zoom`. */
export const Bitmap = ({ image, zoom, alt }: { image: PixelImage; zoom: number; alt: string }) => (
  <div className="min-w-0 overflow-hidden">
    <img src={image.src} alt={alt} className="max-w-none dark:invert" style={{ width: image.w * zoom, height: image.h * zoom, imageRendering: "pixelated" }} />
  </div>
)

/** The preview in the middle of the window, for the fonts the command does something to. */
const LargeDialog = (props: PreviewProps & { open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) => (
  <StepsDialog open={props.open} onOpenChange={props.onOpenChange} title={props.font.file} description={props.command.title} width="64rem" noun="font" of="to change" steps={props.fonts.map((f) => f.id)} current={props.font.id} onStep={props.onFont}>
    {props.children}
  </StepsDialog>
)

const sameZone = (r: HintingZones["rows"][number]) => r.now?.join() === r.after?.join()

const zoneText = (z: number[] | null) => (z ? `${z[0]} to ${z[1]}` : "none")
const zoneName = (r: HintingZones["rows"][number]) => ZONE_LABEL[r.name] ?? (r.after ? "Other zone, kept" : "Other zone, removed")

/** What the colors of the drawing say, in words. */
function changedZones(d: HintingZones) {
  const changed = d.rows.filter((r) => !sameZone(r))
  if (!changed.length) return "No zone changes."
  return `${changed.some((r) => r.after) ? "Changed, in color" : "Changed"}: ${changed.map((r) => (r.after ? `${zoneName(r)} (${zoneText(r.now)} → ${zoneText(r.after)})` : `${zoneName(r)} (${zoneText(r.now)})`)).join(", ")}.`
}

/** The zones over some letters: those that change in attention, the others in grey. */
function ZonesDrawing({ d }: { d: HintingZones }) {
  const drawn = d.rows.flatMap((r) => (r.after ? [{ zone: r.after, same: sameZone(r) }] : []))
  const top = Math.max(d.upm * 0.7, ...drawn.map((r) => r.zone[1])) + d.upm * 0.08
  const bottom = Math.min(0, ...drawn.map((r) => r.zone[0])) - d.upm * 0.08
  const width = d.width || d.upm
  return (
    <svg viewBox={`0 ${-top} ${width} ${top - bottom}`} className="block max-h-[calc(100dvh-20rem)] w-full" aria-hidden>
      {drawn.map((r) => (
        <rect key={r.zone.join()} x={0} width={width} y={-r.zone[1]} height={Math.max(r.zone[1] - r.zone[0], d.upm / 250)} className={r.same ? "fill-border-emphasis" : "fill-attention-emphasis"} />
      ))}
      <g transform="scale(1,-1)">
        {d.letters.map((l) => (
          <path key={l.x} d={l.d} transform={`translate(${l.x} 0)`} className="fill-foreground" fillOpacity={0.55} />
        ))}
      </g>
    </svg>
  )
}

/** The values of the zones and of the stems, now and after. */
function ZonesValues({ d }: { d: HintingZones }) {
  const lines = [
    ...d.rows.map((r, i) => ({
      key: `zone${i}`,
      name: zoneName(r),
      title: r.name === "" ? "Not measured (BlueValues, OtherBlues)" : "BlueValues, OtherBlues",
      other: r.name === "",
      now: zoneText(r.now),
      after: zoneText(r.after),
      same: sameZone(r),
    })),
    ...d.stems.map((s) => ({ key: s.field, name: s.name, title: s.field, other: false, now: String(s.now ?? "none"), after: String(s.after), same: s.now === s.after })),
  ]
  const changed = lines.filter((l) => !l.same).length
  return (
    <>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="py-0.5 text-left font-semibold">Value</th>
            <th className="py-0.5 pl-3 text-right font-semibold">Now</th>
            <th className="py-0.5 pl-3 text-right font-semibold">{AFTER}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.key}>
              <td className={cn("py-0.5", l.other && "text-muted-foreground")} title={l.title}>
                {l.name}
              </td>
              <td className="py-0.5 pl-3 text-right whitespace-nowrap text-muted-foreground tabular-nums">{l.now}</td>
              <td className={cn("py-0.5 pl-3 text-right whitespace-nowrap tabular-nums", l.same ? "text-muted-foreground" : "font-semibold")}>{l.after}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">{d.same ? "The font has these values already: nothing to change." : changed ? `${plural(changed, "value")} changed.` : "Only the finer values change (BlueScale, StemSnap)."}</p>
    </>
  )
}
