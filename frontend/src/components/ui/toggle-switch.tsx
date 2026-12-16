import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Primer's ToggleSwitch (small): an option that applies at once. The label comes first; the
 * switch is a 48 × 24 track, grey when off and blue when on, with a knob that slides.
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
      {children}
      <span
        className={cn(
          "relative block h-6 w-12 shrink-0 overflow-hidden rounded-md border transition-colors duration-75 group-focus-visible:outline-2 group-focus-visible:outline-offset-[3px] group-focus-visible:outline-ring",
          disabled
            ? "border-transparent bg-disabled-foreground"
            : checked
              ? "border-primary bg-primary group-hover:border-switch-on-hover group-hover:bg-switch-on-hover group-active:bg-switch-on-active"
              : "border-border bg-track group-hover:bg-track-hover group-active:bg-track-active",
        )}
      >
        <span className="flex h-full items-center">
          <span className={cn("flex basis-1/2 shrink-0 justify-center text-white transition-transform duration-75", !checked && "-translate-x-full")}>
            <svg viewBox="0 0 16 16" className="size-3" fill="currentColor" aria-hidden>
              <path fillRule="evenodd" d="M8 2a.75.75 0 0 1 .75.75v11.5a.75.75 0 0 1-1.5 0V2.75A.75.75 0 0 1 8 2Z" />
            </svg>
          </span>
          <span className={cn("flex basis-1/2 shrink-0 justify-center text-muted-foreground transition-transform duration-75", checked && "translate-x-full", disabled && "text-white")}>
            <svg viewBox="0 0 16 16" className="size-3" fill="currentColor" aria-hidden>
              <path fillRule="evenodd" d="M8 12.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Z" />
            </svg>
          </span>
        </span>
        <span
          className={cn(
            "absolute top-px bottom-px left-px w-1/2 rounded-[4px] border bg-knob transition-transform duration-75",
            checked ? "translate-x-[calc(100%-2px)] border-primary" : "border-border",
          )}
        />
      </span>
    </button>
  )
}

export { ToggleSwitch }
