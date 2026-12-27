import { useLayoutEffect, useRef, useState } from "react"
import { TriangleDownIcon } from "@primer/octicons-react"
import { DropdownMenu, DropdownMenuChoice, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { UnderlineNav, UnderlineNavItem } from "@/components/ui/underline-nav"

/**
 * The pages of a tool, as tabs in the header. As Primer's UnderlineNav does, those that don't fit
 * go in "More"; the current one is always in sight.
 */
export function PageTabs(props: { label: string; pages: { id: string; title: string }[]; current: string; onPick: (id: string) => void }) {
  const { pages, current } = props
  const box = useRef<HTMLDivElement>(null)
  const ruler = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(pages.length)
  /** The current tab and "More": less room than this and they would be drawn over what follows. */
  const [least, setLeast] = useState(0)
  useLayoutEffect(() => {
    const measure = () => {
      const widths = [...ruler.current!.children].map((c) => (c as HTMLElement).offsetWidth + 8)
      const room = box.current!.clientWidth
      // The current tab takes the last place when its own is in "More".
      const at = pages.findIndex((p) => p.id === current)
      const total = (n: number) => widths.slice(0, at >= n ? n - 1 : n).reduce((a, b) => a + b, 0) + (at >= n ? widths[at] : 0)
      let n = pages.length
      // With "More" there is less room for the tabs.
      if (total(n) > room) while (n > 1 && total(n) + 84 > room) n--
      setFit(n)
      setLeast(widths[Math.max(at, 0)] + (pages.length > 1 ? 84 : 0))
    }
    const seen = new ResizeObserver(measure)
    seen.observe(box.current!)
    return () => seen.disconnect()
  }, [pages, current])
  const shown = pages.slice(0, fit)
  const at = pages.findIndex((p) => p.id === current)
  if (at >= fit) shown[shown.length - 1] = pages[at]
  const rest = pages.filter((p) => !shown.includes(p))
  return (
    <div ref={box} className="relative ml-1 flex flex-1 self-stretch" style={{ minWidth: least }}>
      <div ref={ruler} aria-hidden className="invisible absolute flex h-0 gap-0 overflow-hidden font-semibold whitespace-nowrap">
        {pages.map((p) => (
          <span key={p.id} className="shrink-0 px-2">
            {p.title}
          </span>
        ))}
      </div>
      <UnderlineNav aria-label={props.label}>
        {shown.map((p) => (
          <UnderlineNavItem key={p.id} current={p.id === current} onClick={() => props.onPick(p.id)}>
            {p.title}
          </UnderlineNavItem>
        ))}
        {rest.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="group flex items-center outline-none" aria-label="More pages">
                <span className="flex h-8 items-center gap-1 rounded-md px-2 group-hover:bg-neutral-muted group-focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]">
                  More <TriangleDownIcon className="text-muted-foreground" />
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {rest.map((p) => (
                <DropdownMenuChoice key={p.id} checked={false} onSelect={() => props.onPick(p.id)}>
                  {p.title}
                </DropdownMenuChoice>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </UnderlineNav>
    </div>
  )
}
