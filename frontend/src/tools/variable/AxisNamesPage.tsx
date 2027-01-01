// Variable fonts › Axis names: the names of the values of the axes (STAT) of a group of variable
// fonts, which name their instances. What is changed waits for the shared Write.
import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { AlertIcon, ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronRightIcon, KebabHorizontalIcon, PlusIcon, TriangleDownIcon } from "@primer/octicons-react"
import { Badge } from "@/components/ui/badge"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu"
import { DropdownMenu, DropdownMenuChoice, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { HeaderCell, gridColumns, headerRowClass, useColumnWidths } from "@/components/ui/data-table"
import { VariablePicker, useVariableScope, writeScope } from "@/components/variable-picker"
import { NamesDialog, fieldOf, missingOf, num, sum, useRoom } from "@/components/instances"
import { FormField } from "@/components/form-field"
import { NumberField, limitsText } from "@/components/number-field"
import { PendingFooter, PendingUndoRedo, usePending } from "@/components/pending"
import { ReportBar, type ReportMessage } from "@/components/report-bar"
import { Toolbar } from "@/components/toolbar"
import { api, type Folder, type VariableAxis, type VariableChange, type VariableFamily, type VariableRole, type VariableState, type VariableValue } from "@/lib/api"
import { cn } from "@/lib/utils"
import { EditBox, EditMark } from "@/tools/info/Cell"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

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

const NAME_COLUMNS = { value: 110, name: 200, elidable: 100, cls: 120, change: 110 }
const column = fieldOf
/** The axis a value is named of. */
type Naming = { family: VariableFamily; axis: VariableAxis }

export function AxisNamesPage(props: { folder: Folder; onChanged: () => void; onShowLog: () => void }) {
  const { folder } = props
  const waiting = usePending()
  const { version, refresh: readPending } = waiting
  const [state, setState] = useState<VariableState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [naming, setNaming] = useState<Naming | null>(null)
  const [namingAll, setNamingAll] = useState<{ family: VariableFamily; tag: string } | null>(null)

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

  const [scoped, choose] = useVariableScope(folder, state?.families ?? [])
  const families = useMemo(() => (scoped ? [scoped] : []), [scoped])
  if (!state) return <div className="grid h-full place-items-center text-muted-foreground">{error ?? "Reading the variable fonts…"}</div>
  const all = state.families
  const commands: GroupCommands = { all, join: (family, other) => regroup(api.variableJoin(family, other)), separate: (family) => regroup(api.variableSeparate(family)) }
  const elsewhere = new Set(all.filter((f) => f !== scoped).flatMap((f) => f.waiting)).size
  const changed = families.flatMap((f) => f.axes.flatMap((a) => a.values)).filter((v) => v.change).length
  const waitingFonts = new Set(families.flatMap((f) => f.waiting)).size
  // Those that keep a named instance from being written: one of the fonts has its own name already.
  const missingNames = families.reduce((n, f) => n + missingOf(f.axes, f.instances.filter((i) => i.change === "add")).length, 0)
  const summary = [
    changed && `${plural(changed, "axis name")} changed`,
    waitingFonts && `${plural(waitingFonts, "variable font")} to write`,
    missingNames && (missingNames === 1 ? "a name is missing" : `${missingNames} names are missing`),
    elsewhere && `${plural(elsewhere, "other font")} to write`,
  ].filter(Boolean)

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <Toolbar>
        <VariablePicker
          folder={folder}
          groups={all}
          current={scoped}
          onChoose={choose}
          onRegroup={() => {
            api.variableState().then(setState, (e: unknown) => setError(message(e)))
            readPending()
          }}
          onError={setError}
        />
        <div className="flex-1" />
        <PendingUndoRedo />
      </Toolbar>

      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto">
          {!all.length ? (
            <p className="p-6 text-muted-foreground">The folder has no variable fonts: only they have axes to name.</p>
          ) : (
            <NamesTable families={families} commands={commands} onEdit={edit} onName={(family, axis) => setNaming({ family, axis })} onNameAll={(family, axis) => setNamingAll({ family, tag: axis.tag })} />
          )}
        </div>
      </div>

      <ReportBar report={error ? ({ text: error, error: true } as ReportMessage) : waiting.report} onClose={() => (error ? setError(null) : waiting.closeReport())} onUndo={waiting.undo ? () => waiting.travel(true) : undefined} onShowLog={props.onShowLog} />
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground">{summary.join(" · ")}</span>
        <PendingFooter part="instances" without="instances" scope={writeScope(all, scoped, folder)} />
      </footer>

      {namingAll && <NamesDialog family={namingAll.family} rows={missingOf(namingAll.family.axes, namingAll.family.instances, namingAll.tag)} onClose={() => setNamingAll(null)} onName={(names) => edit(namingAll.family.family, { kind: "names", names })} />}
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

function ChangeBadge({ change }: { change: VariableValue["change"] }) {
  if (change === "new") return <Badge variant="success">New</Badge>
  if (change === "removed") return <Badge variant="danger">Removed</Badge>
  if (change === "renamed") return <Badge variant="accent">Renamed</Badge>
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
        <div role="row" className="col-span-full flex h-8 w-0 min-w-full items-center gap-2 border-b bg-muted pr-2 pl-4">
          <span role="rowheader" className="max-w-[60%] shrink-0 truncate font-semibold" title={f.families.join(", ")}>
            {f.title}
          </span>
          <span className="min-w-0 truncate text-xs text-muted-foreground">{also.length && !f.alone ? `with ${also.join(", ")} · ${props.count}` : props.count}</span>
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
                <div role="row" className="col-span-full flex min-h-8 w-0 min-w-full flex-wrap items-center gap-x-2 border-b pr-4 pl-2">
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
                        <div role="row" className="col-span-full grid h-8 grid-cols-subgrid items-center border-b hover:bg-accent">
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

function NameDialog(props: { naming: Naming; onClose: () => void; onName: (value: number, name: string, cls: number | null) => Promise<string | null> }) {
  const { axis } = props.naming
  const hasClass = (axis.role === "weight" || axis.role === "width") && axis.tag !== "wght" && axis.tag !== "wdth"
  const [value, setValue] = useState<number | null>(null)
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
            <NumberField limits={{ kind: "float", min: axis.min, max: axis.max }} value={value} autoFocus onChange={setValue} />
          </FormField>
          <FormField label="Name" help={tried && !name.trim() ? <span className="text-destructive">Type the word of the value.</span> : "As it goes in the names: Display, SemiBold, Condensed"}>
            <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} />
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
