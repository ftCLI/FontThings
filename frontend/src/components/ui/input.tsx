import * as React from "react"
import { cn } from "@/lib/utils"

/** Primer's TextInput: 32 px, 14 px text, a faint inner shadow; focus = blue border and outline. */
const fieldClass =
  "h-8 rounded-md border border-input bg-background text-sm shadow-[var(--shadow-inset)] outline-none focus:border-ring focus:outline-2 focus:-outline-offset-1 focus:outline-solid focus:outline-ring disabled:cursor-not-allowed disabled:border-disabled-border disabled:bg-disabled disabled:text-disabled-foreground disabled:shadow-none"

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
