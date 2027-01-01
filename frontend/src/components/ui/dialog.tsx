import * as React from "react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { XIcon } from "@primer/octicons-react"
import { cn } from "@/lib/utils"

const Dialog = DialogPrimitive.Root
const DialogClose = DialogPrimitive.Close
const FIRST_CONTROL = ":is(input, select, textarea, button, [tabindex]):not([data-dialog-x], :disabled, [tabindex='-1'])"

/** What had the keyboard when each open dialog was opened. */
const OPENERS = new WeakMap<Element, HTMLElement>()

/**
 * Spectrum's Dialog: a dark see-through backdrop, 16 px corners, 24 px inside, no lines.
 * Inside: DialogHeader (title, subtitle, X), DialogBody, DialogFooter.
 */
function DialogContent({ className, children, onOpenAutoFocus, onCloseAutoFocus, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  // Radix gives the keyboard back only to its own trigger, which our dialogs don't have.
  const opener = React.useRef<HTMLElement | null>(null)
  // Opened by a button of a dialog that closes (Missing): the opener of that one gets it back.
  const before = React.useRef<HTMLElement | null>(null)
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-backdrop" />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-64px)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl bg-popover shadow-[var(--floating-shadow)] outline-none sm:max-w-sm",
          className,
        )}
        // The first control after the header gets the focus, as before the X was there.
        onOpenAutoFocus={(e) => {
          opener.current = document.activeElement as HTMLElement | null
          const from = opener.current?.closest('[data-slot="dialog-content"]')
          before.current = from ? (OPENERS.get(from) ?? null) : null
          if (opener.current) OPENERS.set(e.currentTarget as Element, before.current ?? opener.current)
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
          if (e.defaultPrevented) return
          // Another dialog has the keyboard already: this one was closed by what opened it.
          const other = document.activeElement?.closest('[data-slot="dialog-content"]')
          if (other && other !== e.currentTarget) return e.preventDefault()
          const back = opener.current?.isConnected ? opener.current : before.current
          if (!back?.isConnected || back === document.body) return
          e.preventDefault()
          back.focus()
        }}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

/** The title and the subtitle, and the X that closes the dialog. */
function DialogHeader({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="dialog-header" className={cn("z-10 flex shrink-0 items-start pt-4 pr-4 pb-2 pl-6", className)} {...props}>
      <div className="flex min-w-0 flex-1 flex-col py-0.5 pr-2">{children}</div>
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
  return <div data-slot="dialog-body" className={cn("min-h-0 flex-1 overflow-auto px-6 pt-2 pb-4", className)} {...props} />
}
/** Its buttons are Spectrum's Button, a pill; those of the toolbars are its ActionButton. */
function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-footer" className={cn("flex shrink-0 flex-wrap justify-end gap-2 px-6 pt-2 pb-5 [&>button]:rounded-full [&>button]:px-4 [&>button]:font-bold", className)} {...props} />
}
function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn("text-xl leading-7 font-bold", className)} {...props} />
}
/** The subtitle: 12 px, grey, under the title. */
function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn("mt-1 text-xs text-muted-foreground", className)} {...props} />
}
/** The message of a confirmation, in the body: body text, read out as the dialog's description. */
function DialogMessage({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn("text-foreground", className)} {...props} />
}

export { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogMessage, DialogTitle }
