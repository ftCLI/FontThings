// Names and style › Axes and instances: the named instances of the variable fonts (fvar) and the
// names of the values of their axes (STAT), by family. What is changed waits for the shared Write.
import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { AlertIcon, ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronRightIcon, KebabHorizontalIcon, PlusIcon, SidebarCollapseIcon, TriangleDownIcon } from "@primer/octicons-react"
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
import { AddDialog, AddRow, LocationFields, MissingRow, NamesDialog, SAMPLE, Sample, fieldOf, keyOf, location, manyMissing, missingOf, num, sameAt, sum, useRoom, type At } from "@/components/instances"
import { FormField } from "@/components/form-field"
import { NumberField, limitsText } from "@/components/number-field"
import { PendingFooter, PendingUndoRedo, usePending } from "@/components/pending"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { Toolbar } from "@/components/toolbar"
import { api, type Folder, type VariableAxis, type VariableChange, type VariableFamily, type VariableInstance, type VariableRole, type VariableState, type VariableValue } from "@/lib/api"
import { cn } from "@/lib/utils"
import { EditBox, EditMark } from "@/tools/info/Cell"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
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
const column = fieldOf
/** A value to name, asked from a named instance without one or from the axis. */
type Naming = { family: VariableFamily; axis: VariableAxis; value: number | null }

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
  const missingNames = all.reduce((n, f) => n + missingOf(f.axes, f.instances.filter((i) => i.change === "add")).length, 0)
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

      {adding && <AddDialog family={adding.family} noun="named instance" have="The fonts have" into={`To the variable fonts of ${adding.family.family}, at the next Write`} taken={adding.family.instances.filter((i) => i.change !== "remove").map((i) => i.at)} start={adding.start} onClose={() => setAdding(null)} onAdd={(at, names) => edit(adding.family.family, { kind: "add", at, names })} />}
      {namingAll && <NamesDialog family={namingAll.family} rows={missingOf(namingAll.family.axes, namingAll.family.instances, namingAll.tag)} noun="named instance" onClose={() => setNamingAll(null)} onName={(names) => edit(namingAll.family.family, { kind: "names", names })} />}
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
  // The named instance typed in the last row of a family, until Add.
  const [draft, setDraft] = useState<{ family: string; start: At } | null>(null)
  // Where a new named instance starts: at the one the keys are on, in its family.
  const startOf = (f: VariableFamily) => {
    const from = focused()
    return from?.f.family === f.family ? from.i.at : null
  }
  const openDraft = (f: VariableFamily) => setDraft({ family: f.family, start: Object.fromEntries(f.axes.map((a) => [a.tag, startOf(f)?.[a.tag] ?? a.default])) })
  /** The name of the named instance at a place, or null. */
  const takenAt = (f: VariableFamily, at: At) => {
    const there = f.instances.find((i) => i.change !== "remove" && sameAt(i.at, at, f.axes))
    return there ? (there.origin === "added" ? there.fresh_style : (there.style ?? there.fresh_style)) : null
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
          <MissingRow family={f} columns={columns} found={missingOf(f.axes, f.instances)} noun="named instance" onName={(tag, value, name) => props.onSet(f.family, { kind: "name", tag, value, name })} onAll={() => props.onNameAll(f)} />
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
                      <LocationFields
                        at={i.at}
                        axes={f.axes}
                        title={tight ? location(i.at, f.axes) : undefined}
                        onEdit={() => props.onFocus({ family: f.family, key: i.key })}
                        onPlace={async (to) => {
                          const why = await props.onSet(f.family, { kind: "place", at: i.at, to })
                          if (!why) props.onFocus({ family: f.family, key: keyOf(to) })
                          return why
                        }}
                      />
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
          <AddRow
            family={f}
            columns={columns}
            noun="named instance"
            start={draft?.family === f.family ? draft.start : null}
            onStart={(open) => (open ? openDraft(f) : setDraft(null))}
            taken={(at) => takenAt(f, at)}
            onAdd={async (at) => {
              const why = await props.onSet(f.family, { kind: "add", at: [at] })
              if (!why) props.onFocus({ family: f.family, key: keyOf(at) })
              return why
            }}
            onSeveral={(start) => props.onAdd(f, start ?? startOf(f))}
          />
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
            const missing = missingOf(f.axes, f.instances, a.tag)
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
              {manyMissing(missingOf(props.family.axes, props.family.instances)) && (
                <Button size="sm" onClick={props.onNameAll}>
                  Name {missingOf(props.family.axes, props.family.instances).length} values…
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
