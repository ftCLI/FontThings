import * as React from "react"
import { Slot } from "radix-ui"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

/** Primer's Button: the same variants, sizes and states (hover, active, open menu, disabled, focus). */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-transparent font-medium transition-colors outline-none disabled:pointer-events-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        /** The main action of a page or dialog (green). */
        primary:
          "border-action-border bg-action text-action-foreground shadow-[var(--action-shadow)] hover:bg-action-hover active:bg-action-active active:shadow-[var(--action-active-shadow)] data-[state=open]:bg-action-active disabled:border-action-disabled disabled:bg-action-disabled disabled:text-action-disabled-foreground disabled:shadow-none",
        default:
          "border-border bg-button shadow-[var(--button-shadow)] hover:bg-button-hover active:bg-pressed data-[state=open]:bg-pressed disabled:border-disabled-border disabled:bg-disabled disabled:text-disabled-foreground disabled:shadow-none",
        /** No fill until hovered; the icons are grey. */
        invisible:
          "hover:bg-accent active:bg-invisible-active data-[state=open]:bg-invisible-active disabled:text-disabled-foreground [&_svg:not([class*='text-'])]:text-muted-foreground disabled:[&_svg:not([class*='text-'])]:text-disabled-foreground",
        /** A toggle that is on: the pressed fill, the usual border. */
        selected: "border-border bg-pressed shadow-[var(--button-shadow)] hover:bg-pressed disabled:text-disabled-foreground",
        /** Red text; red fill only on hover. */
        danger:
          "border-border bg-button text-destructive shadow-[var(--button-shadow)] hover:border-action-border hover:bg-danger-emphasis hover:text-white active:bg-danger-active active:text-white disabled:border-disabled-border disabled:bg-disabled disabled:text-destructive/50 disabled:shadow-none",
      },
      size: {
        /** Primer's medium: 32 px. */
        default: "h-8 px-3 text-sm",
        /** Primer's small: 28 px. */
        sm: "h-7 gap-1 px-2 text-xs",
        /** Primer's large: 40 px. */
        lg: "h-10 px-4 text-sm",
        icon: "size-8",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
)

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button"
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />
}

export { Button, buttonVariants }
