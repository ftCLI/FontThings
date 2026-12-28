// Names and style › Axes and instances: the named instances of the variable fonts (fvar) and the
// names of the values of their axes (STAT), by family. What is changed waits for the shared Write.
import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { AlertIcon, ArrowDownIcon, ArrowUpIcon, KebabHorizontalIcon, PlusIcon, SidebarCollapseIcon, TriangleDownIcon } from "@primer/octicons-react"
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
import { FormField } from "@/components/form-field"
import { NumberField, limitsText } from "@/components/number-field"
import { PendingFooter, PendingUndoRedo, usePending } from "@/components/pending"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { Toolbar } from "@/components/toolbar"
import { api, type Folder, type InfoColumn, type VariableAxis, type VariableChange, type VariableFamily, type VariableInstance, type VariableRole, type VariableState, type VariableValue } from "@/lib/api"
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
const NAME_COLUMNS = { value: 120, name: 220, elidable: 110, cls: 120, change: 120 }
const column = (key: string, name: string, kind: "string" | "int", field: string): InfoColumn => ({ key, name, field, letter: "", kind, width: 0, editable: true, set_only: false, choices: [], min: kind === "int" ? 1 : null, max: kind === "int" ? 1000 : null, help: "", recalc: null, deletable: false })
const location = (at: Record<string, number>, axes: VariableAxis[]) => axes.map((a) => `${a.tag} ${num(at[a.tag] ?? a.default)}`).join(" · ")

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
  const waitingFonts = new Set(all.flatMap((f) => f.waiting)).size

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <Toolbar>
        <UnderlineNav aria-label="Views" className="-mb-px">
          <UnderlineNavItem current={tab === "instances"} onClick={() => go("instances")} counter={changes.added + changes.removed + changes.renamed > 0 ? <Counter>{changes.added + changes.removed + changes.renamed}</Counter> : undefined}>
            Named instances
          </UnderlineNavItem>
          <UnderlineNavItem current={tab === "names"} onClick={() => go("names")} counter={changes.names > 0 ? <Counter>{changes.names}</Counter> : undefined}>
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
            <InstancesTable families={families} focus={shown ? { family: shown.family.family, key: shown.instance.key } : null} onFocus={setFocus} onOpen={() => showPanel(true)} onEdit={run} onAdd={(family, start) => setAdding({ family, start })} onName={(family, tag, value) => {
              const axis = family.axes.find((a) => a.tag === tag)
              if (axis) setNaming({ family, axis, value })
            }} />
          ) : (
            <NamesTable families={families} onEdit={edit} onName={(family, axis) => setNaming({ family, axis, value: null })} />
          )}
        </div>
        {panelOpen && shown && <DetailsPanel folder={folder} family={shown.family} instance={shown.instance} onClose={() => showPanel(false)} onName={(tag, value) => {
          const axis = shown.family.axes.find((a) => a.tag === tag)
          if (axis) setNaming({ family: shown.family, axis, value })
        }} />}
      </div>

      <ReportBar report={error ? ({ text: error, error: true } as ReportMessage) : waiting.report} onClose={() => (error ? setError(null) : waiting.closeReport())} onUndo={waiting.undo ? () => waiting.travel(true) : undefined} onShowLog={props.onShowLog} />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground">
          {summary.length ? `${summary.join(", ")} · ${waitingFonts ? `${plural(waitingFonts, "variable font")} to change` : "a name is missing"}` : `${plural(all.length, "family", "families")} of variable fonts`}
        </span>
        <PendingFooter part="instances" without="instances" />
      </footer>

      {adding && <AddDialog family={adding.family} start={adding.start} onClose={() => setAdding(null)} onAdd={(at) => edit(adding.family.family, { kind: "add", at: [at] })} />}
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
function instanceItems(i: VariableInstance, Item: typeof DropdownMenuItem | typeof ContextMenuItem, Separator: typeof DropdownMenuSeparator | typeof ContextMenuSeparator, on: { edit: (fvar: "remove" | "rename" | null) => void; addFrom: () => void }): ReactNode {
  const renamable = i.origin === "fvar" && i.style !== i.fresh_style && !i.missing.length
  return (
    <>
      <Item onSelect={on.addFrom}>Add named instances from this one…</Item>
      <Separator />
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

function GroupRow(props: { family: VariableFamily; count: string; children?: ReactNode }) {
  return (
    <div role="row" className="col-span-full flex h-9 items-center gap-2 border-b bg-muted px-4">
      <span role="rowheader" className="truncate font-semibold" title={props.family.family}>
        {props.family.family}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">{props.count}</span>
      <div className="flex-1" />
      {props.children}
    </div>
  )
}

function InstancesTable(props: {
  families: VariableFamily[]
  focus: { family: string; key: string } | null
  onFocus: (f: { family: string; key: string }) => void
  onOpen: () => void
  onEdit: (family: string, change: VariableChange) => void
  onAdd: (family: VariableFamily, start: Record<string, number> | null) => void
  onName: (family: VariableFamily, tag: string, value: number) => void
}) {
  const widths = useColumnWidths("fontthings.axes.instances.widths", INSTANCE_COLUMNS)
  const template = gridColumns([widths.width("name"), widths.width("location"), widths.width("ps"), { width: widths.width("change"), fill: true }, 48])
  const flat = props.families.flatMap((f) => f.instances.map((i) => ({ family: f.family, key: i.key })))
  const move = (by: number) => {
    const k = flat.findIndex((r) => r.family === props.focus?.family && r.key === props.focus?.key)
    const next = flat[Math.min(flat.length - 1, Math.max(0, k + by))]
    if (next) props.onFocus(next)
  }
  return (
    <div
      role="grid"
      aria-label="Named instances"
      tabIndex={0}
      className="grid min-w-max outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
      style={{ gridTemplateColumns: template }}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault()
          move(e.key === "ArrowDown" ? 1 : -1)
        } else if (e.key === "Enter") props.onOpen()
      }}
    >
      <div role="row" className={cn("sticky top-0 z-10 col-span-full grid grid-cols-subgrid", headerRowClass)}>
        <HeaderCell resize={widths.resize("name")} title="The name of the instance in the variable fonts (fvar.subfamilyNameID)">Named instance</HeaderCell>
        <HeaderCell resize={widths.resize("location")} title="The values of the axes">Location</HeaderCell>
        <HeaderCell resize={widths.resize("ps")} title="fvar.postscriptNameID">PostScript name</HeaderCell>
        <HeaderCell line="none">Change</HeaderCell>
        <HeaderCell line="none" />
      </div>
      {props.families.map((f) => (
        <Fragment key={f.family}>
          <GroupRow family={f} count={`${plural(f.fonts.length, "font")} · ${plural(f.instances.filter((i) => i.change !== "remove").length, "named instance")}`}>
            <Button variant="invisible" size="sm" onClick={() => props.onAdd(f, null)}>
              <PlusIcon /> <span className="fit-2:hidden">Add a named instance…</span>
            </Button>
            {(() => {
              const renamable = f.instances.filter((i) => i.origin === "fvar" && !i.change && i.style !== i.fresh_style && !i.missing.length)
              return renamable.length > 0 ? (
                <Button variant="invisible" size="sm" title={renamable.map((i) => `${i.style} → ${i.fresh_style}`).join("\n")} onClick={() => renamable.forEach((i) => props.onEdit(f.family, { kind: "instance", at: i.at, fvar: "rename" }))}>
                  Rename {plural(renamable.length, "named instance")} from the axis names
                </Button>
              ) : null
            })()}
          </GroupRow>
          {!f.instances.length && <p className="col-span-full border-b px-4 py-2 text-muted-foreground">The fonts have no named instances.</p>}
          {f.instances.map((i) => {
            const current = props.focus?.family === f.family && props.focus.key === i.key
            const name = i.origin === "added" ? i.fresh_style : (i.style ?? "")
            const ps = i.origin === "added" || i.change === "rename" ? i.fresh_postscript : i.postscript
            const on = { edit: (fvar: "remove" | "rename" | null) => props.onEdit(f.family, { kind: "instance", at: i.at, fvar }), addFrom: () => props.onAdd(f, i.at) }
            return (
              <ContextMenu key={i.key}>
                <ContextMenuTrigger asChild>
                  <div role="row" aria-selected={current} className={cn("col-span-full grid h-9 grid-cols-subgrid items-center border-b hover:bg-accent", current && "bg-selection")} onClick={() => props.onFocus({ family: f.family, key: i.key })} onDoubleClick={props.onOpen}>
                    <div role="gridcell" className={cn("flex min-w-0 items-center gap-2 px-4", i.change === "remove" && "text-muted-foreground line-through")}>
                      {i.missing.length ? (
                        <Button variant="invisible" size="sm" className="text-attention" onClick={(e) => {
                          e.stopPropagation()
                          props.onName(f, i.missing[0].tag, i.missing[0].value)
                        }}>
                          <AlertIcon /> Name {i.missing[0].tag} {num(i.missing[0].value)}…
                        </Button>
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
                    </div>
                    <div role="gridcell" className="truncate px-4 text-muted-foreground tabular-nums">
                      {location(i.at, f.axes)}
                    </div>
                    <div role="gridcell" className="truncate px-4">
                      {i.missing.length ? <span className="text-muted-foreground">Waits for a name</span> : (ps ?? <span className="text-muted-foreground">None</span>)}
                    </div>
                    <div role="gridcell" className="flex items-center gap-2 px-4">
                      <ChangeBadge change={i.change} />
                      {i.problems.length > 0 && (
                        <span className="text-attention" title={i.problems.join("\n")} aria-label={i.problems.join(". ")}>
                          <AlertIcon />
                        </span>
                      )}
                    </div>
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
        </Fragment>
      ))}
    </div>
  )
}

function NamesTable(props: { families: VariableFamily[]; onEdit: (family: string, change: VariableChange) => Promise<string | null>; onName: (family: VariableFamily, axis: VariableAxis) => void }) {
  const widths = useColumnWidths("fontthings.axes.names.widths", NAME_COLUMNS)
  const template = gridColumns([widths.width("value"), widths.width("name"), widths.width("elidable"), widths.width("cls"), { width: widths.width("change"), fill: true }])
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <div role="grid" aria-label="Axis names" className="grid min-w-max" style={{ gridTemplateColumns: template }}>
      <div role="row" className={cn("sticky top-0 z-10 col-span-full grid grid-cols-subgrid", headerRowClass)}>
        <HeaderCell resize={widths.resize("value")} align="end" title="The value on the axis">Value</HeaderCell>
        <HeaderCell resize={widths.resize("name")} title="The word of the value in the names (STAT.AxisValue.ValueNameID)">Name</HeaderCell>
        <HeaderCell resize={widths.resize("elidable")} title="Left out of the names, as Regular (STAT.AxisValue.Flags)">Left out</HeaderCell>
        <HeaderCell resize={widths.resize("cls")} align="end" title="usWeightClass or usWidthClass of the value (OS/2)">OS/2 class</HeaderCell>
        <HeaderCell line="none">Change</HeaderCell>
      </div>
      {props.families.map((f) => (
        <Fragment key={f.family}>
          <GroupRow family={f} count={`${plural(f.fonts.length, "font")} · ${plural(f.axes.length, "axis", "axes")}`} />
          {f.axes.map((a) => {
            const k = f.order.indexOf(a.tag)
            const custom = (a.role === "weight" || a.role === "width") && a.tag !== "wght" && a.tag !== "wdth"
            return (
              <Fragment key={a.tag}>
                <div role="row" className="col-span-full flex h-9 items-center gap-2 border-b px-4">
                  <span role="rowheader" className="font-semibold">
                    {a.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {a.tag} {num(a.min)}–{num(a.max)}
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
                    <>
                      <span className="text-xs text-muted-foreground" title="The place of its word in the names (STAT.DesignAxisRecord.AxisOrdering)">
                        Word {k + 1} of {f.order.length}
                      </span>
                      <Button variant="invisible" size="sm" aria-label={`Move the word of ${a.name} before`} title="Move its word before" disabled={k <= 0} onClick={() => void props.onEdit(f.family, { kind: "move", tag: a.tag, by: -1 })}>
                        <ArrowUpIcon />
                      </Button>
                      <Button variant="invisible" size="sm" aria-label={`Move the word of ${a.name} after`} title="Move its word after" disabled={k >= f.order.length - 1} onClick={() => void props.onEdit(f.family, { kind: "move", tag: a.tag, by: 1 })}>
                        <ArrowDownIcon />
                      </Button>
                    </>
                  )}
                  <div className="flex-1" />
                  <Button variant="invisible" size="sm" onClick={() => props.onName(f, a)}>
                    <PlusIcon /> Name a value…
                  </Button>
                </div>
                {!a.values.length && <p className="col-span-full border-b px-4 py-2 pl-8 text-muted-foreground">No value of {a.name} has a name.</p>}
                {a.values.map((v) => {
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
                                {!removed && <EditMark />}
                              </button>
                            )}
                          </div>
                          <div role="gridcell" className="flex justify-center">
                            <Checkbox checked={v.elidable} disabled={removed} aria-label={`Leave ${v.name} out of the names`} onCheckedChange={(on) => void props.onEdit(f.family, { kind: "elidable", tag: a.tag, value: v.value, on: on === true })} />
                          </div>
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
                          <div role="gridcell" className="px-4">
                            <ChangeBadge change={v.change} />
                          </div>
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

function DetailsPanel(props: { folder: Folder; family: VariableFamily; instance: VariableInstance; onClose: () => void; onName: (tag: string, value: number) => void }) {
  const [width, setWidth] = usePanelWidth("fontthings.axes.panel")
  const i = props.instance
  return (
    <aside className="relative flex shrink-0 flex-col border-l" style={{ width }}>
      <PanelResizer width={width} onResize={setWidth} />
      <PanelHeader title={i.missing.length ? "Named instance without a name" : i.change === "rename" || i.origin === "added" ? i.fresh_style : (i.style ?? i.fresh_style)} onClose={props.onClose}>
        <p className="text-xs text-muted-foreground">{location(i.at, props.family.axes)}</p>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-auto">
        {i.missing.length > 0 && (
          <Banner variant="warning" className="m-4">
            <p>
              {i.missing.map((m) => `${m.tag} ${num(m.value)}`).join(" and ")} {i.missing.length > 1 ? "have" : "has"} no name in the axis names: the named instance is written when {i.missing.length > 1 ? "they have one" : "it has one"}.
            </p>
            <Button size="sm" className="mt-2" onClick={() => props.onName(i.missing[0].tag, i.missing[0].value)}>
              Name {i.missing[0].tag} {num(i.missing[0].value)}…
            </Button>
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

function AddDialog(props: { family: VariableFamily; start: Record<string, number> | null; onClose: () => void; onAdd: (at: Record<string, number>) => Promise<string | null> }) {
  const [at, setAt] = useState<Record<string, number | null>>(() => Object.fromEntries(props.family.axes.map((a) => [a.tag, props.start?.[a.tag] ?? a.default])))
  const [wrong, setWrong] = useState<Set<string>>(new Set())
  const [why, setWhy] = useState<string | null>(null)
  const add = async () => {
    if (wrong.size || Object.values(at).some((v) => v === null)) {
      setWhy("Type a value for every axis, within its limits.")
      return
    }
    const refused = await props.onAdd(at as Record<string, number>)
    if (refused) setWhy(refused)
    else props.onClose()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-w-120">
        <DialogHeader>
          <DialogTitle>Add a named instance</DialogTitle>
          <DialogDescription>To the variable fonts of {props.family.family}, at the next Write</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          {why && <Banner variant="critical">{why}</Banner>}
          {props.family.axes.map((a, k) => (
            <FormField key={a.tag} label={a.name} limits={limitsText({ min: a.min, max: a.max })}>
              <NumberField
                limits={{ kind: "float", min: a.min, max: a.max }}
                value={at[a.tag]}
                autoFocus={k === 0}
                onChange={(v) => setAt((s) => ({ ...s, [a.tag]: v }))}
                onProblem={(p) => setWrong((s) => { const n = new Set(s); if (p) n.add(a.tag); else n.delete(a.tag); return n })}
                onEnter={() => void add()}
              />
            </FormField>
          ))}
        </DialogBody>
        <DialogFooter>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void add()}>
            Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function NameDialog(props: { naming: Naming; onClose: () => void; onName: (value: number, name: string, cls: number | null) => Promise<string | null> }) {
  const { axis } = props.naming
  const needsClass = (axis.role === "weight" || axis.role === "width") && axis.tag !== "wght" && axis.tag !== "wdth"
  const [value, setValue] = useState<number | null>(props.naming.value)
  const [name, setName] = useState("")
  const [cls, setCls] = useState<number | null>(null)
  const [tried, setTried] = useState(false)
  const [why, setWhy] = useState<string | null>(null)
  const taken = value !== null && axis.values.some((v) => v.value === value && v.change !== "removed")
  const save = async () => {
    setTried(true)
    if (value === null || !name.trim() || taken || (needsClass && cls === null)) return
    const refused = await props.onName(value, name.trim(), needsClass ? cls : null)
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
          <FormField label="Value" limits={limitsText({ min: axis.min, max: axis.max })} help={taken ? <span className="text-danger">{axis.name} {num(value!)} has a name already: rename it in its row.</span> : undefined}>
            <NumberField limits={{ kind: "float", min: axis.min, max: axis.max }} value={value} autoFocus={props.naming.value === null} onChange={setValue} />
          </FormField>
          <FormField label="Name" help={tried && !name.trim() ? <span className="text-danger">Type the word of the value.</span> : "As it goes in the names: Display, SemiBold, Condensed"}>
            <Input value={name} autoFocus={props.naming.value !== null} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} />
          </FormField>
          {needsClass && (
            <FormField label={axis.role === "weight" ? "Weight class" : "Width class"} limits={limitsText({ min: 1, max: axis.role === "weight" ? 1000 : 9 })} help={tried && cls === null ? <span className="text-danger">A custom axis of {axis.role} needs the class of each value.</span> : "usWeightClass or usWidthClass of the static fonts at this value"}>
              <NumberField limits={{ kind: "int", min: 1, max: axis.role === "weight" ? 1000 : 9 }} value={cls} onChange={setCls} onEnter={() => void save()} />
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
