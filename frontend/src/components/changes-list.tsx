import { useState } from "react"
import { ArrowRightIcon, ChevronDownIcon, ChevronRightIcon } from "@primer/octicons-react"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const valueText = (v: unknown) => (v === null || v === undefined || v === "" ? "none" : typeof v === "boolean" ? (v ? "On" : "Off") : Array.isArray(v) ? plural(v.length, "value") : String(v))

export type ChangedFont = { id: number; file: string; lines: { label: string; old: unknown; new: unknown }[] }

/** What a write changes in each font, in its dialog: null while it is read, each font `closed` at first when they are many. */
export function ChangesList(props: { fonts: ChangedFont[] | null; closed?: boolean }) {
  const { fonts } = props
  /** The fonts opened, or those closed when they all start open. */
  const [toggled, setToggled] = useState<Set<number>>(new Set())
  return (
    <div className="grid gap-2 border-b pb-4">
      <h3 className="text-xs font-semibold">What changes</h3>
      <div className="max-h-56 overflow-y-auto rounded-md border">
        {!fonts && <p className="px-3 py-2 text-muted-foreground">Reading the changes…</p>}
        {fonts && !fonts.length && <p className="px-3 py-2 text-muted-foreground">Nothing chosen.</p>}
        {fonts?.map((f) => {
          const isOpen = toggled.has(f.id) === Boolean(props.closed)
          return (
            <div key={f.id} className="border-b last:border-b-0">
              <button
                className="flex min-h-10 w-full items-center gap-1.5 px-2 py-1 text-left outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
                aria-expanded={isOpen}
                onClick={() =>
                  setToggled((s) => {
                    const n = new Set(s)
                    if (!n.delete(f.id)) n.add(f.id)
                    return n
                  })
                }
              >
                {isOpen ? <ChevronDownIcon className="shrink-0 text-muted-foreground" /> : <ChevronRightIcon className="shrink-0 text-muted-foreground" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{f.file}</span>
                  {!isOpen && <span className="block truncate text-xs text-muted-foreground">{f.lines.map((l) => l.label).join(", ")}</span>}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{plural(f.lines.length, "change")}</span>
              </button>
              {isOpen && (
                <div className="pb-2">
                  {f.lines.map((l, i) => (
                    <div key={i} className="flex min-h-7 items-center gap-3 pr-3 pl-8">
                      <span className="w-[36%] shrink-0 truncate text-muted-foreground" title={l.label}>
                        {l.label}
                      </span>
                      {(l.old !== null || l.new !== null) && (
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-muted-foreground">{valueText(l.old)}</span>
                          <ArrowRightIcon className="shrink-0 text-muted-foreground" />
                          <span className="truncate font-semibold text-primary" title={valueText(l.new)}>
                            {valueText(l.new)}
                          </span>
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
