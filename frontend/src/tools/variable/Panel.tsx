import { useState, type CSSProperties } from "react"
import { ChevronDownIcon, ChevronRightIcon } from "@primer/octicons-react"
import { FormField } from "@/components/form-field"
import { PanelHeader } from "@/components/panel-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import type { Axis, Font, Place } from "./api"
import { AxisField } from "./AxisField"
import { Wrong, slopeLabel } from "./export-parts"
import { composed, missingOf, plainName, rowAt, shownName, type Doc, type Family, type Row } from "./family"
import { describe } from "./place"

/** The place shown: how a text looks there, whether it is an instance, its name and the axes that move it. */
export function Panel(props: {
  family: Family
  font: Font
  doc: Doc
  at: Place
  text: string
  playing: string | null
  draw: (at: Place) => CSSProperties
  onText: (text: string) => void
  onFont: (id: number) => void
  onMove: (axis: Axis, value: number) => void
  onPlay: (tag: string | null) => void
  onTick: (on: boolean) => void
  /** The instance is added, with the names typed for its values without one. */
  onAdd: (names: Record<string, string>) => void
  onName: (row: Row, name: string) => void
  onRemove: (row: Row) => void
  onExport: () => void
  onClose: () => void
}) {
  const { family, font, doc, at, playing } = props
  const [width, setWidth] = usePanelWidth("fontthings.variable.panel")
  const [hidden, setHidden] = useState(() => font.axes.every((a) => a.hidden))
  const here = rowAt(font, doc, at)
  const { name, missing } = composed(font, doc, at)
  const without = here ? missingOf(font, doc, here) : missing
  const shy = font.axes.filter((a) => a.hidden)
  const field = (a: Axis) => <AxisField key={a.tag} axis={a} value={at[a.tag]} playing={playing === a.tag} onChange={(v) => props.onMove(a, v)} onPlay={() => props.onPlay(playing === a.tag ? null : a.tag)} />
  return (
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label="Place">
      <PanelResizer width={width} onResize={setWidth} />
      <PanelHeader
        title={
          <span className="flex items-center gap-2">
            <span className="truncate">{here ? shownName(font, doc, here) : missing.length ? "A place without a name" : `${name}, not an instance`}</span>
            {here && !here.fromFont && <Badge variant="accent">{here.inFont ? "New" : "Only to export"}</Badge>}
          </span>
        }
        onClose={props.onClose}
      >
        {describe(font, at)}
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid gap-3 border-b p-4">
          {family.fonts.length > 1 && <SegmentedControl aria-label="Font" value={font.id} onChange={props.onFont} segments={family.fonts.map((f) => ({ value: f.id, label: slopeLabel(family, f) }))} />}
          <textarea
            aria-label="Text of the preview"
            title="Type a text of your own"
            spellCheck={false}
            rows={3}
            value={props.text}
            onChange={(e) => props.onText(e.target.value)}
            style={{ ...props.draw(at), fontSize: 40, lineHeight: 1.15 }}
            className="at-place w-full resize-y rounded-md bg-transparent px-1 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring"
          />
        </div>
        <div className="grid gap-3 border-b p-4">
          {here || !missing.length ? (
            <>
              {here && <InstanceName key={`${here.id} ${plainName(font, doc, here)}`} name={plainName(font, doc, here)} own={here.name && !missing.length && here.name !== name ? name : null} italic={font.italic} onName={(typed) => props.onName(here, typed)} />}
              {here && without.length > 0 && <Wrong>{without.map((a) => `${a.name} ${at[a.tag]}`).join(", ")} has no name: type it in the title of its column or row.</Wrong>}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <ToggleSwitch checked={!!here?.inFont} onCheckedChange={props.onTick}>
                  In the font
                </ToggleSwitch>
                <Button onClick={props.onExport}>Export this one…</Button>
                {here && !here.fromFont && (
                  <Button variant="danger" onClick={() => props.onRemove(here)}>
                    Remove
                  </Button>
                )}
              </div>
              {here && !here.inFont && <p className="text-xs text-muted-foreground">{here.fromFont ? "Write takes it out of the font." : "It is only exported, as a static font."}</p>}
            </>
          ) : (
            <NewPlace key={missing.map((a) => `${a.tag} ${at[a.tag]}`).join()} missing={missing} at={at} onAdd={props.onAdd} />
          )}
        </div>
        <div className="grid gap-4 p-4">
          <h3 className="text-xs font-semibold">Axes</h3>
          {font.axes.filter((a) => !a.hidden).map(field)}
          {shy.length > 0 && (
            <Button variant="invisible" className="justify-self-start px-2" aria-expanded={hidden} onClick={() => setHidden(!hidden)}>
              {hidden ? <ChevronDownIcon /> : <ChevronRightIcon />} Axes the font hides ({shy.length})
            </Button>
          )}
          {hidden && shy.map(field)}
        </div>
      </div>
    </aside>
  )
}

/** The name of an instance, typed by hand or back to the one of its values (`own`). */
function InstanceName(props: { name: string; own: string | null; italic: boolean; onName: (typed: string) => void }) {
  const { name, own } = props
  const [typed, setTyped] = useState(name)
  const save = () => (typed.trim() ? props.onName(typed) : setTyped(name))
  return (
    <div className="grid justify-items-start gap-2">
      <FormField label="Name" className="w-full" help={props.italic ? "“Italic” is added to it in this font." : undefined}>
        <Input
          aria-label="Name of the instance"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") save()
            if (e.key === "Escape") setTyped(name)
          }}
        />
      </FormField>
      {own && <Button onClick={() => props.onName("")}>{`Name it “${own}”, from the axes`}</Button>}
    </div>
  )
}

/** A place whose values have no name: typed here, each goes to every instance at that value. */
function NewPlace(props: { missing: Axis[]; at: Place; onAdd: (names: Record<string, string>) => void }) {
  const { missing, at } = props
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [asked, setAsked] = useState(false)
  const add = () => {
    setAsked(true)
    if (missing.every((a) => typed[a.tag]?.trim())) props.onAdd(typed)
  }
  return (
    <div className="grid justify-items-start gap-3">
      {missing.map((a) => (
        <FormField key={a.tag} label={`Name for ${a.name} ${at[a.tag]}`} className="w-full" help={asked && !typed[a.tag]?.trim() ? <Wrong>Type a name: every instance at this value takes it</Wrong> : undefined}>
          <Input aria-label={`Name for ${a.name} ${at[a.tag]}, in the panel`} value={typed[a.tag] ?? ""} onChange={(e) => setTyped({ ...typed, [a.tag]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
        </FormField>
      ))}
      <Button onClick={add}>Add this instance</Button>
    </div>
  )
}
