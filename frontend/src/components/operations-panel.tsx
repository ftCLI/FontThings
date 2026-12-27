import { useEffect, useRef, useState } from "react"
import { ChevronDownIcon, ChevronRightIcon, SearchIcon, XIcon } from "@primer/octicons-react"
import { Badge, Counter } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ChoiceField } from "@/components/form-field"
import { Input } from "@/components/ui/input"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { ParamInput, paramsText } from "@/components/param-input"
import type { FixParam } from "@/lib/api"
import { cn } from "@/lib/utils"

/** A command of the operations catalog as the panel lists it: a fix, a command of Outlines and glyphs. */
export type PanelOperation = {
  id: string
  title: string
  summary: string
  description: string[]
  scope: string[]
  params: FixParam[]
}

/**
 * The commands of a tool, next to its table of fonts: in groups of one level (a title, how many
 * of its commands some font needs; closed when none does, with `closeIdle`), with a field that finds one. With `chosen` each has
 * its box (the commands chosen are the ones applied; the box of a group and "Select all" check
 * several at once) and what the check found; a click opens
 * it: what the check found (`result`), its options, what it does, and whatever the tool adds (`details`). The table then shows what
 * the command opened does to each font.
 */
export function OperationsPanel<O extends PanelOperation>(props: {
  /** "Fixes", "Commands". */
  title: string
  /** One of them, for "Find a fix" and "No fix has these words". */
  noun: string
  /** Under the title: "7 of 18 needed · 7 chosen". */
  subtitle: string
  /** The key the width of the panel is remembered with. */
  widthKey: string
  groups: { title: string; operations: O[] }[]
  /** More words to find a command by (its name on the command line). */
  words?: (op: O) => string
  /** Whether a command was checked on some font, and whether some font needs it. */
  status: (op: O) => { checked: boolean; needed: boolean }
  /** At the end of the row of a command: what the check found ("2 of 11", a check mark). */
  badge: (op: O) => React.ReactNode
  /** In the title of a group whose commands were checked and found nothing: "nothing to fix". */
  nothing: string | ((ops: O[]) => string)
  /** The word of the count of a group: "needed". */
  needed?: string
  /** No command does it: it is changed by hand, so it has no box. */
  byHand?: (op: O) => boolean
  /** Such a group starts closed (Fix: many fixes, few needed), until a command of it is opened or found. */
  closeIdle?: boolean
  /** The commands whose box is checked. None where the tool runs only the command opened (Outlines): no box is drawn. */
  chosen?: Set<string>
  onChosen?: (chosen: Set<string>) => void
  /** The command opened. */
  focusId: string | null
  onFocus: (id: string | null) => void
  running: boolean
  params: Record<string, Record<string, unknown>>
  onParam: (op: string, name: string, value: unknown) => void
  /** The label of a scope of a command ("TrueType" → "TrueType only"). */
  scope?: (scope: string) => string
  /** The command line that does the same, if there is one. */
  command?: (op: O) => string
  /** Over the options of the command opened: what the check found (the glyphs it changes, drawn). */
  result?: (op: O) => React.ReactNode
  /** Under the options of the command opened: what the tool shows about it. */
  details?: (op: O) => React.ReactNode
  /** Under the list: an option of all the commands. */
  foot?: React.ReactNode
  /** In the place of the list when there is no command. */
  none?: string
  onClose: () => void
}) {
  const boxes = props.chosen !== undefined
  const chosen = props.chosen ?? new Set<string>()
  const [width, setWidth] = usePanelWidth(props.widthKey)
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const list = useRef<HTMLDivElement>(null)
  // A command opened from the table: its group opens, and the list scrolls to it.
  const { focusId, groups: allGroups } = props
  useEffect(() => {
    if (!focusId) return
    const group = allGroups.find((g) => g.operations.some((op) => op.id === focusId))
    if (group) setOpen((o) => (o[group.title] === false ? { ...o, [group.title]: true } : o))
    requestAnimationFrame(() => list.current?.querySelector(`[data-op="${CSS.escape(focusId)}"]`)?.scrollIntoView({ block: "nearest" }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId])
  const matches = (op: O) => words.every((w) => `${op.title} ${op.summary} ${props.words?.(op) ?? ""}`.toLowerCase().includes(w))
  const groups = props.groups.map((g) => ({ title: g.title, operations: g.operations.filter(matches) }))
  /** Checks the boxes of some commands, or clears them: one, those of a group, all those shown. */
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(chosen)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    props.onChosen?.(next)
  }
  /** The box of several commands: checked when all are chosen, a dash when some are. */
  const boxOf = (ids: string[]) => {
    const on = ids.filter((id) => chosen.has(id)).length
    return ids.length > 0 && on === ids.length ? true : on ? "indeterminate" : false
  }
  const boxed = (ops: O[]) => ops.filter((op) => !props.byHand?.(op)).map((op) => op.id)
  const shownIds = groups.flatMap((g) => boxed(g.operations))
  return (
    // No more than half of the window, whatever the width asked for.
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label={props.title}>
      <PanelResizer width={width} onResize={setWidth} />
      <div className="flex shrink-0 items-start gap-2 border-b px-4 pt-3 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{props.title}</h2>
          <p className="text-xs text-muted-foreground">{props.subtitle}</p>
        </div>
        <Button variant="invisible" size="sm" className="px-1.5 text-muted-foreground" aria-label="Close" title="Close the panel" onClick={props.onClose}>
          <XIcon />
        </Button>
      </div>
      <div className="shrink-0 border-b px-4 py-3">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder={`Find a ${props.noun}`} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={`Find a ${props.noun}`} />
        </div>
      </div>
      {/* The box of all the commands (those found, with words typed), as the one over a table. */}
      {boxes && <div className="flex h-9 shrink-0 items-center gap-2.5 border-b px-4">
        <ChoiceField
          className="min-w-0 flex-1"
          control={<Checkbox className="mt-0.5" checked={boxOf(shownIds)} disabled={props.running || !shownIds.length} onCheckedChange={(v) => toggle(shownIds, v === true)} />}
          label={`Select all${words.length > 0 && shownIds.length > 0 ? ` ${shownIds.length} found` : ""}`}
          disabled={!shownIds.length}
        />
        <span className="shrink-0 text-xs text-muted-foreground">
          {chosen.size} of {props.groups.reduce((n, g) => n + boxed(g.operations).length, 0)} chosen
        </span>
      </div>}
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto">
        {groups.map((g) => {
          if (!g.operations.length) return null
          const states = g.operations.map(props.status)
          const checked = states.some((s) => s.checked)
          const inNeed = states.filter((s) => s.needed).length
          // Closed when its commands were checked and no font needs one; a command opened or found opens it.
          const isOpen = open[g.title] ?? (!props.closeIdle || words.length > 0 || !checked || inNeed > 0 || g.operations.some((op) => op.id === props.focusId))
          const Chevron = isOpen ? ChevronDownIcon : ChevronRightIcon
          return (
            <section key={g.title}>
              <div className="sticky top-0 z-10 flex h-8 items-center gap-2.5 border-b bg-muted pr-3 pl-4">
                {boxes && <Checkbox
                  checked={boxOf(boxed(g.operations))}
                  disabled={props.running || !boxed(g.operations).length}
                  aria-label={`Select all in ${g.title}`}
                  title={`Select all in ${g.title}`}
                  onCheckedChange={(v) =>
                    toggle(
                      boxed(g.operations),
                      v === true,
                    )
                  }
                />}
                <button
                  className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md text-left text-xs font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  aria-expanded={isOpen}
                  onClick={() => setOpen({ ...open, [g.title]: !isOpen })}
                >
                  <span className="flex-1 truncate">{g.title}</span>
                  {checked && (inNeed ? <Counter>{inNeed} {props.needed ?? "needed"}</Counter> : <span className="font-normal">{typeof props.nothing === "string" ? props.nothing : props.nothing(g.operations)}</span>)}
                  <Chevron className="size-4 shrink-0" />
                </button>
              </div>
              {isOpen &&
                g.operations.map((op) => {
                  const isFocus = props.focusId === op.id
                  const values = !isFocus && (boxes ? chosen.has(op.id) : props.status(op).checked) ? paramsText(op.params, props.params[op.id]) : ""
                  const Arrow = isFocus ? ChevronDownIcon : ChevronRightIcon
                  return (
                    <div key={op.id} data-op={op.id} className={cn("scroll-mt-8 border-b", isFocus && "bg-selection")}>
                      <div className="flex cursor-default items-start gap-2.5 px-4 py-2 hover:bg-accent" onClick={() => props.onFocus(isFocus ? null : op.id)}>
                        {!boxes ? null : props.byHand?.(op) ? <span className="w-4 shrink-0" /> : <Checkbox
                          className="mt-0.5"
                          checked={chosen.has(op.id)}
                          disabled={props.running}
                          aria-label={`Apply ${op.title}`}
                          onClick={(e) => e.stopPropagation()}
                          onCheckedChange={(v) => toggle([op.id], v === true)}
                        />}
                        <div className="min-w-0 flex-1">
                          <div className={cn("truncate", isFocus && "font-semibold")} title={props.command?.(op)}>
                            {op.title}
                          </div>
                          {isFocus && <div className="text-xs text-muted-foreground">{op.summary}</div>}
                          {/* What it runs with, without opening it. */}
                          {values && (
                            <div className="truncate text-xs text-muted-foreground" title={values}>
                              {values}
                            </div>
                          )}
                        </div>
                        <span className="flex shrink-0 items-center gap-1">{props.badge(op)}</span>
                        {/* The row opens: its options are there. */}
                        <button
                          className="-mr-1 grid size-5 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring"
                          aria-expanded={isFocus}
                          aria-label={`${op.params.length ? "Options" : "Details"} of ${op.title}`}
                          title={isFocus ? "Close" : op.params.length ? "Show its options" : "Show what it does"}
                          onClick={(e) => {
                            e.stopPropagation()
                            props.onFocus(isFocus ? null : op.id)
                          }}
                        >
                          <Arrow />
                        </button>
                      </div>
                      {isFocus && (
                        <div className={cn("grid gap-3 px-4 pb-3", boxes && "pl-10")}>
                          {op.scope.length > 0 && (
                            <div className="flex gap-1">
                              {op.scope.map((s) => (
                                <Badge key={s} variant="secondary">
                                  {props.scope?.(s) ?? s}
                                </Badge>
                              ))}
                            </div>
                          )}
                          {props.result?.(op)}
                          {op.params.map((p) => (
                            <ParamInput key={p.name} param={p} value={props.params[op.id]?.[p.name]} disabled={props.running} onChange={(v) => props.onParam(op.id, p.name, v)} />
                          ))}
                          <details className="text-xs text-muted-foreground">
                            <summary className="cursor-default text-foreground hover:underline">What it does</summary>
                            <div className="mt-1 grid gap-1 select-text">
                              {op.description.map((d, i) =>
                                d.startsWith("• ") ? (
                                  <p key={i} className="flex gap-1.5 pl-1">
                                    <span>•</span>
                                    <span>{d.slice(2)}</span>
                                  </p>
                                ) : (
                                  <p key={i} className={cn(/:$/.test(d) && "mt-1 font-semibold text-foreground")}>
                                    {d}
                                  </p>
                                ),
                              )}
                              {props.command && (
                                <>
                                  <p className="mt-1 font-semibold text-foreground">Same as</p>
                                  <code className="font-mono break-words">{props.command(op)}</code>
                                </>
                              )}
                            </div>
                          </details>
                          {props.details?.(op)}
                        </div>
                      )}
                    </div>
                  )
                })}
            </section>
          )
        })}
        {groups.every((g) => !g.operations.length) && <p className="px-4 py-3 text-muted-foreground">{words.length || !props.none ? `No ${props.noun} has these words.` : props.none}</p>}
        {props.foot && <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">{props.foot}</div>}
      </div>
    </aside>
  )
}
