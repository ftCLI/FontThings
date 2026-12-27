import * as React from "react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { XIcon } from "@primer/octicons-react"
import { cn } from "@/lib/utils"

const Dialog = DialogPrimitive.Root
const DialogClose = DialogPrimitive.Close
const FIRST_CONTROL = ":is(input, select, textarea, button, [tabindex]):not([data-dialog-x], :disabled, [tabindex='-1'])"

/**
 * Primer's Dialog: a grey see-through backdrop, 12 px corners, the floating-small shadow (its 1 px
 * ring is the border). Inside: DialogHeader (title, subtitle, X), DialogBody, DialogFooter.
 */
function DialogContent({ className, children, onOpenAutoFocus, onCloseAutoFocus, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  // Radix gives the keyboard back only to its own trigger, which our dialogs don't have.
  const opener = React.useRef<HTMLElement | null>(null)
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-backdrop" />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-64px)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl bg-popover shadow-[var(--floating-shadow)] outline-none sm:max-w-sm",
          className,
        )}
        // The first control after the header gets the focus, as before the X was there.
        onOpenAutoFocus={(e) => {
          opener.current = document.activeElement as HTMLElement | null
          onOpenAutoFocus?.(e)
          if (e.defaultPrevented) return
          const first = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(FIRST_CONTROL)
          if (first) {
            e.preventDefault()
            first.focus()
            if (first instanceof HTMLInputElement) first.select()
          }
        }}
        onCloseAutoFocus={(e) => {
          onCloseAutoFocus?.(e)
          if (e.defaultPrevented || !opener.current?.isConnected || opener.current === document.body) return
          e.preventDefault()
          opener.current.focus()
        }}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

/** The title and the subtitle, a line under them and the X that closes the dialog. */
function DialogHeader({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="dialog-header" className={cn("z-10 flex shrink-0 items-start p-2 shadow-[0_1px_0_var(--border)]", className)} {...props}>
      <div className="flex min-w-0 flex-1 flex-col px-2 py-1.5">{children}</div>
      <DialogPrimitive.Close
        data-dialog-x
        aria-label="Close"
        className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring active:bg-invisible-active"
      >
        <XIcon className="size-4" />
      </DialogPrimitive.Close>
    </div>
  )
}
function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-body" className={cn("min-h-0 flex-1 overflow-auto p-4", className)} {...props} />
}
function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-footer" className={cn("flex shrink-0 flex-wrap justify-end gap-2 p-4", className)} {...props} />
}
function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn("text-sm font-semibold", className)} {...props} />
}
/** Primer's subtitle: 12 px, grey, under the title. */
function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn("mt-1 text-xs text-muted-foreground", className)} {...props} />
}
/** The message of a confirmation, in the body: body text, read out as the dialog's description. */
function DialogMessage({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn("text-foreground", className)} {...props} />
}

export { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogMessage, DialogTitle }
