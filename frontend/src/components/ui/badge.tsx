import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

/**
 * Primer's Label (small size): a pill 20 px high with a transparent fill, a colored border
 * and 12 px medium text. A state, such as "collision" or "2 errors"; a number is a CounterLabel.
 */
const badgeVariants = cva(
  "inline-flex h-5 w-fit shrink-0 items-center gap-1 rounded-full border bg-transparent px-1.5 text-xs leading-none font-medium whitespace-nowrap [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "border-border text-foreground",
        secondary: "border-border-muted text-muted-foreground",
        accent: "border-primary text-accent-text",
        success: "border-success-emphasis text-success",
        /** Something to look at: a fix that is needed. */
        attention: "border-attention-emphasis text-attention",
        danger: "border-danger-border-emphasis text-destructive",
      },
    },
    defaultVariants: { variant: "default" },
  },
)

function Badge({ className, variant, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
}

/** Primer's CounterLabel (secondary): a number in a grey pill, such as the count beside a tab. */
function Counter({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="counter"
      className={cn("inline-block shrink-0 rounded-full border border-transparent bg-neutral-muted px-1.5 py-0.5 text-xs leading-none font-semibold text-foreground tabular-nums", className)}
      {...props}
    />
  )
}

export { Badge, Counter, badgeVariants }
