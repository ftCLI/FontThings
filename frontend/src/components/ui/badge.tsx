import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

/**
 * Spectrum's Badge (small, subtle fill): 20 px high, 4 px corners, the pale fill of its variant
 * and 12 px medium text. A state, such as "collision" or "2 errors"; a number is a CounterLabel.
 */
const badgeVariants = cva(
  "inline-flex h-5 w-fit shrink-0 items-center gap-1 rounded-sm border border-transparent px-1.5 text-xs leading-none font-medium whitespace-nowrap [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "bg-neutral-muted text-foreground",
        secondary: "bg-neutral-muted text-muted-foreground",
        accent: "bg-accent-muted text-accent-text",
        success: "bg-success-muted text-success",
        /** Something to look at: a fix that is needed. */
        attention: "bg-attention-muted text-attention",
        danger: "bg-danger-muted text-destructive",
      },
    },
    defaultVariants: { variant: "default" },
  },
)

function Badge({ className, variant, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
}

/** A number in a grey pill, such as the count beside a tab. */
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
