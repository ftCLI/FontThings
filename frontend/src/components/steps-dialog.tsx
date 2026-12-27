import { useRef, type ReactNode } from "react"
import { ChevronLeftIcon, ChevronRightIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

/** The look of a disabled button: at the end it does nothing, but keeps the keyboard, that would be nowhere. */
const OFF = "cursor-default border-disabled-border bg-disabled text-disabled-foreground shadow-none hover:bg-disabled active:bg-disabled"

/**
 * A drawing of a side panel in the middle of the window. Previous and Next, and the Left and Right
 * arrows, go through what the panel can show: the keyboard starts on Next, never in a text field,
 * where the arrows move the cursor.
 */
export function StepsDialog<T extends string | number>(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description: ReactNode
  /** A CSS width: how much the drawing can take. */
  width: string
  /** What is one step ("font"), what they all are ("shown": "Font 2 of 10 shown"), and their ids in order. */
  noun: string
  of: string
  steps: T[]
  current: T
  onStep: (step: T) => void
  children: ReactNode
}) {
  const { noun, steps } = props
  const at = steps.indexOf(props.current)
  const first = at <= 0
  const last = at < 0 || at >= steps.length - 1
  const after = useRef<HTMLButtonElement>(null)
  const go = (by: number) => {
    const next = at < 0 ? undefined : steps[at + by]
    if (next !== undefined) props.onStep(next)
  }
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        className="sm:max-w-none"
        style={{ width: `min(calc(100vw - 2rem), ${props.width})` }}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          after.current?.focus()
        }}
        onKeyDown={(e) => {
          if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.target instanceof HTMLInputElement) return
          e.preventDefault()
          go(e.key === "ArrowLeft" ? -1 : 1)
        }}
      >
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription>{props.description}</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid grid-cols-[minmax(0,1fr)] gap-4">{props.children}</DialogBody>
        <DialogFooter className="items-center">
          <span className="flex-1 text-xs text-muted-foreground" role="status">
            {noun.replace(/^./, (c) => c.toUpperCase())} {at + 1} of {steps.length} {props.of}
          </span>
          <Button aria-disabled={first} className={cn(first && OFF)} title={`The ${noun} before (Left arrow)`} onClick={() => go(-1)}>
            <ChevronLeftIcon /> Previous
          </Button>
          <Button ref={after} aria-disabled={last} className={cn(last && OFF)} title={`The ${noun} after (Right arrow)`} onClick={() => go(1)}>
            Next <ChevronRightIcon />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
