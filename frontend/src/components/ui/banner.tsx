import type { ReactNode } from "react"
import { AlertIcon, CheckCircleIcon, InfoIcon, StopIcon } from "@primer/octicons-react"
import { cn } from "@/lib/utils"

const VARIANTS = {
  info: { Icon: InfoIcon, box: "border-accent-border bg-accent-muted", icon: "text-accent-text" },
  success: { Icon: CheckCircleIcon, box: "border-success-border bg-success-muted", icon: "text-success" },
  warning: { Icon: AlertIcon, box: "border-attention-border bg-attention-muted", icon: "text-attention" },
  critical: { Icon: StopIcon, box: "border-danger-border bg-danger-muted", icon: "text-destructive" },
} as const

/**
 * Primer's Banner: something to know before going on, in a box with the muted fill and the border
 * of its variant and the icon of the variant on the left (info, success, warning, critical).
 * The text is `children`; `title` is the line in semibold over it, `actions` the buttons under it.
 * In a dialog it stands over the fields it is about. `flush` = Primer's flush and compact Banner, as
 * wide as the page, over a table or under a toolbar: no sides nor corners, the buttons on the right.
 * One in a page: what else there is to say goes in the same one. `label` names it for a screen reader.
 */
export function Banner(props: { variant?: keyof typeof VARIANTS; title?: ReactNode; actions?: ReactNode; flush?: boolean; label?: string; className?: string; children?: ReactNode }) {
  const { Icon, box, icon } = VARIANTS[props.variant ?? "info"]
  if (props.flush)
    return (
      <div data-slot="banner" role="note" aria-label={props.label} className={cn("flex shrink-0 items-start gap-2 border-b px-4 py-1", box, props.className)}>
        <Icon className={cn("my-2 size-4 shrink-0", icon)} />
        <div className="my-1.5 grid min-w-0 flex-1 gap-1 select-text">{props.children}</div>
        {props.actions && <div className="my-0.5 flex shrink-0 gap-2">{props.actions}</div>}
      </div>
    )
  return (
    <div data-slot="banner" role="note" aria-label={props.label} className={cn("grid grid-cols-[auto_minmax(0,1fr)] items-start rounded-md border p-2", box, props.className)}>
      <span className="grid place-items-center p-2">
        <Icon className={cn("size-4", icon)} />
      </span>
      <div className={cn("grid gap-1 pr-2 select-text", props.title || props.actions ? "my-2" : "my-1.5")}>
        {props.title && <p className="font-semibold">{props.title}</p>}
        {props.children && <div>{props.children}</div>}
        {props.actions && <div className="mt-1 flex flex-wrap gap-2">{props.actions}</div>}
      </div>
    </div>
  )
}
