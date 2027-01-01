import { Fragment, useImperativeHandle, useLayoutEffect, useRef, useState } from "react"

/** The height of a row of a table of fonts (`h-9`), of a font and of a group, unless it says another. */
const ROW = 36
/** The rows are drawn, or left out, this many at a time. */
const CHUNK = 20
/** How far over and under what is in sight the rows are drawn, in px: a scroll finds them there. */
const AROUND = 500
/** Up to this many rows are all drawn. */
const ALL = 100

/** A row of a table of fonts: `font` is the id of the font, a group has none. */
export type RowItem = { key: string; font?: number; /** In px: a row of two lines. */ height?: number }

export type RowsHandle = {
  /** Bring the row of a font in sight, drawn or not: as little as needed, or in the middle. */
  show: (font: number, block?: "nearest" | "center") => void
}

/**
 * The rows of a table of fonts (`role="grid"`, which scrolls): only those in sight and around it are
 * drawn, with room for the others, so that a folder of a thousand fonts answers as one of ten. The
 * row of `current` (the font the keys are on) and the one with the keyboard in it (a value being
 * typed) stay drawn wherever they are. Each row gives its `aria-rowindex`, and the grid its
 * `aria-rowcount`: a screen reader still knows how many there are.
 */
export function Rows<T extends RowItem>(props: { items: T[]; row: (item: T, index: number) => React.ReactNode; current?: number | null; handle?: React.Ref<RowsHandle> }) {
  const { items } = props
  const root = useRef<HTMLDivElement>(null)
  // Where each row starts, and where the last one ends.
  const tops = [0]
  for (const r of items) tops.push(tops[tops.length - 1] + (r.height ?? ROW))
  const chunkAt = (y: number) => {
    let n = 0
    while ((n + 1) * CHUNK < items.length && tops[(n + 1) * CHUNK] <= y) n++
    return n
  }
  // The first and the last chunk in sight, and the one with the keyboard in it.
  const [at, setAt] = useState({ from: 0, to: 0, held: -1 })

  const measure = () => {
    const el = root.current
    const grid = el?.closest<HTMLElement>("[role=grid]")
    if (!el || !grid) return
    const top = grid.getBoundingClientRect().top - el.getBoundingClientRect().top
    const from = chunkAt(top - AROUND)
    const to = chunkAt(top + grid.clientHeight + AROUND)
    const typed = el.contains(document.activeElement) ? document.activeElement?.closest<HTMLElement>("[data-chunk]") : null
    const held = typed ? Number(typed.dataset.chunk) : -1
    setAt((a) => (a.from === from && a.to === to && a.held === held ? a : { from, to, held }))
  }
  // After each drawing too: a filter, or a banner over the table, changes what is in sight.
  useLayoutEffect(measure)
  const measureNow = useRef(measure)
  measureNow.current = measure
  useLayoutEffect(() => {
    const grid = root.current?.closest<HTMLElement>("[role=grid]")
    if (!grid) return
    const again = () => measureNow.current()
    const sized = new ResizeObserver(again)
    sized.observe(grid)
    grid.addEventListener("scroll", again, { passive: true })
    return () => {
      sized.disconnect()
      grid.removeEventListener("scroll", again)
    }
  }, [])

  useImperativeHandle(props.handle, () => ({
    show: (font, block = "nearest") => {
      const el = root.current
      const grid = el?.closest<HTMLElement>("[role=grid]")
      const index = items.findIndex((r) => r.font === font)
      if (!el || !grid || index < 0) return
      // The titles stay at the top of the table, over the rows: what is under them is not in sight.
      const before = el.getBoundingClientRect().top - grid.getBoundingClientRect().top + grid.scrollTop
      const top = tops[index]
      const end = tops[index + 1]
      const room = grid.clientHeight - before
      if (block === "center") grid.scrollTop = top - (room - (end - top)) / 2
      else if (top < grid.scrollTop) grid.scrollTop = top
      else if (end > grid.scrollTop + room) grid.scrollTop = end - room
    },
  }))

  const every = items.length <= ALL
  const current = props.current == null || every ? -1 : Math.floor(items.findIndex((r) => r.font === props.current) / CHUNK)
  const chunks = []
  for (let n = 0; n * CHUNK < items.length; n++) {
    const start = n * CHUNK
    const some = items.slice(start, start + CHUNK)
    const drawn = every || (n >= at.from && n <= at.to) || n === at.held || n === current
    chunks.push(
      <div key={n} role="presentation" data-chunk={n} style={drawn ? undefined : { height: tops[start + some.length] - tops[start] }}>
        {drawn && some.map((r, i) => <Fragment key={r.key}>{props.row(r, start + i)}</Fragment>)}
      </div>,
    )
  }
  return (
    <div ref={root} role="presentation">
      {chunks}
    </div>
  )
}
