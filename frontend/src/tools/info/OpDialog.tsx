import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import type { InfoOp, InfoParam } from "@/lib/api"
import { cn } from "@/lib/utils"

type Values = Record<string, string | boolean | number | null>

const initial = (p: InfoParam) => (p.kind === "bool" ? p.default === true : p.kind === "choice" ? (p.default as number | null) : p.default === null ? "" : String(p.default))

/** The integers of a list (``1 2 16``, ``1, 2``); null if one of them isn't one. */
function integers(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean)
  const numbers = parts.map(Number)
  return numbers.every((n) => Number.isInteger(n) && n >= 0) ? numbers : null
}

/**
 * The options of an ftcli command (``-p``, ``-gn``, ``-n``…), asked before running it: the labels,
 * the defaults and the checks come from the operation of the catalog.
 */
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
  onClose: () => void
  onRun: (params: Record<string, unknown>) => void
}) {
  const [values, setValues] = useState<Values>({})
  useEffect(() => {
    if (props.op) setValues(Object.fromEntries(props.op.params.map((p) => [p.name, initial(p)])))
  }, [props.op])
  const op = props.op
  const set = (name: string, value: Values[string]) => setValues((v) => ({ ...v, [name]: value }))

  const problem = (p: InfoParam): string | null => {
    const v = values[p.name]
    if (p.kind === "list") return typeof v === "string" && v.trim() && integers(v) === null ? "Type whole numbers, separated by spaces." : null
    if (p.kind === "int" || p.kind === "float") {
      const t = typeof v === "string" ? v.trim().replace(",", ".") : ""
      if (!t) return null
      const n = Number(t)
      if (!Number.isFinite(n) || (p.kind === "int" && !Number.isInteger(n))) return p.kind === "int" ? "Type a whole number." : "Type a number."
    }
    return null
  }
  const missing = (p: InfoParam) => p.required && p.name !== "new_string" && (values[p.name] === "" || values[p.name] === null || values[p.name] === undefined)
  const ready = op !== null && op.params.every((p) => !problem(p) && !missing(p))

  const run = () => {
    if (!op || !ready) return
    const params: Record<string, unknown> = {}
    for (const p of op.params) {
      const v = values[p.name]
      if (p.kind === "bool") params[p.name] = v === true
      else if (p.kind === "choice") params[p.name] = v
      else if (p.kind === "list") params[p.name] = typeof v === "string" && v.trim() ? integers(v) : null
      else if (p.kind === "int" || p.kind === "float") params[p.name] = typeof v === "string" && v.trim() ? Number(v.trim().replace(",", ".")) : null
      // Text as typed: the spaces of a string to find or replace count.
      else params[p.name] = v
    }
    props.onRun(params)
  }

  const idNames = (text: string) =>
    (integers(text) ?? [])
      .map((n) => (n >= 256 ? `${n} Font-specific` : props.nameIds?.[String(n)] ? `${n} ${props.nameIds[String(n)]}` : ""))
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
          {op?.params.map((p, i) => (
            <div key={p.name} className="grid gap-1.5">
              {p.kind === "bool" ? (
                <label className="flex items-center gap-2">
                  <Checkbox checked={values[p.name] === true} onCheckedChange={(v) => set(p.name, v === true)} />
                  <span className="font-medium">{p.label}</span>
                  <code className="font-mono text-xs text-muted-foreground">{p.flag}</code>
                </label>
              ) : (
                <span className="flex items-baseline gap-2">
                  <span className="font-medium">{p.label}</span>
                  <code className="font-mono text-xs text-muted-foreground">{p.flag}</code>
                </span>
              )}
              {p.kind === "choice" ? (
                <div className="grid gap-1" role="radiogroup" aria-label={p.label}>
                  {[[null, p.empty || "Default"] as [number | null, string], ...p.choices].map(([value, label]) => {
                    const on = values[p.name] === value
                    return (
                      <button
                        key={String(value)}
                        role="radio"
                        aria-checked={on}
                        className="flex items-center gap-2 rounded-sm px-1 py-0.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => set(p.name, value)}
                      >
                        <span className={cn("grid size-4 shrink-0 place-items-center rounded-full border", on && "border-primary")}>
                          {on && <span className="size-2 rounded-full bg-primary" />}
                        </span>
                        {label}
                        {value !== null && <span className="font-mono text-xs text-muted-foreground">{value}</span>}
                      </button>
                    )
                  })}
                </div>
              ) : p.kind !== "bool" ? (
                <Input
                  autoFocus={i === 0}
                  className={cn("font-mono text-xs", p.kind === "text" || p.kind === "list" ? "w-full" : "w-48")}
                  value={String(values[p.name] ?? "")}
                  placeholder={p.empty || undefined}
                  inputMode={p.kind === "int" ? "numeric" : p.kind === "float" ? "decimal" : undefined}
                  onChange={(e) => set(p.name, e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && run()}
                  aria-invalid={Boolean(problem(p))}
                />
              ) : null}
              <span className="text-xs text-muted-foreground">
                {problem(p) ? (
                  <span className="text-destructive">{problem(p)}</span>
                ) : (p.name === "name_id" || p.name === "name_ids" || p.name === "skip_name_ids") && typeof values[p.name] === "string" && idNames(values[p.name] as string) ? (
                  idNames(values[p.name] as string)
                ) : p.kind === "choice" ? null : (
                  <>
                    {p.help}
                    {p.min !== null && p.max !== null && ` From ${p.min} to ${p.max}.`}
                  </>
                )}
              </span>
            </div>
          ))}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" onClick={run} disabled={!ready}>
            {props.icon}
            {props.action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
