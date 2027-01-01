import * as React from "react"
import { ChevronDownIcon } from "@primer/octicons-react"
import { cn } from "@/lib/utils"

/** Spectrum's Picker, over the native menu: a grey fill, no border, one arrow. */
function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <span data-slot="select" className={cn("relative inline-flex", className)}>
      <select className={"h-8 w-full cursor-pointer appearance-none rounded-md bg-button pr-8 pl-3 text-sm outline-none hover:bg-button-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-foreground"} {...props} />
      <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  )
}

export { Select }
