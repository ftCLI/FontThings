import { useEffect, useState } from "react"
import { ChevronLeftIcon, ChevronRightIcon, ScreenFullIcon } from "@primer/octicons-react"
import { FormField } from "@/components/form-field"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import type { FeaturesPreview, FontFile } from "@/lib/api"
import { cn } from "@/lib/utils"
import { plural } from "./common"

type PreviewProps = {
  font: FontFile
  fonts: FontFile[]
  onFont: (id: number) => void
  /** What is drawn (the features, the language), for the title of the dialog. */
  title: string
  /** Over the second line: "With ss07 on". */
  after: string
  /** Why there is nothing to draw in this font. */
  absent: string | null
  id: string
  load: (fontId: number, text: string) => Promise<FeaturesPreview>
  sample: string
  onSample: (text: string) => void
}

/** What some features change in the font clicked, or a text typed: before and after; a double click shows it large. */
export function Preview(props: PreviewProps) {
  const { font, sample, load, id } = props
  const absent = Boolean(props.absent)
  const [drawn, setDrawn] = useState<FeaturesPreview | null>(null)
  const [large, setLarge] = useState(false)
  useEffect(() => {
    let live = true
    if (absent) return setDrawn(null)
    load(font.id, sample)
      .then((d) => live && setDrawn(d))
      .catch(() => live && setDrawn(null))
    return () => {
      live = false
    }
    // `id` says what `load` draws: the function is another one at each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [font, sample, id, absent])
  const more = drawn ? drawn.lines.length > 1 : false
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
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
          <DialogDescription>{props.title}</DialogDescription>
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
  const why = props.absent
    ? props.absent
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
        const same = line.before.ids.join() === line.after.ids.join() && line.before.width === line.after.width
        return (
          <div key={i} className="grid gap-2">
            {(["before", "after"] as const).map((side) => {
              const d = line[side]
              return (
                <div key={side} className="grid gap-1">
                  {(i === 0 || line.language) && (
                    <span className="text-xs text-muted-foreground">
                      {side === "before" ? "Now" : props.after}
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
