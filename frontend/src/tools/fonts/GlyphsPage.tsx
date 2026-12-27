import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, EyeIcon, FilterIcon, RowsIcon, ScreenFullIcon, SearchIcon, SidebarCollapseIcon, TriangleDownIcon, XIcon } from "@primer/octicons-react"
import { FormField } from "@/components/form-field"
import { useFontView } from "@/components/font-view"
import { NumberField } from "@/components/number-field"
import { Counter } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuChoice, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { Select } from "@/components/ui/select"
import { Toolbar } from "@/components/toolbar"
import { api, type FontFile, type Folder, type GlyphData, type GlyphEntry, type GlyphFilter, type GlyphList } from "@/lib/api"
import { layerOpen, typing } from "@/lib/keys"
import { cn } from "@/lib/utils"
import { contoursOf, GlyphDrawing, LAYERS, type Layer } from "@/tools/fonts/GlyphDrawing"

const NO_CODE = "Without a code"
type Show = "all" | "uncoded" | GlyphFilter
/** The filters: those with `scan` read the whole font, and only when they are chosen. */
const SHOW: { id: Show; title: string; scan?: boolean; none?: string }[] = [
  { id: "all", title: "All glyphs" },
  { id: "uncoded", title: "Without a code" },
  { id: "composites", title: "Composites", scan: true },
  { id: "empty", title: "Empty", scan: true },
  { id: "unreachable", title: "Not reachable", scan: true, none: "Every glyph is reached by a character or a feature." },
  { id: "overlaps", title: "With overlaps", scan: true, none: "No glyph has contours that overlap." },
]
type GroupBy = "block" | "kind" | "none"
const GROUP_BY: { id: GroupBy; title: string }[] = [
  { id: "block", title: "Unicode block" },
  { id: "kind", title: "Category" },
  { id: "none", title: "Font order" },
]
const CELL = { w: 92, h: 104, header: 36, gap: 8 }
/** The outlines kept, of a font: many times those in sight. */
const KEPT = 4000
const NOWHERE: Record<string, number> = {}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`
const hex = (code: number) => code.toString(16).toUpperCase().padStart(4, "0")
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const stored = (key: string) => localStorage.getItem(`fontthings.glyphs.${key}`)
const store = (key: string, value: string) => localStorage.setItem(`fontthings.glyphs.${key}`, value)

/** Whether a glyph is what the field asks for: a character, a code (U+00E0, 00E0) or a part of the name. */
function finds(g: GlyphEntry, text: string) {
  if ([...text].length === 1) return g[1].includes(text.codePointAt(0)!) || g[0] === text
  const code = /^(?:u\+|0x)([0-9a-f]{1,6})$/i.exec(text) ?? /^([0-9a-f]{4,6})$/i.exec(text)
  return (code !== null && g[1].includes(parseInt(code[1], 16))) || g[0].toLowerCase().includes(text.toLowerCase())
}

/**
 * The glyphs of a font, to look at: the grid draws only those in sight, the panel (or the whole
 * page) draws the one chosen with its points. Nothing here changes the font.
 */
export function GlyphsPage({ folder, focus }: { folder: Folder; /** The glyph to show at first, named by another page. */ focus?: string }) {
  const fontView = useFontView()
  const fonts = folder.fonts
  const font = fonts.find((f) => f.id === fontView.focusId) ?? fonts[0] ?? null
  const fontId = font?.id ?? null
  // The list goes with its font: another font chosen has none until its own is read.
  const [read, setRead] = useState<{ font: number; list: GlyphList } | null>(null)
  const list = read && read.font === fontId ? read.list : null
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [show, setShow] = useState<Show>("all")
  const [groupBy, setGroupBy] = useState<GroupBy>(() => GROUP_BY.find((g) => g.id === stored("group"))?.id ?? "block")
  const [block, setBlock] = useState("")
  const [found, setFound] = useState<Partial<Record<Show, Set<number>>>>({})
  const [gid, setGid] = useState<number | null>(null)
  const [panelOpen, setPanelOpen] = useState(() => stored("panel") !== "closed")
  const [large, setLarge] = useState(false)
  const [width, setWidth] = usePanelWidth("fontthings.glyphs.panel-width")
  /** The component under the pointer in the panel, lit in the drawing (also the large one). */
  const [lit, setLit] = useState<number | null>(null)
  useEffect(() => {
    setLit(null)
  }, [gid])
  const [layers, setLayers] = useState<Set<Layer>>(() => new Set((stored("layers")?.split(",") as Layer[]) ?? ["points", "lines", "anchors", "fill"]))
  const showLayers = (l: Set<Layer>) => {
    setLayers(l)
    store("layers", [...l].join(","))
  }
  const [location, setLocation] = useState<Record<string, number>>(NOWHERE)

  useEffect(() => {
    if (fontId === null) return
    let live = true
    setError(null)
    setFound({})
    setBlock("")
    setLocation(NOWHERE)
    api.glyphsList(fontId).then(
      (l) => {
        if (!live) return
        setRead({ font: fontId, list: l })
        // The same glyph as in the font before, when this one has it.
        setGid(() => {
          const name = nameRef.current
          const same = name ? l.glyphs.findIndex((g) => g[0] === name) : -1
          return same >= 0 ? same : Math.max(0, l.glyphs.findIndex((g) => g[1].includes(65)))
        })
      },
      (e) => live && setError(message(e)),
    )
    return () => {
      live = false
    }
  }, [fontId])
  const nameRef = useRef<string | null>(focus ?? null)
  if (list && gid !== null) nameRef.current = list.glyphs[gid]?.[0] ?? null

  // A filter that reads the whole font: once per font, when it is chosen.
  const scanning = SHOW.find((s) => s.id === show)?.scan && !found[show]
  useEffect(() => {
    if (!scanning || fontId === null || !list) return
    let live = true
    api.glyphsFilter(fontId, show as GlyphFilter).then(
      (ids) => live && setFound((f) => ({ ...f, [show]: new Set(ids) })),
      (e) => live && setError(message(e)),
    )
    return () => {
      live = false
    }
  }, [scanning, fontId, show, list])

  const text = query.trim()
  const shown = useMemo(() => {
    if (!list) return []
    const only = found[show]
    const ids: number[] = []
    list.glyphs.forEach((g, i) => {
      if (show === "uncoded" ? g[1].length : show !== "all" && !only?.has(i)) return
      if (block && g[3] !== block) return
      if (text && !finds(g, text)) return
      ids.push(i)
    })
    return ids
  }, [list, show, found, block, text])
  const groups = useMemo(() => {
    if (!list || groupBy === "none") return [{ title: "", ids: shown }]
    const by = new Map<string, number[]>()
    const at = groupBy === "block" ? 3 : 4
    for (const i of shown) {
      const key = list.glyphs[i][at]
      const ids = by.get(key)
      if (ids) ids.push(i)
      else by.set(key, [i])
    }
    // In a block the glyphs follow their codes; the blocks follow their first one; those without a code come last.
    const code = (i: number) => list.glyphs[i][1][0] ?? Infinity
    const all = [...by].map(([title, ids]) => ({ title, ids: title === NO_CODE ? ids : [...ids].sort((a, b) => code(a) - code(b)) }))
    return all.sort((a, b) => Number(a.title === NO_CODE) - Number(b.title === NO_CODE) || code(a.ids[0]) - code(b.ids[0]))
  }, [list, shown, groupBy])
  const order = useMemo(() => groups.flatMap((g) => g.ids), [groups])
  const blocks = useMemo(() => {
    const n = new Map<string, number>()
    for (const g of list?.glyphs ?? []) n.set(g[3], (n.get(g[3]) ?? 0) + 1)
    return [...n]
  }, [list])

  // The glyph chosen, with its points.
  const [glyph, setGlyph] = useState<GlyphData | null>(null)
  const wanted = panelOpen || large
  useEffect(() => {
    if (fontId === null || gid === null || !list || !wanted) return
    let live = true
    api.glyphsGlyph(fontId, gid, location).then(
      (g) => live && setGlyph(g),
      (e) => live && setError(message(e)),
    )
    return () => {
      live = false
    }
  }, [fontId, gid, location, list, wanted])
  const drawn = list && glyph && glyph.gid < list.glyphs.length ? glyph : null

  // The glyph chosen is one of those shown: with other filters, the first of them.
  useEffect(() => {
    if (order.length && gid !== null && !order.includes(gid)) setGid(order[0])
  }, [order]) // not when the glyph changes: one named in the panel clears the filters itself

  const step = useCallback(
    (by: number) => {
      const at = gid === null ? -1 : order.indexOf(gid)
      const next = order[Math.min(order.length - 1, Math.max(0, at + by))]
      if (next !== undefined) setGid(next)
    },
    [order, gid],
  )
  useEffect(() => {
    if (!large) return
    const onKey = (e: KeyboardEvent) => {
      // The Esc that closed a menu is not for the page: by now the menu is gone.
      if (e.defaultPrevented || typing() || layerOpen()) return
      if (e.key === "Escape") setLarge(false)
      else if (e.key === "ArrowLeft") step(-1)
      else if (e.key === "ArrowRight") step(1)
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [large, step])

  if (!font) return <p className="px-4 py-6 text-muted-foreground">No fonts in this folder.</p>
  const at = fonts.indexOf(font)
  const goFont = (by: number) => fontView.setFocusId(fonts[at + by].id)
  /** A glyph named in the panel: shown, also when the filters hide it. */
  const goGlyph = (id: number) => {
    if (!order.includes(id)) {
      setQuery("")
      setShow("all")
      setBlock("")
    }
    setGid(id)
  }
  const current = SHOW.find((s) => s.id === show)!
  const filtered = Boolean(text || show !== "all" || block)
  const clear = () => {
    setQuery("")
    setShow("all")
    setBlock("")
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar>
        <FontPicker fonts={fonts} font={font} onPick={(id) => fontView.setFocusId(id)} />
        <div className="-ml-1 flex">
          <Button variant="invisible" className="px-2" disabled={at === 0} aria-label="Previous font" title="Previous font" onClick={() => goFont(-1)}>
            <ChevronLeftIcon />
          </Button>
          <Button variant="invisible" className="px-2" disabled={at === fonts.length - 1} aria-label="Next font" title="Next font" onClick={() => goFont(1)}>
            <ChevronRightIcon />
          </Button>
        </div>
        <div className="relative w-64 min-w-28 shrink">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Character, name or code" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a glyph" title="A character (à), a part of its name (agrave) or its code (U+00E0)" />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button aria-label={`Show: ${current.title}`} title="Show only some glyphs">
              <FilterIcon /> <span className={cn("fit-2:hidden", show !== "all" && "font-semibold")}>{current.title}</span> <TriangleDownIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>Show</DropdownMenuLabel>
            {SHOW.filter((s) => s.id !== "composites" || list?.truetype).map((s) => {
              const n = !list ? null : s.id === "all" ? list.glyphs.length : s.id === "uncoded" ? list.glyphs.filter((g) => !g[1].length).length : (found[s.id]?.size ?? null)
              return (
                <DropdownMenuChoice key={s.id} checked={show === s.id} onSelect={() => setShow(s.id)}>
                  <span className="flex-1">{s.title}</span>
                  {n !== null && <Counter>{n.toLocaleString("en")}</Counter>}
                </DropdownMenuChoice>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button aria-label={`Group by: ${GROUP_BY.find((g) => g.id === groupBy)!.title}`} title="Group the glyphs by Unicode block, by category, or leave them in the order of the font">
              <RowsIcon /> <span className="fit-2:hidden">Group by:</span> <span className="font-semibold fit-2:hidden">{GROUP_BY.find((g) => g.id === groupBy)!.title}</span> <TriangleDownIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel>Group by</DropdownMenuLabel>
            {GROUP_BY.map((g) => (
              <DropdownMenuChoice
                key={g.id}
                checked={g.id === groupBy}
                onSelect={() => {
                  setGroupBy(g.id)
                  store("group", g.id)
                }}
              >
                {g.title}
              </DropdownMenuChoice>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {blocks.length > 1 && (
          <Select className="w-48 min-w-24 shrink" value={block} onChange={(e) => setBlock(e.target.value)} aria-label="Unicode block">
            <option value="">All blocks</option>
            {blocks.map(([b, n]) => (
              <option key={b} value={b}>
                {b} ({n})
              </option>
            ))}
          </Select>
        )}
        <div className="flex-1" />
        <Button
          variant={panelOpen ? "selected" : "default"}
          aria-pressed={panelOpen}
          onClick={() => {
            setPanelOpen(!panelOpen)
            store("panel", panelOpen ? "closed" : "open")
          }}
        >
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="fit-2:hidden">Details</span>
        </Button>
      </Toolbar>

      {list && list.axes.length > 0 && <Axes list={list} location={location} onLocation={setLocation} />}

      <div className="flex min-h-0 flex-1">
        {error ? (
          <p className="flex-1 px-4 py-6 text-destructive select-text">{error}</p>
        ) : large && list && drawn ? (
          <LargeGlyph list={list} glyph={drawn} lit={lit} place={order.indexOf(drawn.gid)} total={order.length} layers={layers} onLayers={showLayers} onStep={step} onClose={() => setLarge(false)} />
        ) : scanning || !list ? (
          <p className="flex-1 px-4 py-6 text-muted-foreground">{list ? `Reading every glyph of ${font.file}…` : "Reading the glyphs…"}</p>
        ) : order.length === 0 ? (
          <p className="flex-1 px-4 py-6 text-muted-foreground">
            {!text && !block && current.none ? current.none : "No glyph matches the filters."}{" "}
            <button className="rounded-sm text-accent-text outline-none hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring" onClick={clear}>
              Show all the glyphs
            </button>
          </p>
        ) : (
          <GlyphGrid key={fontId} fontId={font.id} list={list} groups={groups} location={location} gid={gid} onPick={setGid} onOpen={() => setLarge(true)} onStep={step} />
        )}
        {panelOpen && list && drawn && (
          <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label="Glyph details">
            <PanelResizer width={width} onResize={setWidth} />
            <GlyphPanel
              list={list}
              glyph={drawn}
              layers={layers}
              lit={lit}
              onLit={setLit}
              large={large}
              onLayers={showLayers}
              onEnlarge={() => setLarge(true)}
              onGlyph={goGlyph}
              onClose={() => {
                setPanelOpen(false)
                store("panel", "closed")
              }}
            />
          </aside>
        )}
      </div>

      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4 text-muted-foreground tabular-nums">
        {list && !scanning && (
          <span>
            {filtered ? `${shown.length.toLocaleString("en")} of ${plural(list.glyphs.length, "glyph")}` : plural(list.glyphs.length, "glyph")}
            {!filtered && ` · ${list.glyphs.filter((g) => !g[1].length).length.toLocaleString("en")} without a code`}
          </span>
        )}
        {filtered && (
          <Button variant="invisible" className="-ml-3" onClick={clear}>
            <XIcon /> Clear the filters
          </Button>
        )}
      </footer>
    </div>
  )
}

/** The font shown, chosen among those of the folder, by family. */
export function FontPicker(props: { fonts: FontFile[]; font: FontFile; onPick: (id: number) => void }) {
  const families = [...new Set(props.fonts.map((f) => f.family))]
  return (
    <Select className="w-64 min-w-32 shrink" value={props.font.id} onChange={(e) => props.onPick(Number(e.target.value))} aria-label="Font" title={props.font.file}>
      {families.map((family) => (
        <optgroup key={family} label={family || "No family name"}>
          {props.fonts
            .filter((f) => f.family === family)
            .map((f) => (
              <option key={f.id} value={f.id}>
                {f.file}
              </option>
            ))}
        </optgroup>
      ))}
    </Select>
  )
}

/** The axes of a variable font: a slider and a number for each, and the named instances. */
export function Axes(props: { list: GlyphList; location: Record<string, number>; onLocation: (at: Record<string, number>) => void }) {
  const { list, location } = props
  const at = (tag: string, fallback: number) => location[tag] ?? fallback
  const instance = list.instances.findIndex((i) => list.axes.every((a) => i.at[a.tag] === at(a.tag, a.default)))
  return (
    <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-6 gap-y-1 border-b px-4 py-2">
      {list.instances.length > 0 && (
        <Select className="w-48" value={instance} onChange={(e) => props.onLocation(list.instances[Number(e.target.value)].at)} aria-label="Named instance">
          {instance < 0 && <option value={-1}>Not an instance</option>}
          {list.instances.map((x, i) => (
            <option key={i} value={i}>
              {x.name}
            </option>
          ))}
        </Select>
      )}
      {list.axes.map((a) => (
        <FormField key={a.tag} as="div" label={a.name} limits={`${a.min} to ${a.max}`} className="flex items-center gap-2" title={`${a.tag}, ${a.default} at first`}>
          <input
            type="range"
            aria-label={a.name}
            className="w-40 accent-accent-text"
            min={a.min}
            max={a.max}
            step={a.max - a.min > 20 ? 1 : 0.01}
            value={at(a.tag, a.default)}
            onChange={(e) => props.onLocation({ ...location, [a.tag]: Number(e.target.value) })}
          />
          <span className="w-16">
            <NumberField limits={{ kind: a.max - a.min > 20 ? "int" : "float", min: a.min, max: a.max }} value={at(a.tag, a.default)} aria-label={a.name} onChange={(v) => v !== null && props.onLocation({ ...location, [a.tag]: v })} />
          </span>
        </FormField>
      ))}
    </div>
  )
}

type Row = { top: number; title: string; count: number; ids?: undefined } | { top: number; ids: number[]; title?: undefined }

/** The grid: rows of cells of one size, so that its height is known before anything is drawn. */
function GlyphGrid(props: {
  fontId: number
  list: GlyphList
  groups: { title: string; ids: number[] }[]
  location: Record<string, number>
  gid: number | null
  onPick: (gid: number) => void
  onOpen: () => void
  onStep: (by: number) => void
}) {
  const { list, groups, location, gid } = props
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [scroll, setScroll] = useState(0)
  useLayoutEffect(() => {
    const el = box.current!
    const seen = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  const cols = Math.max(1, Math.floor((size.w - 32 + CELL.gap) / (CELL.w + CELL.gap)))
  const { rows, height } = useMemo(() => {
    const rows: Row[] = []
    let top = 0
    for (const g of groups) {
      if (g.title) {
        rows.push({ top, title: g.title, count: g.ids.length })
        top += CELL.header
      }
      top += CELL.gap
      for (let i = 0; i < g.ids.length; i += cols) {
        rows.push({ top, ids: g.ids.slice(i, i + cols) })
        top += CELL.h + CELL.gap
      }
    }
    return { rows, height: top }
  }, [groups, cols])
  const within = (from: number, to: number) => rows.filter((r) => r.top + CELL.h > from && r.top < to)
  const inSight = within(scroll, scroll + size.h)

  // The outlines, by glyph: those of the location before stay in sight until the new ones come.
  const paths = useRef({ at: location, got: new Map<number, [string, number]>(), old: new Map<number, [string, number]>() })
  if (paths.current.at !== location) paths.current = { at: location, got: new Map(), old: paths.current.got.size ? paths.current.got : paths.current.old }
  const asking = useRef(false)
  const [drawn, setDrawn] = useState(0)
  useEffect(() => {
    // One question at a time: while the page scrolls or an axis moves, the next one asks for what is in sight then.
    if (asking.current || !size.h) return
    const p = paths.current
    const missing = (list: Row[]) => list.flatMap((r) => r.ids ?? []).filter((i) => !p.got.has(i))
    const now = missing(inSight)
    const ask = now.length ? now : missing(within(scroll - size.h, scroll + size.h * 2))
    if (!ask.length) return
    asking.current = true
    api
      .glyphsPaths(props.fontId, ask, location)
      .then((found) => {
        // A font of 60,000 glyphs would fill the memory: past the limit, the ones asked first go (they are asked again in sight).
        for (const id of [...p.got.keys()].slice(0, Math.max(0, p.got.size + ask.length - KEPT))) p.got.delete(id)
        for (const [id, path] of Object.entries(found)) p.got.set(Number(id), path)
      })
      .catch(() => ask.forEach((i) => p.got.set(i, ["", 0])))
      .finally(() => {
        asking.current = false
        setDrawn((n) => n + 1)
      })
  }, [scroll, size, rows, location, drawn])

  // The glyph chosen stays in sight when the keys (or the panel) move it.
  const rowOf = useMemo(() => rows.find((r) => gid !== null && r.ids?.includes(gid)), [rows, gid])
  useLayoutEffect(() => {
    const el = box.current!
    if (!rowOf || !size.h) return
    const above = CELL.header + CELL.gap
    if (rowOf.top - above < el.scrollTop) el.scrollTop = rowOf.top - above
    else if (rowOf.top + CELL.h + CELL.gap > el.scrollTop + size.h) el.scrollTop = rowOf.top + CELL.h + CELL.gap - size.h
  }, [rowOf, size.h])
  // The title of the group in sight, over the grid.
  const title = [...rows].reverse().find((r): r is Extract<Row, { title: string }> => r.title !== undefined && r.top <= scroll)

  return (
    <div
      ref={box}
      tabIndex={0}
      role="grid"
      aria-label="Glyphs"
      aria-activedescendant={gid !== null ? `glyph-${gid}` : undefined}
      className="group/grid relative min-w-0 flex-1 overflow-y-auto outline-none"
      onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
      onKeyDown={(e) => {
        const page = Math.max(1, Math.floor(size.h / (CELL.h + CELL.gap))) * cols
        const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols, PageUp: -page, PageDown: page, Home: -Infinity, End: Infinity }[e.key]
        if (by !== undefined) props.onStep(by)
        else if (e.key === "Enter") props.onOpen()
        else return
        e.preventDefault()
      }}
    >
      {title && (
        <div className="sticky top-0 z-10 h-0">
          <GroupTitle title={title.title} count={title.count} />
        </div>
      )}
      <div role="presentation" className="relative" style={{ height }}>
        {inSight.map((r) =>
          r.ids ? (
            <div key={r.top} role="row" className="absolute left-4 flex" style={{ top: r.top, gap: CELL.gap }}>
              {r.ids.map((i) => (
                <Cell key={i} id={i} entry={list.glyphs[i]} path={paths.current.got.get(i) ?? paths.current.old.get(i)} list={list} chosen={i === gid} onPick={props.onPick} onOpen={props.onOpen} />
              ))}
            </div>
          ) : (
            <div key={`t${r.top}`} role="row" className="absolute inset-x-0" style={{ top: r.top }}>
              <GroupTitle title={r.title} count={r.count} />
            </div>
          ),
        )}
      </div>
    </div>
  )
}

/** The row of a group, as in the tables: grey, the name in semibold and its count. */
function GroupTitle(props: { title: string; count: number }) {
  return (
    <div role="rowheader" className="flex items-center gap-2 border-b bg-muted px-4" style={{ height: CELL.header }}>
      <span className="font-semibold">{props.title}</span>
      <span className="text-xs text-muted-foreground tabular-nums">{plural(props.count, "glyph")}</span>
    </div>
  )
}

function Cell(props: { id: number; entry: GlyphEntry; path?: [string, number]; list: GlyphList; chosen: boolean; onPick: (gid: number) => void; onOpen: () => void }) {
  const { entry, path, list, chosen } = props
  const w = CELL.w - 2
  const h = CELL.h - 26
  // The same size for every glyph; only one wider than its cell is drawn smaller.
  const tall = (list.ascent - list.descent) * 1.2
  const advance = path?.[1] ?? entry[2]
  const zoom = Math.max(1, (advance * 1.1) / ((tall * w) / h))
  const [vw, vh] = [((tall * w) / h) * zoom, tall * zoom]
  const codes = entry[1].map((c) => `U+${hex(c)}`).join(", ")
  return (
    <div
      id={`glyph-${props.id}`}
      role="gridcell"
      aria-selected={chosen}
      aria-label={`${entry[0]}${codes ? `, ${codes}` : ""}`}
      title={`${entry[0]}\n${codes || "Without a code"}`}
      className={cn("flex flex-col rounded-md border", chosen ? "border-primary bg-selection group-focus-visible/grid:outline-2 group-focus-visible/grid:outline-ring group-focus-visible/grid:outline-solid" : "border-border-muted hover:bg-accent")}
      style={{ width: CELL.w, height: CELL.h }}
      onClick={() => props.onPick(props.id)}
      onDoubleClick={props.onOpen}
    >
      <svg aria-hidden width={w} height={h} viewBox={`${(advance - vw) / 2} ${-(list.ascent + list.descent) / 2 - vh / 2} ${vw} ${vh}`} className="block fill-foreground">
        {path?.[0] && <path d={path[0]} transform="scale(1,-1)" />}
      </svg>
      <span className="truncate px-1.5 text-center text-xs leading-5 text-muted-foreground">{entry[0]}</span>
    </div>
  )
}

/** What the drawing shows: in the bar over the drawing, wherever it is (the panel, or the large glyph). */
function ShowMenu(props: { glyph: GlyphData; layers: Set<Layer>; onLayers: (layers: Set<Layer>) => void }) {
  const { layers } = props
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="invisible" size="sm" title="What the drawing shows">
          <EyeIcon /> Show <TriangleDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>In the drawing</DropdownMenuLabel>
        {LAYERS.filter((l) => l.id !== "hints" || props.glyph.stems).map((l) => (
          <DropdownMenuChoice
            key={l.id}
            multiple
            checked={layers.has(l.id)}
            onSelect={() => {
              const next = new Set(layers)
              if (!next.delete(l.id)) next.add(l.id)
              props.onLayers(next)
            }}
          >
            {l.title}
          </DropdownMenuChoice>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The glyph in the place of the grid: Esc or the button goes back, the arrows go to the ones next to it. */
function LargeGlyph(props: { list: GlyphList; glyph: GlyphData; place: number; total: number; layers: Set<Layer>; lit: number | null; onLayers: (layers: Set<Layer>) => void; onStep: (by: number) => void; onClose: () => void }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b bg-muted px-2">
        <Button variant="invisible" size="sm" title="Back to all the glyphs (Esc)" onClick={props.onClose}>
          <ChevronLeftIcon /> All glyphs
        </Button>
        <div className="flex-1" />
        {props.place >= 0 && (
          <span className="mr-2 text-xs text-muted-foreground tabular-nums">
            {(props.place + 1).toLocaleString("en")} of {props.total.toLocaleString("en")}
          </span>
        )}
        <Button variant="invisible" size="sm" disabled={props.place <= 0} title="The glyph before (Left arrow)" onClick={() => props.onStep(-1)}>
          <ChevronLeftIcon /> Previous
        </Button>
        <Button variant="invisible" size="sm" disabled={props.place >= props.total - 1} title="The glyph after (Right arrow)" onClick={() => props.onStep(1)}>
          Next <ChevronRightIcon />
        </Button>
        <ShowMenu glyph={props.glyph} layers={props.layers} onLayers={props.onLayers} />
      </div>
      <GlyphDrawing glyph={props.glyph} list={props.list} layers={props.layers} lit={props.lit} zoom className="min-h-0 flex-1" />
    </div>
  )
}

/** The glyph chosen: its drawing (unless it is the whole page) and what the font says of it. */
function GlyphPanel(props: {
  list: GlyphList
  glyph: GlyphData
  layers: Set<Layer>
  large: boolean
  lit: number | null
  onLit: (component: number | null) => void
  onLayers: (layers: Set<Layer>) => void
  onEnlarge: () => void
  onGlyph: (gid: number) => void
  onClose: () => void
}) {
  const { list, glyph: g, layers } = props
  const entry = list.glyphs[g.gid]
  const { lit, onLit: setLit } = props
  const contours = contoursOf(g)
  const points = contours.flatMap((c) => c.points)
  const place = g.components.length > 0 ? "Those of the components" : ""
  const on = points.filter((p) => p[2]).length
  return (
    <>
      <div className="flex h-10 shrink-0 items-center gap-1 border-b bg-muted pr-1 pl-4">
        <h2 className="min-w-0 flex-1 truncate font-semibold select-text" title={entry[0]}>
          {entry[0]}
        </h2>
        {!props.large && <ShowMenu glyph={g} layers={layers} onLayers={props.onLayers} />}
        {!props.large && (
          <Button variant="invisible" size="sm" className="px-1.5" aria-label="Enlarge the glyph" title="Enlarge the glyph (Enter, or double click)" onClick={props.onEnlarge}>
            <ScreenFullIcon />
          </Button>
        )}
        <Button variant="invisible" size="sm" className="px-1.5" aria-label="Close the details" title="Close the details" onClick={props.onClose}>
          <XIcon />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!props.large && <GlyphDrawing glyph={g} list={list} layers={layers} lit={lit} onEnlarge={props.onEnlarge} className="h-80 border-b" />}
        <Lines
          title="Glyph"
          lines={[
            ["Index", String(g.gid), "Glyph ID"],
            ...(g.names.length ? g.names.map(([c, name]): Line => ["Character", `U+${hex(c)}${name ? ` ${name}` : ""}`, "cmap"]) : [["Character", "None", "cmap"] as Line]),
            ["Width", String(g.width), "hmtx"],
            ...(g.bounds
              ? ([
                  ["Left margin", String(g.bounds[0]), "From the origin to the outline"],
                  ["Right margin", String(Math.round((g.width - g.bounds[2]) * 100) / 100), "From the outline to the width"],
                  ["Bounding box", `${g.bounds[0]}, ${g.bounds[1]} to ${g.bounds[2]}, ${g.bounds[3]}`, "x and y, lowest and highest"],
                ] as Line[])
              : [["Outline", "Empty", ""] as Line]),
            ...(points.length ? ([["Contours", String(contours.length), place], ["Points", `${points.length} (${on} on the curve, ${points.length - on} off)`, place]] as Line[]) : []),
          ]}
        />
        {g.components.length > 0 && (
          <Block title="Components" count={g.components.length}>
            {g.components.map((c, i) => (
              <button
                key={i}
                className="flex h-8 w-full items-center gap-3 px-4 text-left outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid"
                title={`Go to ${c.name}`}
                onPointerEnter={() => setLit(i)}
                onPointerLeave={() => setLit(null)}
                onClick={() => {
                  setLit(null)
                  props.onGlyph(c.gid)
                }}
              >
                <span className="min-w-0 flex-1 truncate text-accent-text">{c.name}</span>
                <span className="text-muted-foreground tabular-nums">{moved(c.at)}</span>
              </button>
            ))}
          </Block>
        )}
        {g.features.length > 0 && <Lines title="Given by the features" count={g.features.length} lines={g.features.slice(0, 40).map(([tag, from]) => [tag, `from ${from}`, "GSUB"])} />}
        {g.anchors.length > 0 && <Lines title="Anchors" count={g.anchors.length} lines={g.anchors.map((a) => [a.name.startsWith("mark") ? "As a mark" : "For a mark", `${a.x}, ${a.y}`, `GPOS: ${a.name}`])} />}
        {g.used_by.length > 0 && (
          <Block title="Used in" count={g.used_by.length}>
            <div className="flex flex-wrap gap-x-3 gap-y-1 px-4 py-1">
              {g.used_by.slice(0, 60).map(([id, name]) => (
                <button key={id} className="rounded-sm text-accent-text outline-none hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring" onClick={() => props.onGlyph(id)}>
                  {name}
                </button>
              ))}
              {g.used_by.length > 60 && <span className="text-muted-foreground">and {g.used_by.length - 60} more</span>}
            </div>
          </Block>
        )}
      </div>
    </>
  )
}

/** Where a component goes: how much it is moved, and that it is turned or scaled. */
function moved([a, b, c, d, x, y]: number[]) {
  const plain = a === 1 && b === 0 && c === 0 && d === 1
  return `${x}, ${y}${plain ? "" : " · transformed"}`
}

type Line = [label: string, value: string, hint: string]
function Lines(props: { title: string; count?: number; lines: Line[] }) {
  return (
    <Block title={props.title} count={props.count}>
      <dl>
        {props.lines.map(([label, value, hint], i) => (
          <div key={i} className="flex gap-3 px-4 py-1" title={hint || undefined}>
            <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
            <dd className="min-w-0 flex-1 break-words tabular-nums select-text">{value}</dd>
          </div>
        ))}
      </dl>
    </Block>
  )
}

/** A section of the panel, as those of Values: a click on its title closes it. */
function Block(props: { title: string; count?: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <section className="border-b">
      <div className="flex h-10 items-center px-2">
        <button className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left font-semibold hover:bg-accent" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? <ChevronDownIcon className="text-muted-foreground" /> : <ChevronRightIcon className="text-muted-foreground" />}
          {props.title}
          {props.count !== undefined && <Counter className="ml-1">{props.count}</Counter>}
        </button>
      </div>
      {open && <div className="pb-2">{props.children}</div>}
    </section>
  )
}
