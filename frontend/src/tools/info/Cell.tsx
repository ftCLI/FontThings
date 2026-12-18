import { PencilIcon, TriangleDownIcon } from "@primer/octicons-react"
import { useRef, useState } from "react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { InfoColumn, InfoRow, InfoValue } from "@/lib/api"
import { cn } from "@/lib/utils"

/** Numbers are right-aligned: the integers, the decimals, and the menus of numbers (the OS/2 version). */
export const numeric = (c: InfoColumn) =>
  c.kind === "int" || c.kind === "float" || (c.kind === "choice" && c.choices.every(([, label]) => /^\d+$/.test(label)))

/** A value as the table shows it. */
export function show(column: InfoColumn, value: InfoValue, changed = false): string {
  if (value === null || value === undefined) return "—"
  if (column.kind === "flag") return value ? "✓" : changed ? "–" : ""
  if (column.kind === "choice") return column.choices.find(([v]) => v === value)?.[1] ?? String(value)
  if (column.kind === "float" && typeof value === "number") return String(Number(value.toFixed(2)))
  return String(value)
}

/** What says that a value of the panel is edited with a click: a pencil when the pointer is on it, or the arrow of a menu. */
export function EditMark(props: { choice?: boolean }) {
  return props.choice ? (
    <TriangleDownIcon size={12} className="ml-auto shrink-0 text-muted-foreground" />
  ) : (
    <PencilIcon size={12} className="ml-auto shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
  )
}

/** A value of a font: now, or now → after when an edit changes it; click to edit it. */
export function Cell(props: {
  column: InfoColumn
  row: InfoRow
  className: string
  /** In the panel: the values that are only shown are grey, the others have their mark (EditMark). */
  panel?: boolean
  disabled: boolean
  editing: boolean
  onStartEdit: () => void
  onCancel: () => void
  onSet: (value: InfoValue) => void
}) {
  const { column, row } = props
  const now = row.values[column.key] ?? null
  const after = row.after ? (row.after[column.key] ?? null) : now
  const changed = row.after !== null && after !== now
  const mono = column.kind === "text" || numeric(column)
  // A name is too long for "old → new": the new one alone (the old one in the tooltip), or the
  // old one struck when it is deleted.
  // The same for a choice in words (the embedding), which doesn't fit twice in a column.
  const newOnly = column.kind === "string" || (column.kind === "choice" && !numeric(column))
  const content = changed && newOnly ? (
    after === null ? (
      <span className="truncate text-primary line-through">{show(column, now)}</span>
    ) : (
      <span className="truncate font-semibold text-primary">{show(column, after)}</span>
    )
  ) : changed ? (
    <span className="flex min-w-0 items-center gap-1">
      <span className={cn("truncate text-muted-foreground", mono && "font-mono text-xs")}>{show(column, now, true)}</span>
      <span className="text-muted-foreground">→</span>
      <span className={cn("truncate font-semibold", mono && "font-mono text-xs", "text-primary")}>{show(column, after, true)}</span>
    </span>
  ) : (
    <span className={cn("truncate", mono && "font-mono text-xs", now === null && "text-muted-foreground")}>{show(column, now)}</span>
  )
  // A name of CFF can be set where the font has none (the full name); the fonts without the
  // table have no value at all.
  const hasTable = Object.values(row.values).some((v) => v !== null)
  const editable = column.editable && (now !== null || (column.kind === "string" && hasTable)) && !props.disabled
  const title = !column.editable
    ? column.recalc
      ? "Recalculated only: use Recalculate"
      : "Only shown: ftcli doesn't set it"
    : column.set_only && after
      ? "Set Italic or Bold to clear it"
      : undefined

  if (!editable)
    return (
      <div data-key={column.key} className={cn(props.className, "cursor-default", props.panel && "text-muted-foreground")} title={title}>
        {content}
      </div>
    )

  if (column.kind === "flag")
    return (
      <button
        data-key={column.key}
        className={cn(props.className, "outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring")}
        title={title ?? (after ? "Click to clear" : "Click to set")}
        onClick={() => {
          if (column.set_only && after) return
          props.onSet(!after)
        }}
      >
        {content}
      </button>
    )

  if (column.kind === "choice")
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            data-key={column.key}
            className={cn(props.className, "outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring")}
            title={changed ? `${show(column, now)} → ${show(column, after)}` : undefined}
          >
            {content}
            {props.panel && <EditMark choice />}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {column.choices.map(([value, label]) => (
            <DropdownMenuItem
              key={value}
              // The OS/2 version only goes up.
              disabled={column.key === "os2.version" && typeof now === "number" && value < now}
              onSelect={() => props.onSet(value)}
            >
              <span className={cn(value === after && "font-semibold")}>{label}</span>
              {value === now && <span className="ml-auto text-xs text-muted-foreground">now</span>}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )

  if (props.editing) return <EditBox column={column} value={after} className={props.className} onCancel={props.onCancel} onSet={props.onSet} />
  return (
    <button
      data-key={column.key}
      className={cn(props.className, "group outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring")}
      // A name may not fit: the whole of it.
      title={column.kind === "string" ? (changed ? `${show(column, now)} → ${show(column, after)}` : show(column, now)) : column.help}
      onClick={props.onStartEdit}
    >
      {content}
      {props.panel && <EditMark />}
    </button>
  )
}

/** A number or a text typed in the cell: Enter sets it, Escape leaves it. */
export function EditBox(props: { column: InfoColumn; value: InfoValue; className: string; onCancel: () => void; onSet: (value: InfoValue) => void }) {
  const [text, setText] = useState(String(props.value ?? ""))
  const done = useRef(false)
  const commit = () => {
    if (done.current) return
    done.current = true
    const t = text.trim()
    if (t === String(props.value ?? "")) return props.onCancel()
    if (props.column.kind === "int" || props.column.kind === "float") {
      // A decimal comma is read as a point.
      const n = Number(t.replace(",", "."))
      if (!t || !Number.isFinite(n) || (props.column.kind === "int" && !Number.isInteger(n))) return props.onCancel()
      return props.onSet(n)
    }
    props.onSet(t)
  }
  return (
    <div data-key={props.column.key} className={cn(props.className, "px-1")}>
      <input
        autoFocus
        className={cn("h-7 w-full rounded-sm border border-ring bg-background px-2 outline-none", props.column.kind === "string" ? "text-left" : "text-right font-mono text-xs")}
        value={text}
        inputMode={props.column.kind === "int" ? "numeric" : props.column.kind === "float" ? "decimal" : undefined}
        maxLength={props.column.kind === "text" ? 4 : undefined}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit()
          if (e.key === "Escape") {
            done.current = true
            props.onCancel()
          }
        }}
      />
    </div>
  )
}
