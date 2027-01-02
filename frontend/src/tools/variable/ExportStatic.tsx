import { useEffect, useMemo, useState, type CSSProperties } from "react"
import { ChoiceField, FormField } from "@/components/form-field"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import { message, plural } from "@/tools/features/common"
import { variable, type Font, type KeptFamily, type Place, type Planned } from "./api"
import { Output, Several, formatsOf, slopeLabel, useOutput, Wrong, type Run } from "./export-parts"
import { familyFor, missingOf, roleOf, rowAt, styleOf, type Doc, type Family, type Row } from "./family"

/** A static font for each instance, in the upright and in the italic font. */
export function ExportStatic(props: {
  family: Family
  font: Font
  doc: Doc
  /** Only the place where the sliders are, at first. */
  one: boolean
  at: Place
  draw: (at: Place, font: Font) => CSSProperties
  kept: KeptFamily
  onKeep: (now: Partial<KeptFamily>) => void
  onValues: (tag: string) => void
  onRun: Run
  onClose: () => void
}) {
  const { family, font, doc, at, kept } = props
  const [which, setWhich] = useState<"all" | "in" | "here">(props.one ? "here" : "all")
  const [slopes, setSlopes] = useState(family.fonts.map((f) => String(f.id)))
  const [formats, setFormats] = useState(["desktop"])
  const [name, setName] = useState(kept.family ?? family.name)
  const [inFamily, setInFamily] = useState(kept.inFamily ?? false)
  const [overlaps, setOverlaps] = useState<"keep" | "remove">("keep")
  const [to, setTo] = useOutput(font, "static")
  const [out, setOut] = useState<string[]>([])
  const [plan, setPlan] = useState<Record<string, Planned>>({})
  const [asked, setAsked] = useState(false)
  const [problem, setProblem] = useState("")
  const [working, setWorking] = useState(false)

  const listed = useMemo(() => {
    const here: Row = rowAt(font, doc, at) ?? { id: "here", at, fromFont: false, inFont: false }
    const rows = which === "here" ? [here] : doc.rows.filter((r) => which === "all" || r.inFont)
    return [...rows].sort((a, b) => font.axes.reduce((d, x) => d || a.at[x.tag] - b.at[x.tag], 0))
  }, [font, doc, at, which])
  const unnamed = listed.filter((r) => missingOf(font, doc, r).length)
  const list = useMemo(
    () =>
      family.fonts
        .filter((f) => slopes.includes(String(f.id)))
        .flatMap((f) =>
          listed
            .filter((r) => !missingOf(f, doc, r).length)
            .map((r) => {
              const { classless, ...style } = styleOf(f, doc, r, familyFor(family, f, name.trim()), inFamily)
              return { key: `${f.id} ${r.id}`, row: r, source: f, classless, font: { id: f.id, at: r.at, ...style } }
            }),
        ),
    [family, slopes, listed, doc, name, inFamily],
  )
  const words = font.axes.some((a) => ["width", "optical", "other"].includes(roleOf(doc, a.tag)) && doc.names[a.tag].some((n) => !n.elidable))
  const chosen = list.filter((i) => !out.includes(i.key))
  const asking = JSON.stringify([list.map((i) => i.font), formats, to.folder, out])
  useEffect(() => {
    let live = true
    const timer = setTimeout(
      () =>
        variable.planStatic(chosen.map((i) => i.font), formats, to.folder).then(
          (found) => live && setPlan(Object.fromEntries(chosen.map((i, n) => [i.key, found[n]]))),
          () => {},
        ),
      150,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
    // What is asked is all in `asking`.
  }, [asking]) // eslint-disable-line react-hooks/exhaustive-deps

  const files = chosen.length * formats.length
  const classless = font.axes.filter((a) => chosen.some((i) => i.classless.some((x) => x.tag === a.tag)))
  const there = chosen.filter((i) => plan[i.key]?.exists).length
  const lacks = !formats.length
    ? "Choose a format."
    : !chosen.length
      ? "No instance is chosen."
      : classless.length
        ? `The values of ${classless.map((a) => a.name).join(", ")} need their class: set it in their list.`
        : chosen.some((i) => plan[i.key]?.problem)
          ? "Some names can't be used: see the list."
          : !to.folder.trim()
            ? "Choose the folder of the new files."
            : ""
  const go = async () => {
    setAsked(true)
    if (lacks || !name.trim()) return
    props.onKeep({ family: name.trim() === family.name ? undefined : name.trim(), inFamily })
    setWorking(true)
    setProblem("")
    try {
      await props.onRun(variable.exportStatic(chosen.map((i) => i.font), formats, to, overlaps))
      props.onClose()
    } catch (e) {
      setProblem(message(e))
    } finally {
      setWorking(false)
    }
  }
  const inFont = doc.rows.filter((r) => r.inFont).length
  const radio = (group: string, checked: boolean, label: string, set: () => void) => <ChoiceField control={<Radio className="mt-0.5" name={group} checked={checked} onChange={set} />} label={label} />
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Export static fonts</DialogTitle>
          <DialogDescription>A font for each instance. The variable fonts stay as they are.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          {(problem || (asked && lacks)) && <Banner variant="critical">{problem || lacks}</Banner>}
          <div className="grid grid-cols-2 gap-6">
            <div className="grid content-start gap-4">
              <FormField as="div" label="Instances">
                {radio("variable-which", which === "all", `All ${doc.rows.length}`, () => setWhich("all"))}
                {inFont < doc.rows.length && radio("variable-which", which === "in", `The ${inFont} in the font`, () => setWhich("in"))}
                {radio("variable-which", which === "here", "Only where the sliders are", () => setWhich("here"))}
              </FormField>
              {family.fonts.length > 1 && <Several label="Fonts" all={family.fonts.map((f) => [String(f.id), slopeLabel(family, f)])} value={slopes} onChange={setSlopes} />}
              <Several label="Format" all={formatsOf(font)} value={formats} onChange={setFormats} />
              <FormField label="Family name" help={asked && !name.trim() ? <Wrong>Type the family name</Wrong> : undefined}>
                <Input value={name} onChange={(e) => setName(e.target.value)} />
              </FormField>
              {words && (
                <FormField as="div" label="The words of width, size and other axes">
                  {radio("variable-words", !inFamily, "In the style: one family", () => setInFamily(false))}
                  {radio("variable-words", inFamily, "In the family name: a family for each", () => setInFamily(true))}
                </FormField>
              )}
              <FormField as="div" label="Overlapping contours">
                {radio("variable-overlaps", overlaps === "keep", "Keep them, as in the variable font", () => setOverlaps("keep"))}
                {radio("variable-overlaps", overlaps === "remove", "Remove them (it takes longer)", () => setOverlaps("remove"))}
              </FormField>
              <Output name="variable-static-taken" value={to} onChange={setTo} onError={setProblem} />
            </div>
            <div className="grid min-w-0 content-start gap-2">
              <h3 className="text-xs font-semibold">What you get{there > 0 && <span className="font-normal text-muted-foreground">{`: ${there} there already, ${to.replace ? "replaced" : "the new ones get a number"}`}</span>}</h3>
              {unnamed.length > 0 && (
                <Banner variant="warning">
                  {plural(unnamed.length, "instance")} left out: {[...new Set(unnamed.flatMap((r) => missingOf(font, doc, r).map((a) => `${a.name} ${r.at[a.tag]}`)))].join(", ")} has no name yet. Type it in the title of its column or row.
                </Banner>
              )}
              {classless.map((a) => (
                <Banner key={a.tag} variant="warning" actions={<Button onClick={() => props.onValues(a.tag)}>Set the classes…</Button>}>
                  The font can't tell the class of the values of {a.name}, a {roleOf(doc, a.tag)} of its own.
                </Banner>
              ))}
              <div className="max-h-[26rem] overflow-y-auto rounded-md border" role="group" aria-label="What you get">
                {list.map((i) => {
                  const planned = plan[i.key]
                  const on = !out.includes(i.key)
                  return (
                    <div key={i.key} className="flex min-h-11 items-center gap-3 border-b px-3 py-1 last:border-b-0">
                      <Checkbox aria-label={`Export ${i.font.family} ${i.font.style}`} checked={on} onCheckedChange={(yes) => setOut(yes === true ? out.filter((k) => k !== i.key) : [...out, i.key])} />
                      <span aria-hidden className="at-place w-10 shrink-0 text-2xl leading-none" style={props.draw(i.row.at, i.source)}>
                        {font.sample.slice(0, 2)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate">
                          {i.font.family} {i.font.style}
                        </span>
                        {on && planned?.problem ? <span className="block text-xs text-destructive">{planned.problem}</span> : <span className="block truncate text-xs text-muted-foreground">{on ? planned?.file : "Left out"}</span>}
                      </span>
                    </div>
                  )
                })}
                {!list.length && <p className="px-3 py-2 text-muted-foreground">No instance to export.</p>}
              </div>
            </div>
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" disabled={working} onClick={() => void go()}>
            {files ? `Export ${plural(files, "file")}` : "Export"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
