import { useId, useRef } from "react"
import { XIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { HeaderCell, gridColumns, headerRowClass, useColumnWidths } from "@/components/ui/data-table"
import { useFontSelection, type FontSelection } from "@/components/font-view"
import { Rows, type RowItem, type RowsHandle } from "@/components/rows"
import { cn } from "@/lib/utils"

/** A column of the table of the fonts: the check boxes come before the first one. */
export type FontColumn = {
  id: string
  title: React.ReactNode
  /** The width it starts with, in px. */
  width: number
  /** The tooltip of the title. */
  tip?: string
  /** At the right end of the title, for the `end` column: an option of what its cells show. */
  option?: React.ReactNode
  /** Numbers: the title on the right, as the values. */
  numeric?: boolean
  /** It takes the room left (one column at most). */
  fill?: boolean
  /** The last column of a table whose columns end where the table ends: it takes the room left, with no line and no width to drag. */
  end?: boolean
}

/** A group of rows (a family, a folder) with the row that comes before them. */
export type FontGroup<F> = {
  key: string
  fonts: F[]
  /** What the check box of the group selects, for a screen reader: "Select IBM Plex Sans". */
  label: string
  title: React.ReactNode
  /** After the title, in small grey text: "3 fonts · 2 to fix". */
  note?: React.ReactNode
  /** At the end of its row: the menu of the group. */
  menu?: React.ReactNode
}

export type FontSort = { id: string; desc: boolean }

/**
 * A cell of a row of the table: `cells` gives one per column, each a FontCell, so that a screen
 * reader finds the value of a column in a row (the table is a grid: its rows have cells).
 */
export function FontCell({ header, ...props }: React.ComponentProps<"span"> & { /** The cell that names the font (its file): read with the others of its row. */ header?: boolean }) {
  return <span role={header ? "rowheader" : "gridcell"} {...props} />
}

/**
 * The selection and the font shown of a table of fonts, with the rules every tool follows: a
 * click shows a font, the check box, Ctrl+click and Shift+click select, the arrows move. The
 * selection is the one of FontViewProvider, the same in every tool: a tool counts and acts on the
 * selected fonts it can select, and leaves the others selected for the other tools.
 *
 * `all` are the fonts the tool knows (a selected font that a filter hides stays selected), `rows`
 * the ones shown, in the order of the table; `selectable` says which fonts can be selected at all.
 */
export function useFontTable<F extends { id: number }>(p: { all: F[]; rows: F[]; selectable?: (id: number) => boolean; /** The selection of a tool with a screen of its own. */ selection?: FontSelection }) {
  const { all, rows } = p
  const can = p.selectable ?? yes
  // Shared by the tools: the fonts selected in one are selected in the others.
  const { selected, setSelected, focusId, setFocusId } = useFontSelection(p.selection)
  const list = useRef<HTMLDivElement>(null)
  const shown = useRef<RowsHandle>(null)
  // Where a range starts, and whether the check box was clicked with Shift.
  const anchor = useRef<number | null>(null)
  const ranged = useRef(false)

  const known = new Set(all.map((f) => f.id))
  const selectedIds = [...selected].filter((id) => known.has(id) && can(id))
  const isSelected = (id: number) => selected.has(id) && known.has(id) && can(id)
  const focused = rows.find((f) => f.id === focusId) ?? rows[0] ?? null

  const select = (ids: number[], on: boolean) => {
    const next = new Set(selected)
    for (const id of ids.filter(can)) {
      if (on) next.add(id)
      else next.delete(id)
    }
    setSelected(next)
  }
  // The selected fonts this tool can't select, or doesn't know: they stay selected for the others.
  const kept = () => [...selected].filter((id) => !known.has(id) || !can(id))
  const clear = () => {
    anchor.current = null
    setSelected(new Set())
  }
  const selectAll = (ids: number[]) => setSelected(new Set([...kept(), ...ids.filter(can)]))
  const between = (a: number, b: number) => {
    const [from, to] = [rows.findIndex((f) => f.id === a), rows.findIndex((f) => f.id === b)]
    return from < 0 || to < 0 ? [b] : rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((f) => f.id)
  }
  const move = (step: number, extend = false) => {
    if (!rows.length) return
    const at = focused ? rows.findIndex((f) => f.id === focused.id) : -1
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + step))]
    if (extend) {
      anchor.current ??= focused?.id ?? next.id
      setSelected(new Set([...kept(), ...between(anchor.current, next.id).filter(can)]))
    }
    setFocusId(next.id)
    shown.current?.show(next.id)
  }
  return { all, rows, selected, setSelected, selectAll, selectedIds, isSelected, focused, setFocusId, select, clear, between, move, can, list, shown, anchor, ranged }
}
const yes = () => true
/** The height of a row of two lines (`h-13`). */
const TALL = 52

export type FontTableState<F extends { id: number }> = ReturnType<typeof useFontTable<F>>

/**
 * The table of the fonts of a tool: Primer's DataTable header (titles that sort and drag their
 * width), the rows of the fonts with their check box, by group when the tool groups them, and the
 * keyboard. With fonts selected their commands take the place of the column titles.
 */
export function FontTable<F extends { id: number }>(props: {
  table: FontTableState<F>
  columns: FontColumn[]
  /** The key the widths of the columns are remembered with. */
  widthsKey: string
  sort?: FontSort
  onSort?: (id: string) => void
  /** The commands of the selection, after "N selected" and its ✕. */
  commands?: React.ReactNode
  /** The rows by group; without it the fonts of the table, one after the other. */
  groups?: FontGroup<F>[]
  /** The cells of a font: a FontCell per column. */
  cells: (font: F) => React.ReactNode
  /** Why the check box of a font that can't be selected is off. */
  whyNot?: (font: F) => string | undefined
  /** With fonts selected in another tool that this one can't select: why, for the tooltip of "of N". */
  whyOthers?: (n: number) => string
  /** What the table says with no font to show. */
  empty: React.ReactNode
  /** Enter on the font shown: the tool opens its panel. */
  onOpen?: () => void
  /** Esc with nothing selected: true when the tool did something with it. */
  onEscape?: () => boolean
  /** Rows of two lines: the file, and under it what the tool says of it. */
  tall?: boolean
  /** The fonts are only chosen to be shown, one at a time: no check boxes. */
  single?: boolean
  /** The titles of the columns stay with fonts selected: the tool counts them, and has their commands, over the table. */
  titlesStay?: boolean
}) {
  const t = props.table
  const { rows, selectedIds, focused } = t
  const columns = props.columns
  // The rows have an id: the table says which one the keys are on (aria-activedescendant).
  const uid = useId()
  const rowId = (id: number) => `${uid}font${id}`
  const widths = useColumnWidths(props.widthsKey, Object.fromEntries(columns.map((c) => [c.id, c.width])))
  const template = {
    gridTemplateColumns: gridColumns([...(props.single ? [] : [40]), ...columns.map((c) => (c.fill || c.end ? { width: widths.width(c.id), fill: true as const } : widths.width(c.id)))]),
    // In a narrow window the rows go on under the columns out of sight.
    minWidth: (props.single ? 0 : 40) + columns.reduce((sum, c) => sum + widths.width(c.id), 0),
  }

  // Fonts selected in another tool that this one can't select: they are counted, not acted on.
  const others = t.all.filter((f) => t.selected.has(f.id) && !t.can(f.id)).length
  const selectable = rows.filter((f) => t.can(f.id))
  const allShown = selectable.length > 0 && selectable.every((f) => t.isSelected(f.id))
  const someShown = selectable.some((f) => t.isSelected(f.id))

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const at = e.target as HTMLElement
    if (at.tagName === "INPUT" || at.tagName === "TEXTAREA" || at.closest('[role="menu"]')) return
    const inList = at === e.currentTarget
    const done = () => {
      e.preventDefault()
      if (!inList) e.currentTarget.focus()
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      done()
      if (!e.shiftKey) t.anchor.current = null
      t.move(e.key === "ArrowDown" ? 1 : -1, e.shiftKey)
    } else if (e.key === "Home" || e.key === "End") {
      done()
      if (!e.shiftKey) t.anchor.current = null
      t.move(e.key === "Home" ? -rows.length : rows.length, e.shiftKey)
    } else if (e.key.toLowerCase() === "a" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      done()
      t.selectAll(selectable.map((f) => f.id))
    } else if (e.key === "Escape" && selectedIds.length) {
      done()
      t.clear()
    } else if (e.key === "Escape" && props.onEscape?.()) {
      done()
    } else if (inList && focused && e.key === "Enter" && props.onOpen) {
      done()
      props.onOpen()
    } else if (inList && focused && e.key === " ") {
      done()
      t.anchor.current = focused.id
      t.select([focused.id], !t.isSelected(focused.id))
    }
  }

  const row = (f: F, index: number) => {
    const on = t.isSelected(f.id)
    const can = t.can(f.id)
    return (
      <div
        id={rowId(f.id)}
        role="row"
        aria-rowindex={index + 2}
        // A font that can't be selected has no state to tell.
        aria-selected={props.single ? focused?.id === f.id : can ? on : undefined}
        data-font={f.id}
        onMouseDown={(e) => e.shiftKey && e.preventDefault()}
        onClick={(e) => {
          t.setFocusId(f.id)
          if ((e.target as HTMLElement).closest("button,input,[role=checkbox]")) return
          if (e.shiftKey && t.anchor.current !== null) t.select(t.between(t.anchor.current, f.id), true)
          else if (e.ctrlKey || e.metaKey || e.shiftKey) {
            t.select([f.id], !on)
            t.anchor.current = f.id
          }
        }}
        className={cn(
          "group relative grid items-center border-b hover:bg-accent",
          props.tall ? "h-13" : "h-9",
          on && "bg-selection hover:bg-selection",
          focused?.id === f.id && "before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary",
          focused?.id === f.id &&
            "after:pointer-events-none after:absolute after:inset-0 group-focus-visible/list:after:outline-2 group-focus-visible/list:after:-outline-offset-2 group-focus-visible/list:after:outline-ring group-focus-visible/list:after:outline-solid",
        )}
        style={template}
      >
        {!props.single && <div
          role="gridcell"
          className="grid h-full place-items-center"
          onClickCapture={(e) => {
            t.ranged.current = e.shiftKey
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <Checkbox
            checked={on}
            disabled={!can}
            title={can ? undefined : props.whyNot?.(f)}
            onCheckedChange={(v) => {
              t.select(t.ranged.current && t.anchor.current !== null ? t.between(t.anchor.current, f.id) : [f.id], v === true)
              if (!t.ranged.current || t.anchor.current === null) t.anchor.current = f.id
              t.ranged.current = false
            }}
            aria-label="Select this font"
          />
        </div>}
        {props.cells(f)}
      </div>
    )
  }

  const groupRow = (g: FontGroup<F>, index: number) => {
    const ids = g.fonts.map((f) => f.id).filter(t.can)
    const on = ids.filter(t.isSelected).length
    return (
      <div role="row" aria-rowindex={index + 2} className="grid h-9 items-center border-b bg-muted" style={template}>
        {!props.single && <div role="gridcell" className="grid h-full place-items-center">
          <Checkbox checked={ids.length > 0 && on === ids.length ? true : on ? "indeterminate" : false} disabled={!ids.length} onCheckedChange={(v) => t.select(ids, v === true)} aria-label={g.label} />
        </div>}
        <div role="rowheader" aria-colspan={columns.length} className={cn("col-span-full flex min-w-0 items-center gap-2 px-3", !props.single && "col-start-2")}>
          {g.title}
          {g.note && <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">{g.note}</span>}
          {g.menu && <span className="ml-auto shrink-0">{g.menu}</span>}
        </div>
      </div>
    )
  }

  const ofFont = (f: F) => ({ key: String(f.id), font: f.id, height: props.tall ? TALL : undefined, draw: (index: number) => row(f, index) })
  const items: (RowItem & { draw: (index: number) => React.ReactNode })[] = props.groups
    ? props.groups.flatMap((g) => [{ key: `g-${g.key}`, draw: (index: number) => groupRow(g, index) }, ...g.fonts.map(ofFont)])
    : rows.map(ofFont)

  return (
    <div
      ref={t.list}
      tabIndex={0}
      onKeyDown={onKey}
      className="group/list min-w-0 flex-1 overflow-auto outline-none"
      role="grid"
      aria-label="Fonts"
      aria-multiselectable={!props.single}
      aria-rowcount={items.length + 1}
      aria-activedescendant={focused ? rowId(focused.id) : undefined}
    >
      <div role="rowgroup" className="sticky top-0 z-10 grid" style={template}>
        <div role="row" className={cn(headerRowClass, "col-span-full grid")} style={template}>
          {!props.single && <div role="columnheader" className="grid place-items-center">
            <Checkbox
              checked={allShown ? true : someShown ? "indeterminate" : false}
              disabled={!selectable.length}
              onCheckedChange={() => t.select(selectable.map((f) => f.id), !allShown)}
              aria-label="Select all fonts shown"
            />
          </div>}
          {selectedIds.length && !props.titlesStay ? (
            // The commands of the selection take the place of the column titles.
            <div role="gridcell" aria-colspan={columns.length} className="col-span-full col-start-2 flex min-w-0 items-center gap-1 px-3 text-foreground">
              <span className="font-semibold whitespace-nowrap">{selectedIds.length} selected</span>
              {others > 0 && (
                <span className="whitespace-nowrap text-muted-foreground" title={props.whyOthers?.(others) ?? `${others} more selected: not for this tool`}>
                  of {selectedIds.length + others}
                </span>
              )}
              <Button variant="invisible" size="sm" className="mr-1 shrink-0 px-1.5 text-muted-foreground" title="Clear selection" aria-label="Clear selection" onClick={t.clear}>
                <XIcon />
              </Button>
              {props.commands}
            </div>
          ) : (
            columns.map((c) => {
              const sort = props.onSort
              return (
                <HeaderCell
                  key={c.id}
                  align={c.numeric ? "end" : undefined}
                  title={c.tip}
                  line={c.end ? "none" : "right"}
                  sorted={sort && props.sort?.id === c.id && (props.sort.desc ? "desc" : "asc")}
                  onSort={sort && (() => sort(c.id))}
                  resize={c.end ? undefined : widths.resize(c.id)}
                  menu={c.option}
                >
                  {c.title}
                </HeaderCell>
              )
            })
          )}
        </div>
      </div>
      {rows.length === 0 && (
        <div role="row">
          <div role="gridcell" aria-colspan={columns.length + 1} className="px-4 py-6 text-muted-foreground">
            {props.empty}
          </div>
        </div>
      )}
      <Rows items={items} row={(r, index) => r.draw(index)} current={focused?.id} handle={t.shown} />
    </div>
  )
}

/** A sort that a click on its own title turns over, and a click on another title starts upward. */
export function nextSort<S extends FontSort>(now: S, id: S["id"]): S {
  return { ...now, id, desc: now.id === id ? !now.desc : false }
}
