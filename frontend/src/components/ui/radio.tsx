import * as React from "react"
import { cn } from "@/lib/utils"

/** Spectrum's Radio: a 2 px dark ring; when chosen, a thick one around a white dot. Same on every system. */
function Radio({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  return (
    <input
      type="radio"
      data-slot="radio"
      className={cn(
        "size-4 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-border-emphasis bg-background transition-colors outline-none checked:border-4 checked:border-foreground checked:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring disabled:cursor-not-allowed disabled:border-disabled-border disabled:bg-disabled checked:disabled:border-disabled-foreground checked:disabled:bg-background",
        className,
      )}
      {...props}
    />
  )
}

export { Radio }
