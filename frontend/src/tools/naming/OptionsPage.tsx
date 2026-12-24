import { useEffect, useMemo, useState, type ReactNode } from "react"
import { AlertIcon, ArrowRightIcon, TriangleDownIcon } from "@primer/octicons-react"
import { api, type MappingKind, type Options, type Preview, type Snapshot } from "@/tools/naming/api"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DropdownMenu, DropdownMenuChoice, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

const NAME_ID_LABELS: Record<number, string> = {
  1: "Family name",
  2: "Style name",
  3: "Unique ID",
  4: "Full name",
  5: "Version",
  6: "PostScript name",
  16: "OT family name",
  17: "OT style name",
  21: "WWS family name",
  22: "WWS style name",
}

const ELIDABLE = [
  { key: "width_elidable", keep: "keep_width_elidable", title: "Width", kind: "widths" },
  { key: "weight_elidable", keep: "keep_weight_elidable", title: "Weight", kind: "weights" },
  { key: "optical_elidable", keep: "keep_optical_elidable", title: "Optical size", kind: "optical" },
] as const

const SHORTEN = [
  { key: "shorten_width", title: "Width" },
  { key: "shorten_weight", title: "Weight" },
  { key: "shorten_slope", title: "Slope" },
  { key: "shorten_optical", title: "Optical size" },
] as const

const FLAGS: { key: keyof Options; title: string; description: string }[] = [
  { key: "auto_shorten", title: "Shorten long names", description: "Use the short words, one kind at a time, when a name is too long." },
  { key: "super_family", title: "Super family", description: "Width and optical size words go in the style names instead of the family names (OT family and style names, PostScript name)." },
  { key: "oblique_not_italic", title: "Oblique is not italic", description: "Don't set the italic flags on oblique fonts (for families with italic and oblique)." },
  { key: "alt_uid", title: "Alternative unique ID", description: "nameID 3 as “Manufacturer: Family-Style: Year”." },
  { key: "cff", title: "Write CFF names", description: "Also write the names in the CFF table of PostScript fonts." },
]

type Section = { id: string; title: string; description: string; keys: (keyof Options)[] }
const SECTIONS: Section[] = [
  {
    id: "elidable",
    title: "Elidable words",
    description: "Words left out of the names, as “Regular” in “Family Italic” instead of “Family Regular Italic”.",
    keys: ["width_elidable", "weight_elidable", "optical_elidable", "keep_width_elidable", "keep_weight_elidable", "keep_optical_elidable"],
  },
  {
    id: "linked",
    title: "Linked styles",
    description: "The regular and bold weights of a family, linked by the style-map bits (RIBBI).",
    keys: ["linked_styles"],
  },
  {
    id: "names",
    title: "Name IDs",
    description: "Which names are written, and where the short words are used instead of the long ones.",
    keys: ["exclude_name_ids", "shorten_width", "shorten_weight", "shorten_slope", "shorten_optical"],
  },
  { id: "other", title: "Other options", description: "How the names and flags are built.", keys: FLAGS.map((f) => f.key) },
]

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** What Super family does to the fonts of the folder: with no width or optical size it changes nothing. */
function superFamilyEffect({ super_family: { fonts, possible } }: Snapshot) {
  if (fonts) return `Changes the names of ${fonts} font${fonts === 1 ? "" : "s"}.`
  return possible
    ? "No effect now: the names it changes are not written (see Name IDs)."
    : "No effect now: no font has a width or an optical size in its names. Set them in Fonts."
}

export function OptionsPage(props: { snap: Snapshot; onSet: (options: Options) => Promise<boolean> }) {
  const { snap } = props
  const options = snap.options
  const defaults = snap.default_options
  const [current, setCurrent] = useState("elidable")
  const section = SECTIONS.find((s) => s.id === current)!
  const modified = (s: Section) => s.keys.some((k) => !same(options[k], defaults[k]))
  const set = (next: Partial<Options>) => props.onSet({ ...options, ...next })
  const reset = (s: Section) => set(Object.fromEntries(s.keys.map((k) => [k, defaults[k]])) as Partial<Options>)

  return (
    <div className="flex min-h-0 flex-1">
      <nav className="flex w-52 shrink-0 flex-col gap-0.5 border-r p-3">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            onClick={() => setCurrent(s.id)}
            className={cn(
              "flex items-center gap-2 rounded-sm px-2.5 py-1.5 text-left outline-none hover:bg-muted",
              current === s.id && "bg-accent font-medium text-accent-text hover:bg-accent",
            )}
          >
            <span className="flex-1">{s.title}</span>
            {modified(s) && <span className="size-1.5 rounded-full bg-primary" title="Changed from the defaults" />}
          </button>
        ))}
        <p className="mt-auto px-2.5 text-xs text-muted-foreground">
          Saved in <span className="break-all">ftCLI_files/assistant_options.json</span>, the file that <span className="font-mono">ftcli assistant commit</span> reads too.
        </p>
      </nav>

      <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
        <div className="mb-4 flex items-start gap-3">
          <div className="flex-1">
            <h2 className="text-base font-semibold">{section.title}</h2>
            <p className="text-xs text-muted-foreground">{section.description}</p>
          </div>
          <Button disabled={!modified(section)} onClick={() => reset(section)}>
            Reset
          </Button>
        </div>
        {current === "elidable" && <Elidable snap={snap} set={set} />}
        {current === "linked" && <Linked snap={snap} set={set} />}
        {current === "names" && <NameIds snap={snap} set={set} />}
        {current === "other" && (
          <div className="grid max-w-xl gap-4">
            {FLAGS.map((f) => (
              <label key={f.key} className="flex items-start gap-2.5">
                <Checkbox className="mt-0.5" checked={options[f.key] === true} onCheckedChange={(v) => set({ [f.key]: v === true })} />
                <span>
                  <span className="font-medium">{f.title}</span>
                  <span className="block text-xs text-muted-foreground">{f.description}</span>
                  {f.key === "super_family" && <span className="block text-xs text-muted-foreground">{superFamilyEffect(snap)}</span>}
                </span>
              </label>
            ))}
          </div>
        )}
      </div>

      <PreviewPanel snap={snap} />
    </div>
  )
}

type Part = { snap: Snapshot; set: (next: Partial<Options>) => void }

/** A value picked from a menu. */
function Picker(props: {
  value: string
  label: string
  choices: [string, string][]
  onPick: (value: string) => void
  className?: string
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className={cn(
            "flex h-8 w-56 items-center justify-between gap-2 rounded-md border border-input px-2.5 text-left outline-none focus-visible:border-ring data-[state=open]:border-ring",
            props.className,
          )}
        >
          <span className="truncate">{props.label}</span>
          <TriangleDownIcon className="shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {props.choices.map(([v, l]) => (
          <DropdownMenuChoice key={v} checked={v === props.value} onSelect={() => props.onPick(v)}>
            {l}
          </DropdownMenuChoice>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Elidable({ snap, set }: Part) {
  const o = snap.options
  return (
    <div className="grid max-w-xl grid-cols-[110px_auto_1fr] items-center gap-x-4 gap-y-3">
      {ELIDABLE.map((e) => {
        const words = snap.mapping[e.kind as MappingKind].map((m) => String(m[2]))
        const value = o[e.key]
        const choices = (words.includes(value) || !value ? words : [value, ...words]).map((w) => [w, w] as [string, string])
        return (
          <div key={e.key} className="contents">
            <span className="text-muted-foreground">{e.title}</span>
            <Picker value={value} label={value || "—"} choices={choices} onPick={(v) => set({ [e.key]: v })} />
            <label className="flex items-center gap-2">
              <Checkbox checked={o[e.keep]} onCheckedChange={(v) => set({ [e.keep]: v === true })} />
              Keep it in the names
            </label>
          </div>
        )
      })}
    </div>
  )
}

function Linked({ snap, set }: Part) {
  const linked = snap.options.linked_styles
  const weights = snap.mapping.weights.map((m) => [String(m[0]), `${m[0]} · ${m[2]}`] as [string, string])
  const label = (v: number) => weights.find(([k]) => Number(k) === v)?.[1] ?? String(v)
  return (
    <div className="grid gap-4">
      <label className="flex items-center gap-2">
        <Checkbox
          checked={linked !== null}
          onCheckedChange={(v) => set({ linked_styles: v === true ? (snap.default_options.linked_styles ?? [400, 700]) : null })}
        />
        Link a regular and a bold weight
      </label>
      {linked && (
        <div className="grid max-w-xl grid-cols-[110px_auto] items-center gap-x-4 gap-y-3">
          <span className="text-muted-foreground">Regular</span>
          <Picker
            value={String(linked[0])}
            label={label(linked[0])}
            choices={weights.filter(([k]) => Number(k) < linked[1])}
            onPick={(v) => set({ linked_styles: [Number(v), linked[1]] })}
          />
          <span className="text-muted-foreground">Bold</span>
          <Picker
            value={String(linked[1])}
            label={label(linked[1])}
            choices={weights.filter(([k]) => Number(k) > linked[0])}
            onPick={(v) => set({ linked_styles: [linked[0], Number(v)] })}
          />
        </div>
      )}
    </div>
  )
}

function NameIds({ snap, set }: Part) {
  const o = snap.options
  const toggle = (list: number[], id: number, on: boolean) => (on ? [...list, id].sort((a, b) => a - b) : list.filter((x) => x !== id))
  return (
    <table className="w-full max-w-3xl">
      <thead className="text-left text-xs text-muted-foreground">
        <tr className="border-b">
          <th className="py-1.5 font-medium">Name</th>
          <th className="w-20 py-1.5 text-center font-medium">Write</th>
          {SHORTEN.map((s) => (
            <th key={s.key} className="w-24 py-1.5 text-center leading-tight font-medium">
              Short
              <br />
              {s.title.toLowerCase()}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {snap.name_ids.all.map((id) => {
          const written = !o.exclude_name_ids.includes(id)
          return (
            <tr key={id} className={cn("h-9 border-b", !written && "text-muted-foreground")}>
              <td>
                {NAME_ID_LABELS[id] ?? "Name"} <span className="text-xs text-muted-foreground tabular-nums">({id})</span>
              </td>
              <td className="text-center">
                <Checkbox
                  checked={written}
                  aria-label={`Write name ID ${id}`}
                  onCheckedChange={(v) => set({ exclude_name_ids: toggle(o.exclude_name_ids, id, v !== true) })}
                />
              </td>
              {SHORTEN.map((s) => (
                <td key={s.key} className={cn("text-center", !written && "opacity-40")}>
                  {snap.name_ids[s.key].includes(id) && (
                    <Checkbox
                      checked={o[s.key].includes(id)}
                      disabled={!written}
                      aria-label={`Short ${s.title.toLowerCase()} word in name ID ${id}`}
                      onCheckedChange={(v) => set({ [s.key]: toggle(o[s.key], id, v === true) })}
                    />
                  )}
                </td>
              ))}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** The names that writing would give the chosen font, with the options as they are now. */
function PreviewPanel({ snap }: { snap: Snapshot }) {
  const [rowId, setRowId] = useState(() => (snap.rows.find((r) => r.checked) ?? snap.rows[0])?.id ?? 0)
  const [preview, setPreview] = useState<Preview | null>(null)
  useEffect(() => {
    let live = true
    api
      .preview(rowId)
      .then((p) => live && setPreview(p))
      .catch(() => live && setPreview(null))
    return () => {
      live = false
    }
  }, [snap, rowId])
  const row = snap.rows.find((r) => r.id === rowId)
  const checked = snap.rows.filter((r) => r.checked)
  const changing = checked.filter((r) => r.changed).length
  const choices = useMemo(
    () =>
      [...snap.rows]
        .sort((a, b) => a.family.localeCompare(b.family) || a.file.localeCompare(b.file))
        .map((r) => [String(r.id), r.file] as [string, string]),
    [snap.rows],
  )
  const names = preview?.lines.filter((l) => l.label.includes("(ID ")) ?? []
  const other = preview?.lines.filter((l) => !l.label.includes("(ID ")) ?? []

  return (
    <aside className="flex w-[380px] shrink-0 flex-col border-l">
      <div className="border-b px-4 py-3">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="font-semibold">Preview</h2>
          <span className="text-xs text-muted-foreground">
            {changing} of {snap.rows.length} fonts change
          </span>
        </div>
        <Picker value={String(rowId)} label={row?.file ?? "—"} choices={choices} onPick={(v) => setRowId(Number(v))} className="w-full" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-4 py-2">
        <Lines lines={names} />
        {other.length > 0 && (
          <>
            <div className="mt-3 mb-1 text-xs text-muted-foreground">Classes and flags</div>
            <Lines lines={other} />
          </>
        )}
        {preview?.warnings.map((w) => (
          <div key={w} className="mt-2 flex items-start gap-1.5 text-xs text-attention">
            <AlertIcon className="mt-px size-3 shrink-0" /> {w}
          </div>
        ))}
      </div>
    </aside>
  )
}

export function Lines({ lines }: { lines: Preview["lines"] }): ReactNode {
  return lines.map((l) => (
    <div key={l.label} className="border-b py-1.5 last:border-b-0">
      <div className="text-xs text-muted-foreground" title={l.field || undefined}>
        {l.label}
      </div>
      {l.changed ? (
        <div className="flex flex-wrap items-center gap-x-1.5 select-text">
          {l.old && <s className="text-muted-foreground decoration-muted-foreground/60">{l.old}</s>}
          {l.old && <ArrowRightIcon className="size-3 text-muted-foreground" />}
          <span className="font-semibold">{l.new || <span className="font-normal text-muted-foreground italic">removed</span>}</span>
        </div>
      ) : (
        <div className="select-text">{l.new || "—"}</div>
      )}
    </div>
  ))
}
