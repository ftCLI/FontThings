import { useCallback, useEffect, useId, useRef, useState } from "react"
import { AlertIcon } from "@primer/octicons-react"
import { Input } from "@/components/ui/input"
import { typedProblem, type Limits } from "@/lib/typed"
import { cn } from "@/lib/utils"

/**
 * A number typed in a panel or a dialog, with the rules of EditBox: what can't become right with
 * more typing is said at once, the rest (a number not yet finished) on Enter or when the field
 * loses focus. A wrong number is not sent: the field keeps it in red, with the reason under it,
 * until it is right or Escape brings back the value in use. The arrow keys go to the next usual
 * value (`steps`) or move by `increment`, within the limits; out of the usual values, it says which
 * are usual.
 */
export function NumberField(props: {
  limits: Limits & { kind: "int" | "float" }
  value: number | null
  disabled?: boolean
  steps?: number[]
  increment?: number | null
  /** At most so many decimals, and none that says nothing ("87.5", "400"): else a number with decimals shows two. */
  decimals?: number
  placeholder?: string
  autoFocus?: boolean
  className?: string
  "aria-label"?: string
  /** Under the field when nothing is wrong (a usual value, what it is in the font). */
  children?: React.ReactNode
  onChange: (value: number | null) => void
  /** Enter with a right value: it is sent first, then given here (a dialog runs its command). */
  onEnter?: (value: number | null) => void
  /** The text typed can't be sent (a dialog can't run until it is right or Esc takes it back). */
  onProblem?: (problem: boolean) => void
}) {
  const { limits: l } = props
  const float = l.kind === "float"
  const { decimals } = props
  const show = useCallback((n: number | null) => (n === null ? "" : decimals !== undefined ? String(Number(n.toFixed(decimals))) : float ? n.toFixed(2) : String(n)), [float, decimals])
  const unit = 10 ** (decimals ?? 2)
  const [text, setText] = useState(show(props.value))
  // Enter or a click elsewhere asked for the value: from then on, also what more typing could fix is said.
  const [tried, setTried] = useState(false)
  useEffect(() => {
    setText(show(props.value))
    setTried(false)
  }, [props.value, show])
  const note = useId()
  const t = text.trim()
  const unchanged = t === show(props.value)
  const problem = unchanged ? null : typedProblem(l, t)
  const wrong = problem && (problem.sure || tried) ? problem.reason : null
  // Told only when it changes: the callback of a dialog is a new function at every render.
  const onProblem = useRef(props.onProblem)
  onProblem.current = props.onProblem
  const blocked = problem !== null
  useEffect(() => {
    onProblem.current?.(blocked)
  }, [blocked])
  const send = (n: number | null) => {
    setTried(false)
    setText(show(n))
    if (n !== props.value) props.onChange(n)
    return n
  }
  /** The value sent, or undefined when the text can't be one. */
  const commit = (): number | null | undefined => {
    if (unchanged) {
      setText(show(props.value))
      return props.value
    }
    if (problem) {
      setTried(true)
      return undefined
    }
    if (t === "") return send(null)
    const n = Number(t.replace(",", "."))
    return send(float ? Math.round(n * unit) / unit : n)
  }
  const step = (up: boolean) => {
    const now = Number(t.replace(",", "."))
    const from = t === "" || Number.isNaN(now) ? props.value : now
    let next: number | undefined
    if (props.steps?.length) {
      const at = from ?? (up ? -Infinity : Infinity)
      next = up ? props.steps.find((v) => v > at) : [...props.steps].reverse().find((v) => v < at)
    } else if (props.increment) {
      const moved = Math.round(((from ?? l.min ?? 0) + (up ? props.increment : -props.increment)) * unit) / unit
      next = Math.min(l.max ?? moved, Math.max(l.min ?? moved, moved))
    }
    if (next !== undefined) send(next)
  }
  return (
    <>
      <Input
        inputMode={float ? "decimal" : "numeric"}
        className={cn("text-right tabular-nums", wrong && "border-danger-border", props.className)}
        value={text}
        placeholder={props.placeholder}
        autoFocus={props.autoFocus}
        disabled={props.disabled}
        aria-label={props["aria-label"]}
        aria-invalid={wrong ? true : undefined}
        aria-describedby={wrong ? note : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if ((e.key === "ArrowUp" || e.key === "ArrowDown") && (props.steps?.length || props.increment)) {
            e.preventDefault()
            step(e.key === "ArrowUp")
          }
          if (e.key === "Enter") {
            e.preventDefault()
            const value = commit()
            if (value !== undefined) props.onEnter?.(value)
          }
          if (e.key === "Escape" && !unchanged) {
            // Only the field: a dialog stays open.
            e.stopPropagation()
            setTried(false)
            setText(show(props.value))
          }
        }}
      />
      {wrong ? (
        <span id={note} role="alert" className="text-xs text-destructive">
          {wrong}
        </span>
      ) : (
        <>
          {props.value !== null && props.steps?.length && !props.steps.includes(props.value) ? (
            <span className="flex items-center gap-1 text-xs text-attention" title={`The usual values: ${props.steps.join(", ")}`}>
              <AlertIcon className="size-3.5" /> Not a standard value: usually {nearest(props.steps, props.value)}
            </span>
          ) : null}
          {props.children}
        </>
      )}
    </>
  )
}

/** The usual values closest to `n`, below and above it ("1000 or 1024"). */
function nearest(steps: number[], n: number) {
  const below = [...steps].reverse().find((v) => v < n)
  const above = steps.find((v) => v > n)
  return [below, above].filter((v) => v !== undefined).join(" or ")
}

/** What a number can be, next to its label: "0.1 to 3 · ↑ ↓ by 0.1". */
export function limitsText(l: { min: number | null; max: number | null; optional?: boolean; steps?: number[]; increment?: number | null }) {
  const span = l.min !== null && l.max !== null ? `${l.min} to ${l.max}` : l.min !== null ? `${l.min} or more` : l.max !== null ? `up to ${l.max}` : ""
  return [`${l.optional ? "empty, or " : ""}${span}`, l.steps?.length ? "↑ ↓ for the usual values" : l.increment ? `↑ ↓ by ${l.increment}` : ""].filter(Boolean).join(" · ")
}
