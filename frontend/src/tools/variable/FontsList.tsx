import { useMemo, useState, type ReactNode } from "react"
import { KebabHorizontalIcon, SidebarCollapseIcon } from "@primer/octicons-react"
import { FontCell, FontTable, useFontTable } from "@/components/font-table"
import { GroupTitle } from "@/components/font-view"
import { Toolbar } from "@/components/toolbar"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { plural } from "@/tools/features/common"
import { FileName } from "@/tools/stemhist/FontsList"
import type { Font } from "./api"
import type { Family } from "./family"

const LIST = { width: 280, min: 240, max: 480 }
const WIDTH = "fontthings.variable.list-width"
const AXES = "fontthings.variable.list-axes"
const none = new Set<number>()
const nothing = () => {}
const axesOf = (f: Font) => f.axes.filter((a) => !a.hidden || f.axes.every((x) => x.hidden)).map((a) => `${a.tag} ${a.min}–${a.max}`).join(" · ")

/** Which fonts are worked on together: by hand two are put together, or each is worked on alone. */
export function TogetherMenu({ family, others }: { family: Family; others: { label: string; run: () => void }[] }): ReactNode {
  if (!others.length) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="invisible" size="sm" className="px-1.5" aria-label={`${family.label}: fonts worked on together`} title="Which fonts are worked on together">
          <KebabHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {others.map((o) => (
          <DropdownMenuItem key={o.label} onSelect={o.run}>
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The variable fonts always in sight, family by family: a click shows one. Their axes are under each file when asked, and else in its tooltip. */
export function FontsList(props: { families: Family[]; shown: number; waiting: Set<string>; others: (family: Family) => { label: string; run: () => void }[]; onShow: (id: number) => void; onClose: () => void }) {
  const { families, shown, waiting, onShow } = props
  const [width, setWidth] = usePanelWidth(WIDTH, LIST)
  const [withAxes, setWithAxes] = useState(() => localStorage.getItem(AXES) === "1")
  const showAxes = (on: boolean) => {
    localStorage.setItem(AXES, on ? "1" : "0")
    setWithAxes(on)
  }
  const fonts = useMemo(() => families.flatMap((f) => f.fonts), [families])
  const changed = new Set(families.filter((f) => waiting.has(f.key)).flatMap((f) => f.fonts.map((x) => x.id)))
  const table = useFontTable({ all: fonts, rows: fonts, selectable: () => false, selection: { selected: none, setSelected: nothing, focusId: shown, setFocusId: (id) => typeof id === "number" && onShow(id) } })
  const groups = families.map((f) => ({ key: f.key, fonts: f.fonts, label: f.label, title: <GroupTitle name={f.label} by="family" />, note: plural(f.fonts.length, "font"), menu: <TogetherMenu family={f} others={props.others(f)} /> }))
  return (
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-r" style={{ width }} aria-label="Fonts">
      <PanelResizer right sizes={LIST} width={width} onResize={setWidth} />
      <Toolbar className="px-2">
        <Button variant="invisible" className="px-2" aria-label="Hide the list of the fonts" title="Hide the list of the fonts" onClick={props.onClose}>
          <SidebarCollapseIcon />
        </Button>
        <span className="font-semibold whitespace-nowrap">{plural(fonts.length, "font")}</span>
      </Toolbar>
      <FontTable
        table={table}
        groups={groups}
        tall={withAxes}
        single
        widthsKey="fontthings.variable.list-columns"
        columns={[
          {
            id: "file",
            width: 200,
            end: true,
            title: "File",
            option: (
              <ToggleSwitch className="ml-auto" checked={withAxes} title="Under each file, its axes" onCheckedChange={showAxes}>
                Axes
              </ToggleSwitch>
            ),
          },
        ]}
        cells={(f) => (
          <FontCell header className="grid min-w-0 gap-0.5 px-3">
            <FileName font={f} changed={changed.has(f.id)} tip={withAxes ? undefined : axesOf(f)} />
            {withAxes && (
              <span className="truncate text-xs text-muted-foreground tabular-nums" title={axesOf(f)}>
                {axesOf(f)}
              </span>
            )}
          </FontCell>
        )}
        empty={null}
      />
    </aside>
  )
}
