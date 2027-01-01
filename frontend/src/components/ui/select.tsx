import * as React from "react"
import { fieldClass } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/** Primer's Select: the native menu, drawn as a text input with the two arrows of Primer (no Octicon has them). */
function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <span data-slot="select" className={cn("relative inline-flex", className)}>
      <select className={cn(fieldClass, "w-full cursor-pointer appearance-none pr-8 pl-3")} {...props} />
      <svg aria-hidden viewBox="0 0 16 16" fill="currentColor" className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground">
        <path d="m4.074 9.427 3.396 3.396a.25.25 0 0 0 .354 0l3.396-3.396A.25.25 0 0 0 11.043 9H4.251a.25.25 0 0 0-.177.427ZM4.074 7.47 7.47 4.073a.25.25 0 0 1 .354 0L11.22 7.47a.25.25 0 0 1-.177.426H4.251a.25.25 0 0 1-.177-.426Z" />
      </svg>
    </span>
  )
}

export { Select }
