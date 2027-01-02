import { useEffect, useMemo, type ReactNode } from "react"
import { FontCell, FontTable, useFontTable, type FontColumn } from "@/components/font-table"
import { Toolbar } from "@/components/toolbar"
import { Button } from "@/components/ui/button"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { cn } from "@/lib/utils"
import type { StemhistFont } from "./api"
import { CountOf, familiesOf, FileName, type FontsProps, type Tab } from "./FontsList"
import { widthsOf, zoneColumns, zoneText } from "./stems"

const WAYS = [
  { way: "h", title: "Horizontal stems" },
  { way: "v", title: "Vertical stems" },
] as const

/** The values of every font side by side, on the whole page: a column for each zone, with both edges, or the widths of the stems. */
export function Compare(props: FontsProps & { onTab: (tab: Tab) => void; onClose: () => void; /** Undo and Redo. */ travel: ReactNode }) {
  const { fonts, tab, ends, height, selection, onClose } = props
  const table = useFontTable({ all: fonts, rows: fonts, selection })
  const groups = useMemo(() => familiesOf(fonts), [fonts])
  const reading = tab === "zones" && ends.size < fonts.length
  const zones = useMemo(() => (tab === "zones" && !reading ? zoneColumns(fonts, ends) : []), [fonts, ends, tab, reading])
  const shown = selection.focusId
  // The button that opened it is out of sight: the keys go on in the table.
  const list = table.list
  useEffect(() => list.current?.focus(), [list])

  // Two zones can have one name: they are told apart by their place among those.
  const times = new Map<string, number>()
  const keys = zones.map((z) => {
    const n = (times.get(z.name) ?? 0) + 1
    times.set(z.name, n)
    return `${z.name} ${n}`
  })
  const columns: FontColumn[] = [
    { id: "file", title: "File", width: 260 },
    ...(tab === "zones" ? (zones.length ? zones.map((z, i) => ({ id: keys[i], title: z.name, width: 116, numeric: true })) : [{ id: "none", title: "Zones", width: 200 }]) : WAYS.map((w) => ({ id: w.way, title: w.title, tip: "The standard width in bold", width: 300 }))),
  ]
  const looked = (i: number) => {
    const z = shown === null ? undefined : zones[i].zones.get(shown)
    return z !== undefined && height !== null && z.low <= height && height <= z.high
  }
  const cells = (f: StemhistFont) => (
    <>
      <FontCell header className="min-w-0 px-3">
        <FileName font={f} changed={props.changed.has(f.id)} wrong={props.wrong.get(f.id)} />
      </FontCell>
      {tab === "zones" && !zones.length && <FontCell className="px-3 text-muted-foreground">No zones</FontCell>}
      {tab === "zones"
        ? zones.map((z, i) => {
            const mine = z.zones.get(f.id)
            return (
              <FontCell key={keys[i]} className={cn("truncate px-3 text-right tabular-nums", looked(i) && "font-semibold", !mine && "text-muted-foreground")}>
                {mine ? zoneText(mine) : "–"}
              </FontCell>
            )
          })
        : WAYS.map(({ way }) => {
            const all = widthsOf(f.values, way)
            return (
              <FontCell key={way} className="flex min-w-0 overflow-hidden px-3 text-muted-foreground tabular-nums">
                {all.length
                  ? all.map((w) => (
                      <span key={w} className={cn("w-9 shrink-0", w === f.values[`std_${way}`] && "font-semibold text-foreground")}>
                        {w}
                      </span>
                    ))
                  : "–"}
              </FontCell>
            )
          })}
    </>
  )
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar>
        <SegmentedControl
          aria-label="What to compare"
          value={tab}
          onChange={props.onTab}
          segments={[
            { value: "stems", label: "Stems" },
            { value: "zones", label: "Zones" },
          ]}
        />
        <span className="ml-2">
          <CountOf table={table} />
        </span>
        <div className="flex-1" />
        {props.travel}
        <Button title={table.selectedIds.length ? "Measure the selected fonts again" : "Measure all the fonts again, or only those selected"} disabled={props.running} onClick={props.onRecalculate}>
          Recalculate…
        </Button>
        <Button title="Back to the font shown" onClick={onClose}>
          Close
        </Button>
      </Toolbar>
      <div className="flex min-h-0 flex-1" aria-busy={reading}>
        {reading ? (
          <div role="status" className="grid flex-1 place-items-center text-muted-foreground">
            Reading the zones…
          </div>
        ) : (
          <FontTable
            table={table}
            groups={groups}
            titlesStay
            widthsKey={`fontthings.stems.compare-${tab}`}
            columns={columns}
            cells={cells}
            empty={null}
            onOpen={onClose}
            onEscape={() => {
              onClose()
              return true
            }}
          />
        )}
      </div>
    </div>
  )
}
