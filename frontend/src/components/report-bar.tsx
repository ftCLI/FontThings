import { useEffect, useState, type ReactNode } from "react"
import { CheckCircleIcon, ChevronDownIcon, ChevronUpIcon, InfoIcon, StopIcon, XIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { keyText } from "@/lib/keys"

/** How a command went: `undo` when it changed something that Undo takes back. */
export type ReportMessage = { text: string; error?: boolean; undo?: boolean }

/**
 * How the last command went, in a bar right over the footer: it covers nothing and never leaves
 * by itself. It stays until it is closed or another command takes its place, so that it can be
 * read and its buttons reached in one's own time. Every tool puts it just before its footer and
 * always renders it (`report` null when there is nothing to say): a screen reader announces a
 * text only when it changes in an element that was already there.
 */
export function ReportBar(props: {
  report: ReportMessage | null
  onClose: () => void
  /** Takes the command back: the button shows when the message has `undo`. */
  onUndo?: () => void
  /** Opens the log: the button shows with an error, or always (`log`). */
  onShowLog?: () => void
  log?: "error" | "always"
  /** How it went font by font: opened by a button, open at once with an error. */
  details?: ReactNode
}) {
  const { report, onUndo, onShowLog, details } = props
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(Boolean(report?.error)), [report])
  const Icon = report?.error ? StopIcon : report?.undo ? CheckCircleIcon : InfoIcon
  return (
    <div
      data-slot="report-bar"
      data-region={report ? "" : undefined}
      className={cn("shrink-0", report && "border-t px-4 py-1.5", report && (report.error ? "border-danger-border bg-danger-muted" : "bg-muted"))}
    >
      {report && open && details && <div className="mb-1.5 max-h-48 overflow-auto">{details}</div>}
      <div className="flex items-center gap-2">
        {report && <Icon className={cn("shrink-0", report.error ? "text-destructive" : report.undo ? "text-success" : "text-muted-foreground")} />}
        <span role="status" aria-live={report?.error ? "assertive" : "polite"} className="min-w-0 flex-1 break-words select-text">
          {report?.text}
        </span>
        {report && details && (
          <Button size="sm" variant="invisible" aria-expanded={open} onClick={() => setOpen(!open)}>
            Font by font {open ? <ChevronDownIcon /> : <ChevronUpIcon />}
          </Button>
        )}
        {report && onShowLog && (report.error || props.log === "always") && (
          <Button size="sm" onClick={onShowLog}>
            Show log
          </Button>
        )}
        {report?.undo && onUndo && (
          <Button size="sm" title={`Take it back (${keyText("Ctrl+Z")})`} onClick={onUndo}>
            Undo
          </Button>
        )}
        {report && (
          <Button size="sm" variant="invisible" className="px-1.5 text-muted-foreground" aria-label="Close" title="Close" onClick={props.onClose}>
            <XIcon />
          </Button>
        )}
      </div>
    </div>
  )
}
