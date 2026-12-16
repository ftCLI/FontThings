import * as React from "react"
import { ChevronDownIcon } from "@primer/octicons-react"
import { fieldClass } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/** Primer's Select: the native menu, drawn as a text input with a chevron. */
function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <span data-slot="select" className={cn("relative inline-flex", className)}>
      <select className={cn(fieldClass, "w-full cursor-pointer appearance-none pr-8 pl-3")} {...props} />
      <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  )
}

export { Select }
