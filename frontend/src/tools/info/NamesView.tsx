import { Fragment, useEffect, useRef, useState } from "react"
import { AlertIcon, TrashIcon } from "@primer/octicons-react"
import { Badge, Counter } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { gridColumns, HeaderCell, headerRowClass, useColumnWidths } from "@/components/ui/data-table"
import type { InfoRow, NameRecord } from "@/lib/api"
import { cn } from "@/lib/utils"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** The widths the columns of the records have at first; the string takes the rest. */
const WIDTHS: Record<string, number> = { id: 56, name: 168, platform: 148 }

/**
 * The name tab: the fonts on the left (check them to give a command to several), the records of
 * the font in focus on the right, each now and after the edits. Click a string to edit it.
 */
export function NamesView(props: {
  rows: InfoRow[]
  grouped: boolean
  selected: Set<number>
  focus: number | null
  records: NameRecord[] | null
  disabled: boolean
  onFocus: (id: number) => void
  onToggle: (id: number, shift: boolean) => void
  onSetMany: (ids: number[], on: boolean) => void
  onSet: (record: NameRecord, value: string) => void
  onDelete: (record: NameRecord) => void
}) {
  const { rows, selected } = props
  const focused = rows.find((r) => r.id === props.focus) ?? null
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id))
  // An edit goes to the checked fonts when the font in focus is one of them.
  const many = props.focus !== null && selected.has(props.focus) && selected.size > 1 ? selected.size : 0
  const widths = useColumnWidths("fontthings.names.widths", WIDTHS)
  const template = gridColumns([widths.width("id"), widths.width("name"), widths.width("platform"), { width: 200, fill: true }, 40])
  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-72 shrink-0 flex-col border-r" aria-label="Fonts">
        <div className="flex h-8 shrink-0 items-center gap-3 border-b bg-muted px-3 font-semibold text-muted-foreground">
          <Checkbox checked={allOn} onCheckedChange={(v) => props.onSetMany(rows.map((r) => r.id), v === true)} aria-label="Select all" />
          File
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {rows.length === 0 && <div className="px-3 py-4 text-muted-foreground">No font matches the filter.</div>}
          {rows.map((r, i) => {
            const family = props.grouped && (i === 0 || rows[i - 1].family !== r.family)
            const familyIds = family ? rows.filter((g) => g.family === r.family).map((g) => g.id) : []
            const on = selected.has(r.id)
            const current = r.id === props.focus
            return (
              <Fragment key={r.id}>
                {family && (
                  <div className="flex h-8 items-center gap-3 border-b bg-muted px-3 whitespace-nowrap">
                    <Checkbox checked={familyIds.every((id) => selected.has(id))} onCheckedChange={(v) => props.onSetMany(familyIds, v === true)} aria-label={`Select ${r.family}`} />
                    <span className="truncate font-semibold">{r.family || "No family name"}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{familyIds.length}</span>
                  </div>
                )}
                <div
                  data-file={r.file}
                  role="button"
                  tabIndex={0}
                  aria-current={current || undefined}
                  onClick={() => props.onFocus(r.id)}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && props.onFocus(r.id)}
                  className={cn(
                    "relative flex h-9 cursor-default items-center gap-3 border-b px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    current ? "bg-accent font-medium" : on ? "bg-selection" : "hover:bg-accent",
                  )}
                >
                  {current && <span className="absolute inset-y-0 left-0 w-0.5 bg-primary" />}
                  <Checkbox
                    checked={on}
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      props.onToggle(r.id, e.shiftKey)
                    }}
                    aria-label={`Select ${r.file}`}
                  />
                  <span className="min-w-0 flex-1 truncate" title={r.file}>
                    {r.file}
                  </span>
                  {(r.error || r.messages.length > 0) && (
                    <span title={[r.error, ...r.messages].filter(Boolean).join("\n")} className={r.error ? "text-destructive" : "text-attention"}>
                      <AlertIcon className="size-4" />
                    </span>
                  )}
                  {Boolean(r.changes) && (
                    <Counter title={`${plural(r.changes!, "name")} changed`}>{r.changes}</Counter>
                  )}
                </div>
              </Fragment>
            )
          })}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col" aria-label="Names">
        <div className="flex h-8 shrink-0 items-center gap-3 border-b px-4">
          <span className="truncate font-medium">{focused?.file ?? "No font"}</span>
          {props.records && <span className="text-muted-foreground tabular-nums">{plural(props.records.length, "name")}</span>}
          {many > 0 && <span className="text-muted-foreground">· edits go to the {plural(many, "checked font")}</span>}
        </div>
        {focused && (focused.error || focused.messages.length > 0) && (
          <div className={cn("shrink-0 border-b px-4 py-2", focused.error ? "text-destructive" : "bg-attention-muted text-attention")}>
            {[focused.error, ...focused.messages].filter(Boolean).map((m) => (
              <div key={m}>{m}</div>
            ))}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          <div role="row" className={cn("sticky top-0 z-10 grid", headerRowClass)} style={{ gridTemplateColumns: template }}>
            <HeaderCell align="end" resize={widths.resize("id", 40)}>
              ID
            </HeaderCell>
            <HeaderCell resize={widths.resize("name", 64)}>Name</HeaderCell>
            <HeaderCell resize={widths.resize("platform", 64)}>Platform</HeaderCell>
            <HeaderCell line="none">String</HeaderCell>
            <span />
          </div>
          {props.records === null && <div className="px-4 py-6 text-muted-foreground">{focused ? "Reading the names…" : "Click a font on the left to see its names."}</div>}
          {props.records?.length === 0 && <div className="px-4 py-6 text-muted-foreground">This font has no name table.</div>}
          {props.records?.map((rec) => (
            <Record key={rec.key} template={template} record={rec} disabled={props.disabled} many={many} onSet={(v) => props.onSet(rec, v)} onDelete={() => props.onDelete(rec)} />
          ))}
        </div>
      </section>
    </div>
  )
}

function Record(props: { template: string; record: NameRecord; disabled: boolean; many: number; onSet: (value: string) => void; onDelete: () => void }) {
  const { record: r } = props
  const [editing, setEditing] = useState(false)
  const editable = r.set !== null && r.status !== "deleted" && !props.disabled
  const where = props.many ? ` in the ${plural(props.many, "checked font")}` : ""
  return (
    <div data-key={r.key} className={cn("group grid min-h-9 border-b", r.status ? "bg-primary/[0.04]" : "hover:bg-accent")} style={{ gridTemplateColumns: props.template }}>
      <span className="flex items-center justify-end px-3 font-mono text-xs tabular-nums">{r.name_id}</span>
      <span className="flex min-w-0 items-center px-3 text-muted-foreground">
        <span className="truncate">{r.name}</span>
      </span>
      <span className="flex items-center px-3 whitespace-nowrap text-muted-foreground">
        {r.platform} · {r.language}
      </span>
      {editing ? (
        <StringBox
          value={r.after ?? ""}
          onCancel={() => setEditing(false)}
          onSet={(v) => {
            setEditing(false)
            if (v !== (r.after ?? "")) props.onSet(v)
          }}
        />
      ) : (
        <button
          className={cn("flex min-w-0 flex-col items-start justify-center px-3 py-1.5 text-left outline-none", editable ? "hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring" : "cursor-default")}
          disabled={!editable}
          onClick={() => setEditing(true)}
          title={editable ? `Click to edit${where}` : r.set === null ? "ftcli sets only Windows and Macintosh names in a known language" : undefined}
        >
          {r.status === "deleted" ? (
            <span className="flex max-w-full items-center gap-2">
              <span className="truncate text-muted-foreground line-through">{r.string}</span>
              <Badge variant="danger">deleted</Badge>
            </span>
          ) : r.status === "added" ? (
            <span className="flex max-w-full items-center gap-2">
              <span className="truncate font-medium text-primary">{r.after}</span>
              <Badge variant="accent">added</Badge>
            </span>
          ) : r.status === "changed" ? (
            <>
              <span className="max-w-full truncate font-medium text-primary">{r.after}</span>
              <span className="max-w-full truncate text-xs text-muted-foreground line-through">{r.string}</span>
            </>
          ) : (
            <span className="max-w-full truncate">{r.string}</span>
          )}
        </button>
      )}
      <span className="flex items-center justify-center">
        {r.remove !== null && r.status !== "deleted" && (
          <button
            className="rounded-sm p-1 text-muted-foreground opacity-0 outline-none group-hover:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring disabled:hidden"
            disabled={props.disabled}
            onClick={props.onDelete}
            aria-label={`Delete name ${r.name_id}`}
            title={`Delete this name${where}`}
          >
            <TrashIcon className="size-4" />
          </button>
        )}
      </span>
    </div>
  )
}

/** A string typed in the record: Enter sets it (Shift+Enter: a new line), Escape leaves it. */
function StringBox(props: { value: string; onCancel: () => void; onSet: (value: string) => void }) {
  const [text, setText] = useState(props.value)
  const done = useRef(false)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [text])
  const commit = () => {
    if (done.current) return
    done.current = true
    props.onSet(text)
  }
  return (
    <div className="px-1 py-1">
      <textarea
        ref={box}
        autoFocus
        rows={1}
        className="block w-full resize-none rounded-sm border border-ring bg-background px-2 py-1 outline-none"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault()
            commit()
          }
          if (e.key === "Escape") {
            done.current = true
            props.onCancel()
          }
        }}
      />
    </div>
  )
}
