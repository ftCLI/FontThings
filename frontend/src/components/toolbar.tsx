import { useCallback, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react"
import { cn } from "@/lib/utils"

/** How many times a bar can get tighter: the `fit-1` to `fit-4` variants of index.css. */
const LEVELS = 4

/**
 * Makes a bar of controls fit in the width it has. When they don't, they get smaller a level at a
 * time, those less needed first, until they do: `fit-1:hidden` on the text of a button hides it
 * from the first level on (its icon stays, with an `aria-label` and the tooltip). The width is
 * measured, as the sidebar, the zoom and the words of a button all change it: no breakpoints of
 * the window. What can shrink says until where with a `min-w-`.
 */
export function useFit<T extends HTMLElement>(): RefObject<T | null> {
  const bar = useRef<T>(null)
  const fit = useCallback(() => {
    const el = bar.current
    if (!el) return
    const levels: number[] = []
    el.dataset.fit = ""
    // scrollWidth leaves out what is only over the padding of the bar: the end of the last control says it.
    const room = el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight) + 0.5
    const tight = () => el.scrollWidth > el.clientWidth || [...el.children].some((c) => c.getBoundingClientRect().right > room)
    while (tight() && levels.length < LEVELS) {
      levels.push(levels.length + 1)
      el.dataset.fit = levels.join(" ")
    }
  }, [])
  // After each drawing: a button can have other words now, and the bar itself can be another one.
  useLayoutEffect(() => {
    fit()
    if (!bar.current) return
    // And when the bar or a control in it changes size, or one that draws by itself its words.
    const seen = new ResizeObserver(fit)
    for (const el of [bar.current, ...bar.current.children]) seen.observe(el)
    const changed = new MutationObserver(fit)
    changed.observe(bar.current, { childList: true, characterData: true, subtree: true })
    return () => {
      seen.disconnect()
      changed.disconnect()
    }
  })
  return bar
}

/** The toolbar of a page. In a window too narrow for its icons too (the last level) it takes two lines: nothing leaves the window. */
export function Toolbar({ className, children }: { className?: string; children: ReactNode }) {
  const bar = useFit<HTMLDivElement>()
  return (
    <div ref={bar} data-region="toolbar" className={cn("flex min-h-12 shrink-0 items-center gap-2 border-b px-4 fit-4:flex-wrap fit-4:py-2", className)}>
      {children}
    </div>
  )
}
