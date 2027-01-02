import { useMemo, useState, type ReactNode } from "react"
import { AlertIcon, SidebarCollapseIcon, SyncIcon, XIcon } from "@primer/octicons-react"
import { FontCell, FontTable, useFontTable, type FontGroup } from "@/components/font-table"
import { GroupTitle, groupName, type FontSelection } from "@/components/font-view"
import { Toolbar } from "@/components/toolbar"
import { OtfHintingIcon } from "@/components/tool-icons"
import { Button } from "@/components/ui/button"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { plural } from "@/tools/features/common"
import type { StemhistFont, StemsZone } from "./api"
import { hintsText } from "./hints"
import { columnsIn, flatOf, widthsOf, widthsIn, zoneColumns, zoneText, type EndsOf } from "./stems"

export type Tab = "stems" | "zones" | "hints"
export const TABS = [
  { value: "stems", label: "Stems" },
  { value: "zones", label: "Zones" },
  { value: "hints", label: "Hints" },
] as const
/** What the list and the table of Compare show of the fonts. */
export type FontsProps = {
  fonts: StemhistFont[]
  /** The fonts selected and the one shown. */
  selection: FontSelection
  tab: Tab
  ends: EndsOf
  /** What waits for Write, and what can't be written. */
  changed: Set<number>
  wrong: Map<number, string>
  /** The height looked at in the font shown: its zone is in bold in every font. */
  height: number | null
  onRecalculate: () => void
  /** The fonts are being measured or written. */
  running: boolean
}

export const LIST = { width: 360, min: 300, max: 620 }
const WIDTH = "fontthings.stems.list-width"
const VALUES = "fontthings.stems.list-values"
/** What a row has besides its values: the check box, the padding, a scroll bar. */
const BESIDE = 40 + 12 + 12 + 14
/** The width of a zone in the list. */
const ZONE = 34
const MORE = 30

/** The fonts of each family, as the groups of the other tools. */
export function familiesOf(fonts: StemhistFont[]): FontGroup<StemhistFont>[] {
  const by = new Map<string, StemhistFont[]>()
  for (const f of fonts) by.set(f.family, [...(by.get(f.family) ?? []), f])
  return [...by].map(([key, fonts]) => {
    const name = groupName(key, "family", "")
    return { key, fonts, label: `Select ${name}`, title: <GroupTitle name={name} by="family" />, note: plural(fonts.length, "font") }
  })
}

/** The file of a font, with what waits for Write and what is wrong. */
export function FileName({ font, changed, wrong, tip }: { font: { file: string }; changed: boolean; wrong?: string; /** What the tooltip says after the file. */ tip?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="truncate" title={tip ? `${font.file}\n${tip}` : font.file}>
        {font.file}
      </span>
      {changed && <span className="size-2 shrink-0 rounded-full bg-primary" role="img" aria-label="Waits for Write" title="Its changes wait for Write" />}
      {wrong && (
        <span role="img" aria-label="Can't be written" title={wrong} className="shrink-0">
          <AlertIcon className="text-attention" />
        </span>
      )}
    </span>
  )
}

/** How many fonts are selected, with what takes the selection back; with none, how many there are. */
export function CountOf({ table }: { table: { selectedIds: number[]; all: unknown[]; clear: () => void } }) {
  const n = table.selectedIds.length
  if (!n) return <span className="font-semibold whitespace-nowrap">{plural(table.all.length, "font")}</span>
  return (
    <span className="flex items-center font-semibold whitespace-nowrap">
      {n} selected
      <Button variant="invisible" size="sm" className="ml-0.5 px-1.5" aria-label="Clear the selection" title="Clear the selection (Esc)" onClick={table.clear}>
        <XIcon />
      </Button>
    </span>
  )
}

/** The command on several fonts, for what is in sight: measures them again, or changes their hints. In the bar of the list, in that of the font when the list is closed, in that of Compare. */
export function SeveralButton(props: { tab: Tab; selected: number; running: boolean; onClick: () => void }) {
  const what = props.selected ? `the ${plural(props.selected, "font")} selected` : "all the fonts, or only those selected"
  const Icon = props.tab === "hints" ? OtfHintingIcon : SyncIcon
  const label = props.tab === "hints" ? "Change hints…" : "Recalculate…"
  return (
    // The icon is only for when the words don't fit, after Undo and Redo have lost theirs.
    <Button className="fit-2:px-2" disabled={props.running} aria-label={label} title={props.tab === "hints" ? `Change hints: new ones, fixed or removed, in ${what}` : `Recalculate: measure again ${what}`} onClick={props.onClick}>
      <Icon className="hidden fit-2:block" /> <span className="fit-2:hidden">{label}</span>
    </Button>
  )
}

/** The fonts always in sight. Their values, the stems or the flat edge of the zones, are under each file when asked, and else in its tooltip. */
export function FontsList(props: FontsProps & { onClose: () => void }) {
  const { fonts, selection, tab, ends, height } = props
  const [width, setWidth] = usePanelWidth(WIDTH, LIST)
  const [withValues, setWithValues] = useState(() => localStorage.getItem(VALUES) === "1")
  const showValues = (on: boolean) => {
    localStorage.setItem(VALUES, on ? "1" : "0")
    setWithValues(on)
  }
  const table = useFontTable({ all: fonts, rows: fonts, selection })
  const groups = useMemo(() => familiesOf(fonts), [fonts])
  const room = width - BESIDE
  // The zones of a family are one under the other: each family has its own.
  const zones = useMemo(() => {
    const of = new Map<number, { cells: (StemsZone | undefined)[]; more: number; bold: number }>()
    if (tab !== "zones" || !withValues) return of
    for (const g of groups) {
      const all = zoneColumns(g.fonts, ends)
      const shown = columnsIn(all, Math.floor((all.length * ZONE <= room ? room : room - MORE) / ZONE))
      const bold = shown.findIndex((c) => {
        const z = selection.focusId === null ? undefined : c.zones.get(selection.focusId)
        return z && height !== null && z.low <= height && height <= z.high
      })
      for (const f of g.fonts) {
        const cells = shown.map((c) => c.zones.get(f.id))
        of.set(f.id, { cells, bold, more: f.values.zones.length - cells.filter(Boolean).length })
      }
    }
    return of
  }, [groups, ends, tab, withValues, room, selection.focusId, height])

  const values = (f: StemhistFont): ReactNode => {
    const v = f.values
    if (tab === "hints") return inWords(f, tab)
    if (tab === "zones") {
      const mine = zones.get(f.id)
      if (!v.zones.length || !mine) return "No zones"
      return (
        <span className="flex" title={inWords(f, tab)}>
          {mine.cells.map((z, i) => (
            <span key={i} className={i === mine.bold ? "font-semibold text-foreground" : undefined} style={{ width: ZONE, textAlign: "right" }}>
              {z && flatOf(z)}
            </span>
          ))}
          {mine.more > 0 && <span className="pl-2">+{mine.more}</span>}
        </span>
      )
    }
    if (!widthsOf(v, "h").length && !widthsOf(v, "v").length) return "No stems"
    return (
      <span className="grid grid-cols-2 gap-2">
        {(["h", "v"] as const).map((way) => (
          <Widths key={way} way={way} all={widthsOf(v, way)} std={v[`std_${way}`]} room={(room - 8) / 2 - 16} />
        ))}
      </span>
    )
  }

  return (
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-r" style={{ width }} aria-label="Fonts">
      <PanelResizer right sizes={LIST} width={width} onResize={setWidth} />
      <Toolbar className="px-2">
        <Button variant="invisible" className="px-2" aria-label="Hide the list of the fonts" title="Hide the list of the fonts" onClick={props.onClose}>
          <SidebarCollapseIcon />
        </Button>
        <CountOf table={table} />
        <div className="flex-1" />
        <SeveralButton tab={tab} selected={table.selectedIds.length} running={props.running} onClick={props.onRecalculate} />
      </Toolbar>
      <FontTable
        table={table}
        groups={groups}
        tall={withValues}
        titlesStay
        widthsKey="fontthings.stems.list-columns"
        columns={[
          {
            id: "file",
            width: 200,
            end: true,
            title: "File",
            option: (
              <ToggleSwitch className="ml-auto" checked={withValues} title={tab === "hints" ? "Under each file, its hints and what Write does to them" : tab === "zones" ? "Under each file, the flat edge of its zones" : "Under each file, its stem widths: the standard ones in bold"} onCheckedChange={showValues}>
                Values
              </ToggleSwitch>
            ),
          },
        ]}
        cells={(f) => (
          <FontCell header className="grid min-w-0 gap-0.5 px-3">
            <FileName font={f} changed={props.changed.has(f.id)} wrong={props.wrong.get(f.id)} tip={withValues ? undefined : inWords(f, tab)} />
            {withValues && <span className="overflow-hidden text-xs whitespace-nowrap text-muted-foreground tabular-nums">{values(f)}</span>}
          </FontCell>
        )}
        empty={null}
      />
    </aside>
  )
}

const stemsInWords = (way: "h" | "v", all: number[]) => `${way === "h" ? "Horizontal" : "Vertical"} stems: ${all.join(", ") || "none"}`

/** The values of a font, for a tooltip. */
function inWords(f: StemhistFont, tab: Tab): string {
  const v = f.values
  if (tab === "hints") {
    const { now, after } = hintsText(f)
    return f.hints === "keep" ? now : `${now} → ${after.toLowerCase()}`
  }
  if (tab === "stems") return (["h", "v"] as const).map((way) => stemsInWords(way, widthsOf(v, way))).join("\n")
  return v.zones.length ? `Zones: ${[...v.zones].sort((a, b) => a.low - b.low).map(zoneText).join(" · ")}` : "No zones"
}

/** The widths of a font one way, the standard one in bold. */
function Widths(props: { way: "h" | "v"; all: number[]; std: number | null; room: number }) {
  const { shown, more } = widthsIn(props.all, props.std, props.room)
  return (
    <span className="flex gap-1.5" title={stemsInWords(props.way, props.all)}>
      {props.way.toUpperCase()}
      {shown.map((w) => (
        <span key={w} className={w === props.std ? "font-semibold text-foreground" : undefined}>
          {w}
        </span>
      ))}
      {!shown.length && "–"}
      {more > 0 && <span>+{more}</span>}
    </span>
  )
}
