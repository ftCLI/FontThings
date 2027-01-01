import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { SidebarCollapseIcon, TriangleDownIcon } from "@primer/octicons-react"
import type { ReportMessage } from "@/components/report-bar"
import { Toolbar } from "@/components/toolbar"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Select } from "@/components/ui/select"
import { UndoRedo } from "@/components/undo-redo"
import { WriteDialog } from "@/components/write-dialog"
import { message, plural } from "@/tools/features/common"
import { variable, type Axis, type Font, type KeptFamily, type Named, type Opened, type Place } from "./api"
import type { Run } from "./export-parts"
import { ExportStatic } from "./ExportStatic"
import { ExportVariable } from "./ExportVariable"
import { baseOf, blocked, changesOf, composed, firstDoc, keptOf, merged, nameOf, outdated, plainName, rowAt, said, shownName, type Doc, type Family, type Row } from "./family"
import { AddValue, Grid } from "./Grid"
import { NamesDialog } from "./NamesDialog"
import { Panel } from "./Panel"
import { defaults, near, played, settings } from "./place"
import { ValuesDialog } from "./ValuesDialog"

/** A step of Undo or of Redo; with `write` it is a Write, and its fonts are written back. */
type Step = { doc: Doc; label: string; write?: number }
type History = { doc: Doc; past: Step[]; future: Step[] }
type Open = "write" | "static" | "here" | "variable" | "names"

const PANEL_OPEN = "fontthings.variable.panel-open"
const stampsOf = (fonts: Font[]) => fonts.map((f) => f.stamp).join()
let added = 0
const fresh = (at: Place): Row => ({ id: `a${++added}`, at, fromFont: false, inFont: true })

/**
 * A family as a grid: its columns and rows are the values with a name, each square is an instance.
 * It keeps its place and its changes while another family is shown.
 */
export function Workspace(props: {
  family: Family
  /** The name the browser draws each font with, once it has its bytes. */
  faces: Record<number, string>
  shown: boolean
  /** In the toolbar, before its own controls: the families, and how their fonts go together. */
  children: ReactNode
  /** Over the footer: how the last command went. */
  bar: ReactNode
  exporting: boolean
  /** What is remembered of the family, and how more of it is kept. */
  kept: (family: Family) => KeptFamily
  onKeep: (family: Family, now: Partial<KeptFamily>) => void
  /** The families as the window groups these fonts. */
  grouped: (fonts: Font[]) => Family[]
  onFonts: (opened: Opened) => void
  onWaiting: (family: Family, waits: boolean) => void
  onReport: (report: ReportMessage | null, undo?: () => void) => void
  onExport: Run
}) {
  const { family, shown, kept, onKeep, onFonts, onWaiting, onReport } = props
  const [which, setWhich] = useState(family.fonts[0].id)
  const font = family.fonts.find((f) => f.id === which) ?? family.fonts[0]
  const first = useMemo(() => firstDoc(family, kept(family)), [family, kept])
  const [{ doc, past, future }, setHistory] = useState<History>(() => ({ doc: first, past: [], future: [] }))
  const [at, setAt] = useState<Place>(() => defaults(font))
  const [playing, setPlaying] = useState<string | null>(null)
  const [text, setText] = useState(font.sample)
  const [open, setOpen] = useState<Open | null>(null)
  /** The axis whose values are in their list, or that gets one more. */
  const [listed, setListed] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem(PANEL_OPEN) !== "0")
  const showPanel = (on: boolean) => {
    setPanelOpen(on)
    localStorage.setItem(PANEL_OPEN, on ? "1" : "0")
  }
  const seen = font.axes.filter((a) => !a.hidden)
  const [across, setAcross] = useState(() => (seen.find((a) => a.tag === "wght") ?? seen[0] ?? font.axes[0]).tag)
  const [down, setDown] = useState<string | null>(() => (seen.find((a) => a.tag === "wdth" && a.tag !== across) ?? seen.find((a) => a.tag !== across && (font.values[a.tag]?.length ?? 0) > 1))?.tag ?? null)
  const axisOf = (tag: string) => font.axes.find((a) => a.tag === tag)!

  // The Undo of the bar is of the last change: another one takes the message away.
  const change = (label: string, now: Doc) => {
    onReport(null)
    setHistory((h) => ({ doc: now, past: [...h.past, { doc: h.doc, label }], future: [] }))
  }
  const latest = useRef({ doc, past, future })
  latest.current = { doc, past, future }
  /** The fonts as they were read: those written here are taken as known, the others bring their changes. */
  const known = useRef({ stamps: stampsOf(family.fonts), first })
  const take = (opened: Opened, doc: Doc) => {
    const now = props.grouped(opened.fonts).find((f) => f.key === family.key)
    if (now) known.current = { stamps: stampsOf(now.fonts), first: firstDoc(now, keptOf(doc)) }
    onFonts(opened)
    return known.current.first
  }
  const travelling = useRef(false)
  const travel = async (back: boolean) => {
    const h = latest.current
    const step = back ? h.past.at(-1) : h.future[0]
    if (!step || travelling.current) return
    onReport(null)
    if (step.write !== undefined) {
      travelling.current = true
      setBusy(true)
      try {
        take(await variable.travel(step.write, back), step.doc)
      } catch (e) {
        return onReport({ text: message(e), error: true })
      } finally {
        travelling.current = false
        setBusy(false)
      }
      onReport({ text: back ? "The fonts are as they were before Write" : "The fonts are written again" })
    }
    const here = { ...step, doc: h.doc }
    setHistory(back ? { doc: step.doc, past: h.past.slice(0, -1), future: [here, ...h.future] } : { doc: step.doc, past: [...h.past, here], future: h.future.slice(1) })
  }
  const travelNow = useRef(travel)
  travelNow.current = travel
  const told = (text: string) => onReport({ text, undo: true }, () => void travelNow.current(true))
  const tell = (text: string) => onReport({ text })

  // Another window or program changed the fonts: what was changed here stays, over what they have now.
  const stamps = stampsOf(family.fonts)
  useEffect(() => {
    const was = known.current
    if (was.stamps === stamps) return
    known.current = { stamps, first }
    const add = <T extends { doc: Doc }>(s: T): T => ({ ...s, doc: merged(s.doc, was.first, first) })
    setHistory((h) => ({ doc: merged(h.doc, was.first, first), past: h.past.map(add), future: h.future.map(add) }))
  }, [stamps, first])

  const draw = (place: Place, of = font): CSSProperties => {
    const face = props.faces[of.id]
    // Not in a font of the system meanwhile: it would look as the font itself.
    return face ? { fontFamily: `"${face}"`, fontVariationSettings: settings(place) } : { visibility: "hidden" }
  }
  const go = (place: Place) => {
    setPlaying(null)
    setAt({ ...defaults(font), ...place })
  }
  const move = (axis: Axis, value: number) => {
    setPlaying(null)
    setAt((now) => ({ ...now, [axis.tag]: value }))
  }
  const last = useRef(at)
  useEffect(() => {
    last.current = at
  }, [at])
  useEffect(() => {
    const axis = font.axes.find((a) => a.tag === playing)
    if (!axis || !shown) return
    const from = last.current[axis.tag]
    const start = performance.now()
    let frame = requestAnimationFrame(function next(now) {
      setAt((place) => ({ ...place, [axis.tag]: played(axis, from, (now - start) / 1000) }))
      frame = requestAnimationFrame(next)
    })
    return () => cancelAnimationFrame(frame)
  }, [font, playing, shown])

  // The grid is a cut of the design space: the other axes stay where their sliders are.
  const inCut = (r: Row) => font.axes.every((a) => a.tag === across || a.tag === down || near(r.at[a.tag], at[a.tag]))
  const valuesOf = (tag: string) => {
    const all = [...doc.names[tag].map((n) => n.value), ...doc.rows.filter(inCut).map((r) => r.at[tag]), at[tag]].sort((a, b) => a - b)
    return all.filter((v, n) => !n || !near(v, all[n - 1]))
  }
  const columns = valuesOf(across)
  const lines = down ? valuesOf(down) : [null]
  const elsewhere = doc.rows.filter((r) => !inCut(r))

  const withName = (from: Doc, tag: string, value: number, word: string): Doc => {
    const was = from.names[tag].find((n) => near(n.value, value))
    return { ...from, names: { ...from.names, [tag]: [...from.names[tag].filter((n) => n !== was), { elidable: false, value, ...was, name: word }].sort((a, b) => a.value - b.value) } }
  }
  /** The square is ticked or not: in the font, or out of it (an added one is then only exported). */
  const tick = (place: Place, on: boolean) => {
    const row = rowAt(font, doc, place)
    if (row) return change(`${shownName(font, doc, row)} ${on ? "in" : "out of"} the font`, { ...doc, rows: doc.rows.map((r) => (r === row ? { ...r, inFont: on } : r)) })
    const { missing } = composed(font, doc, place)
    if (missing.length) {
      go(place)
      showPanel(true)
      return tell(`${missing.map((a) => `${a.name} ${place[a.tag]}`).join(", ")} ${missing.length === 1 ? "has" : "have"} no name yet: type it in the title of the column or row, or in the panel`)
    }
    const row2 = fresh(place)
    change(`${shownName(font, doc, row2)} added`, { ...doc, rows: [...doc.rows, row2] })
  }
  const add = (typed: Record<string, string>) => {
    const named = Object.entries(typed).reduce((d, [tag, word]) => withName(d, tag, at[tag], word.trim()), doc)
    const row = fresh({ ...at })
    change(`${shownName(font, named, row)} added`, { ...named, rows: [...doc.rows, row] })
  }
  /** Many squares at once, in the font or out of it. Those with a value without a name stay out. */
  const fill = (places: Place[], on: boolean, where: string) => {
    const rows = places.map((p) => rowAt(font, doc, p)).filter((r): r is Row => !!r)
    if (!on) {
      const gone = rows.filter((r) => r.inFont)
      if (!gone.length) return tell(`No instance of ${where} is in the font`)
      const label = `${plural(gone.length, "instance")} of ${where} taken out`
      change(label, { ...doc, rows: doc.rows.filter((r) => r.fromFont || !gone.includes(r)).map((r) => (gone.includes(r) ? { ...r, inFont: false } : r)) })
      return told(label)
    }
    const empty = places.filter((p) => !rowAt(font, doc, p))
    const named = empty.filter((p) => !composed(font, doc, p).missing.length)
    const back = rows.filter((r) => !r.inFont)
    const left = empty.length - named.length
    const count = named.length + back.length
    if (!count) return tell(left ? "The values without a name need one first" : `All of ${where} is in the font already`)
    change(`${plural(count, "instance")} of ${where} put in the font`, { ...doc, rows: [...doc.rows.map((r) => (back.includes(r) ? { ...r, inFont: true } : r)), ...named.map(fresh)] })
    told(`${plural(count, "instance")} of ${where} put in the font${left ? `; ${left} left out: a value has no name` : ""}`)
  }
  const cross = (tag: string, value: number): Place[] => {
    const other = tag === across ? down : across
    return (other ? valuesOf(other) : [null]).map((o) => ({ ...at, [tag]: value, ...(other && o !== null ? { [other]: o } : {}) }))
  }
  const all = () => columns.flatMap((c) => cross(across, c))
  const setNamed = (axis: Axis, was: Named, now: Partial<Named> | null, label: string) => change(label, { ...doc, names: { ...doc.names, [axis.tag]: doc.names[axis.tag].flatMap((n) => (n === was ? (now ? [{ ...n, ...now }] : []) : [n])) } })
  const callIt = (row: Row, typed: string) => {
    const name = typed.trim() || undefined
    if (name === row.name || (!row.name && name === plainName(font, doc, row))) return
    const now = { ...row, name }
    change(`${shownName(font, doc, row)} named ${shownName(font, doc, now)}`, { ...doc, rows: doc.rows.map((r) => (r === row ? now : r)) })
  }
  const renew = () => {
    const old = outdated(font, doc)
    const label = `${plural(old.length, "instance")} named from the axes`
    change(label, { ...doc, rows: doc.rows.map((r) => (old.includes(r) ? { ...r, name: undefined } : r)) })
    told(label)
  }

  const changes = useMemo(() => changesOf(family, first, doc), [family, first, doc])
  const waiting = said(font, first, doc, changes)
  const waits = waiting.length > 0
  const count = changes.instances.length + Object.values(changes.values).flat().length + (changes.order ? 1 : 0)
  useEffect(() => {
    onWaiting(family, waits)
    return () => onWaiting(family, false)
    // The family is another object each time its fonts are read: its key is what counts.
  }, [family.key, waits, onWaiting]) // eslint-disable-line react-hooks/exhaustive-deps
  // What no table of the font keeps is remembered as soon as it is chosen.
  const own = JSON.stringify(keptOf(doc))
  const keeping = useRef(own)
  useEffect(() => {
    if (keeping.current === own) return
    keeping.current = own
    onKeep(family, JSON.parse(own))
  }, [family, own, onKeep])

  const write = async (outputDir: string | null, reorderTables: boolean, stamp: boolean) => {
    onReport(null)
    setBusy(true)
    try {
      const done = await variable.write(family.fonts.map((f) => f.id), family.fonts.map(baseOf), changes, outputDir, reorderTables, stamp)
      if (!done.opened || done.write === null) return tell(`${plural(done.files.length, "copy", "copies")} written in ${outputDir}. The changes still wait for these fonts.`)
      const id = done.write
      // The instances only to export, the roles and the classes are in no font: they stay.
      const read = take(done.opened, doc)
      setHistory((h) => ({ doc: read, past: [...h.past, { doc: h.doc, label: `Write on ${plural(family.fonts.length, "font")}`, write: id }], future: [] }))
      told(`${plural(family.fonts.length, "font")} written`)
    } catch (e) {
      onReport({ text: message(e), error: true })
    } finally {
      setBusy(false)
      setOpen(null)
    }
  }
  const onError = useCallback((text: string) => onReport({ text, error: true }), [onReport])

  if (!shown) return null
  const inFont = doc.rows.filter((r) => r.inFont).length
  const stop = blocked(font, doc, changes)
  const close = () => setOpen(null)
  const axis = (label: string, value: string | null, none: string | null, set: (tag: string | null) => void) => (
    <label className="flex shrink-0 items-center gap-2">
      <span className="text-muted-foreground">{label}</span>
      <Select className="w-36" value={value ?? ""} onChange={(e) => set(e.target.value || null)}>
        {none && <option value="">{none}</option>}
        {font.axes.map((a) => (
          <option key={a.tag} value={a.tag}>
            {a.name}
          </option>
        ))}
      </Select>
    </label>
  )
  return (
    <>
      <Toolbar>
        {props.children}
        <Button title="What each axis is, the order of the words, the names of the values" onClick={() => setOpen("names")}>
          Names…
        </Button>
        <div className="flex-1" />
        <UndoRedo undo={past.at(-1)?.label} redo={future[0]?.label} disabled={busy} onTravel={(back) => void travel(back)} />
        <Button variant={panelOpen ? "selected" : "default"} aria-pressed={panelOpen} aria-label="Details" title="The place shown: its text, its name and the axes (Enter)" onClick={() => showPanel(!panelOpen)}>
          <SidebarCollapseIcon className="-scale-x-100" /> <span className="fit-2:hidden">Details</span>
        </Button>
      </Toolbar>
      <div className="flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-1 flex-col" aria-label="Instances of the family">
          <Toolbar>
            {axis("Across", across, null, (tag) => {
              if (!tag) return
              if (tag === down) setDown(across)
              setAcross(tag)
            })}
            {font.axes.length > 1 &&
              axis("Down", down, "One row", (tag) => {
                if (tag === across && down) setAcross(down)
                setDown(tag === across && !down ? null : tag)
              })}
            <div className="flex-1" />
            {elsewhere.length > 0 && (
              <Select
                className="w-52 min-w-24 shrink"
                aria-label="Instances at other values"
                title="The grid has the instances at the values of the sliders: these are at others"
                value=""
                onChange={(e) => {
                  const row = doc.rows.find((r) => r.id === e.target.value)
                  if (row) go(row.at)
                }}
              >
                <option value="">{elsewhere.length} at other values</option>
                {elsewhere.map((r) => (
                  <option key={r.id} value={r.id}>
                    {shownName(font, doc, r)}
                  </option>
                ))}
              </Select>
            )}
          </Toolbar>
          <div className="min-h-0 flex-1 overflow-auto p-4">
            <Grid
              font={font}
              doc={doc}
              at={at}
              across={axisOf(across)}
              down={down ? axisOf(down) : null}
              columns={columns}
              lines={lines}
              draw={draw}
              corner={
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="invisible" className="px-2" aria-label="All the grid" title="Put all the grid in the font, or take it out">
                      All <TriangleDownIcon className="text-muted-foreground" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={() => fill(all(), true, "the grid")}>Put all the grid in the font</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => fill(all(), false, "the grid")}>Take all the grid out</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              }
              onPlace={go}
              onTick={tick}
              onAdd={(a) => setAdding(a.tag)}
              onPanel={() => showPanel(true)}
              onGo={move}
              onName={(a, value, word) => change(`${a.name} ${value} named ${word}`, withName(doc, a.tag, value, word))}
              onFill={(a, value, on) => fill(cross(a.tag, value), on, `${a.name} ${nameOf(doc, a, value)?.name ?? value}`)}
              onElide={(a, n) => setNamed(a, n, { elidable: !n.elidable }, `${n.name} ${n.elidable ? "in" : "left out of"} the names`)}
              onForget={(a, n) => setNamed(a, n, null, `${n.name} is no longer a name`)}
            />
          </div>
        </section>
        {panelOpen && (
          <Panel
            family={family}
            font={font}
            doc={doc}
            at={at}
            text={text}
            playing={playing}
            draw={draw}
            onText={setText}
            onFont={setWhich}
            onMove={move}
            onPlay={setPlaying}
            onTick={(on) => tick(at, on)}
            onAdd={add}
            onName={callIt}
            onRemove={(row) => change(`${shownName(font, doc, row)} removed`, { ...doc, rows: doc.rows.filter((r) => r !== row) })}
            onExport={() => setOpen("here")}
            onClose={() => showPanel(false)}
          />
        )}
      </div>
      {props.bar}
      <footer className="flex h-12 shrink-0 items-center gap-2 border-t px-4">
        <span role="status" className="min-w-0 truncate text-muted-foreground" title={waiting.join("\n") || undefined}>
          {[`${plural(inFont, "instance")} in the font`, doc.rows.length > inFont ? `${doc.rows.length - inFont} out of it` : "", waits ? `${plural(count, "change")} to write` : ""].filter(Boolean).join(" · ")}
        </span>
        <div className="flex-1" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button disabled={props.exporting}>
              Export <TriangleDownIcon className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setOpen("static")}>Static fonts…</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setOpen("variable")}>Variable font with less of its axes…</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="primary" disabled={busy} onClick={() => setOpen("write")}>
          Write…
        </Button>
      </footer>
      <WriteDialog
        open={open === "write"}
        onOpenChange={(o) => !o && !busy && close()}
        missing={
          !waits
            ? { title: "Nothing to write", text: "The fonts have all that is here already. The instances and the names you change wait here until Write." }
            : stop.length
              ? { title: "These changes can't be written yet", variant: "warning", text: stop.join(" ") }
              : null
        }
        title={`Write ${plural(family.fonts.length, "font")}`}
        description={`${family.fonts.map((f) => f.file).join(", ")}. Undo takes the whole write back.`}
        folder={font.folder}
        copiesName="edited"
        copiesNote="a copy with the same name there is replaced"
        action="Write"
        busy={busy}
        onWrite={(dir, save) => void write(dir, save.reorderTables, save.stamp)}
        onError={onError}
      >
        <div className="grid gap-2 border-b pb-4">
          <h3 className="text-xs font-semibold">What changes</h3>
          <ul className="max-h-56 list-disc overflow-y-auto rounded-md border py-2 pr-3 pl-7">
            {waiting.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      </WriteDialog>
      {open === "names" && <NamesDialog font={font} doc={doc} onClose={close} onChange={change} onRenew={renew} onValues={setListed} />}
      {(open === "static" || open === "here") && <ExportStatic family={family} font={font} doc={doc} one={open === "here"} at={at} draw={draw} kept={kept(family)} onKeep={(now) => onKeep(family, now)} onValues={setListed} onRun={props.onExport} onClose={close} />}
      {open === "variable" && <ExportVariable family={family} font={font} doc={doc} at={at} changes={changes} onValues={setListed} onRun={props.onExport} onClose={close} />}
      {adding && (
        <AddValue
          axis={axisOf(adding)}
          taken={doc.names[adding]}
          onClose={() => setAdding(null)}
          onSeveral={() => {
            setAdding(null)
            setListed(adding)
          }}
          onAdd={(value, word) => {
            change(`${axisOf(adding).name} ${value} named ${word}`, withName(doc, adding, value, word))
            move(axisOf(adding), value)
          }}
        />
      )}
      {/* Over the dialog that asks for it, which stays as it was. */}
      {listed && (
        <ValuesDialog
          doc={doc}
          axis={axisOf(listed)}
          onClose={() => setListed(null)}
          onDone={(now, label) => {
            change(label, now)
            told(label)
          }}
        />
      )}
    </>
  )
}
