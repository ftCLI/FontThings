import { useEffect, useState } from "react"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ChoiceField, FormField } from "@/components/form-field"
import { NumberField, limitsText } from "@/components/number-field"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import { Select } from "@/components/ui/select"
import type { InfoOp, InfoParam } from "@/lib/api"
import { cn } from "@/lib/utils"

type Values = Record<string, string | boolean | number | null>

const initial = (p: InfoParam) =>
  p.kind === "bool" ? p.default === true : p.kind === "choice" || numeric(p) ? (p.default as number | null) : p.default === null ? "" : String(p.default)
/** The limits of a name ID typed. */
const NAME_ID = { kind: "int" as const, min: 0, max: 32767 }
/** A number typed in a NumberField. */
const numeric = (p: InfoParam) => p.kind === "int" || p.kind === "float"

/** The integers of a list (``1 2 16``, ``1, 2``); null if one of them isn't one. */
function integers(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean)
  const numbers = parts.map(Number)
  return numbers.every((n) => Number.isInteger(n) && n >= 0) ? numbers : null
}

/**
 * The options of an ftcli command, asked before running it: the labels, the defaults and the checks
 * come from the operation of the catalog. The flags of the command line (``-n``, ``-p``) are not
 * shown: the command itself is named once, under the title.
 */
/** The help of an option in the words of the dialog: the catalog's is written for the command line
 * ("-n 1 -n 2"). By option, or by operation and option. */
const HELP: Record<string, string> = {
  name_ids: "The names to change. None checked: all of them.",
  "name.del-names:name_ids": "The names to delete: check at least one.",
  skip_name_ids: "These names stay as they are.",
  platform_id: "Which records: those of Windows, of Macintosh, or both.",
  "name.set-name:platform_id": "Default: Windows, and Macintosh too if the font already has Macintosh names.",
  "name.build-full-name:platform_id": "Default: Windows, and Macintosh too if the font already has Macintosh names.",
  "name.build-postscript-name:platform_id": "Default: Windows, and Macintosh too if the font already has Macintosh names.",
  "name.build-unique-id:platform_id": "Default: Windows, and Macintosh too if the font already has Macintosh names.",
  "name.build-version-string:platform_id": "Default: Windows, and Macintosh too if the font already has Macintosh names.",
  language_string: "A language code, such as en, de or it. Empty: every language.",
  "name.set-name:language_string": "A language code, such as en, de or it.",
  name_id: "The name to set: a standard one, one the fonts have, or any other ID.",
  name_string: "The new text of the name.",
  old_string: "The text to look for.",
  new_string: "The text to put in its place. Empty: the text found is removed.",
  alternate: "From the family and style names, instead of the version, the vendor and the PostScript name.",
}
const helpOf = (op: InfoOp, p: InfoParam) => HELP[`${op.id}:${p.name}`] ?? HELP[p.name] ?? p.help
const ID_LISTS = ["name_ids", "skip_name_ids"]

/** The name IDs as check boxes, in two columns: the standard ones, those the fonts have (256 and up
 * with their text) and any other typed in the field below. The value stays the IDs as text ("1 259"). */
function NameIdPicker(props: { value: string; nameIds: Record<string, string>; fontIds?: Record<string, string>; onChange: (value: string) => void }) {
  const checked = new Set(integers(props.value) ?? [])
  const [other, setOther] = useState<number | null>(null)
  const [typed, setTyped] = useState<number[]>([])
  const set = (next: Set<number>) => props.onChange([...next].sort((a, b) => a - b).join(" "))
  const toggle = (id: number) => {
    const next = new Set(checked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    set(next)
  }
  const entries = new Map<number, string>(Object.entries(props.nameIds).map(([id, name]) => [Number(id), name]))
  for (const [id, text] of Object.entries(props.fontIds ?? {})) if (!entries.has(Number(id))) entries.set(Number(id), text)
  for (const id of [...typed, ...checked]) if (!entries.has(id)) entries.set(id, id > NAME_ID.max ? "Not valid" : id >= 256 ? "Font-specific" : "")
  const list = [...entries].sort(([a], [b]) => a - b)
  const add = (n: number | null) => {
    if (n === null) return
    setTyped((t) => [...t, n])
    set(new Set([...checked, n]))
    setOther(null)
  }
  return (
    <div className="grid gap-1.5">
      <div className="grid max-h-56 grid-cols-2 gap-x-4 overflow-y-auto rounded-md border px-2 py-1">
        {list.map(([id, name]) => (
          <label key={id} className="flex h-7 min-w-0 cursor-pointer items-center gap-2 rounded-sm px-1 hover:bg-accent" title={name}>
            <Checkbox checked={checked.has(id)} onCheckedChange={() => toggle(id)} />
            <span className="w-9 shrink-0 text-right font-mono text-xs text-muted-foreground">{id}</span>
            <span className={cn("truncate", id >= 256 && "text-muted-foreground")}>{name}</span>
          </label>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <NumberField limits={NAME_ID} value={other} placeholder="Another ID" className="w-32" aria-label="Another ID" onChange={setOther} onEnter={add} />
        <Button onClick={() => add(other)} disabled={other === null}>
          Add
        </Button>
      </div>
    </div>
  )
}

/**
 * The ID of one name, chosen by what it is: the standard names, those the fonts have above them
 * (256 and up, with their text), or any other ID typed in the field that "Another ID" opens.
 */
function NameIdField(props: {
  value: number | null
  nameIds: Record<string, string>
  fontIds?: Record<string, string>
  onChange: (value: number | null) => void
  onEnter: (value: number | null) => void
  onProblem: (problem: boolean) => void
}) {
  const [other, setOther] = useState(false)
  const entries = new Map<number, string>(Object.entries(props.nameIds).map(([id, name]) => [Number(id), name]))
  for (const [id, text] of Object.entries(props.fontIds ?? {})) if (!entries.has(Number(id))) entries.set(Number(id), text)
  const list = [...entries].sort(([a], [b]) => a - b)
  const listed = props.value !== null && entries.has(props.value)
  return (
    <div className="flex items-center gap-2">
      <Select
        className="w-72"
        aria-label="Name"
        value={other || (props.value !== null && !listed) ? "other" : String(props.value ?? "")}
        onChange={(e) => {
          setOther(e.target.value === "other")
          props.onChange(e.target.value === "other" ? null : Number(e.target.value))
        }}
      >
        <option value="" disabled hidden>
          Choose a name…
        </option>
        {list.map(([id, name]) => (
          <option key={id} value={String(id)}>
            {id} · {name}
          </option>
        ))}
        <option value="other">Another ID…</option>
      </Select>
      {(other || (props.value !== null && !listed)) && (
        <span className="grid gap-1">
          <NumberField
            autoFocus
            limits={NAME_ID}
            value={props.value}
            placeholder="ID"
            className="w-28"
            aria-label="Name ID"
            onChange={props.onChange}
            onEnter={props.onEnter}
            onProblem={props.onProblem}
          />
        </span>
      )}
    </div>
  )
}

export function OpDialog(props: {
  op: InfoOp | null
  /** The title of the dialog, if not the title of the operation. */
  title?: string
  /** Which fonts the command goes to. */
  scope: string
  /** The label of the button that runs it. */
  action: string
  icon?: React.ReactNode
  /** The plain names of the name IDs, shown next to the IDs typed. */
  nameIds?: Record<string, string>
  /** The name IDs that the fonts have outside the standard ones (256 and up), with a text of each. */
  fontIds?: Record<string, string>
  onClose: () => void
  onRun: (params: Record<string, unknown>) => void
}) {
  const [values, setValues] = useState<Values>({})
  const [showSkip, setShowSkip] = useState(false)
  // The numbers whose text can't be sent: Run waits until they are right.
  const [wrong, setWrong] = useState<Set<string>>(new Set())
  // The command asked with a value missing or wrong: the dialog says which, the button stays.
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    if (props.op) setValues(Object.fromEntries(props.op.params.map((p) => [p.name, initial(p)])))
    setShowSkip(false)
    setWrong(new Set())
    setAsked(false)
  }, [props.op])
  const op = props.op
  const set = (name: string, value: Values[string]) => setValues((v) => ({ ...v, [name]: value }))

  const problem = (p: InfoParam): string | null => {
    const v = values[p.name]
    if (p.kind === "list") return typeof v === "string" && v.trim() && integers(v) === null ? "Type whole numbers, separated by spaces." : null
    // A number says its own reason, in its NumberField.
    return null
  }
  const missing = (p: InfoParam) => p.required && p.name !== "new_string" && (values[p.name] === "" || values[p.name] === null || values[p.name] === undefined)
  const ready = op !== null && wrong.size === 0 && op.params.every((p) => !problem(p) && !missing(p))
  const setProblem = (name: string, problem: boolean) =>
    setWrong((w) => {
      if (w.has(name) === problem) return w
      const next = new Set(w)
      if (problem) next.add(name)
      else next.delete(name)
      return next
    })

  /** Runs the command; `typed` is a value sent by Enter in the same moment, not yet in `values`. */
  const run = (typed: Values = {}) => {
    const all = { ...values, ...typed }
    if (!op || wrong.size > 0 || !op.params.every((p) => !problem(p) && !(p.required && p.name !== "new_string" && (all[p.name] === "" || all[p.name] == null)))) {
      setAsked(true)
      return
    }
    const params: Record<string, unknown> = {}
    for (const p of op.params) {
      const v = all[p.name]
      if (p.kind === "bool") params[p.name] = v === true
      else if (p.kind === "choice") params[p.name] = v
      else if (p.kind === "list") params[p.name] = typeof v === "string" && v.trim() ? integers(v) : null
      else if (numeric(p)) params[p.name] = v === "" || v === null || v === undefined ? null : Number(v)
      // Text as typed: the spaces of a string to find or replace count.
      else params[p.name] = v
    }
    props.onRun(params)
  }

  const idNames = (text: string) =>
    (integers(text) ?? [])
      .map((n) => (n > NAME_ID.max ? `${n} Not valid` : n >= 256 ? `${n} Font-specific` : props.nameIds?.[String(n)] ? `${n} ${props.nameIds[String(n)]}` : ""))
      .filter(Boolean)
      .join(" · ")

  return (
    <Dialog open={op !== null} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{props.title ?? op?.title}</DialogTitle>
          <DialogDescription>
            {props.scope} Same as <code className="font-mono text-xs">{op?.command}</code>; the result waits until Write.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          {asked && !ready && op && (
            <Banner variant="critical">
              {op.params.some(missing) && <>Type a value for {op.params.filter(missing).map((p) => p.label).join(", ")}. </>}
              {op.params.some((p) => problem(p) || wrong.has(p.name)) && <>Correct the value of {op.params.filter((p) => problem(p) || wrong.has(p.name)).map((p) => p.label).join(", ")}.</>}
            </Banner>
          )}
          {op?.params.map((p, i) =>
            p.kind === "bool" ? (
              <ChoiceField
                key={p.name}
                control={<Checkbox className="mt-0.5" checked={values[p.name] === true} onCheckedChange={(v) => set(p.name, v === true)} />}
                label={p.label}
                help={helpOf(op, p)}
              />
            ) : (
              <FormField
                key={p.name}
                as="div"
                label={p.label}
                limits={p.kind === "int" || p.kind === "float" ? limitsText(p) : undefined}
              >
                {p.kind === "choice" ? (
                  <div className="grid gap-2" role="radiogroup" aria-label={p.label}>
                    {[[null, p.empty || "Default"] as [number | null, string], ...p.choices].map(([value, label]) => {
                      return (
                        <ChoiceField key={String(value)} className="w-fit" control={<Radio className="mt-0.5" name={p.name} checked={values[p.name] === value} onChange={() => set(p.name, value)} />} label={label} />
                      )
                    })}
                  </div>
                ) : p.name === "skip_name_ids" && props.nameIds && !showSkip && !String(values[p.name] ?? "").trim() ? (
                  <button className="w-fit text-left text-accent-text hover:underline" onClick={() => setShowSkip(true)}>
                    Choose names to leave as they are…
                  </button>
                ) : ID_LISTS.includes(p.name) && props.nameIds ? (
                  <NameIdPicker value={String(values[p.name] ?? "")} nameIds={props.nameIds} fontIds={props.fontIds} onChange={(v) => set(p.name, v)} />
                ) : p.name === "name_id" && props.nameIds ? (
                  <NameIdField
                    value={values[p.name] as number | null}
                    nameIds={props.nameIds}
                    fontIds={props.fontIds}
                    onChange={(v) => set(p.name, v)}
                    onEnter={(v) => run({ [p.name]: v })}
                    onProblem={(bad) => setProblem(p.name, bad)}
                  />
                ) : numeric(p) ? (
                  <NumberField
                    autoFocus={i === 0}
                    limits={{ kind: p.kind === "int" ? "int" : "float", min: p.min, max: p.max, empty: p.empty || undefined }}
                    value={values[p.name] as number | null}
                    placeholder={p.empty || undefined}
                    className="w-28"
                    aria-label={p.label}
                    onChange={(v) => set(p.name, v)}
                    onEnter={(v) => run({ [p.name]: v })}
                    onProblem={(bad) => setProblem(p.name, bad)}
                  >
                    <span className="text-xs text-muted-foreground">
                      {p.name === "name_id" && typeof values[p.name] === "number" && idNames(String(values[p.name])) ? idNames(String(values[p.name])) : helpOf(op!, p)}
                    </span>
                  </NumberField>
                ) : (
                  <Input
                    autoFocus={i === 0}
                    className="w-full font-mono text-xs"
                    value={String(values[p.name] ?? "")}
                    placeholder={p.empty || undefined}
                    onChange={(e) => set(p.name, e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && run()}
                    aria-invalid={Boolean(problem(p))}
                  />
                )}
                {!numeric(p) && (
                  <span className="text-xs text-muted-foreground">
                    {problem(p) ? <span className="text-destructive">{problem(p)}</span> : helpOf(op!, p)}
                  </span>
                )}
              </FormField>
            ),
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" onClick={() => run()}>
            {props.icon}
            {props.action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The label of the button that runs a command of a dialog. */
export function actionOf(op: InfoOp | null): string {
  if (!op) return ""
  if (op.id.startsWith("name.build")) return "Build"
  if (op.id.startsWith("name.del")) return "Delete"
  if (op.id === "name.find-replace" || op.id === "cff.find-replace") return "Replace"
  if (op.id === "name.set-name") return "Add"
  return "Recalculate"
}
