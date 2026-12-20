import { useCallback, useEffect, useId, useState } from "react"
import { Input } from "@/components/ui/input"
import { typedProblem, type Limits } from "@/lib/typed"
import { cn } from "@/lib/utils"

/**
 * A number typed in a panel or a dialog, with the rules of EditBox: what can't become right with
 * more typing is said at once, the rest (a number not yet finished) on Enter or when the field
 * loses focus. A wrong number is not sent: the field keeps it in red, with the reason under it,
 * until it is right or Escape brings back the value in use. The arrow keys go to the next usual
 * value (`steps`) or move by `increment`, within the limits.
 */
export function NumberField(props: {
  limits: Limits & { kind: "int" | "float" }
  value: number | null
  disabled?: boolean
  steps?: number[]
  increment?: number | null
  placeholder?: string
  className?: string
  "aria-label"?: string
  /** Under the field when nothing is wrong (a usual value, what it is in the font). */
  children?: React.ReactNode
  onChange: (value: number | null) => void
}) {
  const { limits: l } = props
  const float = l.kind === "float"
  const show = useCallback((n: number | null) => (n === null ? "" : float ? n.toFixed(2) : String(n)), [float])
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
  const send = (n: number | null) => {
    setTried(false)
    setText(show(n))
    if (n !== props.value) props.onChange(n)
  }
  const commit = () => {
    if (unchanged) return setText(show(props.value))
    if (problem) return setTried(true)
    if (t === "") return send(null)
    const n = Number(t.replace(",", "."))
    send(float ? Math.round(n * 100) / 100 : n)
  }
  const step = (up: boolean) => {
    const now = Number(t.replace(",", "."))
    const from = t === "" || Number.isNaN(now) ? props.value : now
    let next: number | undefined
    if (props.steps?.length) {
      const at = from ?? (up ? -Infinity : Infinity)
      next = up ? props.steps.find((v) => v > at) : [...props.steps].reverse().find((v) => v < at)
    } else if (props.increment) {
      const moved = Math.round(((from ?? l.min ?? 0) + (up ? props.increment : -props.increment)) * 100) / 100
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
        disabled={props.disabled}
        aria-label={props["aria-label"]}
        aria-invalid={wrong ? true : undefined}
        aria-describedby={wrong ? note : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if ((e.key === "ArrowUp" || e.key === "ArrowDown") && (props.steps?.length || props.increment)) {
            e.preventDefault()
            step(e.key === "ArrowUp")
          }
          if (e.key === "Enter") {
            e.preventDefault()
            commit()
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
        props.children
      )}
    </>
  )
}
