import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { api, type Opening } from "@/lib/api"
import { cn } from "@/lib/utils"

/** Spectrum's ProgressBar: how much of a work is done; with no `total` yet, an empty bar. */
export function ProgressBar(props: { done: number; total: number; label: string; paused?: boolean; className?: string }) {
  return (
    <div
      role="progressbar"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={props.total}
      aria-valuenow={props.done}
      className={cn("h-1.5 overflow-hidden rounded-full bg-muted", props.className)}
    >
      <div
        className={props.paused ? "h-full bg-attention-emphasis" : "h-full bg-primary transition-[width]"}
        style={{ width: `${(100 * props.done) / Math.max(1, props.total)}%` }}
      />
    </div>
  )
}

/** How far the folder being opened is, asked while `busy`; a folder read at once shows nothing. */
export function useOpening(busy: boolean): Opening | null {
  const [opening, setOpening] = useState<Opening | null>(null)
  useEffect(() => {
    if (!busy) return
    let over = false
    let seen = 0
    const timer = setInterval(() => {
      api.opening().then(
        (o) => {
          seen = o ? seen + 1 : 0
          if (!over) setOpening(seen > 1 ? o : null)
        },
        () => {},
      )
    }, 150)
    return () => {
      over = true
      clearInterval(timer)
      setOpening(null)
    }
  }, [busy])
  return opening
}

/**
 * The scan of the folder being opened: on the start screen in the place of its buttons, else a
 * strip under the header, as the JobBar. Stopped, what was open stays open.
 */
export function OpeningProgress(props: { opening: Opening; strip?: boolean }) {
  const { name, done, total, current } = props.opening
  const title = (
    <>
      Opening <span className="font-semibold">{name}</span>
    </>
  )
  const count = total ? `${done} of ${total} file${total === 1 ? "" : "s"}` : "Looking for the fonts…"
  const stop = (
    <Button size={props.strip ? "sm" : "default"} onClick={() => void api.stopOpening()} title="Stop reading the folder: nothing was changed">
      Cancel
    </Button>
  )
  if (props.strip)
    return (
      <div className="flex h-9 shrink-0 items-center gap-3 border-b px-4">
        <span className="max-w-1/2 min-w-0 truncate" title={current}>
          {title}
        </span>
        <ProgressBar label={`Opening ${name}`} done={done} total={total} className="flex-1" />
        <span className="shrink-0 text-muted-foreground tabular-nums">{count}</span>
        {stop}
      </div>
    )
  return (
    <div className="mt-5 flex w-[28rem] max-w-full flex-col gap-2">
      <div className="flex items-baseline gap-3 text-left">
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="shrink-0 text-muted-foreground tabular-nums">{count}</span>
      </div>
      <ProgressBar label={`Opening ${name}`} done={done} total={total} />
      <div className="h-[18px] truncate text-left text-xs leading-[18px] text-muted-foreground">{current}</div>
      <div>{stop}</div>
    </div>
  )
}
