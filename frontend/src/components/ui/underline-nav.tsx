import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Primer's UnderlineNav, in the window header: tabs 32 px high with 14 px text, a grey fill on hover
 * and a 2 px coral line under the current one, at the bottom of the header.
 */
function UnderlineNav({ className, ...props }: React.ComponentProps<"nav">) {
  return <nav className={cn("flex shrink-0 gap-2 self-stretch whitespace-nowrap", className)} {...props} />
}

/** A tab: the current one is semibold, and a hidden semibold copy keeps its width. */
function UnderlineNavItem({ current, counter, children, className, ...props }: React.ComponentProps<"button"> & { current: boolean; counter?: React.ReactNode; children: string }) {
  return (
    <button aria-current={current ? "page" : undefined} className={cn("group relative flex items-center outline-none", className)} {...props}>
      <span className="flex h-8 items-center gap-2 rounded-md px-2 text-sm transition-colors group-hover:bg-neutral-muted group-focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]">
        <span data-text={children} className={cn(current && "font-semibold")}>
          {children}
        </span>
        {counter}
      </span>
      {current && <span className="pointer-events-none absolute inset-x-0 -bottom-px h-0.5 bg-tab" />}
    </button>
  )
}

export { UnderlineNav, UnderlineNavItem }
