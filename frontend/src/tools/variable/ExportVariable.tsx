import { useState } from "react"
import { FormField } from "@/components/form-field"
import { NumberField } from "@/components/number-field"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { message, plural } from "@/tools/features/common"
import { variable, type Axis, type Changes, type Font, type Place } from "./api"
import { axisLimits } from "./AxisField"
import { Output, Several, formatsOf, useOutput, Wrong, type Run } from "./export-parts"
import { baseOf, composed, familyFor, inFontName, missingOf, rowAt, shownName, styleOf, type Doc, type Family } from "./family"
import { near } from "./place"

type How = "whole" | "part" | "one"
/** What an axis keeps: from, to, and the default, which is the style the font opens with. */
type Kept = { how: How; from: number; to: number; opens: number }
const HOW = [
  { value: "whole", label: "Whole" },
  { value: "part", label: "A part" },
  { value: "one", label: "One value" },
] as const

/** A variable font with less of its axes. What waits for Write is in it too. */
export function ExportVariable(props: { family: Family; font: Font; doc: Doc; at: Place; changes: Changes; onValues: (tag: string) => void; onRun: Run; onClose: () => void }) {
  const { family, font, doc, at } = props
  const [kept, setKept] = useState<Record<string, Kept>>(() => Object.fromEntries(font.axes.map((a) => [a.tag, { how: "whole", from: a.min, to: a.max, opens: a.default }])))
  const [name, setName] = useState(family.name)
  const [formats, setFormats] = useState(["desktop"])
  const [to, setTo] = useOutput(font, "variable")
  const [asked, setAsked] = useState(false)
  const [problem, setProblem] = useState("")
  const [working, setWorking] = useState(false)
  const [wrong, setWrong] = useState<Record<string, boolean>>({})

  const fixed = font.axes.filter((a) => kept[a.tag].from === kept[a.tag].to)
  const cut = font.axes.some((a) => kept[a.tag].from !== a.min || kept[a.tag].to !== a.max || kept[a.tag].opens !== a.default)
  const inFont = doc.rows.filter((r) => r.inFont)
  const dropped = inFont.filter((r) => font.axes.some((a) => r.at[a.tag] < kept[a.tag].from - 0.002 || r.at[a.tag] > kept[a.tag].to + 0.002))
  const all = fixed.length === font.axes.length
  // Where its default moves, the font is named after the new one.
  const opens: Place = Object.fromEntries(font.axes.map((a) => [a.tag, kept[a.tag].opens]))
  const inside = font.axes.filter((a) => opens[a.tag] !== a.default && kept[a.tag].from < opens[a.tag] && opens[a.tag] < kept[a.tag].to)
  const moved = font.axes.filter((a) => !near(opens[a.tag], a.default))
  const row = rowAt(font, doc, opens)
  const unnamed = moved.length ? (row ? missingOf(font, doc, row) : composed(font, doc, opens).missing) : []
  const word = row?.name ?? composed(font, doc, opens).name
  // The class that only the page knows: needed of an axis whose default moves.
  const style = (f: Font) => styleOf(f, doc, row ?? { id: "", at: opens, fromFont: false, inFont: false }, name, false)
  const classless = style(font).classless.filter((a) => moved.includes(a))
  const lacks = !cut
    ? "The font keeps all its axes: take something away from one."
    : all
      ? "With one value for every axis it is a static font: export it from Static fonts, or keep a part of an axis."
      : unnamed.length
        ? `The font would open at ${unnamed.map((a) => `${a.name} ${opens[a.tag]}`).join(", ")}, which has no name yet: type it in the title of its column or row, or open at ${unnamed.map((a) => a.default).join(", ")}.`
        : classless.length
          ? `${classless.map((a) => `${a.name} ${opens[a.tag]}`).join(", ")} needs its class.`
          : !formats.length
            ? "Choose a format."
            : !to.folder.trim()
              ? "Choose the folder of the new files."
              : ""
  const go = async () => {
    setAsked(true)
    if (lacks || !name.trim() || Object.values(wrong).some(Boolean)) return
    const limits = Object.fromEntries(font.axes.map((a) => [a.tag, [kept[a.tag].from, kept[a.tag].opens, kept[a.tag].to] as [number, number, number]]))
    const fonts = family.fonts.map((f) => ({
      id: f.id,
      limits,
      was: f.family,
      family: familyFor(family, f, name.trim()) + f.family.slice(baseOf(f).length),
      style: moved.length ? inFontName(f, word) : null,
      more: moved.length ? style(f).more : {},
    }))
    setWorking(true)
    setProblem("")
    try {
      await props.onRun(variable.exportSmaller(fonts, props.changes, formats, to))
      props.onClose()
    } catch (e) {
      setProblem(message(e))
    } finally {
      setWorking(false)
    }
  }
  const field = (a: Axis, label: string, value: number, min: number, max: number, set: (v: number) => void) => (
    <FormField label={label} className="w-24">
      <NumberField limits={axisLimits(a, min, max)} decimals={3} aria-label={`${a.name}, ${label.toLowerCase()}`} value={value} onChange={(v) => v !== null && set(v)} onProblem={(p) => setWrong((w) => ({ ...w, [`${a.tag} ${label}`]: p }))} />
    </FormField>
  )
  const axis = (a: Axis) => {
    const k = kept[a.tag]
    const set = (now: Partial<Kept>) => setKept((all) => ({ ...all, [a.tag]: { ...all[a.tag], ...now } }))
    const range = (from: number, to: number) => set({ from, to, opens: Math.min(to, Math.max(from, k.opens)) })
    const choose = (how: How) => {
      // The fields of before are gone, and what was wrong in them.
      setWrong({})
      if (how === "one") set({ how, from: at[a.tag], to: at[a.tag], opens: at[a.tag] })
      else set({ how, from: a.min, to: a.max, opens: a.default })
    }
    return (
      <div key={a.tag} className="grid gap-2 border-b px-3 py-2.5 last:border-b-0">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate">
            <span className="font-semibold">{a.name}</span>{" "}
            <span className="text-xs text-muted-foreground">
              {a.tag}, {a.min} to {a.max}
              {a.hidden ? ", hidden" : ""}
            </span>
          </span>
          <SegmentedControl aria-label={`What to keep of ${a.name}`} value={k.how} segments={HOW} onChange={choose} />
        </div>
        {k.how === "part" && (
          <div className="flex items-start gap-3">
            {field(a, "From", k.from, a.min, k.to, (v) => range(v, k.to))}
            {field(a, "To", k.to, k.from, a.max, (v) => range(k.from, v))}
            {field(a, "Opens at", k.opens, k.from, k.to, (v) => set({ opens: v }))}
          </div>
        )}
        {k.how === "one" && field(a, "Value", k.from, a.min, a.max, (v) => set({ from: v, to: v, opens: v }))}
      </div>
    )
  }
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Export a variable font with less of its axes</DialogTitle>
          <DialogDescription>The fonts open stay as they are. What waits for Write is in the new font too.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          {(problem || (asked && lacks)) && (
            <Banner variant="critical" actions={!problem && classless.length > 0 && <Button onClick={() => props.onValues(classless[0].tag)}>Set it…</Button>}>
              {problem || lacks}
            </Banner>
          )}
          <div className="rounded-md border">{font.axes.map(axis)}</div>
          {cut && !all && (
            <div role="status" className="grid gap-1 rounded-md bg-muted px-3 py-2">
              <span>
                {font.axes.length - fixed.length} of {plural(font.axes.length, "axis", "axes")}, {inFont.length - dropped.length} of {plural(inFont.length, "instance")}
                {family.fonts.length > 1 && ", the same for the upright and the italic font"}
              </span>
              {dropped.length > 0 && (
                <span className="text-muted-foreground">
                  Left out:{" "}
                  {dropped
                    .slice(0, 6)
                    .map((r) => shownName(font, doc, r))
                    .join(", ")}
                  {dropped.length > 6 && ` and ${dropped.length - 6} more`}
                </span>
              )}
              {moved.length > 0 && !unnamed.length && (
                <span className="text-muted-foreground">
                  Opens at {moved.map((a) => `${a.name} ${opens[a.tag]}`).join(", ")}: {name} {inFontName(font, word)}
                </span>
              )}
              {inside.length > 0 && <span className="text-muted-foreground">With {inside.map((a) => a.name).join(", ")} opening at another value the file can get larger.</span>}
            </div>
          )}
          <Several label="Format" all={formatsOf(font)} value={formats} onChange={setFormats} />
          <FormField label="Family name" help={asked && !name.trim() ? <Wrong>Type the family name</Wrong> : undefined}>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <Output name="variable-smaller-taken" value={to} onChange={setTo} onError={setProblem} />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" disabled={working} onClick={() => void go()}>
            Export
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
