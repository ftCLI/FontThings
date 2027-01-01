import * as React from "react"
import { cn } from "@/lib/utils"

/** Primer's Radio: a dark grey ring; when chosen, a thick blue ring around a white dot. Same on every system. */
function Radio({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  return (
    <input
      type="radio"
      data-slot="radio"
      className={cn(
        "size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-border-emphasis bg-background transition-colors outline-none checked:border-4 checked:border-primary checked:bg-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring disabled:cursor-not-allowed disabled:border-disabled-border disabled:bg-disabled checked:disabled:border-disabled-foreground checked:disabled:bg-primary-foreground",
        className,
      )}
      {...props}
    />
  )
}

export { Radio }
