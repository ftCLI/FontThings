// What Axes and instances (Names and style) and the Instancer share: the places of the instances,
// the values without a name, the row that adds an instance and the dialogs of several.
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react"
import { AlertIcon, PlusIcon, XIcon } from "@primer/octicons-react"
import { Counter } from "@/components/ui/badge"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ChoiceField, FormField } from "@/components/form-field"
import { NumberField, limitsText } from "@/components/number-field"
import { api, type InfoColumn, type ValueName, type VariableAxis, type VariableFamily } from "@/lib/api"
import { cn } from "@/lib/utils"
import { EditBox } from "@/tools/info/Cell"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** The place of an instance: a value per axis. */
export type At = Record<string, number>
/** A number of an axis, without zeros at the end. */
export const num = (n: number) => String(Math.round(n * 100) / 100)
/** The key of an instance, as Python makes it. */
export const keyOf = (at: At) => Object.keys(at).sort().map((t) => `${t}=${at[t]}`).join(";")
export const sameAt = (x: At, y: At, axes: VariableAxis[]) => axes.every((a) => Math.abs((x[a.tag] ?? a.default) - (y[a.tag] ?? a.default)) < 1e-6)
/** The column of a field typed in a cell (EditBox). */
export const fieldOf = (key: string, name: string, kind: "string" | "int" | "float", field: string, min: number | null = kind === "int" ? 1 : null, max: number | null = kind === "int" ? 1000 : null): InfoColumn => ({ key, name, field, letter: "", kind, width: 0, editable: true, set_only: false, choices: [], min, max, help: "", recalc: null, deletable: false })
export const location = (at: At, axes: VariableAxis[]) => axes.map((a) => `${a.tag} ${num(at[a.tag] ?? a.default)}`).join(" · ")

/** The width a table has, measured on the box it scrolls in: with a panel open in a narrow window its columns give way, as nothing scrolls sideways there. */
export function useRoom() {
  const table = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(Infinity)
  useLayoutEffect(() => {
    const box = table.current!.parentElement!
    const measure = () => setRoom(box.clientWidth)
    measure()
    const seen = new ResizeObserver(measure)
    seen.observe(box)
    return () => seen.disconnect()
  }, [])
  return [table, room] as const
}
/** What the columns of a table take together. */
export const sum = (widths: Record<string, number>) => Object.values(widths).reduce((a, b) => a + b, 0)

/** A value of an axis that some instances wait for: its name or, of a custom axis in the Instancer, the class of OS/2 (`cls`). */
export type MissingValue = { tag: string; value: number; count: number; /** The name it has: only its class is missing. */ name?: string; cls?: "weight" | "width" }

/** The values without a name that some instances need, by axis and value; of one axis with `tag`. */
export function missingOf(axes: VariableAxis[], instances: { missing: { tag: string; value: number }[] }[], tag?: string): MissingValue[] {
  const found = new Map<string, MissingValue>()
  for (const i of instances)
    for (const m of i.missing) {
      const k = `${m.tag}=${m.value}`
      if (!tag || m.tag === tag) found.set(k, { tag: m.tag, value: m.value, count: (found.get(k)?.count ?? 0) + 1 })
    }
  return [...found.values()].sort(byPlace(axes))
}
/** In the order of the axes, then of the values. */
export const byPlace = (axes: VariableAxis[]) => {
  const place = (t: string) => axes.findIndex((a) => a.tag === t)
  return (x: MissingValue, y: MissingValue) => place(x.tag) - place(y.tag) || x.value - y.value
}
/** Over these, the values are named in a dialog, all together, and not in the row of the family. */
const FEW = 3
export const manyMissing = (found: MissingValue[]) => found.length > FEW || found.some((m) => m.cls)

export const SAMPLE = "Hamburgefonstiv 0123"

type Line = Awaited<ReturnType<typeof api.glyphsLine>>

/** A line of text in a font at the place of a instance, drawn by HarfBuzz from the file. */
export function Sample(props: { fontId: number; at: Record<string, number>; text: string }) {
  const [line, setLine] = useState<Line | null>(null)
  const asked = useRef(0)
  const key = JSON.stringify([props.fontId, props.at, props.text])
  useEffect(() => {
    // Only the last one asked for is shown: a line asked before it may come back after it.
    const n = ++asked.current
    window.setTimeout(() => {
      if (n !== asked.current) return
      api.glyphsLine(props.fontId, props.text, props.at).then(
        (l) => {
          if (n === asked.current) setLine(l)
        },
        () => {
          if (n === asked.current) setLine(null)
        },
      )
    }, 150)
  }, [key])
  if (!line) return <div className="h-10" />
  return (
    <svg viewBox={`0 ${-line.upm * 0.95} ${Math.max(line.width, 1)} ${line.upm * 1.25}`} className="h-10 w-full fill-foreground" preserveAspectRatio="xMinYMid meet" role="img" aria-label={props.text}>
      {line.glyphs.map(([d, x, y], n) => (
        <path key={n} d={d} transform={`translate(${x} ${-y}) scale(1 -1)`} />
      ))}
    </svg>
  )
}

type AxisPick = { mode: "one" | "range" | "named"; value: number | null; from: number | null; to: number | null; step: number | null; named: number[] }
const MODES: [AxisPick["mode"], string][] = [
  ["one", "One value"],
  ["range", "Range"],
  ["named", "Named values"],
]

/** The values of a range, From and To included; none when To comes before From. */
function rangeOf(from: number, to: number, step: number): number[] {
  const out: number[] = []
  for (let k = 0; from + k * step <= to + 1e-9 && out.length < 1000; k++) out.push(Math.round((from + k * step) * 100) / 100)
  return out
}

/**
 * Instances, one or many: per axis one value, a range (from, to, step) or some of its named
 * values, and every combination is an instance. With one, a value without a name is named here.
 */
export function AddDialog(props: {
  family: VariableFamily
  /** Those there already. */
  taken: At[]
  /** "named instance" of the fonts, or "instance" of the Instancer. */
  noun: string
  /** Where they go, under the title. */
  into: string
  /** Those there already, in words: "The fonts have". */
  have: string
  start: At | null
  onClose: () => void
  onAdd: (at: At[], names: ValueName[]) => Promise<string | null>
}) {
  const { family, noun } = props
  const [picks, setPicks] = useState<Record<string, AxisPick>>(() =>
    Object.fromEntries(
      family.axes.map((a) => [a.tag, { mode: "one", value: props.start?.[a.tag] ?? a.default, from: a.min, to: a.max, step: a.tag === "wght" ? 100 : Math.max(1, Math.round((a.max - a.min) / 4)), named: [] }]),
    ),
  )
  const [newNames, setNewNames] = useState<Record<string, string>>({})
  // The values without a name take their number ("-100"), when several are added.
  const [numbers, setNumbers] = useState(false)
  const [wrong, setWrong] = useState<Set<string>>(new Set())
  const [tried, setTried] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const namedOf = (a: VariableAxis) => a.values.filter((v) => v.change !== "removed")
  const set = (tag: string, patch: Partial<AxisPick>) => setPicks((s) => ({ ...s, [tag]: { ...s[tag], ...patch } }))
  const problem = (key: string, on: boolean) =>
    setWrong((s) => {
      const n = new Set(s)
      if (on) n.add(key)
      else n.delete(key)
      return n
    })
  const valuesOf = (a: VariableAxis): number[] => {
    const p = picks[a.tag]
    if (p.mode === "one") return p.value === null ? [] : [p.value]
    if (p.mode === "named") return [...p.named].sort((x, y) => x - y)
    return p.from === null || p.to === null || !p.step ? [] : rangeOf(p.from, p.to, p.step)
  }
  const lists = family.axes.map(valuesOf)
  const combos = lists.reduce<At[]>((acc, list, k) => acc.flatMap((c) => list.map((v) => ({ ...c, [family.axes[k].tag]: v }))), [{}])
  const already = (c: At) => props.taken.some((at) => sameAt(at, c, family.axes))
  const fresh = combos.filter((c) => !already(c))
  const known = (a: VariableAxis, v: number) => namedOf(a).some((x) => Math.abs(x.value - v) < 1e-6)
  const single = combos.length === 1 ? combos[0] : null
  const without = single ? family.axes.filter((a) => a.role !== "none" && !known(a, single[a.tag])) : []
  const unnamed = fresh.filter((c) => family.axes.some((a) => a.role !== "none" && !known(a, c[a.tag]))).length
  const nameless: ValueName[] = family.axes.flatMap((a, k) => (a.role === "none" ? [] : lists[k].filter((v) => !known(a, v)).map((v) => ({ tag: a.tag, value: v, name: num(v) }))))
  const block = wrong.size
    ? "A value is wrong: see under its field."
    : !combos.length
      ? "An axis has no value: choose at least one."
      : !fresh.length
        ? single
          ? `${props.have} this ${noun} already.`
          : `${props.have} all ${combos.length} of these ${noun}s already.`
        : null
  const add = async () => {
    setTried(true)
    if (block) return
    const names = single ? without.filter((a) => newNames[a.tag]?.trim()).map((a) => ({ tag: a.tag, value: single[a.tag], name: newNames[a.tag].trim() })) : numbers ? nameless : []
    const why = await props.onAdd(fresh, names)
    if (why) setRefused(why)
    else props.onClose()
  }
  const label = fresh.length > 1 ? `Add ${plural(fresh.length, noun)}` : "Add"
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-w-140">
        <DialogHeader>
          <DialogTitle>Add {noun}s</DialogTitle>
          <DialogDescription>{props.into}</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-5">
          {family.axes.map((a, k) => {
            const p = picks[a.tag]
            const lim = { kind: "float" as const, min: a.min, max: a.max }
            const vals = valuesOf(a)
            return (
              <FormField key={a.tag} as="div" label={`${a.name} (${a.tag})`} limits={`${limitsText({ min: a.min, max: a.max })}, default ${num(a.default)}`}>
                <div className="segmented mb-1 w-fit" role="radiogroup" aria-label={`Values of ${a.name}`}>
                  {MODES.map(([m, l]) => (
                    <button key={m} type="button" role="radio" aria-checked={p.mode === m} data-on={p.mode === m} onClick={() => set(a.tag, { mode: m, named: m === "named" && !p.named.length ? namedOf(a).map((v) => v.value) : p.named })}>
                      <span>
                        <span data-text={l}>{l}</span>
                      </span>
                    </button>
                  ))}
                </div>
                {p.mode === "one" && (
                  <NumberField limits={lim} value={p.value} aria-label={a.name} autoFocus={k === 0} onChange={(v) => set(a.tag, { value: v })} onProblem={(x) => problem(a.tag, x)} onEnter={() => void add()} />
                )}
                {p.mode === "range" && (
                  <>
                    <div className="grid grid-cols-3 gap-3">
                      <FormField label="From">
                        <NumberField limits={lim} value={p.from} onChange={(v) => set(a.tag, { from: v })} onProblem={(x) => problem(`${a.tag}.from`, x)} onEnter={() => void add()} />
                      </FormField>
                      <FormField label="To">
                        <NumberField limits={lim} value={p.to} onChange={(v) => set(a.tag, { to: v })} onProblem={(x) => problem(`${a.tag}.to`, x)} onEnter={() => void add()} />
                      </FormField>
                      <FormField label="Step">
                        <NumberField limits={{ kind: "float", min: 0.01, max: a.max - a.min }} value={p.step} onChange={(v) => set(a.tag, { step: v })} onProblem={(x) => problem(`${a.tag}.step`, x)} onEnter={() => void add()} />
                      </FormField>
                    </div>
                    <span className="truncate text-xs text-muted-foreground" title={vals.map(num).join(", ")}>
                      {vals.length ? `${plural(vals.length, "value")}: ${vals.map(num).join(", ")}` : "No value: To comes before From"}
                    </span>
                  </>
                )}
                {p.mode === "named" &&
                  (namedOf(a).length ? (
                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                      {namedOf(a).map((v) => (
                        <ChoiceField
                          key={v.value}
                          control={<Checkbox className="mt-0.5" checked={p.named.includes(v.value)} onCheckedChange={(on) => set(a.tag, { named: on === true ? [...p.named, v.value] : p.named.filter((x) => x !== v.value) })} />}
                          label={`${v.name} (${num(v.value)})`}
                        />
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">No value of {a.name} has a name yet: name them in Axis names.</span>
                  ))}
              </FormField>
            )
          })}
          {single && without.length > 0 && (
            <Banner variant="warning" title={`${without.map((a) => `${a.tag} ${num(single[a.tag])}`).join(" and ")} ${without.length === 1 ? "has" : "have"} no name yet`}>
              <span>Name {without.length === 1 ? "it" : "them"} here, or later in its row: the name goes in the axis names of {family.family}.</span>
              <div className="mt-2 grid gap-3">
                {without.map((a) => (
                  <FormField key={a.tag} label={`Name of ${a.tag} ${num(single[a.tag])}`}>
                    <Input value={newNames[a.tag] ?? ""} placeholder="Display, SemiBold, Condensed" onChange={(e) => setNewNames({ ...newNames, [a.tag]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && void add()} />
                  </FormField>
                ))}
              </div>
            </Banner>
          )}
          {combos.length > 1 && (
            <Banner variant={unnamed && !numbers ? "warning" : "info"} title={`${plural(combos.length, noun)}${family.axes.length > 1 ? `: ${lists.map((l) => l.length).join(" × ")} values` : ""}`}>
              Every combination of the values is {noun === "instance" ? "an" : "a"} {noun}.
              {combos.length > fresh.length && ` ${props.have} ${combos.length - fresh.length} of them already.`}
              {unnamed > 0 && !numbers && ` ${unnamed} ${unnamed === 1 ? "has" : "have"} a value without a name: you can name the values after adding them, in one table.`}
              {nameless.length > 0 && (
                <ChoiceField
                  className="mt-2"
                  control={<Checkbox className="mt-0.5" checked={numbers} onCheckedChange={(on) => setNumbers(on === true)} />}
                  label={nameless.length === 1 ? "Use the number as its name" : `Use the numbers as names of the ${nameless.length} values without one`}
                  help={`${nameless.slice(0, 4).map((n) => n.name).join(", ")}${nameless.length > 4 ? "…" : ""}`}
                />
              )}
            </Banner>
          )}
          {((tried && block) || refused) && <Banner variant="critical">{(tried && block) || refused}</Banner>}
        </DialogBody>
        <DialogFooter>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void add()}>
            {label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The values without a name of a family, named in one table: Enter and the arrows change row, a
 * column pasted from a spreadsheet fills the rows from the one it is pasted in. A value of a custom
 * weight or width axis that needs its class (`cls`) has a second field for it.
 */
export function NamesDialog(props: { family: VariableFamily; rows: MissingValue[]; noun: string; /** More to know, under the title. */ note?: string; onClose: () => void; onName: (names: ValueName[]) => Promise<string | null> }) {
  const [rows] = useState(props.rows)
  const [names, setNames] = useState<string[]>(() => rows.map((r) => r.name ?? ""))
  const [classes, setClasses] = useState<(number | null)[]>(() => rows.map(() => null))
  const [wrong, setWrong] = useState<Set<number>>(new Set())
  const [tried, setTried] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const table = useRef<HTMLDivElement>(null)
  const axisOf = (tag: string) => props.family.axes.find((a) => a.tag === tag)
  const several = new Set(rows.map((r) => r.tag)).size > 1
  const withClass = rows.some((r) => r.cls)
  const nameless = rows.some((r) => r.name === undefined)
  const typedName = (k: number) => (names[k].trim() !== (rows[k].name ?? "") ? names[k].trim() : "")
  const typed = rows.filter((_, k) => typedName(k) || classes[k] !== null).length
  // Two values of an axis with one name would give two instances the same one.
  const twin = (k: number): number | null => {
    const name = names[k].trim()
    if (!name) return null
    const other = rows.findIndex((r, j) => j !== k && r.tag === rows[k].tag && names[j].trim() === name)
    if (other >= 0) return rows[other].value
    return axisOf(rows[k].tag)?.values.find((v) => v.change !== "removed" && v.name === name && !rows.some((r) => r.tag === rows[k].tag && Math.abs(r.value - v.value) < 1e-6))?.value ?? null
  }
  const go = (k: number, field: "name" | "cls" = "name") => {
    const input = table.current?.querySelector<HTMLInputElement>(`[data-cell="${field}:${k}"] input`)
    input?.focus()
    input?.select()
  }
  const save = async () => {
    setTried(true)
    const same = rows.findIndex((_, k) => twin(k) !== null)
    if (!typed) return go(0, nameless ? "name" : "cls")
    if (same >= 0) return go(same)
    if (wrong.size) return go([...wrong][0], "cls")
    const why = await props.onName(
      rows.map((r, k) => ({ tag: r.tag, value: r.value, name: typedName(k), cls: classes[k] })).filter((n) => n.name || n.cls !== null).map(({ tag, value, name, cls }) => ({ tag, value, ...(name && { name }), ...(cls !== null && { cls }) })),
    )
    if (why) setRefused(why)
    else props.onClose()
  }
  /** Cells copied from a spreadsheet: from this field down, the second column (or the only one, pasted there) in the classes. */
  const paste = (e: React.ClipboardEvent, k: number, field: "name" | "cls") => {
    const text = e.clipboardData.getData("text")
    if (!/[\n\t]/.test(text)) return
    e.preventDefault()
    const lines = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((l) => l.split("\t").map((c) => c.trim()))
    const cell = (j: number, column: "name" | "cls") => (j >= k && j < k + lines.length ? lines[j - k][field === column ? 0 : column === "cls" ? 1 : -1] : undefined)
    setNames((all) => all.map((n, j) => cell(j, "name") ?? n))
    setClasses((all) =>
      all.map((n, j) => {
        const c = Number(cell(j, "cls") || NaN)
        return rows[j].cls && Number.isInteger(c) && c >= 1 && c <= maxOf(rows[j]) ? c : n
      }),
    )
    go(Math.min(rows.length - 1, k + lines.length - 1), field)
  }
  /** The classes still empty between two typed ones, in proportion to the values. */
  const between = () =>
    setClasses((all) =>
      all.map((n, k) => {
        if (n !== null || !rows[k].cls) return n
        const near = (step: 1 | -1) => {
          for (let j = k + step; j >= 0 && j < rows.length && rows[j].tag === rows[k].tag; j += step) if (all[j] !== null) return { at: rows[j].value, cls: all[j] as number }
          return null
        }
        const [a, b] = [near(-1), near(1)]
        return a && b ? Math.round(a.cls + ((b.cls - a.cls) * (rows[k].value - a.at)) / (b.at - a.at)) : n
      }),
    )
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className={withClass ? "max-w-140" : "max-w-120"}>
        <DialogHeader>
          <DialogTitle>{nameless ? "Name" : "Classes of"} {plural(rows.length, "value")}</DialogTitle>
          <DialogDescription>
            {nameless ? `The words they give the names of ${props.family.families.join(" and ")}, in STAT at the next Write` : `Of ${props.family.families.join(" and ")}: the weight and width classes of OS/2, that a custom axis doesn't say`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          <div className="flex items-start gap-2">
            <p className="flex-1 text-xs text-muted-foreground">
              Enter goes to the next one. You can paste {withClass && nameless ? "columns" : "a column"} copied from a spreadsheet. {props.note}
            </p>
            {nameless && (
              <Button size="sm" title="The names still empty become the numbers of the values: -100, -90…" onClick={() => setNames((all) => all.map((n, k) => (n.trim() ? n : num(rows[k].value))))}>
                Use the numbers
              </Button>
            )}
            {withClass && (
              <Button size="sm" title="The classes still empty between two typed ones, in proportion to the values: type the first and the last" onClick={between}>
                Fill between
              </Button>
            )}
          </div>
          <div ref={table} className={cn("grid items-center gap-x-4 gap-y-2", withClass ? "grid-cols-[auto_minmax(0,1fr)_8rem]" : "grid-cols-[auto_minmax(0,1fr)]")}>
            {withClass && (
              <>
                <span />
                <span className="text-xs font-semibold">Name</span>
                <span className="text-xs font-semibold" title={[...new Set(rows.map((r) => r.cls))].map((c) => (c === "weight" ? "OS/2.usWeightClass" : c === "width" ? "OS/2.usWidthClass" : "")).filter(Boolean).join("\n")}>
                  {rows.every((r) => r.cls !== "width") ? "Weight class (1–1000)" : rows.every((r) => r.cls !== "weight") ? "Width class (1–9)" : "OS/2 class"}
                </span>
              </>
            )}
            {rows.map((r, k) => {
              const same = tried ? twin(k) : null
              return (
                <Fragment key={`${r.tag}=${r.value}`}>
                  {several && rows[k - 1]?.tag !== r.tag && <span className="col-span-full mt-1 text-xs font-semibold">{axisOf(r.tag)?.name ?? r.tag}</span>}
                  <span className="text-right tabular-nums" title={`${plural(r.count, props.noun)} ${r.count === 1 ? "waits" : "wait"} for it`}>
                    {r.tag} {num(r.value)}
                  </span>
                  <span data-cell={`name:${k}`} onPaste={(e) => paste(e, k, "name")}>
                    <Input
                      value={names[k]}
                      autoFocus={k === 0 && nameless}
                      aria-label={`Name of ${r.tag} ${num(r.value)}`}
                      aria-invalid={same !== null}
                      onChange={(e) => setNames((all) => all.map((n, j) => (j === k ? e.target.value : n)))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.ctrlKey || e.metaKey || k === rows.length - 1)) void save()
                        else if (e.key === "Enter" || e.key === "ArrowDown") go(Math.min(rows.length - 1, k + 1))
                        else if (e.key === "ArrowUp") go(Math.max(0, k - 1))
                        else return
                        e.preventDefault()
                      }}
                    />
                  </span>
                  {withClass && (
                    <span data-cell={`cls:${k}`} onPaste={(e) => paste(e, k, "cls")}>
                      {r.cls && (
                        <NumberField
                          limits={{ kind: "int", min: 1, max: maxOf(r) }}
                          value={classes[k]}
                          autoFocus={k === 0 && !nameless}
                          aria-label={`${r.cls === "weight" ? "Weight" : "Width"} class of ${r.tag} ${num(r.value)}`}
                          onChange={(v) => setClasses((all) => all.map((n, j) => (j === k ? v : n)))}
                          onProblem={(x) =>
                            setWrong((w) => {
                              const n = new Set(w)
                              if (x) n.add(k)
                              else n.delete(k)
                              return n
                            })
                          }
                          onEnter={() => go(Math.min(rows.length - 1, k + 1), "cls")}
                        />
                      )}
                    </span>
                  )}
                  {same !== null && (
                    <span className="col-start-2 text-xs text-destructive">
                      {r.tag} {num(same)} has this name too.
                    </span>
                  )}
                </Fragment>
              )
            })}
          </div>
        </DialogBody>
        {((tried && !typed) || refused) && (
          <div className="px-4 pt-3">
            <Banner variant="critical">{refused ?? (nameless ? "Type at least one name, or use the numbers." : "Type at least one class.")}</Banner>
          </div>
        )}
        <DialogFooter>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()}>
            {!nameless ? "Set the classes" : typed > 1 ? `Name ${typed} values` : "Name"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
const maxOf = (r: MissingValue) => (r.cls === "width" ? 9 : 1000)

/** Under the row of a family: the values without a name, once for all the instances that wait for them, each named there; several of them in one table. */
export function MissingRow(props: { family: VariableFamily; /** How many columns the table has. */ columns: number; found: MissingValue[]; noun: string; onName: (tag: string, value: number, name: string) => Promise<string | null>; onAll: () => void }) {
  const { found } = props
  const [editing, setEditing] = useState<string | null>(null)
  if (!found.length) return null
  const many = manyMissing(found)
  const nameless = found.filter((m) => m.name === undefined).length
  const classless = found.filter((m) => m.name !== undefined).length
  const what = !nameless ? `${classless === 1 ? "A value has" : `${classless} values have`} no class of OS/2 yet` : `${nameless === 1 ? "A value has" : `${nameless} values have`} no name yet`
  return (
    <div role="row" className="col-span-full grid min-h-11 grid-cols-subgrid items-center border-b">
      <div role="gridcell" aria-colspan={props.columns} className="col-span-full flex w-0 min-w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5">
        <span className="flex items-center gap-1.5">
          <span className="text-attention" role="img" aria-label="Warning">
            <AlertIcon />
          </span>
          {what}
          {!many && ":"}
        </span>
        {many && (
          <Button size="sm" title={nameless ? "Type their names in one table, or use the numbers" : "Type their classes in one table"} onClick={props.onAll}>
            {nameless ? "Name" : "Set the class of"} {found.length === 1 ? `${found[0].tag} ${num(found[0].value)}` : `${found.length} values`}…
          </Button>
        )}
        {(many ? [] : found).map((m) => {
          const axis = props.family.axes.find((a) => a.tag === m.tag)
          const id = `${m.tag}=${m.value}`
          const waits = `${plural(m.count, props.noun)} ${m.count === 1 ? "waits" : "wait"} for it`
          if (editing === id)
            return (
              <span key={id} className="flex items-center gap-2">
                <span className="shrink-0">
                  {m.tag} {num(m.value)}
                </span>
                <span className="h-8 w-56">
                  <EditBox
                    column={fieldOf(id, `Name of ${m.tag} ${num(m.value)}`, "string", "STAT.AxisValue.ValueNameID")}
                    value=""
                    className="flex h-full w-full min-w-0 items-center"
                    hint={`The word of ${axis?.name ?? m.tag} ${num(m.value)}, in the axis names: ${waits}`}
                    check={(t) => (t.trim() ? null : "Type the word, or Esc")}
                    onCancel={() => setEditing(null)}
                    onSet={async (t) => {
                      const why = await props.onName(m.tag, m.value, String(t ?? ""))
                      if (!why) setEditing(null)
                      return why
                    }}
                  />
                </span>
              </span>
            )
          return (
            <Button key={id} size="sm" title={`Name ${axis?.name ?? m.tag} ${num(m.value)}: ${waits}`} onClick={() => setEditing(id)}>
              Name {m.tag} {num(m.value)}… <Counter>{m.count}</Counter>
            </Button>
          )
        })}
      </div>
    </div>
  )
}

/** The last row of a family: an instance typed in place (`start`: where it begins, while it is typed), or several at once. */
export function AddRow(props: {
  family: VariableFamily
  noun: string
  columns: number
  start: At | null
  onStart: (open: boolean) => void
  /** The name of the instance that is there already, or null. */
  taken: (at: At) => string | null
  /** Why it can't be added, or null. */
  onAdd: (at: At) => Promise<string | null>
  onSeveral: (start: At | null) => void
}) {
  const { family: f, noun, start } = props
  const every = `Per axis one value, a range or the named values: every combination is ${noun === "instance" ? "an" : "a"} ${noun}`
  if (!start)
    return (
      <div role="row" className="col-span-full grid h-9 grid-cols-subgrid items-center border-b">
        <div role="gridcell" aria-colspan={props.columns} className="col-span-full flex items-center gap-2 px-2">
          <Button variant="invisible" size="sm" className="text-muted-foreground" onClick={() => props.onStart(true)}>
            <PlusIcon /> Add {noun === "instance" ? "an" : "a"} {noun}
          </Button>
          <Button variant="invisible" size="sm" className="text-muted-foreground" title={every} onClick={() => props.onSeveral(null)}>
            Several at once…
          </Button>
        </div>
      </div>
    )
  return <DraftRow key={f.family} {...props} start={start} every={every} />
}

function DraftRow(props: Parameters<typeof AddRow>[0] & { start: At; every: string }) {
  const { family: f, noun } = props
  const [at, setAt] = useState<Record<string, number | null>>(props.start)
  const [why, setWhy] = useState<string | null>(null)
  const [wrong, setWrong] = useState<Set<string>>(new Set())
  const whole = f.axes.every((a) => at[a.tag] !== null)
  const taken = whole && !wrong.size ? props.taken(at as At) : null
  const add = async () => {
    if (!whole || wrong.size) return setWhy("Type a value for every axis, within its limits.")
    if (taken !== null) return
    const refused = await props.onAdd(at as At)
    if (refused) setWhy(refused)
    else props.onStart(false)
  }
  return (
    <div
      role="row"
      aria-selected
      className="relative col-span-full flex min-h-14 w-0 min-w-full flex-wrap items-center gap-y-1 border-b bg-selection py-1.5 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation()
          props.onStart(false)
        }
      }}
    >
      <div role="gridcell" className={cn("min-w-44 truncate px-4", taken !== null || why ? "text-destructive" : "text-muted-foreground")} title={why ?? undefined}>
        {taken !== null ? `Already ${noun === "instance" ? "an" : "a"} ${noun}${taken ? `: ${taken}` : ""}` : (why ?? `New ${noun}`)}
      </div>
      <div role="gridcell" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3">
        {f.axes.map((a, k) => (
          <label key={a.tag} className="flex items-center gap-1.5 tabular-nums">
            <span className="shrink-0" title={a.name}>
              {a.tag}
            </span>
            <span className="w-28">
              <NumberField
                limits={{ kind: "float", min: a.min, max: a.max }}
                value={at[a.tag]}
                aria-label={a.name}
                autoFocus={k === 0}
                onChange={(v) => {
                  setAt((d) => ({ ...d, [a.tag]: v }))
                  setWhy(null)
                }}
                onProblem={(x) =>
                  setWrong((w) => {
                    const n = new Set(w)
                    if (x) n.add(a.tag)
                    else n.delete(a.tag)
                    return n
                  })
                }
                onEnter={() => void add()}
              />
            </span>
          </label>
        ))}
      </div>
      <div role="gridcell" aria-colspan={props.columns - 2} className="ml-auto flex items-center justify-end gap-1 px-2">
        <Button size="sm" onClick={() => void add()}>
          Add
        </Button>
        <Button
          variant="invisible"
          size="sm"
          title={props.every}
          onClick={() => {
            props.onStart(false)
            props.onSeveral(Object.fromEntries(f.axes.map((a) => [a.tag, at[a.tag] ?? a.default])))
          }}
        >
          Several…
        </Button>
        <Button variant="invisible" size="sm" aria-label="Cancel" title="Cancel (Esc)" onClick={() => props.onStart(false)}>
          <XIcon />
        </Button>
      </div>
    </div>
  )
}

/** The place of an instance added here, each value changed with a click. */
export function LocationFields(props: { at: At; axes: VariableAxis[]; title?: string; onPlace: (to: At) => Promise<string | null>; onEdit?: () => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  const { at } = props
  return (
    <div role="gridcell" className={cn("flex min-w-0 items-center gap-1 px-3 tabular-nums", !editing && "overflow-hidden")} title={props.title}>
      {props.axes.map((a, k) => {
        const sep = k > 0 && <span className="text-muted-foreground">·</span>
        if (editing === a.tag)
          return (
            <span key={a.tag} className="flex min-w-0 items-center gap-1">
              {sep}
              <span className="shrink-0">{a.tag}</span>
              <span className="h-8 w-28">
                <EditBox
                  column={fieldOf(a.tag, a.name, "float", `fvar.instance.coordinates.${a.tag}`, a.min, a.max)}
                  value={at[a.tag]}
                  className="flex h-full w-full min-w-0 items-center"
                  onCancel={() => setEditing(null)}
                  onSet={async (t) => {
                    const to = { ...at, [a.tag]: Number(t) }
                    const why = sameAt(to, at, props.axes) ? null : await props.onPlace(to)
                    if (!why) setEditing(null)
                    return why
                  }}
                />
              </span>
            </span>
          )
        return (
          <span key={a.tag} className="flex shrink-0 items-center gap-1">
            {sep}
            <button
              className="group flex items-center gap-1 rounded-md px-1 hover:bg-neutral-muted"
              title={`Click to change ${a.name}`}
              onClick={(e) => {
                e.stopPropagation()
                props.onEdit?.()
                setEditing(a.tag)
              }}
            >
              {a.tag} {num(at[a.tag])}
            </button>
          </span>
        )
      })}
    </div>
  )
}
