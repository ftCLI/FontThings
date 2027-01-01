import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * Primer's FormControl, for every field of a panel or a dialog: the label in semibold over the
 * field, what the value can be next to it (`limits`, from `limitsText`), the help under it.
 * A number puts its help in the NumberField instead, so that the reason of a wrong value takes
 * its place. `as="div"` when the field is a group of buttons (a SegmentedControl), not one input.
 */
export function FormField(props: {
  label: ReactNode
  limits?: string
  /** A Label next to the title (Experimental). */
  badge?: ReactNode
  help?: ReactNode
  disabled?: boolean
  title?: string
  as?: "label" | "div"
  className?: string
  children: ReactNode
}) {
  const Tag = props.as ?? "label"
  return (
    <Tag className={cn("grid gap-1", props.className)} title={props.title}>
      <span className={cn("flex items-center gap-2 font-semibold", props.disabled && "text-muted-foreground")}>
        {props.label}
        {props.badge}
        {props.limits && <span className="text-xs font-normal text-muted-foreground">{props.limits}</span>}
      </span>
      {props.children}
      {typeof props.help === "string" ? <span className="text-xs text-muted-foreground">{props.help}</span> : props.help}
    </Tag>
  )
}

/**
 * Primer's Checkbox or Radio in a FormControl: the box, the label beside it, the help under the
 * label. `control` is the Checkbox or the Radio (with `className="mt-0.5"`); `children` go under
 * the help (a reason it is off, a warning).
 */
export function ChoiceField(props: { control: ReactNode; label: ReactNode; help?: ReactNode; disabled?: boolean; title?: string; className?: string; children?: ReactNode }) {
  return (
    <label className={cn("flex items-start gap-2.5", props.className)} title={props.title}>
      {props.control}
      <span className="min-w-0">
        <span className={cn(props.disabled && "text-muted-foreground")}>{props.label}</span>
        {props.help && <span className="block text-xs text-muted-foreground">{props.help}</span>}
        {props.children}
      </span>
    </label>
  )
}
