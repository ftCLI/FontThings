// Names and style › Axes and instances: the named instances of the variable fonts (fvar) and the
// names of the values of their axes (STAT), by family. What is changed waits for the shared Write.
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { AlertIcon, ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronRightIcon, KebabHorizontalIcon, PlusIcon, SidebarCollapseIcon, TriangleDownIcon, XIcon } from "@primer/octicons-react"
import { Badge, Counter } from "@/components/ui/badge"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu"
import { DropdownMenu, DropdownMenuChoice, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { UnderlineNav, UnderlineNavItem } from "@/components/ui/underline-nav"
import { HeaderCell, gridColumns, headerRowClass, useColumnWidths } from "@/components/ui/data-table"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { PanelHeader } from "@/components/panel-header"
import { FontFilters, useFontView } from "@/components/font-view"
import { ChoiceField, FormField } from "@/components/form-field"
import { NumberField, limitsText } from "@/components/number-field"
import { PendingFooter, PendingUndoRedo, usePending } from "@/components/pending"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { Toolbar } from "@/components/toolbar"
import { api, type Folder, type InfoColumn, type ValueName, type VariableAxis, type VariableChange, type VariableFamily, type VariableInstance, type VariableRole, type VariableState, type VariableValue } from "@/lib/api"
import { cn } from "@/lib/utils"
import { EditBox, EditMark } from "@/tools/info/Cell"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const num = (n: number) => String(Math.round(n * 100) / 100)
type View = "instances" | "names"

const ROLES: [VariableRole, string][] = [
  ["weight", "Weight"],
  ["width", "Width"],
  ["optical", "Optical size"],
  ["slope", "Slope"],
  ["other", "Another word"],
  ["none", "Not in the names"],
]
const roleTitle = (r: VariableRole) => ROLES.find(([id]) => id === r)?.[1] ?? r
/** usWidthClass of a width in percent, as the OpenType specification pairs them. */
const WIDTHS: [number, number][] = [[50, 1], [62.5, 2], [75, 3], [87.5, 4], [100, 5], [112.5, 6], [125, 7], [150, 8], [200, 9]]
const widthClass = (p: number) => WIDTHS.reduce((best, w) => (Math.abs(w[0] - p) < Math.abs(best[0] - p) ? w : best))[1]

const INSTANCE_COLUMNS = { name: 180, location: 170, ps: 170, change: 96 }
const NAME_COLUMNS = { value: 110, name: 200, elidable: 100, cls: 120, change: 110 }
const column = (key: string, name: string, kind: "string" | "int", field: string): InfoColumn => ({ key, name, field, letter: "", kind, width: 0, editable: true, set_only: false, choices: [], min: kind === "int" ? 1 : null, max: kind === "int" ? 1000 : null, help: "", recalc: null, deletable: false })
const location = (at: Record<string, number>, axes: VariableAxis[]) => axes.map((a) => `${a.tag} ${num(at[a.tag] ?? a.default)}`).join(" · ")

/** The width a table has, measured on the box it scrolls in: with a panel open in a narrow window its columns give way, as nothing scrolls sideways there. */
function useRoom() {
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
const sum = (widths: Record<string, number>) => Object.values(widths).reduce((a, b) => a + b, 0)

/** A value to name, asked from a named instance without one or from the axis. */
type Naming = { family: VariableFamily; axis: VariableAxis; value: number | null }

/** A value without a name, with how many named instances wait for it. */
type MissingValue = { tag: string; value: number; count: number }

/** The values of a family without a name, by axis and value; of one axis with `tag`. */
function missingOf(f: VariableFamily, tag?: string): MissingValue[] {
  const found = new Map<string, MissingValue>()
  for (const i of f.instances)
    for (const m of i.missing) {
      const k = `${m.tag}=${m.value}`
      if (!tag || m.tag === tag) found.set(k, { tag: m.tag, value: m.value, count: (found.get(k)?.count ?? 0) + 1 })
    }
  const place = (t: string) => f.axes.findIndex((a) => a.tag === t)
  return [...found.values()].sort((x, y) => place(x.tag) - place(y.tag) || x.value - y.value)
}
/** Over these, the values are named in a dialog, all together, and not in the row of the family. */
const FEW = 3

export function AxesPage(props: { folder: Folder; onChanged: () => void; onShowLog: () => void }) {
  const { folder } = props
  const view = useFontView()
  const waiting = usePending()
  const { version, refresh: readPending } = waiting
  const [state, setState] = useState<VariableState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<View>(() => (localStorage.getItem("fontthings.axes.view") as View | null) ?? "instances")
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.axes.panel-open") !== "0")
  const [focus, setFocus] = useState<{ family: string; key: string } | null>(null)
  const [adding, setAdding] = useState<{ family: VariableFamily; start: Record<string, number> | null } | null>(null)
  const [naming, setNaming] = useState<Naming | null>(null)
  const [namingAll, setNamingAll] = useState<{ family: VariableFamily; tag?: string } | null>(null)
  const go = (v: View) => {
    setTab(v)
    localStorage.setItem("fontthings.axes.view", v)
  }
  const showPanel = (on: boolean) => {
    setPanelOpen(on)
    localStorage.setItem("fontthings.axes.panel-open", on ? "1" : "0")
  }

  // On opening, and after a write or Undo here or in another page.
  useEffect(() => {
    api.variableState().then(setState, (e: unknown) => setError(message(e)))
  }, [version, folder])

  const edit = useCallback(
    async (family: string, change: VariableChange): Promise<string | null> => {
      try {
        setState(await api.variableEdit(family, change))
        setError(null)
        readPending()
        return null
      } catch (e) {
        return message(e)
      }
    },
    [readPending],
  )
  const run = (family: string, change: VariableChange) => {
    void edit(family, change).then((why) => why && setError(why))
  }
  const regroup = (made: Promise<VariableState>) => {
    made.then(
      (s) => {
        setState(s)
        setError(null)
        readPending()
      },
      (e: unknown) => setError(message(e)),
    )
  }

  const families = useMemo(() => (state?.families ?? []).filter((f) => f.fonts.some((id) => folder.fonts[id] && view.matches(folder.fonts[id]))), [state, folder, view])
  const shown = useMemo(() => {
    const found = focus && families.find((f) => f.family === focus.family)?.instances.find((i) => i.key === focus.key)
    if (found) return { family: families.find((f) => f.family === focus!.family)!, instance: found }
    // The panel never opens empty: the first named instance of the list.
    const first = families.find((f) => f.instances.length)
    return first ? { family: first, instance: first.instances[0] } : null
  }, [families, focus])

  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">{error ?? "Reading the variable fonts…"}</div>
  const all = state.families
  const commands: GroupCommands = { all, join: (family, other) => regroup(api.variableJoin(family, other)), separate: (family) => regroup(api.variableSeparate(family)) }
  const changes = {
    added: all.flatMap((f) => f.instances).filter((i) => i.change === "add").length,
    removed: all.flatMap((f) => f.instances).filter((i) => i.change === "remove").length,
    renamed: all.flatMap((f) => f.instances).filter((i) => i.change === "rename").length,
    names: all.flatMap((f) => f.axes.flatMap((a) => a.values)).filter((v) => v.change).length,
  }
  const summary = [
    changes.added && `${plural(changes.added, "named instance")} added`,
    changes.renamed && `${changes.renamed} renamed`,
    changes.removed && `${changes.removed} removed`,
    changes.names && `${plural(changes.names, "axis name")} changed`,
  ].filter(Boolean)
  // Those that keep a named instance from being written: one of the fonts has its own name already.
  const missingNames = all.reduce((n, f) => n + missingOf({ ...f, instances: f.instances.filter((i) => i.change === "add") }).length, 0)
  const waitingFonts = new Set(all.flatMap((f) => f.waiting)).size

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <Toolbar>
        <UnderlineNav aria-label="Views" className="-mb-px">
          <UnderlineNavItem current={tab === "instances"} onClick={() => go("instances")} counter={<Counter>{families.reduce((n, f) => n + f.instances.filter((i) => i.change !== "remove").length, 0)}</Counter>}>
            Named instances
          </UnderlineNavItem>
          <UnderlineNavItem current={tab === "names"} onClick={() => go("names")} counter={<Counter>{families.reduce((n, f) => n + f.axes.reduce((m, a) => m + a.values.filter((v) => v.change !== "removed").length, 0), 0)}</Counter>}>
            Axis names
          </UnderlineNavItem>
        </UnderlineNav>
        <div className="mx-2 h-5 w-px shrink-0 bg-border fit-4:hidden" />
        <FontFilters fonts={folder.fonts} />
        <div className="flex-1" />
        <PendingUndoRedo />
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Details" title="The names of the named instance shown, font by font" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="fit-2:hidden">Details</span>
        </Button>
      </Toolbar>

      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto">
          {!all.length ? (
            <p className="p-6 text-muted-foreground">The folder has no variable fonts: the named instances and the names of the axes are only theirs.</p>
          ) : !families.length ? (
            <p className="p-6 text-muted-foreground">
              No variable font shown.{" "}
              <button className="text-primary hover:underline" onClick={view.clearFilters}>
                Show every font
              </button>
            </p>
          ) : tab === "instances" ? (
            <InstancesTable families={families} commands={commands} focus={shown ? { family: shown.family.family, key: shown.instance.key } : null} onFocus={setFocus} onOpen={() => showPanel(true)} onEdit={run} onSet={edit} onAdd={(family, start) => setAdding({ family, start })} onNameAll={(family) => setNamingAll({ family })} />
          ) : (
            <NamesTable families={families} commands={commands} onEdit={edit} onName={(family, axis) => setNaming({ family, axis, value: null })} onNameAll={(family, axis) => setNamingAll({ family, tag: axis.tag })} />
          )}
        </div>
        {panelOpen && shown && <DetailsPanel folder={folder} family={shown.family} instance={shown.instance} onClose={() => showPanel(false)} onName={(tag, value) => {
          const axis = shown.family.axes.find((a) => a.tag === tag)
          if (axis) setNaming({ family: shown.family, axis, value })
        }} onNameAll={() => setNamingAll({ family: shown.family })} />}
      </div>

      <ReportBar report={error ? ({ text: error, error: true } as ReportMessage) : waiting.report} onClose={() => (error ? setError(null) : waiting.closeReport())} onUndo={waiting.undo ? () => waiting.travel(true) : undefined} onShowLog={props.onShowLog} />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground">
          {summary.length ? [summary.join(", "), waitingFonts && `${plural(waitingFonts, "variable font")} to change`, missingNames && (missingNames === 1 ? "a name is missing" : `${missingNames} names are missing`)].filter(Boolean).join(" · ") : `${plural(all.length, "family", "families")} of variable fonts`}
        </span>
        <PendingFooter part="instances" without="instances" />
      </footer>

      {adding && <AddDialog family={adding.family} start={adding.start} onClose={() => setAdding(null)} onAdd={(at, names) => edit(adding.family.family, { kind: "add", at, names })} />}
      {namingAll && <NamesDialog family={namingAll.family} tag={namingAll.tag} onClose={() => setNamingAll(null)} onName={(names) => edit(namingAll.family.family, { kind: "names", names })} />}
      {naming && (
        <NameDialog
          naming={naming}
          onClose={() => setNaming(null)}
          onName={async (value, name, cls) => {
            const why = await edit(naming.family.family, { kind: "name", tag: naming.axis.tag, value, name })
            if (why || cls === null) return why
            return edit(naming.family.family, { kind: "class", tag: naming.axis.tag, value, cls })
          }}
        />
      )}
    </div>
  )
}

/** The words of a menu of a named instance: one list for its right-click menu and its "⋯". */
function instanceItems(i: VariableInstance, Item: typeof DropdownMenuItem | typeof ContextMenuItem, Separator: typeof DropdownMenuSeparator | typeof ContextMenuSeparator, on: { edit: (fvar: "remove" | "rename" | null) => void }): ReactNode {
  const renamable = i.origin === "fvar" && i.style !== i.fresh_style && !i.missing.length
  return (
    <>
      {i.origin === "added" ? (
        <Item variant="danger" onSelect={() => on.edit(null)}>
          Take it back
        </Item>
      ) : (
        <>
          {i.change === "rename" ? <Item onSelect={() => on.edit(null)}>Keep the name of the font</Item> : <Item disabled={!renamable} onSelect={() => on.edit("rename")}>{renamable ? `Rename from the axis names: “${i.fresh_style}”` : "Rename from the axis names"}</Item>}
          {i.change === "remove" ? (
            <Item onSelect={() => on.edit(null)}>Keep it in the fonts</Item>
          ) : (
            <Item variant="danger" onSelect={() => on.edit("remove")}>
              Remove from the fonts
            </Item>
          )}
        </>
      )}
    </>
  )
}

function ChangeBadge({ change }: { change: VariableInstance["change"] | VariableValue["change"] }) {
  if (change === "add" || change === "new") return <Badge variant="success">New</Badge>
  if (change === "remove" || change === "removed") return <Badge variant="danger">Removed</Badge>
  if (change === "rename" || change === "renamed") return <Badge variant="accent">Renamed</Badge>
  if (change === "changed") return <Badge variant="accent">Changed</Badge>
  return null
}

/** What a group of families does: join another one with the same axes, or separate its own. */
type GroupCommands = { all: VariableFamily[]; join: (family: string, other: string) => void; separate: (family: string) => void }

/** The words of the menu of a group: one list for its right-click menu and its "⋯". */
function groupItems(f: VariableFamily, on: GroupCommands, Item: typeof DropdownMenuItem | typeof ContextMenuItem, Separator: typeof DropdownMenuSeparator | typeof ContextMenuSeparator): ReactNode {
  const others = on.all.filter((o) => o.family !== f.family && o.tags.join() === f.tags.join())
  return (
    <>
      {others.length ? (
        others.map((o) => (
          <Item key={o.family} onSelect={() => on.join(f.family, o.family)} title={`The fonts of ${o.families.join(", ")} take the named instances and the axis names of ${f.family}`}>
            Join with {o.families.join(", ")}
          </Item>
        ))
      ) : (
        <Item disabled title="Only families with the same axes can be joined">
          No other family with the axes {f.tags.join(", ")}
        </Item>
      )}
      {f.families.length > 1 && (
        <>
          <Separator />
          <Item onSelect={() => on.separate(f.family)} title="Each family gets its own named instances and axis names, starting with those of now">
            Separate {f.families.join(" and ")}
          </Item>
        </>
      )}
    </>
  )
}

function GroupRow(props: { family: VariableFamily; count: string; commands: GroupCommands; children?: ReactNode }) {
  const f = props.family
  const also = f.families.slice(1)
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div role="row" className="col-span-full flex h-9 w-0 min-w-full items-center gap-2 border-b bg-muted pr-2 pl-4">
          <span role="rowheader" className="max-w-[60%] shrink-0 truncate font-semibold" title={f.families.join(", ")}>
            {f.family}
          </span>
          <span className="min-w-0 truncate text-xs text-muted-foreground">{also.length ? `with ${also.join(", ")} · ${props.count}` : props.count}</span>
          <div className="flex-1" />
          {props.children}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="invisible" size="sm" aria-label={`Commands of ${f.family}`} title="Join with another family, or separate the families of the group">
                <KebabHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">{groupItems(f, props.commands, DropdownMenuItem, DropdownMenuSeparator)}</DropdownMenuContent>
          </DropdownMenu>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>{groupItems(f, props.commands, ContextMenuItem, ContextMenuSeparator)}</ContextMenuContent>
    </ContextMenu>
  )
}

function InstancesTable(props: {
  families: VariableFamily[]
  focus: { family: string; key: string } | null
  onFocus: (f: { family: string; key: string }) => void
  onOpen: () => void
  onEdit: (family: string, change: VariableChange) => void
  /** A change typed in a cell: why it was refused, or null. */
  onSet: (family: string, change: VariableChange) => Promise<string | null>
  onAdd: (family: VariableFamily, start: Record<string, number> | null) => void
  commands: GroupCommands
  /** The values without a name, all together. */
  onNameAll: (family: VariableFamily) => void
}) {
  // The cell typed in: "<family>/<key>:name" or "<family>/<key>:<tag>".
  const [editing, setEditing] = useState<string | null>(null)
  // The named instance typed in the last row of a family, until Add.
  const [draft, setDraft] = useState<{ family: string; at: Record<string, number | null>; why: string | null } | null>(null)
  const [draftWrong, setDraftWrong] = useState<Set<string>>(new Set())
  // The values without a name, once for the family: each named instance that needs one waits for it.
  const missingRow = (f: VariableFamily) => {
    const found = missingOf(f)
    if (!found.length) return null
    const many = found.length > FEW
    return (
      <div role="row" className="col-span-full grid min-h-11 grid-cols-subgrid items-center border-b">
        <div role="gridcell" aria-colspan={columns} className="col-span-full flex w-0 min-w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5">
          <span className="flex items-center gap-1.5">
            <span className="text-attention" role="img" aria-label="Warning">
              <AlertIcon />
            </span>
            {found.length === 1 ? "A value has no name yet:" : many ? `${found.length} values have no name yet` : `${found.length} values have no name yet:`}
          </span>
          {many && (
            <Button size="sm" title="Type their names in one table, or use the numbers" onClick={() => props.onNameAll(f)}>
              Name {found.length} values…
            </Button>
          )}
          {(many ? [] : found).map((m) => {
            const axis = f.axes.find((a) => a.tag === m.tag)
            const id = `${f.family}/missing:${m.tag}=${m.value}`
            const waits = plural(m.count, "named instance")
            if (editing === id)
              return (
                <span key={id} className="flex items-center gap-2">
                  <span className="shrink-0">{m.tag} {num(m.value)}</span>
                  <span className="h-8 w-56">
                    <EditBox
                      column={column(id, `Name of ${m.tag} ${num(m.value)}`, "string", "STAT.AxisValue.ValueNameID")}
                      value=""
                      className="flex h-full w-full min-w-0 items-center"
                      hint={`The word of ${axis?.name ?? m.tag} ${num(m.value)}, in the axis names: ${waits} wait for it`}
                      check={(t) => (t.trim() ? null : "Type the word, or Esc")}
                      onCancel={() => setEditing(null)}
                      onSet={async (t) => {
                        const why = await props.onSet(f.family, { kind: "name", tag: m.tag, value: m.value, name: String(t ?? "") })
                        if (!why) setEditing(null)
                        return why
                      }}
                    />
                  </span>
                </span>
              )
            return (
              <Button key={id} size="sm" title={`Name ${axis?.name ?? m.tag} ${num(m.value)}: ${waits} wait for it`} onClick={() => setEditing(id)}>
                Name {m.tag} {num(m.value)}… <Counter>{m.count}</Counter>
              </Button>
            )
          })}
        </div>
      </div>
    )
  }
  // Where a new named instance starts: at the one the keys are on, in its family.
  const startOf = (f: VariableFamily) => {
    const from = focused()
    return from?.f.family === f.family ? from.i.at : null
  }
  const openDraft = (f: VariableFamily) => {
    const start = startOf(f)
    setDraft({ family: f.family, at: Object.fromEntries(f.axes.map((a) => [a.tag, start?.[a.tag] ?? a.default])), why: null })
    setDraftWrong(new Set())
  }
  const draftRow = (f: VariableFamily) => {
    if (draft?.family !== f.family)
      return (
        <div role="row" className="col-span-full grid h-9 grid-cols-subgrid items-center border-b">
          <div role="gridcell" aria-colspan={columns} className="col-span-full flex items-center gap-2 px-2">
            <Button variant="invisible" size="sm" className="text-muted-foreground" onClick={() => openDraft(f)}>
              <PlusIcon /> Add a named instance
            </Button>
            <Button variant="invisible" size="sm" className="text-muted-foreground" title="Per axis one value, a range or the named values: every combination is a named instance" onClick={() => props.onAdd(f, startOf(f))}>
              Several at once…
            </Button>
          </div>
        </div>
      )
    const at = draft.at
    const whole = f.axes.every((a) => at[a.tag] !== null)
    const taken = whole && !draftWrong.size ? f.instances.find((i) => i.change !== "remove" && f.axes.every((a) => Math.abs(i.at[a.tag] - (at[a.tag] as number)) < 1e-6)) : undefined
    const add = async () => {
      if (!whole || draftWrong.size) {
        setDraft({ ...draft, why: "Type a value for every axis, within its limits." })
        return
      }
      if (taken) return
      const why = await props.onSet(f.family, { kind: "add", at: [at as Record<string, number>] })
      if (why) setDraft({ ...draft, why })
      else {
        setDraft(null)
        props.onFocus({ family: f.family, key: Object.keys(at).sort().map((t) => `${t}=${at[t]}`).join(";") })
      }
    }
    const takenName = taken ? (taken.origin === "added" ? taken.fresh_style : (taken.style ?? taken.fresh_style)) : null
    return (
      <div
        role="row"
        aria-selected
        className="relative col-span-full flex min-h-14 w-0 min-w-full flex-wrap items-center gap-y-1 border-b bg-selection py-1.5 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation()
            setDraft(null)
          }
        }}
      >
        <div role="gridcell" className={cn("min-w-44 truncate px-4", taken || draft.why ? "text-destructive" : "text-muted-foreground")} title={draft.why ?? undefined}>
          {taken ? `Already a named instance: ${takenName}` : (draft.why ?? "New named instance")}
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
                  onChange={(v) => setDraft((d) => (d ? { ...d, at: { ...d.at, [a.tag]: v }, why: null } : d))}
                  onProblem={(x) =>
                    setDraftWrong((w) => {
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
        <div role="gridcell" aria-colspan={columns - 2} className="ml-auto flex items-center justify-end gap-1 px-2">
          <Button size="sm" onClick={() => void add()}>
            Add
          </Button>
          <Button
            variant="invisible"
            size="sm"
            title="Per axis one value, a range or the named values: every combination is a named instance"
            onClick={() => {
              const start = Object.fromEntries(f.axes.map((a) => [a.tag, at[a.tag] ?? a.default]))
              setDraft(null)
              props.onAdd(f, start)
            }}
          >
            Several…
          </Button>
          <Button variant="invisible" size="sm" aria-label="Cancel" title="Cancel (Esc)" onClick={() => setDraft(null)}>
            <XIcon />
          </Button>
        </div>
      </div>
    )
  }
  const widths = useColumnWidths("fontthings.axes.instances.widths", INSTANCE_COLUMNS)
  const [table, room] = useRoom()
  // The PostScript name goes first: the panel, which leaves the table this little room, has it.
  const showPs = room >= sum(INSTANCE_COLUMNS) + 48
  const tight = room < sum(INSTANCE_COLUMNS) + 48 - INSTANCE_COLUMNS.ps
  const template = tight ? "minmax(0,1fr) fit-content(55%) 40px" : gridColumns([widths.width("name"), widths.width("location"), ...(showPs ? [widths.width("ps")] : []), { width: widths.width("change"), fill: true }, 48])
  const columns = tight ? 3 : showPs ? 5 : 4
  const flat = props.families.flatMap((f) => f.instances.map((i) => ({ family: f.family, key: i.key })))
  const move = (by: number) => {
    const k = flat.findIndex((r) => r.family === props.focus?.family && r.key === props.focus?.key)
    const next = flat[Math.min(flat.length - 1, Math.max(0, k + by))]
    if (next) props.onFocus(next)
  }
  const focused = () => {
    const f = props.families.find((x) => x.family === props.focus?.family)
    const i = f?.instances.find((x) => x.key === props.focus?.key)
    return f && i ? { f, i } : null
  }
  return (
    <div
      ref={table}
      role="grid"
      aria-label="Named instances"
      tabIndex={0}
      className={`grid ${tight ? "" : "min-w-max"} outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring`}
      style={{ gridTemplateColumns: template }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        const now = focused()
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault()
          move(e.key === "ArrowDown" ? 1 : -1)
        } else if (e.key === "Home" || e.key === "End") {
          e.preventDefault()
          move(e.key === "Home" ? -flat.length : flat.length)
        } else if (e.key === "Enter") props.onOpen()
        else if (e.key === "Insert") {
          e.preventDefault()
          const f = now?.f ?? props.families[0]
          if (f) openDraft(f)
        } else if (e.key === "Delete" && now) {
          e.preventDefault()
          const { f, i } = now
          props.onEdit(f.family, { kind: "instance", at: i.at, fvar: i.origin === "added" || i.change === "remove" ? null : "remove" })
        }
      }}
    >
      <div role="row" className={cn("sticky top-0 z-10 col-span-full grid grid-cols-subgrid", headerRowClass)}>
        <HeaderCell resize={tight ? undefined : widths.resize("name")} title="The name of the instance in the variable fonts (fvar.subfamilyNameID)">Named instance</HeaderCell>
        <HeaderCell resize={tight ? undefined : widths.resize("location")} title="The values of the axes">Location</HeaderCell>
        {showPs && <HeaderCell resize={widths.resize("ps")} title="fvar.postscriptNameID">PostScript name</HeaderCell>}
        {!tight && <HeaderCell line="none">Change</HeaderCell>}
        <HeaderCell line="none" />
      </div>
      {props.families.map((f) => (
        <Fragment key={f.family}>
          <GroupRow family={f} commands={props.commands} count={`${plural(f.fonts.length, "font")} · ${plural(f.instances.filter((i) => i.change !== "remove").length, "named instance")}`}>
            {(() => {
              const renamable = f.instances.filter((i) => i.origin === "fvar" && !i.change && i.style !== i.fresh_style && !i.missing.length)
              return renamable.length > 0 ? (
                <Button variant="invisible" size="sm" title={renamable.map((i) => `${i.style} → ${i.fresh_style}`).join("\n")} onClick={() => renamable.forEach((i) => props.onEdit(f.family, { kind: "instance", at: i.at, fvar: "rename" }))}>
                  Rename {plural(renamable.length, "named instance")} from the axis names
                </Button>
              ) : null
            })()}
          </GroupRow>
          {missingRow(f)}
          {!f.instances.length && <p className="col-span-full border-b px-4 py-2 text-muted-foreground">The fonts have no named instances.</p>}
          {f.instances.map((i) => {
            const current = props.focus?.family === f.family && props.focus.key === i.key
            const name = i.origin === "added" ? i.fresh_style : (i.style ?? "")
            const ps = i.origin === "added" || i.change === "rename" ? i.fresh_postscript : i.postscript
            const on = { edit: (fvar: "remove" | "rename" | null) => props.onEdit(f.family, { kind: "instance", at: i.at, fvar }) }
            // In its column, or after the name when there is no room for it.
            const state = (
              <>
                <ChangeBadge change={i.change} />
                {i.problems.length > 0 && (
                  <span className="shrink-0 text-attention" role="img" title={i.problems.join("\n")} aria-label={i.problems.join(". ")}>
                    <AlertIcon />
                  </span>
                )}
              </>
            )
            return (
              <ContextMenu key={i.key}>
                <ContextMenuTrigger asChild>
                  <div role="row" aria-selected={current} className={cn("col-span-full grid h-9 grid-cols-subgrid items-center border-b hover:bg-accent", current && "bg-selection")} onClick={() => props.onFocus({ family: f.family, key: i.key })} onDoubleClick={props.onOpen}>
                    <div role="gridcell" className={cn("flex min-w-0 items-center gap-2 px-4", i.change === "remove" && "text-muted-foreground line-through")}>
                      {i.missing.length ? (
                        <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground" title="Name the value in the row over the named instances of the family">
                          <span className="shrink-0 text-attention" role="img" aria-label="No name">
                            <AlertIcon />
                          </span>
                          <span className="truncate">{f.axes.length === 1 ? "Waits for a name" : `Waits for ${i.missing.map((m) => `${m.tag} ${num(m.value)}`).join(" and ")}`}</span>
                        </span>
                      ) : (
                        <>
                          <span className="truncate" title={name}>
                            {i.change === "rename" ? i.fresh_style : name}
                          </span>
                          {i.change === "rename" && <span className="truncate text-xs text-muted-foreground">was {i.style}</span>}
                          {i.origin === "fvar" && !i.change && i.style !== i.fresh_style && (
                            <span className="truncate text-xs text-muted-foreground" title="The name the axis names give it: Rename from the axis names, in its menu">
                              axis names: {i.fresh_style}
                            </span>
                          )}
                        </>
                      )}
                      {tight && state}
                    </div>
                    {i.origin === "added" ? (
                      <div role="gridcell" className={cn("flex min-w-0 items-center gap-1 px-3 tabular-nums", !editing?.startsWith(`${f.family}/${i.key}:`) && "overflow-hidden")} title={tight ? location(i.at, f.axes) : undefined}>
                        {f.axes.map((a, k) => {
                          const id = `${f.family}/${i.key}:${a.tag}`
                          const sep = k > 0 && <span className="text-muted-foreground">·</span>
                          if (editing === id)
                            return (
                              <span key={a.tag} className="flex min-w-0 items-center gap-1">
                                {sep}
                                <span className="shrink-0">{a.tag}</span>
                                <span className="h-8 w-28">
                                  <EditBox
                                    column={{ ...column(id, a.name, "int", `fvar.instance.coordinates.${a.tag}`), kind: "float", min: a.min, max: a.max }}
                                    value={i.at[a.tag]}
                                    className="flex h-full w-full min-w-0 items-center"
                                    onCancel={() => setEditing(null)}
                                    onSet={async (t) => {
                                      const to = { ...i.at, [a.tag]: Number(t) }
                                      if (Math.abs(to[a.tag] - i.at[a.tag]) < 1e-6) {
                                        setEditing(null)
                                        return null
                                      }
                                      const why = await props.onSet(f.family, { kind: "place", at: i.at, to })
                                      if (!why) {
                                        setEditing(null)
                                        props.onFocus({ family: f.family, key: Object.keys(to).sort().map((t) => `${t}=${to[t]}`).join(";") })
                                      }
                                      return why
                                    }}
                                  />
                                </span>
                              </span>
                            )
                          return (
                            <span key={a.tag} className="flex shrink-0 items-center gap-1">
                              {sep}
                              <button className="group flex items-center gap-1 rounded-md px-1 hover:bg-neutral-muted" title={`Click to change ${a.name}`} onClick={(e) => {
                                e.stopPropagation()
                                props.onFocus({ family: f.family, key: i.key })
                                setEditing(id)
                              }}>
                                {a.tag} {num(i.at[a.tag])}
                              </button>
                            </span>
                          )
                        })}
                      </div>
                    ) : (
                      <div role="gridcell" className="truncate px-4 text-muted-foreground tabular-nums" title="A named instance of the fonts: to move it, add one where it goes and remove this">
                        {location(i.at, f.axes)}
                      </div>
                    )}
                    {showPs && (
                      <div role="gridcell" className="truncate px-4">
                        {i.missing.length ? <span className="text-muted-foreground">—</span> : (ps ?? <span className="text-muted-foreground">None</span>)}
                      </div>
                    )}
                    {!tight && (
                      <div role="gridcell" className="flex items-center gap-2 px-4">
                        {state}
                      </div>
                    )}
                    <div role="gridcell" className="flex justify-center">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="invisible" size="sm" aria-label={`Commands of ${name}`} title="Commands of this named instance" onClick={(e) => e.stopPropagation()}>
                            <KebabHorizontalIcon />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">{instanceItems(i, DropdownMenuItem, DropdownMenuSeparator, on)}</DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent>{instanceItems(i, ContextMenuItem, ContextMenuSeparator, on)}</ContextMenuContent>
              </ContextMenu>
            )
          })}
          {draftRow(f)}
        </Fragment>
      ))}
    </div>
  )
}

/** An axis whose OS/2 class no table says: it is typed. */
const ownClass = (a: VariableAxis) => (a.role === "weight" || a.role === "width") && a.tag !== "wght" && a.tag !== "wdth"

/** The axes opened and closed by hand in Axis names, by family and tag. */
const OPEN_AXES = "fontthings.axes.open"
function stored(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(OPEN_AXES) ?? "{}") as Record<string, boolean>
  } catch {
    return {}
  }
}
/** More axes than these start closed: one with values that wait or changed is open anyway. */
const FEW_AXES = 2

function NamesTable(props: { families: VariableFamily[]; commands: GroupCommands; onEdit: (family: string, change: VariableChange) => Promise<string | null>; onName: (family: VariableFamily, axis: VariableAxis) => void; onNameAll: (family: VariableFamily, axis: VariableAxis) => void }) {
  const widths = useColumnWidths("fontthings.axes.names.widths", NAME_COLUMNS)
  const [table, room] = useRoom()
  const tight = room < sum(NAME_COLUMNS)
  // The class is typed only for an axis of the font's own: without one its column can go.
  const showClass = !tight || props.families.some((f) => f.axes.some(ownClass))
  const template = tight ? `72px minmax(0,1fr) 84px${showClass ? " 104px" : ""}` : gridColumns([widths.width("value"), widths.width("name"), widths.width("elidable"), widths.width("cls"), { width: widths.width("change"), fill: true }])
  const [open, setOpen] = useState<Record<string, boolean>>(() => stored())
  const toggle = (id: string, on: boolean) => {
    const next = { ...stored(), [id]: on }
    localStorage.setItem(OPEN_AXES, JSON.stringify(next))
    setOpen(next)
  }
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <div ref={table} role="grid" aria-label="Axis names" className={cn("grid", !tight && "min-w-max")} style={{ gridTemplateColumns: template }}>
      <div role="row" className={cn("sticky top-0 z-10 col-span-full grid grid-cols-subgrid", headerRowClass)}>
        <HeaderCell resize={tight ? undefined : widths.resize("value")} align="end" title="The value on the axis">Value</HeaderCell>
        <HeaderCell resize={tight ? undefined : widths.resize("name")} title="The word of the value in the names (STAT.AxisValue.ValueNameID)">Name</HeaderCell>
        <HeaderCell resize={tight ? undefined : widths.resize("elidable")} title="Left out of the names, as Regular (STAT.AxisValue.Flags)">Left out</HeaderCell>
        {showClass && <HeaderCell resize={tight ? undefined : widths.resize("cls")} align="end" title="usWeightClass or usWidthClass of the value (OS/2)">OS/2 class</HeaderCell>}
        {!tight && <HeaderCell line="none">Change</HeaderCell>}
      </div>
      {props.families.map((f) => (
        <Fragment key={f.family}>
          <GroupRow family={f} commands={props.commands} count={`${plural(f.fonts.length, "font")} · ${plural(f.axes.length, "axis", "axes")}`} />
          {f.axes.map((a) => {
            const k = f.order.indexOf(a.tag)
            const missing = missingOf(f, a.tag)
            const custom = ownClass(a)
            const place = `${f.family}:${a.tag}`
            const opened = open[place] ?? (f.axes.length <= FEW_AXES || missing.length > 0 || a.values.some((v) => v.change))
            return (
              <Fragment key={a.tag}>
                <div role="row" className="col-span-full flex min-h-9 w-0 min-w-full flex-wrap items-center gap-x-2 border-b pr-4 pl-2">
                  <span role="rowheader">
                    <button className="flex items-center gap-1.5 rounded-md px-2 py-1 font-semibold outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring" aria-expanded={opened} title={opened ? "Hide its values" : "Show its values"} onClick={() => toggle(place, !opened)}>
                      {opened ? <ChevronDownIcon className="shrink-0 text-muted-foreground" /> : <ChevronRightIcon className="shrink-0 text-muted-foreground" />}
                      {a.name}
                    </button>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {a.tag} {num(a.min)}–{num(a.max)}
                    {!opened && ` · ${plural(a.values.filter((v) => v.change !== "removed").length, "name")}`}
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="invisible" size="sm" title="Where the words of the axis go in the names">
                        In the names as {roleTitle(a.role).toLowerCase()} <TriangleDownIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      {ROLES.map(([id, title]) => (
                        <DropdownMenuChoice key={id} checked={a.role === id} onSelect={() => void props.onEdit(f.family, { kind: "role", tag: a.tag, role: id })}>
                          {title}
                        </DropdownMenuChoice>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  {a.role !== "none" && (
                    <span className="flex items-center">
                      <span className="mr-1 text-xs text-muted-foreground" title="The place of its word in the names (STAT.DesignAxisRecord.AxisOrdering)">
                        Word {k + 1} of {f.order.length}
                      </span>
                      <Button variant="invisible" size="sm" className="px-1.5" aria-label={`Move the word of ${a.name} before`} title="Move its word before" disabled={k <= 0} onClick={() => void props.onEdit(f.family, { kind: "move", tag: a.tag, by: -1 })}>
                        <ArrowUpIcon />
                      </Button>
                      <Button variant="invisible" size="sm" className="px-1.5" aria-label={`Move the word of ${a.name} after`} title="Move its word after" disabled={k >= f.order.length - 1} onClick={() => void props.onEdit(f.family, { kind: "move", tag: a.tag, by: 1 })}>
                        <ArrowDownIcon />
                      </Button>
                    </span>
                  )}
                  <div className="flex-1" />
                  {opened && (
                    <Button variant="invisible" size="sm" onClick={() => props.onName(f, a)}>
                      <PlusIcon /> Name a value…
                    </Button>
                  )}
                </div>
                {missing.length > 0 && (
                  <div role="row" className="col-span-full flex min-h-11 items-center gap-3 border-b px-4 py-1.5">
                    <span className="flex items-center gap-1.5">
                      <span className="text-attention" role="img" aria-label="Warning">
                        <AlertIcon />
                      </span>
                      {missing.length === 1 ? "A named instance waits for a name" : `The named instances wait for ${missing.length} names`}
                    </span>
                    <Button size="sm" title="The values without a name, in one table" onClick={() => props.onNameAll(f, a)}>
                      Name {missing.length === 1 ? `${a.tag} ${num(missing[0].value)}` : `${missing.length} values`}…
                    </Button>
                  </div>
                )}
                {opened && !a.values.length && !missing.length && <p className="col-span-full border-b px-4 py-2 pl-8 text-muted-foreground">No value of {a.name} has a name.</p>}
                {(opened ? a.values : []).map((v) => {
                  const id = `${f.family}:${a.tag}:${v.value}`
                  const removed = v.change === "removed"
                  return (
                    <ContextMenu key={v.value}>
                      <ContextMenuTrigger asChild>
                        <div role="row" className="col-span-full grid h-9 grid-cols-subgrid items-center border-b hover:bg-accent">
                          <div role="gridcell" className="px-4 text-right tabular-nums">
                            {num(v.value)}
                          </div>
                          <div role="gridcell" className={cn("flex h-full min-w-0 items-center", removed && "text-muted-foreground line-through")}>
                            {editing === `${id}:name` ? (
                              <EditBox column={column(id, "Name", "string", "STAT.AxisValue.ValueNameID")} value={v.name} className="flex h-full w-full min-w-0 items-center" check={(t) => (t.trim() ? null : "A name can't be empty")} onCancel={() => setEditing(null)} onSet={async (t) => {
                                const why = await props.onEdit(f.family, { kind: "name", tag: a.tag, value: v.value, name: String(t ?? "") })
                                if (!why) setEditing(null)
                                return why
                              }} />
                            ) : (
                              <button className="group flex h-full w-full min-w-0 items-center gap-2 px-4 text-left" disabled={removed} onClick={() => setEditing(`${id}:name`)}>
                                <span className="truncate">{v.name}</span>
                                {v.was && <span className="truncate text-xs text-muted-foreground">was {v.was}</span>}
                                {tight && <ChangeBadge change={v.change} />}
                                {!removed && <EditMark />}
                              </button>
                            )}
                          </div>
                          <div role="gridcell" className="flex justify-center">
                            <Checkbox checked={v.elidable} disabled={removed} aria-label={`Leave ${v.name} out of the names`} onCheckedChange={(on) => void props.onEdit(f.family, { kind: "elidable", tag: a.tag, value: v.value, on: on === true })} />
                          </div>
                          {showClass && (
                            <div role="gridcell" className="flex h-full min-w-0 items-center justify-end">
                              {a.role === "weight" && a.tag === "wght" ? (
                                <span className="px-4 text-muted-foreground tabular-nums" title="The value of wght">{Math.min(1000, Math.max(1, Math.round(v.value)))}</span>
                              ) : a.role === "width" && a.tag === "wdth" ? (
                                <span className="px-4 text-muted-foreground tabular-nums" title="From the width in percent, as the OpenType specification pairs them">{widthClass(v.value)}</span>
                              ) : !custom ? (
                                <span className="px-4 text-muted-foreground">—</span>
                              ) : editing === `${id}:cls` ? (
                                <EditBox column={column(`${id}:cls`, "OS/2 class", "int", a.role === "weight" ? "OS/2.usWeightClass" : "OS/2.usWidthClass")} value={v.cls} className="flex h-full w-full min-w-0 items-center" onCancel={() => setEditing(null)} onSet={async (t) => {
                                  const why = await props.onEdit(f.family, { kind: "class", tag: a.tag, value: v.value, cls: t === null || t === "" ? null : Number(t) })
                                  if (!why) setEditing(null)
                                  return why
                                }} />
                              ) : (
                                <button className={cn("group flex h-full w-full items-center justify-end gap-2 px-4 tabular-nums", v.cls === null && "text-attention")} onClick={() => setEditing(`${id}:cls`)} title={v.cls === null ? "Without its class the named instances of this value can't be named" : undefined}>
                                  {v.cls ?? "Set…"} <EditMark />
                                </button>
                              )}
                            </div>
                          )}
                          {!tight && (
                            <div role="gridcell" className="px-4">
                              <ChangeBadge change={v.change} />
                            </div>
                          )}
                        </div>
                      </ContextMenuTrigger>
                      <ContextMenuContent>
                        <ContextMenuItem onSelect={() => setEditing(`${id}:name`)} disabled={removed}>
                          Rename…
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        {removed ? (
                          <ContextMenuItem onSelect={() => void props.onEdit(f.family, { kind: "removed", tag: a.tag, value: v.value, on: false })}>Keep the name</ContextMenuItem>
                        ) : (
                          <ContextMenuItem variant="danger" onSelect={() => void props.onEdit(f.family, { kind: "removed", tag: a.tag, value: v.value, on: true })}>
                            Remove the name
                          </ContextMenuItem>
                        )}
                      </ContextMenuContent>
                    </ContextMenu>
                  )
                })}
              </Fragment>
            )
          })}
        </Fragment>
      ))}
    </div>
  )
}

const SAMPLE = "Hamburgefonstiv 0123"

type Line = Awaited<ReturnType<typeof api.glyphsLine>>

/** A line of text in a font at the place of a named instance, drawn by HarfBuzz from the file. */
function Sample(props: { fontId: number; at: Record<string, number>; text: string }) {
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

function DetailsPanel(props: { folder: Folder; family: VariableFamily; instance: VariableInstance; onClose: () => void; onName: (tag: string, value: number) => void; onNameAll: () => void }) {
  const [width, setWidth] = usePanelWidth("fontthings.axes.panel")
  const [text, setText] = useState(() => localStorage.getItem("fontthings.axes.sample") || SAMPLE)
  const i = props.instance
  return (
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label="Details">
      <PanelResizer width={width} onResize={setWidth} />
      <PanelHeader title={i.missing.length ? "Named instance without a name" : i.change === "rename" || i.origin === "added" ? i.fresh_style : (i.style ?? i.fresh_style)} onClose={props.onClose}>
        <p className="text-xs text-muted-foreground">{location(i.at, props.family.axes)}</p>
      </PanelHeader>
      <div className="border-b px-4 py-3">
        <Input
          value={text}
          aria-label="Sample text"
          title="The text drawn in each font, at the place of the named instance"
          placeholder={SAMPLE}
          onChange={(e) => {
            setText(e.target.value)
            localStorage.setItem("fontthings.axes.sample", e.target.value)
          }}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {i.missing.length > 0 && (
          <Banner variant="warning" className="m-4">
            <p>
              {i.missing.map((m) => `${m.tag} ${num(m.value)}`).join(" and ")} {i.missing.length > 1 ? "have" : "has"} no name in the axis names: the named instance is written when {i.missing.length > 1 ? "they have one" : "it has one"}.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => props.onName(i.missing[0].tag, i.missing[0].value)}>
                Name {i.missing[0].tag} {num(i.missing[0].value)}…
              </Button>
              {missingOf(props.family).length > FEW && (
                <Button size="sm" onClick={props.onNameAll}>
                  Name {missingOf(props.family).length} values…
                </Button>
              )}
            </div>
          </Banner>
        )}
        {i.problems.length > 0 && (
          <Banner variant="warning" className="m-4">
            {i.problems.join(". ")}
          </Banner>
        )}
        {i.fonts.map((f) => {
          const writes = i.change === "add" || i.change === "rename"
          const now = f.has ? `${f.style ?? ""} · ${f.postscript ?? "no PostScript name"}` : "Not in this font"
          const after = i.change === "remove" ? "Removed" : writes && !i.missing.length ? `${f.fresh_style} · ${f.fresh_postscript}` : null
          return (
            <div key={f.id} className="border-b px-4 py-3">
              <p className="truncate font-semibold" title={props.folder.fonts[f.id]?.file}>
                {props.folder.fonts[f.id]?.file}
              </p>
              <Sample fontId={f.id} at={i.at} text={text || SAMPLE} />
              <p className="text-muted-foreground">{now}</p>
              {after && <p className="text-accent-text">→ {after}</p>}
            </div>
          )
        })}
        {i.origin === "fvar" && !i.change && i.style !== i.fresh_style && !i.missing.length && (
          <p className="px-4 py-3 text-xs text-muted-foreground">The axis names would name it “{i.fresh_style}”: the font keeps its own name until Rename from the axis names, in the menu of its row.</p>
        )}
      </div>
    </aside>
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
 * Named instances, one or many: per axis one value, a range (from, to, step) or some of its named
 * values, and every combination is a named instance. With one, a value without a name is named here.
 */
function AddDialog(props: {
  family: VariableFamily
  start: Record<string, number> | null
  onClose: () => void
  onAdd: (at: Record<string, number>[], names: ValueName[]) => Promise<string | null>
}) {
  const { family } = props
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
  const combos = lists.reduce<Record<string, number>[]>((acc, list, k) => acc.flatMap((c) => list.map((v) => ({ ...c, [family.axes[k].tag]: v }))), [{}])
  const same = (x: Record<string, number>, y: Record<string, number>) => family.axes.every((a) => Math.abs((x[a.tag] ?? a.default) - (y[a.tag] ?? a.default)) < 1e-6)
  const already = (c: Record<string, number>) => family.instances.some((i) => i.change !== "remove" && same(i.at, c))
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
          ? "The fonts have this named instance already."
          : `The fonts have all ${combos.length} of these named instances already.`
        : null
  const add = async () => {
    setTried(true)
    if (block) return
    const names = single ? without.filter((a) => newNames[a.tag]?.trim()).map((a) => ({ tag: a.tag, value: single[a.tag], name: newNames[a.tag].trim() })) : numbers ? nameless : []
    const why = await props.onAdd(fresh, names)
    if (why) setRefused(why)
    else props.onClose()
  }
  const label = fresh.length > 1 ? `Add ${plural(fresh.length, "named instance")}` : "Add"
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-w-140">
        <DialogHeader>
          <DialogTitle>Add named instances</DialogTitle>
          <DialogDescription>To the variable fonts of {family.family}, at the next Write</DialogDescription>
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
            <Banner variant={unnamed && !numbers ? "warning" : "info"} title={`${plural(combos.length, "named instance")}${family.axes.length > 1 ? `: ${lists.map((l) => l.length).join(" × ")} values` : ""}`}>
              Every combination of the values is a named instance.
              {combos.length > fresh.length && ` The fonts have ${combos.length - fresh.length} of them already.`}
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
 * The values without a name of a family (of one axis with `tag`), named in one table: Enter and the
 * arrows change row, a column pasted from a spreadsheet fills the rows from the one it is pasted in.
 */
function NamesDialog(props: { family: VariableFamily; tag?: string; onClose: () => void; onName: (names: ValueName[]) => Promise<string | null> }) {
  const [rows] = useState(() => missingOf(props.family, props.tag))
  const [names, setNames] = useState<string[]>(() => rows.map(() => ""))
  const [tried, setTried] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const fields = useRef<(HTMLInputElement | null)[]>([])
  const axisOf = (tag: string) => props.family.axes.find((a) => a.tag === tag)
  const several = new Set(rows.map((r) => r.tag)).size > 1
  const typed = names.filter((n) => n.trim()).length
  // Two values of an axis with one name would give two named instances the same one.
  const twin = (k: number): number | null => {
    const name = names[k].trim()
    if (!name) return null
    const other = rows.findIndex((r, j) => j !== k && r.tag === rows[k].tag && names[j].trim() === name)
    return other >= 0 ? rows[other].value : (axisOf(rows[k].tag)?.values.find((v) => v.change !== "removed" && v.name === name)?.value ?? null)
  }
  const go = (k: number) => {
    fields.current[k]?.focus()
    fields.current[k]?.select()
  }
  const save = async () => {
    setTried(true)
    const wrong = rows.findIndex((_, k) => twin(k) !== null)
    if (!typed) return go(0)
    if (wrong >= 0) return go(wrong)
    const why = await props.onName(rows.map((r, k) => ({ tag: r.tag, value: r.value, name: names[k].trim() })).filter((n) => n.name))
    if (why) setRefused(why)
    else props.onClose()
  }
  const paste = (k: number, text: string) => {
    const lines = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((l) => l.split("\t")[0].trim())
    setNames((all) => all.map((n, j) => (j >= k && j < k + lines.length ? lines[j - k] : n)))
    go(Math.min(rows.length - 1, k + lines.length - 1))
  }
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-w-120">
        <DialogHeader>
          <DialogTitle>Name {plural(rows.length, "value")}</DialogTitle>
          <DialogDescription>The words they give the names of {props.family.families.join(" and ")}, in STAT at the next Write</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <p className="flex-1 text-xs text-muted-foreground">Enter goes to the next one. You can paste a column copied from a spreadsheet.</p>
            <Button size="sm" title="The names still empty become the numbers of the values: -100, -90…" onClick={() => setNames((all) => all.map((n, k) => (n.trim() ? n : num(rows[k].value))))}>
              Use the numbers
            </Button>
          </div>
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2">
            {rows.map((r, k) => {
              const same = tried ? twin(k) : null
              return (
                <Fragment key={`${r.tag}=${r.value}`}>
                  {several && rows[k - 1]?.tag !== r.tag && <span className="col-span-2 mt-1 text-xs font-semibold">{axisOf(r.tag)?.name ?? r.tag}</span>}
                  <span className="text-right tabular-nums" title={`${plural(r.count, "named instance")} ${r.count === 1 ? "waits" : "wait"} for it`}>
                    {r.tag} {num(r.value)}
                  </span>
                  <Input
                    ref={(el) => {
                      fields.current[k] = el
                    }}
                    value={names[k]}
                    autoFocus={k === 0}
                    aria-label={`Name of ${r.tag} ${num(r.value)}`}
                    aria-invalid={same !== null}
                    onChange={(e) => setNames((all) => all.map((n, j) => (j === k ? e.target.value : n)))}
                    onPaste={(e) => {
                      const text = e.clipboardData.getData("text")
                      if (!/[\n\t]/.test(text)) return
                      e.preventDefault()
                      paste(k, text)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.ctrlKey || e.metaKey || k === rows.length - 1)) void save()
                      else if (e.key === "Enter" || e.key === "ArrowDown") go(Math.min(rows.length - 1, k + 1))
                      else if (e.key === "ArrowUp") go(Math.max(0, k - 1))
                      else return
                      e.preventDefault()
                    }}
                  />
                  {same !== null && <span className="col-start-2 text-xs text-destructive">{r.tag} {num(same)} has this name too.</span>}
                </Fragment>
              )
            })}
          </div>
        </DialogBody>
        {((tried && !typed) || refused) && (
          <div className="px-4 pt-3">
            <Banner variant="critical">{refused ?? "Type at least one name, or use the numbers."}</Banner>
          </div>
        )}
        <DialogFooter>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()}>
            {typed > 1 ? `Name ${typed} values` : "Name"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function NameDialog(props: { naming: Naming; onClose: () => void; onName: (value: number, name: string, cls: number | null) => Promise<string | null> }) {
  const { axis } = props.naming
  const hasClass = (axis.role === "weight" || axis.role === "width") && axis.tag !== "wght" && axis.tag !== "wdth"
  const [value, setValue] = useState<number | null>(props.naming.value)
  const [name, setName] = useState("")
  const [cls, setCls] = useState<number | null>(null)
  const [wrong, setWrong] = useState(false)
  const [tried, setTried] = useState(false)
  const [why, setWhy] = useState<string | null>(null)
  const taken = value !== null && axis.values.some((v) => v.value === value && v.change !== "removed")
  const save = async () => {
    setTried(true)
    if (value === null || !name.trim() || taken || wrong) return
    const refused = await props.onName(value, name.trim(), hasClass ? cls : null)
    if (refused) setWhy(refused)
    else props.onClose()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-w-120">
        <DialogHeader>
          <DialogTitle>Name a value of {axis.name}</DialogTitle>
          <DialogDescription>The word it gives the names, in STAT at the next Write</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          {why && <Banner variant="critical">{why}</Banner>}
          <FormField label="Value" limits={limitsText({ min: axis.min, max: axis.max })} help={taken ? <span className="text-destructive">{axis.name} {num(value!)} has a name already: rename it in its row.</span> : undefined}>
            <NumberField limits={{ kind: "float", min: axis.min, max: axis.max }} value={value} autoFocus={props.naming.value === null} onChange={setValue} />
          </FormField>
          <FormField label="Name" help={tried && !name.trim() ? <span className="text-destructive">Type the word of the value.</span> : "As it goes in the names: Display, SemiBold, Condensed"}>
            <Input value={name} autoFocus={props.naming.value !== null} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} />
          </FormField>
          {hasClass && (
            <FormField label={axis.role === "weight" ? "Weight class" : "Width class"} limits={limitsText({ min: 1, max: axis.role === "weight" ? 1000 : 9 })} help="Only for the static fonts made at this value: it can be left empty">
              <NumberField limits={{ kind: "int", min: 1, max: axis.role === "weight" ? 1000 : 9 }} value={cls} onChange={setCls} onProblem={setWrong} onEnter={() => void save()} />
            </FormField>
          )}
        </DialogBody>
        <DialogFooter>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()}>
            Name it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
