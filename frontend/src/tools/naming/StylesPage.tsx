import { useEffect, useMemo, useState } from "react"
import { Plus, Trash2, TriangleAlert } from "lucide-react"
import type { FontRow, MappingEntry, MappingKind, Snapshot } from "@/tools/naming/api"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

type Kind = { kind: MappingKind; title: string; description: string; first: string }
const KINDS: Kind[] = [
  { kind: "weights", title: "Weights", description: "The words of each usWeightClass (1–1000).", first: "Class" },
  { kind: "widths", title: "Widths", description: "The words of each usWidthClass (1–9).", first: "Class" },
  { kind: "slopes", title: "Slopes", description: "The words of italic and oblique fonts.", first: "" },
  { kind: "optical", title: "Optical sizes", description: "From the smallest to the largest.", first: "" },
]

type Props = {
  snap: Snapshot
  onSet: (kind: MappingKind, entries: MappingEntry[]) => Promise<boolean>
  onReset: (kind: MappingKind) => void
}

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

export function StylesPage(props: Props) {
  const missing = useMemo(
    () => Object.fromEntries(KINDS.map((k) => [k.kind, missingOf(k.kind, props.snap.mapping[k.kind], props.snap.rows)])),
    [props.snap],
  ) as Record<MappingKind, [number, number][]>
  return <ListLayout {...props} missing={missing} />
}

const INTRO =
  "Changing the words does not change the rows: use Recalculate on the Fonts page, or edit the rows, to apply them. Only the word left out of the names (Regular, Normal) follows at once, in the rows and in Naming options."

function ListLayout(props: Props & { missing: Record<MappingKind, [number, number][]> }) {
  const [current, setCurrent] = useState<MappingKind>("weights")
  const k = KINDS.find((x) => x.kind === current)!
  return (
    <div className="flex min-h-0 flex-1">
      <nav className="flex w-52 shrink-0 flex-col gap-0.5 border-r p-3">
        {KINDS.map((x) => (
          <button
            key={x.kind}
            onClick={() => setCurrent(x.kind)}
            className={cn(
              "flex items-center gap-2 rounded-sm px-2.5 py-1.5 text-left outline-none hover:bg-muted",
              current === x.kind && "bg-accent font-medium text-accent-text hover:bg-accent",
            )}
          >
            <span className="flex-1">{x.title}</span>
            {props.missing[x.kind].length > 0 && <TriangleAlert className="size-3.5 text-attention" />}
            <span className="text-xs text-muted-foreground tabular-nums">{props.snap.mapping[x.kind].length}</span>
          </button>
        ))}
        <p className="mt-auto px-2.5 text-xs text-muted-foreground">{INTRO}</p>
      </nav>
      <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
        <div className="mb-3 flex items-start gap-3">
          <div className="flex-1">
            <h2 className="text-[15px] font-semibold">{k.title}</h2>
            <p className="text-xs text-muted-foreground">{k.description}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => props.onReset(k.kind)}>
            Reset defaults
          </Button>
        </div>
        <MappingTable key={k.kind} {...k} snap={props.snap} missing={props.missing[k.kind]} onSet={props.onSet} />
      </div>
    </div>
  )
}

const cell =
  "h-7 w-full min-w-0 rounded-sm border border-transparent bg-transparent px-2 outline-none select-text hover:border-input focus:border-ring"

function MappingTable(
  props: Kind & {
    snap: Snapshot
    missing: [number, number][]
    onSet: (kind: MappingKind, entries: MappingEntry[]) => Promise<boolean>
  },
) {
  const entries = props.snap.mapping[props.kind]
  const [draft, setDraft] = useState<MappingEntry[]>(entries)
  useEffect(() => setDraft(entries), [entries])
  const numbered = props.kind === "weights" || props.kind === "widths"
  const fixed = props.kind === "slopes"
  const family = props.snap.rows[0]?.family || "Family"

  const commit = async (next: MappingEntry[]) => {
    if (JSON.stringify(next) === JSON.stringify(entries)) return
    // Rows with an empty word are kept here until both words are there.
    if (next.some(([, s, l]) => !String(s).trim() || !String(l).trim())) return
    if (!(await props.onSet(props.kind, next))) setDraft(entries)
  }
  const update = (i: number, j: 0 | 1 | 2, value: string) =>
    setDraft(
      draft.map((e, k) =>
        k === i ? (e.map((v, n) => (n === j ? (j === 0 && numbered ? Number(value) : value) : v)) as MappingEntry) : e,
      ),
    )
  const sortNumbered = (list: MappingEntry[]) => (numbered ? [...list].sort((a, b) => Number(a[0]) - Number(b[0])) : list)
  const add = (value?: number) => {
    const last = draft.at(-1)
    const next =
      value ??
      (numbered
        ? Math.min(Number(last?.[0] ?? 0) + (props.kind === "weights" ? 50 : 1), props.kind === "weights" ? 1000 : 9)
        : draft.length + 1)
    setDraft(sortNumbered([...draft, [next, "", ""]]))
  }
  const remove = (i: number) => {
    const next = draft.filter((_, k) => k !== i)
    setDraft(next)
    commit(next)
  }

  return (
    <div>
      {props.missing.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-attention-border px-3 py-2 text-xs">
          <TriangleAlert className="size-3.5 text-attention" />
          <span>Used by the fonts, without words:</span>
          {props.missing.map(([value, count]) => (
            <Button key={value} variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={() => add(value)}>
              <Plus className="size-3" /> {value}
              <span className="text-muted-foreground">
                · {count} font{count === 1 ? "" : "s"}
              </span>
            </Button>
          ))}
        </div>
      )}
      <table className="w-full table-fixed">
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="w-20 py-1.5 pl-2 font-medium">{props.first}</th>
            <th className="w-36 py-1.5 pl-2 font-medium">Short word</th>
            <th className="w-48 py-1.5 pl-2 font-medium">Long word</th>
            <th className="w-20 py-1.5 pl-2 text-right font-medium">Fonts</th>
            <th className="py-1.5 pl-6 font-medium">Example</th>
            {!fixed && <th className="w-9" />}
          </tr>
        </thead>
        <tbody onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && commit(draft)}>
          {draft.map((entry, i) => {
            const users = usersOf(props.kind, entry, props.snap.rows)
            return (
              <tr key={i} className="group border-b">
                <td className="py-0.5 pl-0">
                  {numbered ? (
                    <input
                      className={`${cell} font-mono tabular-nums`}
                      type="number"
                      value={entry[0]}
                      onChange={(e) => update(i, 0, e.target.value)}
                      aria-label="Class"
                    />
                  ) : (
                    <span className="px-2 text-muted-foreground">
                      {fixed ? (entry[0] === "italic" ? "Italic" : "Oblique") : entry[0]}
                    </span>
                  )}
                </td>
                {([1, 2] as const).map((j) => (
                  <td key={j} className="py-0.5">
                    <input
                      className={cn(cell, !String(entry[j]).trim() && "border-attention-border")}
                      value={entry[j]}
                      placeholder={j === 1 ? "Short" : "Long"}
                      onChange={(e) => update(i, j, e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                      aria-label={j === 1 ? "Short word" : "Long word"}
                    />
                  </td>
                ))}
                <td className="pl-2 text-right tabular-nums">
                  {users.length ? (
                    <span title={users.map((u) => u.file).join("\n")}>{users.length}</span>
                  ) : (
                    <span className="text-muted-foreground/50">—</span>
                  )}
                </td>
                <td className="truncate pl-6 text-muted-foreground">
                  {String(entry[2]).trim() && (
                    <>
                      {users[0]?.family || family} <span className="text-foreground">{entry[2]}</span>
                    </>
                  )}
                </td>
                {!fixed && (
                  <td>
                    <button
                      className="grid size-7 place-items-center rounded-sm text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-muted hover:text-foreground focus:opacity-100"
                      onClick={() => remove(i)}
                      aria-label="Remove"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      {!fixed && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => add()}>
          <Plus /> Add
        </Button>
      )}
    </div>
  )
}
