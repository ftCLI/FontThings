import { useState, type CSSProperties } from "react"
import { ChevronDownIcon, ChevronRightIcon } from "@primer/octicons-react"
import { FormField } from "@/components/form-field"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import type { Axis, Font, Place } from "./api"
import { AxisField } from "./AxisField"
import { Wrong, slopeLabel } from "./export-parts"
import { composed, missingOf, plainName, rowAt, shownName, type Doc, type Family, type Row } from "./family"
import { describe } from "./place"

/** The place shown, over the grid: whether it is an instance and its name, how a text looks there, and the axes that move it. Closed, only its first line stays. */
export function Stage(props: {
  family: Family
  font: Font
  doc: Doc
  at: Place
  text: string
  playing: string | null
  draw: (at: Place) => CSSProperties
  onText: (text: string) => void
  /** With the list of the fonts closed: the upright or the italic one. */
  onFont: ((id: number) => void) | null
  onMove: (axis: Axis, value: number) => void
  onPlay: (tag: string | null) => void
  onTick: (on: boolean) => void
  /** The instance is added, with the names typed for its values without one. */
  onAdd: (names: Record<string, string>) => void
  onName: (row: Row, name: string) => void
  onRemove: (row: Row) => void
  onExport: () => void
  open: boolean
  onOpen: (on: boolean) => void
}) {
  const { family, font, doc, at, playing, open } = props
  const [hidden, setHidden] = useState(() => font.axes.every((a) => a.hidden))
  const here = rowAt(font, doc, at)
  const { name, missing } = composed(font, doc, at)
  const without = here ? missingOf(font, doc, here) : missing
  const shy = font.axes.filter((a) => a.hidden)
  const field = (a: Axis) => <AxisField key={a.tag} axis={a} value={at[a.tag]} playing={playing === a.tag} onChange={(v) => props.onMove(a, v)} onPlay={() => props.onPlay(playing === a.tag ? null : a.tag)} />
  return (
    <section className="@container shrink-0 border-b" aria-label="Place">
      <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 py-2 pr-4 pl-2">
        <div className="flex min-w-0 items-center gap-1">
          <Button variant="invisible" size="icon" aria-expanded={open} aria-label="Preview and axes" title={open ? "Hide the preview and the axes" : "Show the preview and the axes"} onClick={() => props.onOpen(!open)}>
            {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
          </Button>
          {here ? (
            <InstanceName key={`${here.id} ${plainName(font, doc, here)}`} name={plainName(font, doc, here)} onName={(typed) => props.onName(here, typed)} />
          ) : (
            <h2 className="truncate text-base font-semibold">{missing.length ? "A place without a name" : `${name}, not an instance`}</h2>
          )}
        </div>
        {here && !here.fromFont && <Badge variant="accent">{here.inFont ? "New" : "Only to export"}</Badge>}
        <span className="truncate text-muted-foreground">{[here && font.italic && shownName(font, doc, here), describe(font, at)].filter(Boolean).join(" · ")}</span>
        {here?.name && !missing.length && here.name !== name && (
          <Button size="sm" title="The name from those of its values" onClick={() => props.onName(here, "")}>{`Name it “${name}”`}</Button>
        )}
        <div className="flex-1" />
        {props.onFont && family.fonts.length > 1 && <SegmentedControl aria-label="Font" value={font.id} onChange={props.onFont} segments={family.fonts.map((f) => ({ value: f.id, label: slopeLabel(family, f) }))} />}
        {(here || !missing.length) && (
          <>
            <ToggleSwitch checked={!!here?.inFont} onCheckedChange={props.onTick}>
              In the font
            </ToggleSwitch>
            {here && !here.fromFont && (
              <Button variant="danger" onClick={() => props.onRemove(here)}>
                Remove
              </Button>
            )}
            <Button onClick={props.onExport}>Export this one…</Button>
          </>
        )}
      </div>
      {open && (
        <div className="grid gap-x-6 gap-y-3 px-4 pb-4 @2xl:grid-cols-[minmax(0,1fr)_20rem]">
          <textarea
            aria-label="Text of the preview"
            title="Type a text of your own"
            spellCheck={false}
            rows={2}
            value={props.text}
            onChange={(e) => props.onText(e.target.value)}
            style={{ ...props.draw(at), fontSize: 56, lineHeight: 1.15 }}
            className="at-place min-h-32 w-full resize-none rounded-md bg-transparent px-1 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring"
          />
          <div className="grid max-h-32 content-start gap-3 overflow-y-auto @2xl:max-h-48">
            {here && without.length > 0 && <Wrong>{without.map((a) => `${a.name} ${at[a.tag]}`).join(", ")} has no name: type it in the title of its column or row.</Wrong>}
            {here && !here.inFont && <p className="text-xs text-muted-foreground">{here.fromFont ? "Write takes it out of the font." : "It is only exported, as a static font."}</p>}
            {!here && missing.length > 0 && <NewPlace key={missing.map((a) => `${a.tag} ${at[a.tag]}`).join()} missing={missing} at={at} onAdd={props.onAdd} />}
            {font.axes.filter((a) => !a.hidden).map(field)}
            {shy.length > 0 && (
              <Button variant="invisible" className="justify-self-start px-2" aria-expanded={hidden} onClick={() => setHidden(!hidden)}>
                {hidden ? <ChevronDownIcon /> : <ChevronRightIcon />} Axes the font hides ({shy.length})
              </Button>
            )}
            {hidden && shy.map(field)}
          </div>
        </div>
      )}
    </section>
  )
}

/** The name of an instance, typed by hand. */
function InstanceName(props: { name: string; onName: (typed: string) => void }) {
  const { name } = props
  const [typed, setTyped] = useState(name)
  return (
    <Input
      className="w-48 min-w-24 shrink font-semibold"
      aria-label="Name of the instance"
      title="The name of this instance: type another one"
      value={typed}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={() => (typed.trim() ? props.onName(typed) : setTyped(name))}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur()
        if (e.key === "Escape") setTyped(name)
      }}
    />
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
          <Input aria-label={`Name for ${a.name} ${at[a.tag]}, over the grid`} value={typed[a.tag] ?? ""} onChange={(e) => setTyped({ ...typed, [a.tag]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
        </FormField>
      ))}
      <Button onClick={add}>Add this instance</Button>
    </div>
  )
}
