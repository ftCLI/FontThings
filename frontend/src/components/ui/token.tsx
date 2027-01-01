import type { ReactNode } from "react"
import { XIcon } from "@primer/octicons-react"
import { cn } from "@/lib/utils"

const BUTTON = "h-full outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"

/**
 * Primer's Token (xlarge, 32 px) with its X: something chosen that can be taken away. `onPick`
 * makes its words a button too. Not a Badge, which is a state and has no buttons.
 */
export function Token(props: { children: ReactNode; onPick?: () => void; title?: string; /** What the X does, in words. */ removeLabel: string; onRemove: () => void; disabled?: boolean; className?: string }) {
  return (
    <span data-slot="token" className={cn("inline-flex h-8 shrink-0 items-center overflow-hidden rounded-full border border-border-muted bg-neutral-muted text-sm tabular-nums", props.className)}>
      {props.onPick ? (
        <button type="button" className={cn(BUTTON, "rounded-l-full pr-1.5 pl-3")} title={props.title} disabled={props.disabled} onClick={props.onPick}>
          {props.children}
        </button>
      ) : (
        <span className="pr-1.5 pl-3" title={props.title}>
          {props.children}
        </span>
      )}
      <button type="button" className={cn(BUTTON, "grid w-8 place-items-center rounded-r-full pr-1 text-muted-foreground")} aria-label={props.removeLabel} title={props.removeLabel} disabled={props.disabled} onClick={props.onRemove}>
        <XIcon />
      </button>
    </span>
  )
}
