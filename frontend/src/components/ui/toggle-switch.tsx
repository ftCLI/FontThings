import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Spectrum's Switch (emphasis off): an option that applies at once. A 26 × 14 track with its label
 * after it, a dark border when off and dark when on, with a knob that slides.
 * The label is part of the button, so a click on it toggles too.
 */
function ToggleSwitch({
  checked,
  onCheckedChange,
  children,
  className,
  disabled,
  ...props
}: Omit<React.ComponentProps<"button">, "onChange"> & { checked: boolean; onCheckedChange: (checked: boolean) => void }) {
  return (
    <button
      type="button"
      aria-pressed={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn("group inline-flex h-8 shrink-0 items-center gap-2 text-sm whitespace-nowrap outline-none select-none disabled:cursor-not-allowed disabled:text-muted-foreground", className)}
      {...props}
    >
      <span className={cn("relative block h-3.5 w-[26px] shrink-0 rounded-full border-2 transition-colors", disabled ? "border-disabled-foreground" : "border-border-emphasis", checked && "bg-foreground")}>
        <span className={cn("absolute top-1/2 size-1.5 -translate-y-1/2 rounded-full transition-all", checked ? "left-[14px] size-2 bg-background" : "left-0.5 bg-foreground")} />
      </span>
      {children}
    </button>
  )
}

export { ToggleSwitch }
