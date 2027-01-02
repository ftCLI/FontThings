import { useEffect, useId, useRef, useState } from "react"
import { ChoiceField, FormField } from "@/components/form-field"
import { NumberField } from "@/components/number-field"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import type { HintingPixels } from "@/lib/api"
import { plural } from "@/tools/features/common"
import { DRAWN_BY, EverySize, SIZES, usePreview, type Sample } from "@/tools/hinting/preview"
import { stemhist, type Hints, type StemhistFont, type StemsChoice } from "./api"
import { noValues, startFrom } from "./stems"
import { Problem, type ViewProps } from "./stems-parts"

/** What to do with the hints, and how: in the page for a font, in the dialog for several. `drop`: the zones and the stems go with them. */
export type HintsForm = { hints: Hints; fix_stems: boolean; tolerance: number; drop: boolean }
/** The default and the limits of `ftcli otf fix-hintmasks`. */
export const TOLERANCE = 10
const LIMITS = { kind: "int" as const, min: 0, max: 100 }

/** What a write makes of the hints of a font, in words; what it has when they stay. */
export function hintsText(f: StemhistFont): { now: string; after: string } {
  const now = f.hinted ? "Hinted" : "No hints"
  return { now, after: { keep: now, new: "New hints", fix: "Stems fixed", remove: "No hints" }[f.hints] }
}

/** The four choices, with the options of the one chosen under it. */
export function HintChoices(props: { value: HintsForm; onChange: (value: HintsForm) => void; disabled?: boolean; /** Why the choices that need hints can't be made. */ bare?: string; /** Under New hints, what else it does. */ note?: string; keepHelp: string; onProblem?: (problem: boolean) => void; onEnter?: () => void }) {
  const { value, onChange, disabled } = props
  const set = (part: Partial<HintsForm>) => onChange({ ...value, ...part })
  // The dialog is over the page, which has the same choices.
  const group = useId()
  const choice = (hints: Hints, label: string, help: string, off = false) => (
    <ChoiceField
      disabled={disabled || off}
      control={<Radio name={group} className="mt-0.5" disabled={disabled || off} checked={value.hints === hints} onChange={() => set({ hints, drop: false })} />}
      label={label}
      help={off ? props.bare : help}
    />
  )
  return (
    <div role="radiogroup" aria-label="Hints" className="grid content-start gap-3">
      {choice("keep", "As they are", props.keepHelp)}
      {choice("new", "New hints", `Made with otfautohint, on the zones and the stems. ${props.note ?? "They take the place of those there are."}`)}
      {value.hints === "new" && (
        <ChoiceField
          className="pl-6.5"
          disabled={disabled}
          control={<Checkbox className="mt-0.5" disabled={disabled} checked={value.fix_stems} onCheckedChange={(v) => set({ fix_stems: v === true })} />}
          label="Fix overlapping stems"
          help="Fewer kinks and steps in the letters on Windows."
        />
      )}
      {choice("fix", "Fix overlapping stems only", "The hints stay, and stems nearly alike become one: for fonts hinted with other tools.", !!props.bare)}
      {value.hints === "fix" && (
        <FormField label="Tolerance" limits="0 to 100, in thousandths of the em" help="How far apart two stems can be to become one." className="pl-6.5">
          <NumberField limits={LIMITS} increment={1} disabled={disabled} value={value.tolerance} onChange={(v) => v !== null && set({ tolerance: v })} onProblem={props.onProblem} onEnter={props.onEnter} />
        </FormField>
      )}
      {choice("remove", "Remove", "Smaller files, for screens that don't use the hints.", !!props.bare)}
      {value.hints === "remove" && (
        <ChoiceField
          className="pl-6.5"
          disabled={disabled}
          control={<Checkbox className="mt-0.5" disabled={disabled} checked={value.drop} onCheckedChange={(v) => set({ drop: v === true })} />}
          label="Remove the zones and stems too"
          help="New hints, later, would measure them again."
        />
      )}
    </div>
  )
}

/** The hints of the font shown: what Write does to them on the left, a text at every size on the right. */
export function HintsView(props: ViewProps & { font: StemhistFont; version: number; sample: Sample; onSample: (sample: Sample) => void }) {
  const { data, choice, disabled, font, sample } = props
  const empty = noValues(choice)
  const bare = noValues(data.now)
  const value: HintsForm = { hints: data.hints, fix_stems: choice.fix_stems, tolerance: choice.tolerance, drop: data.hints === "remove" && empty }
  const change = (v: HintsForm) => {
    let next: StemsChoice = { ...choice, hints: v.hints, fix_stems: v.fix_stems, tolerance: v.tolerance }
    if (v.drop) next = startFrom(next, null, "both")
    // What went with the hints comes back with them.
    else if (value.drop) next = startFrom(next, data.now, "both")
    // New hints line up with the zones: a font with none gets those measured.
    if (v.hints === "new" && noValues(next) && data.found) next = startFrom(next, data.found, "both")
    props.onChoose(next)
  }
  const stopped = data.problems.some((p) => p.stops)
  const drawn = usePreview<HintingPixels>(`${font.id} ${data.changed} ${data.hints}`, JSON.stringify([choice, data.changed, sample.text]), props.version, disabled || stopped, () => stemhist.pixels(font.id, sample.text, SIZES))
  const pixels = drawn?.data
  const saying = (when: string, size: number) => `${sample.text.trim() || "The first characters"}, ${when}, at ${size} px`
  return (
    // In a narrow window the preview goes under the choices.
    <div className="@container h-full min-h-0 overflow-y-auto">
      <div className="grid gap-6 px-4 pt-2 pb-3 @2xl:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] @6xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
      <section className="grid content-start gap-3" aria-label="Hints">
        <div className="flex min-h-8 flex-wrap items-center gap-x-3">
          <h2 className="text-base font-semibold">Hints</h2>
          <span className="text-muted-foreground">{data.hinted ? "The font has hints" : "The font has no hints"}</span>
        </div>
        <HintChoices
          value={value}
          onChange={change}
          disabled={disabled}
          bare={data.hinted ? undefined : "The font has no hints."}
          keepHelp={data.hinted ? "Also when the zones or the stems change: the hints stay those made for the old ones." : "The font stays without hints."}
          note={bare ? (data.found ? "The font has no zones nor stems: those measured on its glyphs are added." : `The font has no zones, and they can't be measured (${data.why}).`) : data.hinted ? "They take the place of those of the font." : " "}
        />
        {stopped && <Problem problems={props.problems} about="zones" />}
      </section>
      <section className="grid min-w-0 content-start gap-3" aria-label="Preview">
        <Input className="w-full max-w-md" value={sample.text} maxLength={60} onChange={(e) => props.onSample({ ...sample, text: e.target.value })} aria-label="Text of the preview" />
        {drawn?.error ? <Banner variant="critical">{drawn.error}</Banner> : pixels ? <EverySize data={pixels} after={data.changed ? "After Write" : null} saying={saying} /> : <div role="status" className="grid h-[28rem] place-items-center text-muted-foreground">Drawing…</div>}
        <p className="text-xs text-muted-foreground">{DRAWN_BY}</p>
      </section>
      </div>
    </div>
  )
}

const START: HintsForm = { hints: "new", fix_stems: true, tolerance: TOLERANCE, drop: false }

/** The same choices for several fonts. */
export function HintsDialog(props: { open: boolean; /** The selected fonts, or all. */ fonts: StemhistFont[]; selected: boolean; onClose: () => void; onChange: (fontIds: number[], form: HintsForm) => void }) {
  const { open, fonts } = props
  const [form, setForm] = useState(START)
  const [only, setOnly] = useState(false)
  const [tried, setTried] = useState(false)
  const wrong = useRef(false)
  useEffect(() => {
    if (!open) return
    setForm(START)
    setOnly(false)
    setTried(false)
    wrong.current = false
  }, [open])
  const change = (v: HintsForm) => {
    // A tolerance typed wrong goes with its field.
    if (v.hints !== form.hints) wrong.current = false
    setForm(v)
  }
  const bare = fonts.filter((f) => !f.hinted)
  const taken = form.hints === "new" ? (only ? bare : fonts) : form.hints === "keep" ? fonts : fonts.filter((f) => f.hinted)
  const unmeasured = form.hints === "new" ? taken.filter((f) => noValues(f.values)).length : 0
  const run = () => {
    setTried(true)
    if (!wrong.current && taken.length) props.onChange(taken.map((f) => f.id), form)
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Change hints</DialogTitle>
          <DialogDescription>The change waits for Write, and one Undo takes it back from all the fonts.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          {tried && !taken.length && <Banner variant="critical">None of these fonts has hints.</Banner>}
          <HintChoices value={form} onChange={change} keepHelp="Also where the zones or the stems change." onProblem={(p) => (wrong.current = p)} onEnter={() => void setTimeout(run)} />
          {form.hints === "new" && bare.length > 0 && bare.length < fonts.length && (
            <ChoiceField className="border-t pt-4" control={<Checkbox className="mt-0.5" checked={only} onCheckedChange={(v) => setOnly(v === true)} />} label={`Only the fonts without hints (${bare.length})`} help="The others keep theirs." />
          )}
          {unmeasured > 0 && <Banner>{unmeasured === 1 ? "1 font has" : `${unmeasured} fonts have`} no zones nor stems: those measured on {unmeasured === 1 ? "its" : "their"} glyphs are added first.</Banner>}
        </DialogBody>
        <DialogFooter>
          <span className="mr-auto self-center text-muted-foreground">
            {props.selected ? `The ${plural(fonts.length, "font")} selected` : fonts.length > 1 ? "All the fonts: none is selected" : "The font open"}
            {taken.length > 0 && taken.length < fonts.length && !only && ` · ${fonts.length - taken.length} without hints`}
          </span>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" onClick={run}>
            {taken.length ? `Change ${plural(taken.length, "font")}` : "Change"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
