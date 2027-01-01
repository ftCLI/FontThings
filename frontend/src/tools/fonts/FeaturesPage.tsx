import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ArrowRightIcon, ChevronLeftIcon, ChevronRightIcon, SidebarCollapseIcon, XIcon } from "@primer/octicons-react"
import { useFontView } from "@/components/font-view"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { Select } from "@/components/ui/select"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { Toolbar } from "@/components/toolbar"
import { api, type FeatureExample, type FeatureExamples, type FeatureText, type FeatureView, type Folder, type GlyphList, type TextDrawing, type ViewedFeature } from "@/lib/api"
import { cn } from "@/lib/utils"
import { languageName, titleOf } from "@/tools/features/common"
import type { ToolId } from "@/tools"
import { Axes } from "@/tools/fonts/GlyphsPage"
import { FontPicker } from "@/components/font-picker"

/** The groups of the list, by what a feature is for; what no group has is in the last one. */
const GROUPS: { title: string; tags: RegExp }[] = [
  { title: "Ligatures and contexts", tags: /^(liga|clig|dlig|hlig|rlig|calt|rclt)$/ },
  { title: "Capitals and small caps", tags: /^(smcp|c2sc|pcap|c2pc|unic|case|titl|cpsp)$/ },
  { title: "Figures", tags: /^(lnum|onum|pnum|tnum|zero|frac|afrc|numr|dnom|sups|subs|sinf|ordn|mgrk)$/ },
  { title: "Stylistic sets and variants", tags: /^(ss\d\d|cv\d\d|salt|swsh|cswh|hist|ornm|nalt|aalt)$/ },
  { title: "Spacing and marks", tags: /^(kern|mark|mkmk|abvm|blwm|curs|dist)$/ },
  { title: "Languages and scripts", tags: /./ },
]
/** How many examples of a feature are read for its row, and for the panel. */
const [IN_ROW, IN_PANEL] = [14, 160]
/** The size the examples of a row are drawn at. */
const SIZE = 26
const NOWHERE: Record<string, number> = {}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const widthOf = (d: TextDrawing, size: number) => (Math.max(d.width, d.upm * 0.3) * size) / d.upm
/** Only the space changes: the number says it better than the drawing. */
const onlyWider = (x: FeatureExample) => x.wider !== 0 && x.before.ids.join() === x.after.ids.join()
const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`)

/** A text as the font shapes it. */
function Shaped(props: { d: TextDrawing; size: number; className?: string }) {
  const { d, size } = props
  return (
    <svg aria-hidden width={widthOf(d, size)} height={size * 1.5} viewBox={`0 ${-d.upm * 1.08} ${Math.max(d.width, d.upm * 0.3)} ${d.upm * 1.5}`} className={cn("block shrink-0 overflow-visible fill-foreground", props.className)}>
      {d.glyphs.map(([path, x, y], i) => (
        <path key={i} d={path} transform={`translate(${x} ${-y}) scale(1 -1)`} />
      ))}
    </svg>
  )
}

/** A text without a feature, in grey, and with it. */
function Change(props: { before: TextDrawing; after: TextDrawing; size: number; note?: ReactNode }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      <Shaped d={props.before} size={props.size} className="fill-muted-foreground" />
      <ArrowRightIcon size={12} className="shrink-0 text-muted-foreground" />
      <Shaped d={props.after} size={props.size} />
      {props.note}
    </span>
  )
}

const Wider = ({ x }: { x: FeatureExample }) => <span className="text-xs text-muted-foreground tabular-nums">{signed(x.wider)}</span>

/**
 * What each feature of a font does, to look at: some texts it changes in this font, or a text
 * typed, with the features chosen on. Nothing here changes the font.
 */
export function FeaturesPage(props: { folder: Folder; onGo: (to: { tool: ToolId; page?: string; focus?: string }) => void; mode: ReactNode }) {
  const view = useFontView()
  const fonts = props.folder.fonts
  const font = fonts.find((f) => f.id === view.focusId) ?? fonts[0] ?? null
  const fontId = font?.id ?? null
  const [read, setRead] = useState<{ font: number; list: GlyphList; view: FeatureView } | null>(null)
  const now = read && read.font === fontId ? read : null
  const [error, setError] = useState<string | null>(null)
  const [location, setLocation] = useState<Record<string, number>>(NOWHERE)
  const [examples, setExamples] = useState<Record<string, FeatureExamples>>({})
  const [tag, setTag] = useState<string | null>(null)
  const [text, setText] = useState("")
  /** What was turned on or off by hand; the others are as an application has them. */
  const [turned, setTurned] = useState<Record<string, boolean>>({})
  const [language, setLanguage] = useState("")
  const [typed, setTyped] = useState<FeatureText | null>(null)
  const [only, setOnly] = useState(false)
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("fontthings.feature-view.panel") !== "closed")
  const [width, setWidth] = usePanelWidth("fontthings.feature-view.panel-width")
  const showPanel = (open: boolean) => {
    setPanelOpen(open)
    localStorage.setItem("fontthings.feature-view.panel", open ? "open" : "closed")
  }

  useEffect(() => {
    if (fontId === null) return
    let live = true
    setError(null)
    setLocation(NOWHERE)
    setLanguage("")
    setExamples({})
    Promise.all([api.glyphsList(fontId), api.featureView(fontId)]).then(
      ([list, view]) => live && setRead({ font: fontId, list, view }),
      (e) => live && setError(message(e)),
    )
    return () => {
      live = false
    }
  }, [fontId])

  // The examples, a few features at a time: the first rows come at once.
  useEffect(() => {
    if (!now) return
    let live = true
    const tags = now.view.features.map((f) => f.tag)
    const next = async (kept: Record<string, FeatureExamples>) => {
      for (let i = 0; live && i < tags.length; i += 12) {
        const found = await api.featureExamples(now.font, tags.slice(i, i + 12), location, IN_ROW)
        kept = { ...kept, ...Object.fromEntries(found.map((x) => [x.tag, x])) }
        if (live) setExamples(kept)
      }
    }
    next({}).catch((e) => live && setError(message(e)))
    return () => {
      live = false
    }
  }, [now, location])

  const features = now?.view.features ?? []
  const isOn = (f: ViewedFeature) => turned[f.tag] ?? f.auto
  const on = features.filter(isOn).map((f) => f.tag)
  const sample = text.trim() ? text : ""
  const key = on.join()
  useEffect(() => {
    if (!now || !sample) return setTyped(null)
    let live = true
    api.featureText(now.font, sample, key ? key.split(",") : [], language, location).then(
      (t) => live && setTyped(t),
      (e) => live && setError(message(e)),
    )
    return () => {
      live = false
    }
  }, [now, sample, key, language, location])

  const groups = useMemo(() => {
    // Those an application applies by itself come first.
    const left = [...features].sort((a, b) => Number(b.auto) - Number(a.auto))
    return GROUPS.map(({ title, tags }) => ({ title, features: left.filter((f) => GROUPS.find((g) => g.tags.test(f.tag))!.title === title && (!only || !sample || typed?.changes[f.tag])) })).filter((g) => g.features.length)
  }, [features, only, sample, typed])
  const order = groups.flatMap((g) => g.features)
  const shown = order.find((f) => f.tag === tag) ?? order[0] ?? null
  const step = (by: number) => {
    const next = order[Math.min(order.length - 1, Math.max(0, order.indexOf(shown!) + by))]
    if (!next) return
    setTag(next.tag)
    document.getElementById(`feature-${next.tag}`)?.scrollIntoView({ block: "nearest" })
  }

  if (!font) return <p className="px-4 py-6 text-muted-foreground">No fonts in this folder.</p>
  const at = fonts.indexOf(font)
  const changing = typed ? Object.keys(typed.changes).length : 0
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar>
        {props.mode}
        <FontPicker fonts={fonts} font={font} onPick={view.setFocusId} />
        <div className="-ml-1 flex">
          <Button variant="invisible" className="px-2" disabled={at === 0} aria-label="Previous font" title="Previous font" onClick={() => view.setFocusId(fonts[at - 1].id)}>
            <ChevronLeftIcon />
          </Button>
          <Button variant="invisible" className="px-2" disabled={at === fonts.length - 1} aria-label="Next font" title="Next font" onClick={() => view.setFocusId(fonts[at + 1].id)}>
            <ChevronRightIcon />
          </Button>
        </div>
        <Input className="w-80 min-w-28 shrink" placeholder="Type a text to try the features" value={text} onChange={(e) => setText(e.target.value)} aria-label="Text to try the features" />
        <div className="flex-1" />
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} title="What the feature chosen changes" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="fit-2:hidden">Details</span>
        </Button>
      </Toolbar>
      {now && now.list.axes.length > 0 && <Axes list={now.list} location={location} onLocation={setLocation} />}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {sample && now && (
            <section className="shrink-0 border-b" aria-label="The text">
              <div className="flex h-12 items-center gap-3 px-4">
                <span className="truncate text-muted-foreground">{typed ? `${plural(changing, "feature changes", "features change")} this text` : "Drawing…"}</span>
                <div className="flex-1" />
                {Object.keys(turned).length > 0 && (
                  <Button variant="invisible" title="Only the features an application applies by itself" onClick={() => setTurned({})}>
                    Back to the usual ones
                  </Button>
                )}
                <ToggleSwitch checked={only} onCheckedChange={setOnly}>
                  Only changed
                </ToggleSwitch>
                {now.view.languages.length > 0 && (
                  <Select className="w-48 min-w-24 shrink" value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language of the text">
                    <option value="">No language</option>
                    {now.view.languages.map((l) => (
                      <option key={l.key} value={l.key}>
                        {languageName(l)}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
              <div className="overflow-x-auto px-4 pb-4" title={typed?.names.join(" ")}>
                {typed && <Shaped d={typed.drawn} size={56} />}
              </div>
            </section>
          )}
          {error ? (
            <p className="px-4 py-6 text-destructive select-text">{error}</p>
          ) : !now ? (
            <p className="px-4 py-6 text-muted-foreground">Reading the features…</p>
          ) : !features.length ? (
            <p className="px-4 py-6 text-muted-foreground">{font.file} has no features.</p>
          ) : (
            <div
              tabIndex={0}
              role="grid"
              aria-label="Features"
              aria-activedescendant={shown ? `feature-${shown.tag}` : undefined}
              className="group/grid min-h-0 flex-1 overflow-y-auto outline-none"
              onKeyDown={(e) => {
                const by = { ArrowUp: -1, ArrowDown: 1, Home: -Infinity, End: Infinity }[e.key]
                if (by !== undefined) step(by)
                else if (e.key === "Enter") showPanel(true)
                else if (e.key === " " && sample && shown && e.target === e.currentTarget) setTurned({ ...turned, [shown.tag]: !isOn(shown) })
                else return
                e.preventDefault()
              }}
            >
              {groups.map((g) => (
                <div key={g.title} role="rowgroup">
                  <div role="row" className="sticky top-0 z-10 flex h-9 items-center gap-2 border-b bg-muted px-4">
                    <span role="rowheader" className="font-semibold">
                      {g.title}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">{plural(g.features.length, "feature")}</span>
                  </div>
                  {g.features.map((f) => (
                    <Row
                      key={f.tag}
                      feature={f}
                      examples={examples[f.tag]}
                      typed={sample ? (typed?.changes[f.tag] ?? null) : undefined}
                      on={isOn(f)}
                      onTurn={(v) => setTurned({ ...turned, [f.tag]: v })}
                      current={f === shown}
                      onPick={() => setTag(f.tag)}
                    />
                  ))}
                </div>
              ))}
              {!groups.length && <p className="px-4 py-6 text-muted-foreground">No feature changes this text.</p>}
            </div>
          )}
        </div>
        {panelOpen && now && shown && (
          <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label="Feature details">
            <PanelResizer width={width} onResize={setWidth} />
            <FeaturePanel key={`${now.font} ${shown.tag}`} font={now.font} feature={shown} names={now.list.glyphs.map((g) => g[0])} location={location} onGo={props.onGo} onClose={() => showPanel(false)} />
          </aside>
        )}
      </div>
      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4 text-muted-foreground tabular-nums">{now && <span>{plural(features.length, "feature")}</span>}</footer>
    </div>
  )
}

/** A feature: its tag, its name and some of what it changes, or what it does to the text typed. */
function Row(props: { feature: ViewedFeature; examples?: FeatureExamples; typed?: { before: TextDrawing; after: TextDrawing } | null; on: boolean; onTurn: (on: boolean) => void; current: boolean; onPick: () => void }) {
  const { feature: f, examples, typed } = props
  const trying = typed !== undefined
  const off = trying ? !typed : examples?.count === 0
  return (
    <div
      id={`feature-${f.tag}`}
      role="row"
      aria-selected={props.current}
      className={cn(
        "flex min-h-14 cursor-default items-center gap-3 border-b px-4",
        props.current ? "bg-selection shadow-[inset_3px_0_0_var(--primary)] group-focus-visible/grid:outline-2 group-focus-visible/grid:-outline-offset-2 group-focus-visible/grid:outline-ring group-focus-visible/grid:outline-solid" : "hover:bg-accent",
      )}
      onClick={props.onPick}
    >
      {trying && (
        <span role="gridcell" className="flex" onClick={(e) => e.stopPropagation()}>
          <Checkbox checked={props.on} onCheckedChange={(v) => props.onTurn(v === true)} aria-label={`${f.tag} in the text`} tabIndex={-1} />
        </span>
      )}
      <span role="gridcell" className={cn("w-10 shrink-0 font-mono text-xs", off && "text-muted-foreground")}>
        {f.tag}
      </span>
      <span role="rowheader" className={cn("w-48 shrink-0", off && "text-muted-foreground")}>
        <span className="block truncate" title={f.name || titleOf(f.tag)}>
          {f.name || titleOf(f.tag)}
        </span>
        {f.name && <span className="block truncate text-xs text-muted-foreground">{titleOf(f.tag)}</span>}
      </span>
      <span role="gridcell" className="flex min-w-0 flex-1 items-center overflow-hidden">
        {trying ? (
          typed ? (
            <Whole d={typed.after} />
          ) : (
            <span className="text-muted-foreground">Nothing in this text</span>
          )
        ) : !examples ? null : examples.count ? (
          <Fitting items={examples.items} />
        ) : (
          <span className="truncate text-muted-foreground">{examples.uncoded ? `Only ${plural(examples.uncoded, "glyph")} that other features give` : "No character or pair found that it changes"}</span>
        )}
      </span>
      {!trying && examples && examples.count > 0 && (
        <span role="gridcell" className="shrink-0 text-xs text-muted-foreground tabular-nums" title="Characters, combinations or pairs it changes">
          {examples.count.toLocaleString("en")}
        </span>
      )}
    </div>
  )
}

/** The text typed as the feature has it, smaller when it is longer than the row. */
function Whole({ d }: { d: TextDrawing }) {
  return (
    <svg aria-hidden viewBox={`0 ${-d.upm * 1.08} ${Math.max(d.width, 1)} ${d.upm * 1.5}`} preserveAspectRatio="xMinYMid meet" className="block h-10 max-w-full fill-foreground" style={{ width: widthOf(d, 28) }}>
      {d.glyphs.map(([path, x, y], i) => (
        <path key={i} d={path} transform={`translate(${x} ${-y}) scale(1 -1)`} />
      ))}
    </svg>
  )
}

/** The examples that fit in the row, each whole. */
function Fitting({ items }: { items: FeatureExample[] }) {
  const box = useRef<HTMLSpanElement>(null)
  const [room, setRoom] = useState(0)
  useLayoutEffect(() => {
    const el = box.current!
    const seen = new ResizeObserver(() => setRoom(el.clientWidth))
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  let used = 0
  const fit = items.filter((x, i) => {
    const w = onlyWider(x) ? widthOf(x.after, SIZE) + 40 : widthOf(x.before, SIZE) + widthOf(x.after, SIZE) + 24
    used += w + (i ? 28 : 0)
    return used <= room || i === 0
  })
  return (
    <span ref={box} className="flex w-full items-center gap-7 overflow-hidden">
      {room > 0 &&
        fit.map((x, i) =>
          onlyWider(x) ? (
            <span key={i} className="inline-flex shrink-0 items-center gap-1.5">
              <Shaped d={x.after} size={SIZE} /> <Wider x={x} />
            </span>
          ) : (
            <Change key={i} before={x.before} after={x.after} size={SIZE} />
          ),
        )}
    </span>
  )
}

/** The feature chosen: what the font says of it, and all that it changes. */
function FeaturePanel(props: { font: number; feature: ViewedFeature; names: string[]; location: Record<string, number>; onGo: (to: { tool: ToolId; page?: string; focus?: string }) => void; onClose: () => void }) {
  const { feature: f, names } = props
  const [all, setAll] = useState<FeatureExamples | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    api.featureExamples(props.font, [f.tag], props.location, IN_PANEL).then(
      ([x]) => live && setAll(x),
      (e) => live && setError(message(e)),
    )
    return () => {
      live = false
    }
  }, [props.font, f.tag, props.location])
  const lines: [string, string, string][] = [
    ["Applied", f.auto ? "By itself, in every text" : "Only when it is turned on", ""],
    ["What it does", f.tables.map((t) => (t === "GSUB" ? "Changes the glyphs" : "Moves the glyphs")).join(", "), f.tables.join(", ")],
    ...(f.name ? ([["Name in the font", f.name, "FeatureParams"]] as [string, string, string][]) : []),
    ...(all?.languages.length ? ([["Languages", all.languages.map(languageName).join(", "), "The languages with changes of their own"]] as [string, string, string][]) : []),
    ...(all?.uncoded ? ([["Also takes", `${plural(all.uncoded, "glyph")} without a character, that other features give`, ""]] as [string, string, string][]) : []),
    ...(all?.count && f.tables.includes("GPOS") ? ([["Looked for in", "The most common letters, signs and accents, not in every pair", ""]] as [string, string, string][]) : []),
  ]
  return (
    <>
      <div className="flex h-10 shrink-0 items-center gap-2 border-b bg-muted pr-1 pl-4">
        <h2 className="min-w-0 truncate font-semibold select-text">{titleOf(f.tag)}</h2>
        <Badge variant="secondary" className="font-mono">
          {f.tag}
        </Badge>
        <div className="flex-1" />
        <Button variant="invisible" size="sm" className="px-1.5" aria-label="Close the details" title="Close the details" onClick={props.onClose}>
          <XIcon />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <dl className="border-b py-2">
          {lines.map(([label, value, hint]) => (
            <div key={label} className="flex gap-3 px-4 py-1" title={hint || undefined}>
              <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
              <dd className="min-w-0 flex-1 break-words select-text">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex h-10 items-center gap-2 px-4">
          <h3 className="font-semibold">What it changes</h3>
          {all && <span className="text-xs text-muted-foreground tabular-nums">{all.count > all.items.length ? `${all.items.length} of ${all.count.toLocaleString("en")}` : all.count.toLocaleString("en")}</span>}
        </div>
        <div className="flex flex-wrap gap-2 px-4 pb-4">
          {error && <p className="text-destructive select-text">{error}</p>}
          {all?.items.map((x, i) => {
            const glyph = x.after.ids.find((id) => !x.before.ids.includes(id)) ?? x.after.ids[0]
            return (
              <button
                key={i}
                className="flex h-14 items-center gap-1.5 rounded-md border px-2.5 outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid"
                title={`${x.before.ids.map((id) => names[id]).join(" ")} → ${onlyWider(x) ? `${signed(x.wider)} units` : x.after.ids.map((id) => names[id]).join(" ")}${x.language ? `\nIn ${languageName(x.language)}` : ""}\nClick: ${names[glyph]} in Glyphs`}
                onClick={() => props.onGo({ tool: "fonts", page: "glyphs", focus: names[glyph] })}
              >
                <Change before={x.before} after={x.after} size={24} note={onlyWider(x) ? <Wider x={x} /> : undefined} />
              </button>
            )
          })}
          {all && !all.items.length && <p className="text-muted-foreground">{all.uncoded ? "Only glyphs that other features give: turn those on in a text to see it." : "No character or pair of this font was found that it changes."}</p>}
        </div>
      </div>
    </>
  )
}
