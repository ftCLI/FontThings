import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"
import { KebabHorizontalIcon, PlusIcon } from "@primer/octicons-react"
import { FormField } from "@/components/form-field"
import { limitsText, NumberField } from "@/components/number-field"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import type { Axis, Font, Named, Place } from "./api"
import { axisLimits } from "./AxisField"
import { composed, nameOf, rowAt, shownName, type Doc } from "./family"
import { describe, near } from "./place"

/** The titles of the columns stay in sight while the rows scroll. */
const TITLES = "sticky top-0 z-10 bg-background pt-3"

/** What is done to a value with a name, from the menu of its title. */
export type TitleActions = {
  onGo: (axis: Axis, value: number) => void
  onName: (axis: Axis, value: number, word: string) => void
  onFill: (axis: Axis, value: number, on: boolean) => void
  onElide: (axis: Axis, named: Named) => void
  onForget: (axis: Axis, named: Named) => void
}

/** A family as a grid: its columns and rows are the values with a name, each square is a place of its axes. */
export function Grid(
  props: TitleActions & {
    font: Font
    doc: Doc
    at: Place
    across: Axis
    down: Axis | null
    columns: number[]
    lines: (number | null)[]
    draw: (at: Place) => CSSProperties
    /** The corner: what goes for all the grid. */
    corner: ReactNode
    onPlace: (at: Place) => void
    onTick: (at: Place, on: boolean) => void
    onAdd: (axis: Axis) => void
    onStage: () => void
  },
) {
  const { font, doc, at, across, down, columns, lines, draw } = props
  const grid = useRef<HTMLDivElement>(null)
  const placeOf = (c: number, l: number | null): Place => ({ ...at, [across.tag]: c, ...(down && l !== null ? { [down.tag]: l } : {}) })
  const isHere = (c: number, l: number | null) => near(at[across.tag], c) && (!down || l === null || near(at[down.tag], l))
  // The arrows move the place, and the keyboard goes with it.
  const moved = useRef(false)
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    grid.current?.querySelector<HTMLElement>('button[aria-pressed="true"]')?.focus()
  })
  const onKey = (e: KeyboardEvent, c: number, l: number | null) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (step) {
      e.preventDefault()
      const column = columns[columns.indexOf(c) + step[0]]
      const line = lines[lines.indexOf(l) + step[1]]
      if (column === undefined || line === undefined) return
      moved.current = true
      props.onPlace(placeOf(column, line))
    } else if (e.key === " ") {
      e.preventDefault()
      props.onTick(placeOf(c, l), !rowAt(font, doc, placeOf(c, l))?.inFont)
    } else if (e.key === "Enter") {
      e.preventDefault()
      props.onPlace(placeOf(c, l))
      props.onStage()
    }
  }
  const title = (axis: Axis, value: number, line: boolean) => (
    <Title key={value} {...props} axis={axis} value={value} line={line} named={nameOf(doc, axis, value)} current={near(at[axis.tag], value)} />
  )
  const add = (axis: Axis, what: string) => (
    <Button variant="invisible" size="sm" className={what ? undefined : "px-1.5"} aria-label={`Name another value of ${axis.name}`} title={`Name another value of ${axis.name}`} onClick={() => props.onAdd(axis)}>
      <PlusIcon /> {what}
    </Button>
  )
  return (
    <div ref={grid} role="grid" aria-label="Instances" className="grid gap-1.5" style={{ gridTemplateColumns: `${down ? 148 : 92}px repeat(${columns.length}, minmax(76px, 1fr)) 32px` }}>
      <div role="row" className="contents">
        <div role="gridcell" className={cn(TITLES, "flex items-end")}>
          {props.corner}
        </div>
        {columns.map((c) => title(across, c, false))}
        <div role="gridcell" className={cn(TITLES, "flex items-end")}>
          {add(across, "")}
        </div>
      </div>
      {lines.map((l) => (
        <div role="row" key={l ?? "one"} className="contents">
          {down && l !== null ? title(down, l, true) : <div role="gridcell" />}
          {columns.map((c) => {
            const place = placeOf(c, l)
            const row = rowAt(font, doc, place)
            const here = isHere(c, l)
            const { name, missing } = composed(font, doc, place)
            const label = row ? shownName(font, doc, row) : missing.length ? `${describe(font, place)}, without a name` : `${name}, not an instance`
            return (
              <div
                role="gridcell"
                key={c}
                aria-selected={here}
                className={cn(
                  "relative h-16 overflow-hidden rounded-md border",
                  row?.inFont ? "bg-background" : "bg-muted text-muted-foreground",
                  row && !row.inFont && "border-dashed border-border-emphasis",
                  !row && "border-border-muted",
                  here && "border-primary bg-selection outline outline-primary",
                )}
              >
                <button
                  type="button"
                  aria-label={label}
                  aria-pressed={here}
                  tabIndex={here ? 0 : -1}
                  title={row ? `${label}${row.inFont ? (row.fromFont ? "" : " · new, it waits for Write") : row.fromFont ? " · Write takes it out of the font" : " · only to export"}` : label}
                  className="absolute inset-0 grid cursor-pointer place-items-center rounded-md outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
                  onClick={() => props.onPlace(place)}
                  onDoubleClick={() => props.onTick(place, !row?.inFont)}
                  onKeyDown={(e) => onKey(e, c, l)}
                >
                  <span aria-hidden className="at-place text-3xl leading-none" style={draw(place)}>
                    {font.sample.slice(0, 2)}
                  </span>
                </button>
                <Checkbox className="absolute top-1.5 right-1.5" tabIndex={-1} aria-label={`${label}: in the font`} title={row?.inFont ? "Take it out of the font" : "Put it in the font"} checked={!!row?.inFont} onCheckedChange={(on) => props.onTick(place, on === true)} />
                {/* Blue dot: it waits for Write, as in the tables of FontThings. */}
                {row && row.inFont !== row.fromFont && <span aria-hidden className="absolute bottom-2 left-2 size-1.5 rounded-full bg-primary" />}
              </div>
            )
          })}
          <div role="gridcell" />
        </div>
      ))}
      {down && (
        <div role="row" className="contents">
          <div role="gridcell">{add(down, "Row")}</div>
        </div>
      )}
    </div>
  )
}

/** The title of a column or of a row: the name of a value, typed once for all its instances. */
function Title(props: TitleActions & { axis: Axis; value: number; named?: Named; line: boolean; current: boolean }) {
  const { axis, value, named, line } = props
  const [editing, setEditing] = useState(false)
  const [word, setWord] = useState("")
  // Chosen from the menu, which gives the keyboard back to its button: the field takes it after.
  const field = useRef<HTMLInputElement>(null)
  const what = line ? "row" : "column"
  const save = () => {
    const typed = word.trim()
    if (typed && typed !== named?.name) props.onName(axis, value, typed)
    setEditing(false)
  }
  return (
    <div role={line ? "rowheader" : "columnheader"} className={cn("flex min-w-0 items-center", line ? "gap-1" : cn(TITLES, "flex-col justify-end"))}>
      {editing || !named ? (
        <Input
          ref={field}
          className="h-7 px-2 text-xs"
          aria-label={`Name for ${axis.name} ${value}`}
          placeholder={`Name ${value}`}
          value={word}
          onChange={(e) => setWord(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") save()
            if (e.key === "Escape") {
              setWord("")
              setEditing(false)
            }
          }}
        />
      ) : (
        <>
          <button
            type="button"
            title={`${named.name}, ${axis.name} ${value}${named.elidable ? ": left out of the names" : ""}`}
            className={cn("min-w-0 rounded-md px-1 outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring", line ? "flex-1 text-left" : "max-w-full text-center")}
            onClick={() => props.onGo(axis, value)}
          >
            <span className={cn("block truncate", props.current && "font-semibold", named.elidable && "text-muted-foreground italic")}>{named.name}</span>
            <span className="block text-xs text-muted-foreground tabular-nums">{value}</span>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="invisible" size="sm" className="h-6 px-1.5" aria-label={`${named.name}: more`} title={`What to do with this ${what}`}>
                <KebabHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              onCloseAutoFocus={(e) => {
                if (!field.current) return
                e.preventDefault()
                field.current.focus()
                field.current.select()
              }}
            >
              <DropdownMenuItem onSelect={() => props.onFill(axis, value, true)}>{`Put the whole ${what} in the font`}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => props.onFill(axis, value, false)}>{`Take the whole ${what} out`}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  setWord(named.name)
                  setEditing(true)
                }}
              >
                Rename…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => props.onElide(axis, named)}>{named.elidable ? "Write it in the names" : "Leave it out of the names"}</DropdownMenuItem>
              <DropdownMenuItem variant="danger" onSelect={() => props.onForget(axis, named)}>
                Remove this name
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
    </div>
  )
}

/** Another value with a name: one more column or row. */
export function AddValue(props: { axis: Axis; taken: Named[]; onClose: () => void; onSeveral: () => void; onAdd: (value: number, word: string) => void }) {
  const { axis, taken } = props
  const [value, setValue] = useState<number | null>(axis.default)
  const [word, setWord] = useState("")
  const [wrong, setWrong] = useState(false)
  const [asked, setAsked] = useState(false)
  const there = value === null ? undefined : taken.find((n) => near(n.value, value))
  const add = () => {
    setAsked(true)
    if (wrong || value === null || there || !word.trim()) return
    props.onAdd(value, word.trim())
    props.onClose()
  }
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Name a value of {axis.name}</DialogTitle>
          <DialogDescription>Every instance at this value takes its name.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-3">
          <FormField label="Value" limits={limitsText(axis)} help={there ? <span role="alert" className="text-xs text-destructive">{`${there.value} is ${there.name} already`}</span> : undefined}>
            <NumberField limits={axisLimits(axis)} decimals={3} value={value} onChange={setValue} onProblem={setWrong} />
          </FormField>
          <FormField label="Name" help={asked && !word.trim() ? <span role="alert" className="text-xs text-destructive">Type its name</span> : undefined}>
            <Input value={word} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          </FormField>
        </DialogBody>
        <DialogFooter>
          <Button className="mr-auto" onClick={props.onSeveral}>
            Several values…
          </Button>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" onClick={add}>
            Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
