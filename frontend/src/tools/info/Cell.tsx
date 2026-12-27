import { AlertFillIcon, PencilIcon, TriangleDownIcon } from "@primer/octicons-react"
import { useEffect, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Checkbox } from "@/components/ui/checkbox"
import { DropdownMenu, DropdownMenuChoice, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { InfoColumn, InfoRow, InfoValue } from "@/lib/api"
import { cn } from "@/lib/utils"
import { limits, typedProblem } from "@/lib/typed"

/** Numbers are right-aligned: the integers, the decimals, and the menus of numbers (the OS/2 version). */
export const numeric = (c: InfoColumn) =>
  c.kind === "int" || c.kind === "float" || (c.kind === "choice" && c.choices.every(([, label]) => /^\d+$/.test(label)))

/** A value as the table shows it. */
export function show(column: InfoColumn, value: InfoValue): string {
  if (value === null || value === undefined) return "—"
  if (column.kind === "flag") return value ? "On" : "Off"
  if (column.kind === "choice") return column.choices.find(([v]) => v === value)?.[1] ?? String(value)
  if (column.kind === "float" && typeof value === "number") return String(Number(value.toFixed(2)))
  return String(value)
}

/** What says that a value of the panel is edited with a click: a pencil when the pointer is on it, or the arrow of a menu. */
export function EditMark(props: { choice?: boolean }) {
  return props.choice ? (
    <TriangleDownIcon className="ml-auto shrink-0 text-muted-foreground" />
  ) : (
    <PencilIcon size={12} className="ml-auto shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
  )
}

/** The page where a value that waits was chosen, when it is not an edit; null when nothing there changes it. */
export const builtIn = (row: InfoRow, key: string): string | null => (!row.built || !(key in row.built) ? null : row.from_line?.includes(key) ? "Line height" : "Build names")

/** The tooltip of a value that another page changes, now and after; null when it doesn't. */
export const builtText = (row: InfoRow, column: InfoColumn): string | null =>
  builtIn(row, column.key) ? `${show(column, row.values[column.key] ?? null)} → ${show(column, row.built![column.key])}\nFrom ${builtIn(row, column.key)}, waits for Write` : null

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
  /** Why a typed text can't be the value, or null (EditBox). */
  check?: (text: string) => string | null
  /** What the value can be, said under the field while it is typed (EditBox). */
  hint?: string
  onCancel: () => void
  /** Set the value. For a typed one, a promise says how it went: why it was refused, or null (EditBox). */
  onSet: (value: InfoValue) => unknown
}) {
  const { column, row } = props
  const now = row.values[column.key] ?? null
  const after = row.after ? (row.after[column.key] ?? null) : now
  const changed = row.after !== null && after !== now
  const built = changed && builtText(row, column)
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
      <span className={cn("truncate text-muted-foreground", mono && "font-mono text-xs")}>{show(column, now)}</span>
      <span className="text-muted-foreground">→</span>
      <span className={cn("truncate font-semibold", mono && "font-mono text-xs", "text-primary")}>{show(column, after)}</span>
    </span>
  ) : (
    <span className={cn("truncate", mono && "font-mono text-xs", now === null && "text-muted-foreground")}>{show(column, now)}</span>
  )
  // A name of CFF, or its unique ID, can be set where the font has none; the fonts without the
  // table have no value at all.
  const table = column.key.split(".")[0]
  const hasTable = Object.entries(row.values).some(([k, v]) => v !== null && k.split(".")[0] === table)
  const editable = column.editable && (now !== null || ((column.kind === "string" || column.deletable) && hasTable)) && !props.disabled
  const title = built
    ? built
    : !column.editable
    ? column.note !== undefined
      ? column.note
      : column.recalc
      ? "Recalculated only: use Recalculate"
      : "Only shown: ftcli doesn't set it"
    : column.set_only && after
      ? "Set Italic or Bold to clear it"
      : undefined

  // A check box, as in the panel and in the row of the family; changed, it has the dot of a changed font next to it.
  if (column.kind === "flag" && now !== null)
    return (
      <div
        data-key={column.key}
        className={props.className}
        title={[changed && !built && `${show(column, now)} → ${show(column, after)}, waits for Write`, title].filter(Boolean).join("\n") || undefined}
      >
        <span className="relative flex items-center">
          <Checkbox
            checked={!!after}
            disabled={!editable || (column.set_only && !!after)}
            onCheckedChange={(v) => props.onSet(v === true)}
            aria-label={column.name}
          />
          {changed && <span className="absolute left-full ml-1.5 size-2 rounded-full bg-primary" />}
        </span>
      </div>
    )

  if (!editable)
    return (
      <div data-key={column.key} className={cn(props.className, "cursor-default", (props.panel || props.disabled) && "text-muted-foreground")} title={title}>
        {content}
      </div>
    )

  if (column.kind === "choice")
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            data-key={column.key}
            className={cn(props.className, "gap-1 outline-none hover:bg-button-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring")}
            title={changed ? `${show(column, now)} → ${show(column, after)}` : undefined}
          >
            {content}
            <EditMark choice />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {column.choices.map(([value, label]) => (
            <DropdownMenuChoice
              key={value}
              checked={value === after}
              // The OS/2 version only goes up.
              disabled={column.key === "os2.version" && typeof now === "number" && value < now}
              onSelect={() => props.onSet(value)}
            >
              {label}
              {changed && value === now && <span className="ml-auto text-xs text-muted-foreground">now</span>}
            </DropdownMenuChoice>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )

  if (props.editing) return <EditBox column={column} value={after} className={props.className} check={props.check} hint={props.hint} onCancel={props.onCancel} onSet={props.onSet} />
  return (
    <button
      data-key={column.key}
      className={cn(props.className, "group outline-none hover:bg-button-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring")}
      // A name may not fit: the whole of it.
      title={built ? built : column.kind === "string" ? (changed ? `${show(column, now)} → ${show(column, after)}` : show(column, now)) : column.help}
      onClick={props.onStartEdit}
    >
      {content}
      {props.panel && <EditMark />}
    </button>
  )
}

/**
 * What is said under a field while it is typed: what the value can be, or, in red, why it can't
 * be this one. It floats over the page (the cells of the table have no room under them), on the
 * side of the field that has room.
 */
function FieldNote(props: { id: string; anchor: HTMLElement | null; error: boolean; children: React.ReactNode }) {
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number } | null>(null)
  const { anchor } = props
  useEffect(() => {
    if (!anchor) return
    const place = () => {
      const r = anchor.getBoundingClientRect()
      const left = Math.max(8, Math.min(r.left, window.innerWidth - 328))
      setAt(r.bottom + 36 > window.innerHeight ? { left, bottom: window.innerHeight - r.top + 4 } : { left, top: r.bottom + 4 })
    }
    place()
    // The table and the panel scroll by themselves: any scroll moves the field.
    window.addEventListener("scroll", place, true)
    window.addEventListener("resize", place)
    return () => {
      window.removeEventListener("scroll", place, true)
      window.removeEventListener("resize", place)
    }
  }, [anchor])
  if (!at) return null
  return createPortal(
    <div
      id={props.id}
      role={props.error ? "alert" : "status"}
      style={at}
      className={cn(
        "pointer-events-none fixed z-50 flex max-w-80 items-start gap-1.5 rounded-md bg-popover px-2 py-1 text-xs shadow-[var(--floating-shadow)]",
        props.error ? "font-semibold text-destructive" : "text-muted-foreground",
      )}
    >
      {props.error && <AlertFillIcon size={12} className="mt-0.5 shrink-0" />}
      <span>{props.children}</span>
    </div>,
    document.body,
  )
}

/**
 * A number or a text typed in the cell: Enter sets it, Escape leaves it. The field says what the
 * value can be and, when it can't be the one typed, why: it stays open, in red, until the value
 * is right or Escape leaves the old one.
 */
export function EditBox(props: {
  column: InfoColumn
  value: InfoValue
  className: string
  /** Why a text can't be the value, or null: asked at each key (the numbers are checked here, by their limits). */
  check?: (text: string) => string | null
  /** What the value can be, when the column has no limits of its own to say. */
  hint?: string
  /** A text of several lines (a license, a description): the field grows with it, and Shift+Enter starts a new line. */
  lines?: boolean
  onCancel: () => void
  /** Set the value. A promise says how it went: why it was refused (the field stays open), or null. */
  onSet: (value: InfoValue) => unknown
}) {
  const [text, setText] = useState(String(props.value ?? ""))
  // Enter or a click elsewhere asked for the value: from then on, also what more typing could fix is said.
  const [tried, setTried] = useState(false)
  // Why ftcli refused the value, until it is typed again.
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [input, setInput] = useState<HTMLInputElement | HTMLTextAreaElement | null>(null)
  const done = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const note = useId()
  const number = props.column.kind === "int" || props.column.kind === "float"
  const t = text.trim()
  // As it was, spaces at the ends included: a click and Enter don't strip them.
  const unchanged = text === String(props.value ?? "") || t === String(props.value ?? "")
  const own = props.check?.(t) ?? null
  // An empty field is not wrong yet: who empties it is about to type.
  const problem = unchanged ? null : own !== null ? { reason: own, sure: t !== "" } : typedProblem(props.column, t)
  const wrong = refused ?? (problem && (problem.sure || tried) ? problem.reason : null)
  const hint = props.hint ?? limits(props.column)
  const commit = () => {
    if (done.current) return
    if (unchanged) {
      done.current = true
      return props.onCancel()
    }
    if (problem) return setTried(true)
    done.current = true
    // A number emptied is no number: the value is deleted.
    const result = props.onSet(number ? (t === "" ? null : Number(t.replace(",", "."))) : t)
    if (!(result instanceof Promise)) return
    setBusy(true)
    void result.then((reason: unknown) => {
      // The field may be gone: a click on another value closed it while this one was checked.
      if (!alive.current) return
      setBusy(false)
      if (typeof reason !== "string") return props.onCancel()
      done.current = false
      // As ftcli says it, from the capital letter.
      setRefused(reason.charAt(0).toUpperCase() + reason.slice(1))
    })
  }
  // A field of several lines is as tall as its text.
  useEffect(() => {
    if (!props.lines || !input) return
    input.style.height = "auto"
    input.style.height = `${input.scrollHeight + 2}px`
  }, [props.lines, input, text])
  const field = {
    ref: setInput,
    autoFocus: true,
    value: text,
    readOnly: busy,
    "aria-invalid": wrong ? true : undefined,
    "aria-describedby": wrong || hint ? note : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setText(e.target.value)
      setRefused(null)
    },
    onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => e.target.select(),
    onBlur: commit,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !(props.lines && e.shiftKey)) {
        e.preventDefault()
        commit()
      }
      if (e.key === "Escape") {
        done.current = true
        props.onCancel()
      }
    },
  }
  const look = cn("w-full min-w-0 rounded-sm border bg-background px-2 outline-none", wrong ? "border-destructive" : "border-ring")
  return (
    <div data-key={props.column.key} className={cn(props.className, "px-1")}>
      {props.lines ? (
        <textarea rows={1} className={cn(look, "block resize-none py-1 break-words")} {...field} />
      ) : (
        <input
          className={cn(look, "h-7", props.column.kind === "string" ? "text-left" : "text-right font-mono text-xs")}
          inputMode={props.column.kind === "int" ? "numeric" : props.column.kind === "float" ? "decimal" : undefined}
          maxLength={props.column.kind === "text" ? 4 : undefined}
          {...field}
        />
      )}
      {(wrong || hint) && (
        <FieldNote id={note} anchor={input} error={!!wrong}>
          {wrong ?? hint}
        </FieldNote>
      )}
    </div>
  )
}
