import * as React from "react"
import { cn } from "@/lib/utils"
import { keyText } from "@/lib/keys"

/**
 * Primer's KeybindingHint (normal): a shortcut in a box with a thin border, 12 px muted text,
 * 20 px high. The keys are written with Ctrl ("Ctrl+Z") and shown as this computer names them.
 */
function Kbd({ className, children, ...props }: Omit<React.ComponentProps<"kbd">, "children"> & { children: string }) {
  return (
    <kbd
      data-slot="kbd"
      className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-md border px-1 font-sans text-xs leading-none font-normal whitespace-nowrap text-muted-foreground", className)}
      {...props}
    >
      {keyText(children)}
    </kbd>
  )
}

export { Kbd }
