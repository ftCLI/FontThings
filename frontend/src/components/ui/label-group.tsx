import { useLayoutEffect, useRef, useState } from "react"
import type { VariantProps } from "class-variance-authority"
import { Badge, type badgeVariants } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

export type GroupLabel = {
  id: string
  text: string
  variant?: VariantProps<typeof badgeVariants>["variant"]
  title?: string
  onSelect: () => void
}

/** One observer for every group: a table has one group per font. */
const measures = new Map<Element, () => void>()
const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => entries.forEach((e) => measures.get(e.target)?.()))

/**
 * Primer's LabelGroup, cut to the width it has (`visibleChildCount="auto"`): the labels on one
 * line, each whole or not shown at all, and "+2" at the end for the ones that don't fit, which
 * opens them in a menu. A label is a button: what it names is shown when it is clicked.
 */
export function LabelGroup({ labels, className }: { labels: GroupLabel[]; className?: string }) {
  const list = useRef<HTMLSpanElement>(null)
  // How many labels don't fit, and where the ones that do end: "+2" comes right after them.
  const [{ hidden, end }, setFit] = useState({ hidden: 0, end: 0 })
  const ids = labels.map((l) => l.id + l.text).join("\n")
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    // A label that doesn't fit goes to a second line, under what the list shows.
    const measure = () => {
      const items = [...el.children] as HTMLElement[]
      const fitting = items.filter((item) => item.offsetTop === items[0].offsetTop)
      const last = fitting[fitting.length - 1]
      const fit = { hidden: items.length - fitting.length, end: last ? last.offsetLeft + last.offsetWidth : 0 }
      setFit((was) => (was.hidden === fit.hidden && was.end === fit.end ? was : fit))
    }
    measure()
    measures.set(el, measure)
    observer?.observe(el)
    return () => {
      measures.delete(el)
      observer?.unobserve(el)
    }
  }, [ids])
  const shown = labels.length - hidden
  return (
    <span className={cn("relative flex min-w-0 flex-1 items-center", className)}>
      {/* The padding leaves room for the focus outline of a label, and on the right for "+2". */}
      <span ref={list} className={cn("-m-1 flex h-7 min-w-0 flex-1 flex-wrap content-start gap-x-1 gap-y-3 overflow-hidden p-1", hidden > 0 && "pr-10")}>
        {labels.map((l, i) => (
          <button
            key={l.id}
            className={cn("flex h-5 shrink-0 rounded-full outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-1 focus-visible:outline-ring", i >= shown && "invisible")}
            title={l.title}
            onClick={(e) => {
              e.stopPropagation()
              l.onSelect()
            }}
          >
            <Badge variant={l.variant} className="hover:bg-accent">
              {l.text}
            </Badge>
          </button>
        ))}
      </span>
      {hidden > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="invisible"
              size="sm"
              className="absolute top-1/2 h-5 -translate-y-1/2 px-1 text-muted-foreground"
              style={{ left: end + 4 }}
              aria-label={`${hidden} more: ${labels
                .slice(shown)
                .map((l) => l.text)
                .join(", ")}`}
              title={labels
                .slice(shown)
                .map((l) => l.text)
                .join(", ")}
              onClick={(e) => e.stopPropagation()}
            >
              +{hidden}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            {labels.slice(shown).map((l) => (
              <DropdownMenuItem key={l.id} title={l.title} onSelect={l.onSelect}>
                <Badge variant={l.variant}>{l.text}</Badge>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </span>
  )
}
