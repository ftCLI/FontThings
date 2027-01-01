import { SquareCircleIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"

/** How far a write is (or other work on the fonts, as `doing` says), in the footer in the place of its command, and Stop. */
export function WritingProgress(props: { done: number; total: number; current?: string; doing?: string; onStop: () => void }) {
  const { done, total, current } = props
  return (
    <>
      <span className="shrink-0">{props.doing ?? "Writing…"}</span>
      <div className="h-1.5 max-w-80 min-w-20 flex-1 overflow-hidden rounded-full bg-muted" title={current}>
        <div className="h-full bg-primary transition-[width]" style={{ width: `${(100 * done) / Math.max(1, total)}%` }} />
      </div>
      <span className="shrink-0 text-muted-foreground tabular-nums">
        {done} of {total} font{total === 1 ? "" : "s"}
      </span>
      <Button variant="invisible" onClick={props.onStop}>
        <SquareCircleIcon /> Stop
      </Button>
    </>
  )
}
