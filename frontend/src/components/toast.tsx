import { useEffect, useRef, useState } from "react"
import { XIcon } from "@primer/octicons-react"
import { cn } from "@/lib/utils"

/** How a command went: `undo` when it changed something that Undo takes back. */
export type ToastMessage = { text: string; error?: boolean; undo?: boolean }

/** How long a message stays, in ms, when nothing holds it. */
const SHOWN = 5000
const LINK = "shrink-0 rounded-sm font-semibold underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-white"

/**
 * The message of a command, over the footer: how it went, with Undo when it changed something.
 * It leaves after 5 s, but never while the pointer is on it or the keyboard is in it, so that
 * it can be read and Undo reached; the 5 s start again when both have left. An error stays
 * until it is closed.
 */
export function Toast(props: {
  toast: ToastMessage | null
  onClose: () => void
  /** Takes the command back: the button shows when the message has `undo`. */
  onUndo?: () => void
  /** Opens the log: the button shows with an error, or always (`log`). */
  onShowLog?: () => void
  log?: "error" | "always"
}) {
  if (!props.toast) return null
  return <Shown {...props} toast={props.toast} />
}

function Shown(props: { toast: ToastMessage; onClose: () => void; onUndo?: () => void; onShowLog?: () => void; log?: "error" | "always" }) {
  const { toast, onUndo, onShowLog } = props
  const [pointer, setPointer] = useState(false)
  const [keyboard, setKeyboard] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(props.onClose)
  close.current = props.onClose
  // Another message in the place of this one: its buttons are gone, and maybe the keyboard with them.
  useEffect(() => {
    setKeyboard(!!box.current?.contains(document.activeElement))
  }, [toast])
  const stays = !!toast.error || pointer || keyboard
  useEffect(() => {
    if (stays) return
    const timer = setTimeout(() => close.current(), SHOWN)
    return () => clearTimeout(timer)
  }, [toast, stays])
  const then = (run: () => void) => () => {
    close.current()
    run()
  }
  return (
    <div
      ref={box}
      role="status"
      onMouseEnter={() => setPointer(true)}
      onMouseLeave={() => setPointer(false)}
      onFocus={() => setKeyboard(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setKeyboard(false)
      }}
      className={cn(
        "absolute bottom-16 left-1/2 z-50 flex max-w-xl -translate-x-1/2 items-center gap-3 rounded-md px-4 py-2 shadow-[var(--floating-shadow)]",
        toast.error ? "bg-danger-emphasis text-white" : "bg-bar text-white",
      )}
    >
      <span className="select-text">{toast.text}</span>
      {toast.undo && onUndo && (
        <button className={LINK} onClick={then(onUndo)}>
          Undo
        </button>
      )}
      {onShowLog && (toast.error || props.log === "always") && (
        <button className={LINK} onClick={then(onShowLog)}>
          Show log
        </button>
      )}
      {toast.error && (
        <button className="shrink-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-white" onClick={() => close.current()} aria-label="Close">
          <XIcon className="size-4" />
        </button>
      )}
    </div>
  )
}
