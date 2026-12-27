import { Fragment, useEffect, useRef, useState } from "react"
import { PlusIcon, TrashIcon } from "@primer/octicons-react"
import type { FontRow, MappingEntry, MappingKind, Snapshot } from "@/tools/naming/api"
import { typedProblem } from "@/lib/typed"
import { cn } from "@/lib/utils"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"

type Kind = { kind: MappingKind; title: string; description: string; first: string }
export const WORD_KINDS: Kind[] = [
  { kind: "weights", title: "Weights", description: "The words of each weight class (1 to 1000).", first: "Class" },
  { kind: "widths", title: "Widths", description: "The words of each width class (1 to 9).", first: "Class" },
  { kind: "slopes", title: "Slopes", description: "The words of italic and oblique fonts.", first: "" },
  { kind: "optical", title: "Optical sizes", description: "From the smallest to the largest.", first: "" },
]

/** The fonts that use an entry of a mapping. */
function usersOf(kind: MappingKind, entry: MappingEntry, rows: FontRow[]): FontRow[] {
  switch (kind) {
    case "weights":
      return rows.filter((r) => r.weight === Number(entry[0]))
    case "widths":
      return rows.filter((r) => r.width === Number(entry[0]))
    case "slopes":
      return rows.filter((r) => r.slope === entry[0])
    case "optical":
      return rows.filter((r) => r.optical && r.optical === entry[2])
  }
}

/** Classes used by the fonts that the mapping has no words for. */
function missingOf(kind: MappingKind, entries: MappingEntry[], rows: FontRow[]): [number, number][] {
  if (kind !== "weights" && kind !== "widths") return []
  const known = new Set(entries.map((e) => Number(e[0])))
  const counts = new Map<number, number>()
  for (const r of rows) {
    const value = kind === "weights" ? r.weight : r.width
    if (!known.has(value)) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => a[0] - b[0])
}

export const missingWords = (kind: MappingKind, snap: Snapshot) => missingOf(kind, snap.mapping[kind], snap.rows)

export const WORDS_INTRO =
  "Changing the words does not change the rows: use “Detect style from” on the page Build names, or edit the rows, to apply them. Only the word left out of the names (Regular, Normal) follows at once."

/** The words of one kind of style: a table to edit, with an example. */
export function StylesSection(props: Kind & { snap: Snapshot; onSet: (kind: MappingKind, entries: MappingEntry[]) => Promise<boolean>; onReset: (kind: MappingKind) => void }) {
  const { onReset, ...kind } = props
  return (
    <>
      <div className="mb-3 flex items-start gap-3">
        <div className="flex-1">
          <h2 className="text-base font-semibold">{props.title}</h2>
          <p className="text-xs text-muted-foreground">{props.description}</p>
        </div>
        <Button onClick={() => onReset(props.kind)}>Reset defaults</Button>
      </div>
      <MappingTable {...kind} missing={missingWords(props.kind, props.snap)} />
    </>
  )
}

const cell =
  "h-7 w-full min-w-0 rounded-sm border border-transparent bg-transparent px-2 outline-none select-text placeholder:text-muted-foreground hover:border-input focus:border-ring focus:outline-2 focus:-outline-offset-1 focus:outline-solid focus:outline-ring"

/** What a class can be; `step`: how far from the last one a new class starts. */
const CLASSES = {
  weights: { kind: "int", min: 1, max: 1000, step: 50 },
  widths: { kind: "int", min: 1, max: 9, step: 1 },
}
const FIELDS = ["Class", "Short word", "Long word"] as const

/** A row as it is typed; `was` is what the mapping has of it, null for a row just added, which starts with the class `given`. */
type Row = { id: number; text: [string, string, string]; was: MappingEntry | null; given?: string; tried?: boolean }

let lastId = 0
const textOf = (e: MappingEntry): Row["text"] => [String(e[0]), String(e[1]), String(e[2])]
const rowOf = (e: MappingEntry): Row => ({ id: ++lastId, text: textOf(e), was: e })
const isEdited = (r: Row) => !r.was || textOf(r.was).some((t, j) => t !== r.text[j])
const byClass = (rows: Row[]) => [...rows].sort((a, b) => (Number(a.text[0]) || Infinity) - (Number(b.text[0]) || Infinity))

/** A class for a new row: a step after the last one or, when that is taken, the highest one free; null when none is. */
function freeClass(rows: Row[], { min, max, step }: (typeof CLASSES)["weights"]): number | null {
  const taken = new Set(rows.map((r) => Number(r.text[0])))
  const next = Math.max(0, ...taken) + step
  if (next <= max && !taken.has(next)) return next
  for (const by of [step, 1]) for (let n = max; n >= min; n -= by) if (!taken.has(n)) return n
  return null
}

function MappingTable(
  props: Kind & {
    snap: Snapshot
    missing: [number, number][]
    onSet: (kind: MappingKind, entries: MappingEntry[]) => Promise<boolean>
  },
) {
  const entries = props.snap.mapping[props.kind]
  const [rows, setRows] = useState<Row[]>(() => entries.map(rowOf))
  const classes = props.kind === "weights" || props.kind === "widths" ? CLASSES[props.kind] : null
  const fixed = props.kind === "slopes"
  const family = props.snap.rows[0]?.family || "Family"
  // Where the keyboard goes once the rows are drawn: a field of a row, or Add.
  const root = useRef<HTMLDivElement>(null)
  const [goTo, setGoTo] = useState<{ row: number; field: number } | "add" | null>(null)
  useEffect(() => {
    if (!goTo) return
    const at = goTo === "add" ? "[data-add]" : `[data-row="${goTo.row}"] [data-field="${goTo.field}"]`
    const found = root.current?.querySelector<HTMLElement>(at)
    found?.focus()
    if (found instanceof HTMLInputElement) found.select()
  }, [goTo])

  // The mapping changed: what is being typed in a row stays.
  useEffect(() => {
    setRows((now) => {
      const known = now.filter((r) => r.was)
      const next = entries.map((e, i) => {
        const row = classes ? known.find((r) => r.was![0] === e[0]) : known[i]
        return !row ? rowOf(e) : isEdited(row) ? { ...row, was: e } : { ...row, was: e, text: textOf(e) }
      })
      const all = [...next, ...now.filter((r) => !r.was)]
      return classes ? byClass(all) : all
    })
  }, [entries, classes])

  /** Why the class typed can't be the one of a row, or null. */
  const classProblem = (row: Row): { reason: string; sure: boolean } | null => {
    if (!classes) return null
    const t = row.text[0].trim()
    const wrong = typedProblem(classes, t)
    if (wrong) return wrong
    const twice = rows.some((r) => r.id !== row.id && (Number(r.text[0]) === Number(t) || r.was?.[0] === Number(t)))
    return twice ? { reason: `The class ${Number(t)} is in the table already`, sure: false } : null
  }
  const isEmpty = (row: Row, j: number) => !row.text[j].trim()
  /** A row added where nothing was typed yet. */
  const isUntouched = (row: Row) => !row.was && row.text[0] === row.given && isEmpty(row, 1) && isEmpty(row, 2)
  /** The first field of a row that keeps it from being saved, or null. */
  const firstWrong = (row: Row): number | null => (classProblem(row) ? 0 : isEmpty(row, 1) ? 1 : isEmpty(row, 2) ? 2 : null)
  /** What is wrong in a row, once it was left or Enter asked for it: the fields, and the reason under the row. */
  const problemOf = (row: Row): { fields: number[]; reason: string } | null => {
    const wrong = classProblem(row)
    if (wrong && (wrong.sure || row.tried)) return { fields: [0], reason: `${wrong.reason}.` }
    const empty = row.tried ? [1, 2].filter((j) => isEmpty(row, j)) : []
    if (!empty.length) return null
    return { fields: empty, reason: empty.length === 2 ? "Type the short word and the long word." : `Type the ${FIELDS[empty[0]].toLowerCase()}.` }
  }

  /** Save the rows that are right; one that is not stays here as it is typed, and the mapping keeps the words it had. */
  const save = (list: Row[]): Row[] => {
    const next = list.map((r) => (isEdited(r) && firstWrong(r) === null ? { ...r, was: [classes ? Number(r.text[0]) : fixed ? r.text[0] : 0, r.text[1].trim(), r.text[2].trim()] as MappingEntry } : r))
    const sent = next.flatMap((r) => (r.was ? [r.was] : []))
    if (classes) sent.sort((a, b) => Number(a[0]) - Number(b[0]))
    else if (!fixed) sent.forEach((e, i) => (sent[i] = [i + 1, e[1], e[2]]))
    setRows(next)
    if (JSON.stringify(sent) !== JSON.stringify(entries)) void props.onSet(props.kind, sent).then((ok) => !ok && setRows(entries.map(rowOf)))
    return next
  }
  /** The keyboard or a click left a row: it is saved; a new one where nothing was typed goes away. */
  const leave = (row: Row) => {
    if (isUntouched(row)) return setRows(rows.filter((r) => r.id !== row.id))
    if (isEdited(row)) save(rows.map((r) => (r.id === row.id ? { ...r, tried: true } : r)))
  }
  const update = (row: Row, j: number, value: string) => setRows(rows.map((r) => (r.id === row.id ? { ...r, text: r.text.map((t, k) => (k === j ? value : t)) as Row["text"] } : r)))
  const add = (value?: number) => {
    // One row at a time: with one not finished, Add goes back to it.
    const open = value === undefined ? rows.find((r) => firstWrong(r) !== null) : undefined
    if (open) return setGoTo({ row: open.id, field: firstWrong(open)! })
    const known = save(rows.filter((r) => !isUntouched(r)))
    const given = String(value ?? (classes ? freeClass(known, classes) : ""))
    const row: Row = { id: ++lastId, text: [given, "", ""], was: null, given }
    setRows(classes ? byClass([...known, row]) : [...known, row])
    // The class is only proposed, selected to type another one over it; the one of some fonts is right already.
    setGoTo({ row: row.id, field: classes && value === undefined ? 0 : 1 })
  }
  const remove = (row: Row) => {
    const at = rows.indexOf(row)
    const next = rows.filter((r) => r.id !== row.id)
    save(next)
    const near = next[at] ?? next[at - 1]
    setGoTo(near && row.was ? { row: near.id, field: 1 } : "add")
  }
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, row: Row, j: number) => {
    if (e.key === "Enter") {
      e.preventDefault()
      const wrong = firstWrong(row)
      if (wrong !== null) {
        // To what is missing; asked from there, or with a class that is taken, it says why.
        if (wrong === j || wrong === 0) setRows(rows.map((r) => (r.id === row.id ? { ...r, tried: true } : r)))
        return setGoTo({ row: row.id, field: wrong })
      }
      save(rows)
      // After a new row, Enter again adds another one.
      setGoTo(row.was ? { row: row.id, field: j } : "add")
    }
    if (e.key === "Escape" && isEdited(row)) {
      e.stopPropagation()
      if (!row.was) return remove(row)
      setRows(rows.map((r) => (r.id === row.id ? { ...r, text: textOf(r.was!), tried: false } : r)))
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault()
      const to = rows[rows.indexOf(row) + (e.key === "ArrowDown" ? 1 : -1)]
      if (to) setGoTo({ row: to.id, field: j })
    }
  }

  return (
    <div ref={root}>
      {props.missing.length > 0 && (
        <Banner
          variant="warning"
          className="mb-3"
          actions={props.missing.map(([value, count]) => (
            <Button key={value} size="sm" onMouseDown={(e) => e.preventDefault()} onClick={() => add(value)}>
              <PlusIcon /> {value}
              <span className="text-muted-foreground">
                · {count} font{count === 1 ? "" : "s"}
              </span>
            </Button>
          ))}
        >
          Used by the fonts, without words:
        </Banner>
      )}
      <table className="w-full table-fixed">
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="w-20 py-1.5 pl-2 font-medium">{props.first}</th>
            <th className="w-28 py-1.5 pl-2 font-medium">Short word</th>
            <th className="w-36 py-1.5 pl-2 font-medium">Long word</th>
            <th className="w-14 py-1.5 pl-2 text-right font-medium">Fonts</th>
            <th className="hidden py-1.5 pl-6 font-medium @lg:table-cell">Example</th>
            {!fixed && <th className="w-9" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const entry = (classes ? [Number(row.text[0]), row.text[1], row.text[2]] : row.text) as MappingEntry
            const users = usersOf(props.kind, entry, props.snap.rows)
            const problem = problemOf(row)
            const name = classes ? row.text[0] : fixed ? (row.text[0] === "italic" ? "Italic" : "Oblique") : String(i + 1)
            const field = (j: 0 | 1 | 2) => (
              <input
                className={cn(cell, j === 0 && "tabular-nums", isEmpty(row, j) && "border-input bg-background", problem?.fields.includes(j) && "border-danger-border")}
                data-field={j}
                inputMode={j === 0 ? "numeric" : undefined}
                value={row.text[j]}
                placeholder={j === 1 ? "Short" : j === 2 ? "Long" : undefined}
                onChange={(e) => update(row, j, e.target.value)}
                onKeyDown={(e) => onKey(e, row, j)}
                aria-label={j === 0 ? "Class" : `${FIELDS[j]} of ${name}`}
                aria-invalid={problem?.fields.includes(j) ? true : undefined}
                aria-describedby={problem?.fields.includes(j) ? `word-problem-${row.id}` : undefined}
              />
            )
            return (
              <Fragment key={row.id}>
                <tr
                  data-row={row.id}
                  className={cn("group", !problem && "border-b")}
                  // Not when the whole window loses the keyboard: it comes back to the same field.
                  onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && document.hasFocus() && leave(row)}
                >
                  <td className="py-0.5 pl-0">{classes ? field(0) : <span className="px-2 text-muted-foreground">{name}</span>}</td>
                  <td className="py-0.5">{field(1)}</td>
                  <td className="py-0.5">{field(2)}</td>
                  <td className="pl-2 text-right tabular-nums">
                    {users.length ? (
                      <span title={users.map((u) => u.file).join("\n")}>{users.length}</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="hidden truncate pl-6 @lg:table-cell text-muted-foreground">
                    {!isEmpty(row, 2) && (
                      <>
                        {users[0]?.family || family} <span className="text-foreground">{row.text[2]}</span>
                      </>
                    )}
                  </td>
                  {!fixed && (
                    <td>
                      {/* A mapping of classes has at least one. */}
                      {(!classes || rows.length > 1) && (
                        <button
                          className="grid size-7 place-items-center rounded-sm text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-muted hover:text-foreground"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => remove(row)}
                          title="Remove"
                          aria-label={`Remove ${name}`}
                        >
                          <TrashIcon className="size-3.5" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
                {problem && (
                  <tr className="border-b">
                    <td colSpan={fixed ? 5 : 6} className="px-2 pb-1.5 text-xs text-destructive">
                      <span id={`word-problem-${row.id}`} role="alert">
                        {problem.reason}
                      </span>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      {!fixed &&
        (classes && freeClass(rows, classes) === null ? (
          <p className="mt-2 px-2 text-xs text-muted-foreground">Every class is in the table.</p>
        ) : (
          // The keyboard stays in the row until the new one is there: a row that went away would move the button from under the pointer.
          <Button data-add variant="invisible" className="mt-2" onMouseDown={(e) => e.preventDefault()} onClick={() => add()}>
            <PlusIcon /> Add
          </Button>
        ))}
    </div>
  )
}
