import type { ReactNode } from "react"
import { XIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"

/**
 * The top of a side panel, the same in every tool: the title in semibold (the font shown, or what
 * the panel holds), a line in 12 px under it and the X that closes the panel.
 */
export function PanelHeader(props: {
  title: ReactNode
  /** The whole title, for one that can be cut. */
  tooltip?: string
  children?: ReactNode
  onClose: () => void
}) {
  return (
    <div className="flex shrink-0 items-start gap-2 border-b px-4 py-3">
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-semibold select-text" title={props.tooltip}>
          {props.title}
        </h2>
        {props.children && <p className="text-xs text-muted-foreground">{props.children}</p>}
      </div>
      <Button variant="invisible" size="sm" className="-mr-1 px-1.5 text-muted-foreground" aria-label="Close" title="Close the panel" onClick={props.onClose}>
        <XIcon />
      </Button>
    </div>
  )
}
