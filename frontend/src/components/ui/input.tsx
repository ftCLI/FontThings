import * as React from "react"
import { cn } from "@/lib/utils"

/** Spectrum's TextField: 32 px, 14 px text, a 2 px border; focus = a dark border and the blue outline.
 * A field that filters or finds is its SearchField, a pill: `rounded-full`. */
const fieldClass =
  "h-8 rounded-md border-2 border-input bg-background text-sm shadow-[var(--shadow-inset)] outline-none focus:border-foreground focus:outline-2 focus:outline-offset-2 focus:outline-solid focus:outline-ring disabled:cursor-not-allowed disabled:border-disabled-border disabled:bg-disabled disabled:text-disabled-foreground disabled:shadow-none"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(fieldClass, "w-full min-w-0 px-3 select-text placeholder:text-muted-foreground", className)}
      {...props}
    />
  )
}

export { Input, fieldClass }
