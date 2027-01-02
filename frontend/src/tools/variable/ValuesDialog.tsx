import { useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react"
import { FormField } from "@/components/form-field"
import { NumberField } from "@/components/number-field"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import type { Axis } from "./api"
import { axisLimits } from "./AxisField"
import { classOf, clsOf, nameOf, type Doc } from "./family"
import { near } from "./place"

type Line = { value: number; name: string; cls: number | null; isNew: boolean }
const MOST = 200
const limits = { weight: 1000, width: 9 }

/** All the values of an axis in one list: several added at once, their names typed or pasted, and their classes. */
export function ValuesDialog({ doc, axis, onClose, onDone }: { doc: Doc; axis: Axis; onClose: () => void; onDone: (doc: Doc, label: string) => void }) {
  const kind = classOf(doc, axis.tag)
  const start = useMemo(() => {
    const values = [...doc.names[axis.tag].map((n) => n.value), ...doc.rows.map((r) => r.at[axis.tag])].filter((v, i, all) => all.findIndex((x) => near(x, v)) === i).sort((a, b) => a - b)
    return values.map((value): Line => ({ value, name: nameOf(doc, axis, value)?.name ?? "", cls: clsOf(doc, axis.tag, value) ?? null, isNew: false }))
  }, [doc, axis])
  const [lines, setLines] = useState(start)
  const [range, setRange] = useState({ from: axis.min, to: axis.max, by: 10 ** Math.floor(Math.log10((axis.max - axis.min || 1) / 5)) })
  const [refused, setRefused] = useState("")
  const [asked, setAsked] = useState(false)
  const [wrong, setWrong] = useState<Record<string, boolean>>({})
  const list = useRef<HTMLDivElement>(null)
  const set = (k: number, now: Partial<Line>) => setLines((all) => all.map((l, n) => (n === k ? { ...l, ...now } : l)))
  const go = (k: number, field: string) => list.current?.querySelector<HTMLInputElement>(`[data-line="${k}"] [data-field="${field}"] input`)?.focus()

  const add = () => {
    const { from, to, by } = range
    const many = by > 0 && to >= from ? Math.floor((to - from) / by + 1e-6) + 1 : 0
    if (!many) return setRefused("The last value is before the first one, or the step is 0.")
    if (many > MOST) return setRefused(`That is ${many} values: at most ${MOST} at a time.`)
    const found = Array.from({ length: many }, (_, n) => Number((from + n * by).toFixed(3))).filter((v) => !lines.some((l) => near(l.value, v)))
    setRefused(found.length ? "" : "These values are all in the list already.")
    setLines([...lines, ...found.map((value) => ({ value, name: String(value), cls: null, isNew: true }))].sort((a, b) => a.value - b.value))
  }
  /** The classes between two typed ones, in proportion to the values. */
  const between = () => setLines((all) => all.map((l, k) => {
    if (l.cls !== null) return l
    const before = all.slice(0, k).findLast((x) => x.cls !== null)
    const after = all.slice(k).find((x) => x.cls !== null)
    return before && after ? { ...l, cls: Math.round(before.cls! + ((after.cls! - before.cls!) * (l.value - before.value)) / (after.value - before.value)) } : l
  }))
  /** Cells copied from a spreadsheet, from this line down: names and then classes, or the one column there is. */
  const paste = (e: ClipboardEvent, k: number, field: "name" | "cls") => {
    const text = e.clipboardData.getData("text")
    if (!/[\n\t]/.test(text)) return
    e.preventDefault()
    const cells = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((l) => l.split("\t").map((c) => c.trim()))
    setLines((all) => all.map((l, n) => {
      const row = cells[n - k]
      if (!row) return l
      const cls = Number((field === "cls" ? row[0] : row[1]) || NaN)
      return { ...l, name: field === "name" ? row[0] : l.name, cls: kind && Number.isInteger(cls) && cls >= 1 && cls <= limits[kind] ? cls : l.cls }
    }))
  }
  /** Enter goes to the next line, the arrows up and down. */
  const next = (e: KeyboardEvent, k: number, field: string) => {
    const by = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    go(Math.min(lines.length - 1, Math.max(0, k + by)), field)
  }
  const twin = (k: number) => { const name = lines[k].name.trim(); return name ? lines.find((l, n) => n !== k && l.name.trim() === name) : undefined }

  const save = () => {
    setAsked(true)
    if (Object.values(wrong).some(Boolean)) return
    const same = lines.findIndex((_, k) => twin(k))
    if (same >= 0) return go(same, "name")
    const was = doc.names[axis.tag]
    const names = lines.flatMap((l) => { const old = was.find((n) => near(n.value, l.value)); const name = l.name.trim(); return name ? [old?.name === name ? old : { elidable: false, ...old, value: l.value, name }] : [] })
    const classes = kind ? lines.flatMap((l) => (l.cls === null ? [] : [{ value: l.value, cls: l.cls }])) : doc.classes[axis.tag]
    const named = names.filter((n) => !was.includes(n)).length + was.filter((w) => !names.some((n) => near(n.value, w.value))).length
    const classed = kind && lines.some((l) => l.cls !== (clsOf(doc, axis.tag, l.value) ?? null))
    if (named || classed) onDone({ ...doc, names: { ...doc.names, [axis.tag]: names }, classes: classes ? { ...doc.classes, [axis.tag]: classes } : doc.classes }, named ? `${named} ${named === 1 ? "value" : "values"} of ${axis.name} named` : `The classes of ${axis.name}`)
    onClose()
  }
  const className = kind === "weight" ? "Weight class" : "Width class"
  const columns = cn("grid items-start gap-x-3", kind ? "grid-cols-[4.5rem_minmax(0,1fr)_7rem]" : "grid-cols-[4.5rem_minmax(0,1fr)]")
  const ranged = (label: string, field: "from" | "to" | "by") => (
    <FormField label={label} className="w-24">
      <NumberField limits={field === "by" ? { kind: "float", min: 0, max: null } : axisLimits(axis)} decimals={3} value={range[field]} onChange={(v) => v !== null && setRange({ ...range, [field]: v })} />
    </FormField>
  )
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Values of {axis.name}</DialogTitle>
          <DialogDescription>
            {axis.min} to {axis.max}. Enter goes to the next one, {kind ? "columns" : "a column"} copied from a spreadsheet can be pasted, a name emptied is taken away.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          <div className="flex flex-wrap items-start gap-3">
            {ranged("From", "from")}
            {ranged("To", "to")}
            {ranged("Every", "by")}
            <Button className="mt-6" onClick={add}>
              Add values
            </Button>
          </div>
          {refused && <Banner variant="warning">{refused}</Banner>}
          <div>
            <div className={cn(columns, "border-b px-1 pb-1.5 text-xs font-semibold text-muted-foreground")}>
              <span>Value</span>
              <span>Name</span>
              {kind && <span>{className}</span>}
            </div>
            <div ref={list} className="max-h-80 overflow-y-auto px-1 py-1.5">
              {lines.map((l, k) => {
                const other = asked ? twin(k) : undefined
                return (
                  <div key={l.value} data-line={k} className={cn(columns, "py-0.5")}>
                    <span className="leading-8 tabular-nums">{l.value}</span>
                    <div data-field="name" onPaste={(e) => paste(e, k, "name")} onKeyDown={(e) => next(e, k, "name")}>
                      <Input aria-label={`Name of ${axis.name} ${l.value}`} aria-invalid={other ? true : undefined} className={other && "border-danger-border"} value={l.name} onChange={(e) => set(k, { name: e.target.value })} />
                      {other && (
                        <span role="alert" className="text-xs text-destructive">
                          {other.value} has this name too
                        </span>
                      )}
                    </div>
                    {kind && (
                      <div data-field="cls" onPaste={(e) => paste(e, k, "cls")}>
                        <NumberField
                          limits={{ kind: "int", min: 1, max: limits[kind], empty: "no class" }}
                          aria-label={`${className} of ${axis.name} ${l.value}`}
                          value={l.cls}
                          onChange={(cls) => set(k, { cls })}
                          onEnter={() => go(Math.min(lines.length - 1, k + 1), "cls")}
                          onProblem={(problem) => setWrong((w) => ({ ...w, [l.value]: problem }))}
                        />
                      </div>
                    )}
                  </div>
                )
              })}
              {!lines.length && <p className="py-2 text-muted-foreground">No value yet: add some above.</p>}
            </div>
          </div>
          {lines.some((l) => !l.name.trim() || (kind && l.cls === null)) && (
            <div className="flex flex-wrap gap-2">
              {lines.some((l) => !l.name.trim()) && <Button onClick={() => setLines(lines.map((l) => (l.name.trim() ? l : { ...l, name: String(l.value) })))}>Name the others with their numbers</Button>}
              {kind && lines.some((l) => l.cls === null) && <Button onClick={between}>Fill the classes between</Button>}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
