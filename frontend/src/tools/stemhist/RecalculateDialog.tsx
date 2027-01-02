import { useEffect, useRef, useState } from "react"
import { ChevronDownIcon, ChevronRightIcon } from "@primer/octicons-react"
import { ChoiceField, FormField } from "@/components/form-field"
import { NumberField } from "@/components/number-field"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import { plural } from "@/tools/features/common"
import type { RecalculateOptions } from "./api"

/** The zones ftcli measures, from the highest: those with their round edge under the flat one are `low`. */
const ZONES = [
  { id: "ascender", label: "Ascender" },
  { id: "cap-height", label: "Cap height" },
  { id: "figures", label: "Figures" },
  { id: "x-height", label: "x-height" },
  { id: "baseline", label: "Baseline", low: true },
  { id: "descender", label: "Descender", low: true },
]
const LETTERS = [
  { id: "std_h", label: "Standard horizontal" },
  { id: "std_v", label: "Standard vertical" },
  { id: "snap_h", label: "Other horizontal" },
  { id: "snap_v", label: "Other vertical" },
] as const
/** The limits of `stems_recalc.py`. */
const WIDTHS = { kind: "int" as const, min: 1, max: 12 }
const DISTANCE = { kind: "int" as const, min: 0, max: 20 }
const ANGLE = { kind: "float" as const, min: -89, max: 89, empty: "the one of each font" }
const HEIGHT = { kind: "int" as const, min: -32768, max: 32767, empty: "measured" }

type Typed = Record<string, [number | null, number | null]>
type Form = Omit<RecalculateOptions, "by_hand"> & { by_hand: Typed }
const START: Form = {
  zones: true,
  stems: true,
  keep: true,
  family: false,
  single_family: false,
  by_hand: {},
  curves: false,
  max_h: 2,
  max_v: 2,
  samples: true,
  letters: { std_h: "", std_v: "", snap_h: "", snap_v: "" },
  distance: 1,
  angle: null,
}

/** Why a zone typed by hand can't be used, if so. */
function zoneProblem([flat, round]: [number | null, number | null], low?: boolean): string | null {
  if (flat === null && round === null) return null
  if (flat === null || round === null) return "Type both edges, or none"
  if (low ? round > flat : round < flat) return low ? "The round edge is under the flat one" : "The round edge is over the flat one"
  return null
}

/**
 * What to recalculate, and how: the options of `ftcli otf recalc-zones` and `otf recalc-stems`.
 * The seldom used ones are behind "More options".
 */
export function RecalculateDialog(props: { open: boolean; /** How many fonts, and if they are the selected ones. */ count: number; selected: boolean; onClose: () => void; onRecalculate: (options: RecalculateOptions) => void }) {
  const { open, count } = props
  const [form, setForm] = useState<Form>(START)
  const [more, setMore] = useState(false)
  const [tried, setTried] = useState(false)
  /** The number fields whose text can't be a value. */
  const [wrong, setWrong] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (!open) return
    setTried(false)
    setWrong(new Set())
  }, [open])
  const set = (part: Partial<Form>) => setForm((f) => ({ ...f, ...part }))
  const problem = (id: string) => (is: boolean) =>
    setWrong((w) => {
      if (w.has(id) === is) return w
      const next = new Set(w)
      if (is) next.add(id)
      else next.delete(id)
      return next
    })
  const byHand = (id: string) => form.by_hand[id] ?? [null, null]
  const zoneWrong = form.zones && ZONES.some((z) => zoneProblem(byHand(z.id), z.low))
  const nothing = !form.zones && !form.stems
  const run = () => {
    setTried(true)
    if (zoneWrong) setMore(true)
    if (nothing || zoneWrong || wrong.size) return
    const typed = ZONES.flatMap((z) => (form.zones && byHand(z.id)[0] !== null ? [[z.id, byHand(z.id) as [number, number]] as const] : []))
    props.onRecalculate({ ...form, by_hand: Object.fromEntries(typed) })
  }
  // Enter in a number: its value has to be here first.
  const last = useRef(run)
  last.current = run
  const enter = () => void setTimeout(() => last.current())
  const More = more ? ChevronDownIcon : ChevronRightIcon
  const noStems = !form.stems
  const noLetters = noStems || !form.samples

  return (
    <Dialog open={open} onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Recalculate zones and stems</DialogTitle>
          <DialogDescription>Each font gets what its own glyphs measure. The new values wait for Write, and one Undo takes them all back.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          {tried && nothing && <Banner variant="critical">Choose the zones, the stems or both.</Banner>}
          <div className="grid grid-cols-2 gap-x-8">
            <section className="grid content-start gap-3" aria-label="Zones">
              <ChoiceField control={<Checkbox className="mt-0.5" checked={form.zones} onCheckedChange={(v) => set({ zones: v === true })} />} label={<span className="font-semibold">Zones</span>} />
              <div className="grid gap-3 pl-6.5">
                <ChoiceField
                  disabled={!form.zones}
                  control={<Checkbox className="mt-0.5" disabled={!form.zones} checked={form.keep} onCheckedChange={(v) => set({ keep: v === true })} />}
                  label="Keep the other zones"
                  help="Those that are not measured stay, such as the one of the small caps."
                />
                <ChoiceField
                  disabled={!form.zones}
                  control={<Checkbox className="mt-0.5" disabled={!form.zones} checked={form.family} onCheckedChange={(v) => set({ family: v === true })} />}
                  label="Family zones too"
                  help="Of the fonts recalculated, the one nearest to Regular gives its zones to the others of its family (FamilyBlues)."
                />
                {form.family && (
                  <ChoiceField
                    disabled={!form.zones}
                    className="pl-6.5"
                    control={<Checkbox className="mt-0.5" disabled={!form.zones} checked={form.single_family} onCheckedChange={(v) => set({ single_family: v === true })} />}
                    label="All the fonts are one family"
                    help="Also those with another family name."
                  />
                )}
              </div>
            </section>
            <section className="grid content-start gap-3" aria-label="Stems">
              <ChoiceField control={<Checkbox className="mt-0.5" checked={form.stems} onCheckedChange={(v) => set({ stems: v === true })} />} label={<span className="font-semibold">Stems</span>} />
              <div className="grid gap-3 pl-6.5">
                <ChoiceField disabled={noStems} control={<Checkbox className="mt-0.5" disabled={noStems} checked={form.curves} onCheckedChange={(v) => set({ curves: v === true })} />} label="Include curved stems" help="Also the sides of the round letters." />
                <div className="grid grid-cols-2 items-start gap-3">
                  {(["max_h", "max_v"] as const).map((id) => (
                    <FormField key={id} label={id === "max_h" ? "Horizontal widths" : "Vertical widths"} limits="1 to 12" disabled={noStems}>
                      <NumberField limits={WIDTHS} increment={1} disabled={noStems} value={form[id]} onChange={(v) => v !== null && set({ [id]: v })} onProblem={problem(id)} onEnter={enter} />
                    </FormField>
                  ))}
                </div>
                <FormField as="div" label="Measure on" disabled={noStems}>
                  <div className="flex gap-4" role="radiogroup" aria-label="Measure on">
                    <ChoiceField disabled={noStems} control={<Radio name="measure-on" className="mt-0.5" disabled={noStems} checked={form.samples} onChange={() => set({ samples: true })} />} label="Sample letters" />
                    <ChoiceField disabled={noStems} control={<Radio name="measure-on" className="mt-0.5" disabled={noStems} checked={!form.samples} onChange={() => set({ samples: false })} />} label="Every glyph (slower)" />
                  </div>
                </FormField>
              </div>
            </section>
          </div>
          <Button variant="invisible" className="-ml-2 justify-self-start px-2" aria-expanded={more}
            onClick={() => {
              setMore(!more)
              // What was typed wrong there goes with its field.
              setWrong((w) => new Set([...w].filter((id) => id === "max_h" || id === "max_v")))
            }}
          >
            <More /> {more ? "Fewer options" : "More options: zones typed by hand, sample letters, italic angle"}
          </Button>
          {more && (
            <div className="grid grid-cols-2 gap-x-8">
              <section className="grid content-start gap-2" aria-label="Zones typed by hand">
                <div>
                  <h3 className="font-semibold">Zones typed by hand</h3>
                  <p className="text-xs text-muted-foreground">The heights of the two edges, in every font recalculated. An empty zone is measured.</p>
                </div>
                <div className="grid grid-cols-[6rem_1fr_1fr] gap-2 text-xs text-muted-foreground">
                  <span />
                  <span>Flat edge</span>
                  <span>Round edge</span>
                </div>
                {ZONES.map((z) => {
                  const mine = byHand(z.id)
                  const why = zoneProblem(mine, z.low)
                  // Half typed, it is said only once the command is clicked.
                  const said = why && (tried || !mine.includes(null)) ? why : null
                  return (
                    <div key={z.id} className="grid grid-cols-[6rem_1fr_1fr] items-start gap-2">
                      <span className="leading-8">{z.label}</span>
                      {(["flat", "round"] as const).map((edge, i) => (
                        <div key={edge} className="grid gap-1">
                          <NumberField
                            aria-label={`${z.label}, ${edge} edge`}
                            limits={HEIGHT}
                            placeholder="measured"
                            increment={1}
                            disabled={!form.zones}
                            value={mine[i]}
                            onChange={(v) => set({ by_hand: { ...form.by_hand, [z.id]: i ? [mine[0], v] : [v, mine[1]] } })}
                            onProblem={problem(`${z.id} ${edge}`)}
                            onEnter={enter}
                          />
                        </div>
                      ))}
                      {said && (
                        <span role="alert" className="col-span-2 col-start-2 text-xs text-destructive">
                          {said}
                        </span>
                      )}
                    </div>
                  )
                })}
              </section>
              <section className="grid content-start gap-3" aria-label="How the stems are measured">
                <div className="grid grid-cols-2 items-start gap-3">
                  <FormField label="Group widths within" limits="units" disabled={noStems}>
                    <NumberField limits={DISTANCE} increment={1} disabled={noStems} value={form.distance} onChange={(v) => v !== null && set({ distance: v })} onProblem={problem("distance")} onEnter={enter} />
                  </FormField>
                  <FormField label="Italic angle" limits="degrees" disabled={noStems}>
                    <NumberField limits={ANGLE} increment={0.5} decimals={2} placeholder="of each font" disabled={noStems} value={form.angle} onChange={(angle) => set({ angle })} onProblem={problem("angle")} onEnter={enter} />
                  </FormField>
                </div>
                <div>
                  <h3 className="font-semibold">Sample letters</h3>
                  <p className="text-xs text-muted-foreground">{form.samples ? "The letters measured for each width. An empty field has the usual ones." : "Every glyph is measured: no letters to choose."}</p>
                </div>
                {LETTERS.map((l) => (
                  <label key={l.id} className="grid grid-cols-[9rem_1fr] items-center gap-2">
                    {l.label}
                    <Input
                      placeholder="usual letters"
                      disabled={noLetters}
                      spellCheck={false}
                      value={form.letters[l.id]}
                      onChange={(e) => set({ letters: { ...form.letters, [l.id]: e.target.value } })}
                      onKeyDown={(e) => e.key === "Enter" && enter()}
                    />
                  </label>
                ))}
              </section>
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <span className="mr-auto self-center text-muted-foreground">{props.selected ? `The ${plural(count, "font")} selected` : count > 1 ? "All the fonts: none is selected" : "The font open"}</span>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" onClick={run}>
            Recalculate {plural(count, "font")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
