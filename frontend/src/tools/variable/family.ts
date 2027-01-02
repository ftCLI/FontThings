import type { Axis, Changes, Font, Groups, KeptFamily, More, Named, Place, Role } from "./api"
import { defaults, near, same } from "./place"

/** The fonts worked on together: the upright and the italic one of a folder with the same family and the same axes. */
export type Family = { /** The ids of its fonts: it stays when they get other names. */ key: string; name: string; label: string; fonts: Font[]; /** Put together by hand. */ joined: boolean }

const SLOPE = / ?(Italic|Oblique|Slanted|Slant)$/
/** The family of a font without the word of its slope: the same for the upright and the italic one. */
export const baseOf = (font: Font): string => font.family.replace(SLOPE, "") || font.family
export const pathOf = (font: Font): string => `${font.folder}/${font.file}`
const axesOf = (f: Font) => f.axes.map((a) => `${a.tag} ${a.min} ${a.max}`).join("|")
/** Whether two families can be worked on together: one font each, with the same axes. */
export const joinable = (a: Family, b: Family): boolean => a !== b && a.fonts.length === 1 && b.fonts.length === 1 && axesOf(a.fonts[0]) === axesOf(b.fonts[0])

/** The families of the fonts open. By hand two fonts are put together (`joined`) or a font is worked on alone (`apart`). */
export function families(fonts: Font[], groups: Groups = { joined: [], apart: [] }): Family[] {
  const found = new Map<string, Family>()
  for (const f of fonts) {
    const path = pathOf(f)
    const pair = groups.joined.find((p) => p.includes(path) && p.every((x) => fonts.some((o) => pathOf(o) === x && axesOf(o) === axesOf(f))))
    if (pair || groups.apart.includes(path)) {
      const key = pair ? `joined|${pair.join("|")}` : `alone|${path}`
      const family = found.get(key)
      const both = [...(family?.fonts ?? []), f].sort((a, b) => Number(a.italic) - Number(b.italic))
      found.set(key, { key, name: baseOf(both[0]), label: pair ? baseOf(both[0]) : f.family, fonts: both, joined: !!pair })
      continue
    }
    const name = baseOf(f)
    const key = [name, f.folder, axesOf(f)].join("|")
    // A second upright font (a copy with another name) is a family of its own.
    let n = 1
    while (found.get(`${key}|${n}`)?.fonts.some((x) => x.italic === f.italic)) n++
    const family = found.get(`${key}|${n}`)
    if (family) family.fonts = [...family.fonts, f].sort((a, b) => Number(a.italic) - Number(b.italic))
    else found.set(`${key}|${n}`, { key: `${key}|${n}`, name, label: name, fonts: [f], joined: false })
  }
  const all = [...found.values()]
  for (const f of all) f.key = f.fonts.map((x) => x.id).join("-")
  for (const f of all) if (all.some((x) => x !== f && x.label === f.label)) f.label = `${f.name} (${f.fonts[0].folder.split(/[\\/]/).pop()}/${f.fonts[0].file})`
  return all
}

/** An instance as the page lists it: `name` when the font has one or it was typed, else it comes from the axis names. */
export type Row = { id: string; at: Place; name?: string; fromFont: boolean; inFont: boolean }
/** A family as the page shows it; what differs from the fonts waits for Write. */
export type Doc = { rows: Row[]; names: Record<string, Named[]>; order: string[]; /** Of the axes that don't have the role of their tag. */ roles: Record<string, Role>; /** usWeightClass or usWidthClass of the values of an axis of its own. */ classes: Record<string, { value: number; cls: number }[]> }

export const ROLES: [Role, string][] = [["weight", "A weight"], ["width", "A width"], ["optical", "An optical size"], ["slope", "A slope"], ["other", "Another word"], ["none", "Not in the names"]]
const REGISTERED: Record<string, Role> = { wght: "weight", wdth: "width", opsz: "optical", ital: "slope", slnt: "slope" }
export const roleOf = (doc: Doc, tag: string): Role => doc.roles[tag] ?? REGISTERED[tag] ?? "other"
/** The class that the values of an axis need: those of wght and wdth have it by themselves. */
export const classOf = (doc: Doc, tag: string): "weight" | "width" | null => { const role = roleOf(doc, tag); return tag !== "wght" && tag !== "wdth" && (role === "weight" || role === "width") ? role : null }
export const clsOf = (doc: Doc, tag: string, value: number): number | undefined => doc.classes[tag]?.find((c) => near(c.value, value))?.cls

/** Where what is kept of a family is found again, also when its files move. */
export const keptKey = (family: Family): string => `${family.name}|${family.fonts.length > 1 ? "" : family.fonts[0].italic ? "italic|" : ""}${family.fonts[0].axes.map((a) => a.tag).join(",")}`
/** What of a family no table of its fonts keeps. */
export function keptOf(doc: Doc): KeptFamily {
  const classes = Object.fromEntries(Object.entries(doc.classes).filter(([, list]) => list.length))
  return { roles: doc.roles, classes, extra: doc.rows.filter((r) => !r.fromFont && !r.inFont).map((r) => ({ at: r.at, name: r.name })) }
}

export function firstDoc(family: Family, kept: KeptFamily = {}): Doc {
  const [font] = family.fonts
  const order = [...font.order.filter((t) => font.axes.some((a) => a.tag === t)), ...font.axes.map((a) => a.tag).filter((t) => !font.order.includes(t))]
  const rows: Row[] = []
  const names: Doc["names"] = Object.fromEntries(font.axes.map((a) => [a.tag, []]))
  // What only the italic font has is there too.
  for (const f of family.fonts) {
    for (const i of f.instances) {
      const at = { ...defaults(f), ...i.at }
      if (rows.some((r) => same(font, r.at, at))) continue
      rows.push({ id: font.axes.map((a) => at[a.tag]).join(" "), at, name: f.italic ? i.name.replace(SLOPE, "") || "Regular" : i.name, fromFont: true, inFont: true })
    }
    for (const a of f.axes) for (const v of f.values[a.tag] ?? []) if (!names[a.tag].some((n) => near(n.value, v.value))) names[a.tag].push(v)
  }
  for (const list of Object.values(names)) list.sort((a, b) => a.value - b.value)
  for (const e of kept.extra ?? []) {
    const at = Object.fromEntries(font.axes.map((a) => [a.tag, e.at[a.tag] ?? a.default]))
    if (font.axes.every((a) => at[a.tag] >= a.min && at[a.tag] <= a.max) && !rows.some((r) => same(font, r.at, at))) rows.push({ id: `k${Object.values(at).join(" ")}`, at, name: e.name, fromFont: false, inFont: false })
  }
  return { rows, names, order, roles: kept.roles ?? {}, classes: kept.classes ?? {} }
}

/** What was changed here, over fonts that another window or program has changed since (`was`, and as they are `now`). */
export function merged(doc: Doc, was: Doc, now: Doc): Doc {
  const at = (rows: Row[], r: Row) => rows.find((x) => Object.keys(x.at).every((t) => near(x.at[t], r.at[t])))
  const rows = doc.rows.flatMap((r) => {
    const old = at(was.rows, r)
    const is = at(now.rows, r)
    if (!old) return [is ? { ...r, id: is.id, fromFont: is.fromFont } : r]
    // Not touched here: as the font has it now, or gone with it.
    if (old.name === r.name && old.inFont === r.inFont) return is ? [is] : []
    return is ? [r] : r.inFont ? [{ ...r, fromFont: false }] : []
  })
  const names = Object.fromEntries(
    Object.entries(now.names).map(([tag, list]) => {
      const mine = doc.names[tag] ?? []
      const old = was.names[tag] ?? []
      const find = (all: Named[], v: Named) => all.find((n) => near(n.value, v.value))
      const same = (a?: Named, b?: Named) => a?.name === b?.name && a?.elidable === b?.elidable
      const values = [...list, ...mine.filter((m) => !find(list, m))]
      return [tag, values.flatMap((v) => (same(find(mine, v), find(old, v)) ? (find(list, v) ?? []) : (find(mine, v) ?? []))).sort((a, b) => a.value - b.value)]
    }),
  )
  return { ...doc, rows: [...rows, ...now.rows.filter((r) => !at(doc.rows, r) && !at(was.rows, r))], names, order: doc.order.join() === was.order.join() || doc.order.length !== now.order.length ? now.order : doc.order }
}

export const nameOf = (doc: Doc, axis: Axis, value: number): Named | undefined => doc.names[axis.tag].find((n) => near(n.value, value))

type Word = { role: Role; word: string }
/** The name a place gets from the names of its values, its words, and the axes whose value has none. */
export function composed(font: Font, doc: Doc, at: Place): { name: string; words: Word[]; missing: Axis[] } {
  const words: Word[] = []
  const missing: Axis[] = []
  for (const tag of doc.order) {
    const axis = font.axes.find((a) => a.tag === tag)!
    const role = roleOf(doc, tag)
    if (role === "none") continue
    const named = nameOf(doc, axis, at[tag])
    if (named) { if (!named.elidable) words.push({ role, word: named.name }) }
    else if (!near(at[tag], axis.default)) missing.push(axis)
  }
  return { name: words.map((w) => w.word).join(" ") || "Regular", words, missing }
}

/** The name of an instance without the slope of its font: the same in the upright and in the italic one. */
export const plainName = (font: Font, doc: Doc, row: Row): string => row.name ?? composed(font, doc, row.at).name
/** A name as a font has it: "Regular" is "Italic" in the italic one, "Bold" is "Bold Italic". */
export const inFontName = (font: Font, name: string): string => (font.italic && !SLOPE.test(name) ? (name === "Regular" ? "Italic" : `${name} Italic`) : name)
export const shownName = (font: Font, doc: Doc, row: Row): string => inFontName(font, plainName(font, doc, row))
export const rowAt = (font: Font, doc: Doc, at: Place): Row | undefined => doc.rows.find((r) => same(font, r.at, at))

export type Style = { family: string; style: string; more: More; /** The axes whose value has no class yet. */ classless: Axis[] }
/** A static font at a place: its family, its style, and what the font can't tell of it. With `inFamily` the words of width, size and the others go in the family. */
export function styleOf(font: Font, doc: Doc, row: Row, family: string, inFamily: boolean): Style {
  const { name, words, missing } = composed(font, doc, row.at)
  const more: More = { bold: null, italic: null }
  const classless: Axis[] = []
  for (const a of font.axes) {
    const kind = classOf(doc, a.tag)
    if (kind) { const cls = clsOf(doc, a.tag, row.at[a.tag]); if (cls === undefined) classless.push(a); else more[kind] = cls }
    if (roleOf(doc, a.tag) === "slope" && REGISTERED[a.tag] !== "slope") more.italic = !near(row.at[a.tag], a.default)
  }
  // A name typed by hand is not taken apart: it is all in the style.
  const own = missing.length > 0 || (row.name !== undefined && row.name !== name)
  if (own) return { family, style: shownName(font, doc, row), more, classless }
  const weight = font.axes.find((a) => roleOf(doc, a.tag) === "weight" && doc.names[a.tag].some((n) => typeof n.linked === "number"))
  const out = words.filter((w) => inFamily && (w.role === "width" || w.role === "optical" || w.role === "other"))
  const left = words.filter((w) => !out.includes(w))
  const rest = left.filter((w) => w.role !== "slope")
  if (weight && rest.length === 1 && rest[0].role === "weight") more.bold = doc.names[weight.tag].some((n) => typeof n.linked === "number" && near(n.linked, row.at[weight.tag]))
  return { family: [family, ...out.map((w) => w.word)].join(" "), style: inFontName(font, left.map((w) => w.word).join(" ") || "Regular"), more, classless }
}
/** The family of the new fonts of a font: the one typed, but a font of another family keeps its own. */
export const familyFor = (family: Family, font: Font, typed: string): string => (baseOf(font) === family.name || typed !== family.name ? typed : baseOf(font))

/** The values without a name that keep an instance from having its own. */
export const missingOf = (font: Font, doc: Doc, row: Row): Axis[] => (row.name ? [] : composed(font, doc, row.at).missing)

/** The instances of the fonts whose name is not the one their values have now. */
export const outdated = (font: Font, doc: Doc): Row[] => doc.rows.filter((r) => { const c = composed(font, doc, r.at); return r.inFont && r.name && !c.missing.length && c.name !== r.name })

/** What changed since the fonts were read, as Write puts it. */
export function changesOf(family: Family, first: Doc, doc: Doc): Changes {
  const [font] = family.fonts
  const styles = (row: Row) => Object.fromEntries(family.fonts.map((f) => [f.id, shownName(f, doc, row)]))
  const instances: Changes["instances"] = []
  for (const r of doc.rows) {
    const was = r.fromFont && first.rows.find((f) => f.id === r.id)
    if (was && !r.inFont) instances.push({ kind: "remove", at: r.at, styles: {} })
    else if (was && plainName(font, doc, r) !== was.name) instances.push({ kind: "rename", at: r.at, styles: styles(r) })
    else if (!r.fromFont && r.inFont) instances.push({ kind: "add", at: r.at, styles: styles(r) })
  }
  const values: Changes["values"] = {}
  for (const [tag, list] of Object.entries(doc.names)) {
    const was = first.names[tag]
    const now = list.filter((n) => !was.some((w) => near(w.value, n.value) && w.name === n.name && w.elidable === n.elidable))
    const gone = was.filter((w) => !list.some((n) => near(w.value, n.value))).map((w) => ({ ...w, name: null }))
    if (now.length || gone.length) values[tag] = [...now, ...gone]
  }
  return { instances, values, order: first.order.join() === doc.order.join() ? null : doc.order }
}

/** What Write would do, in words. */
export function said(font: Font, first: Doc, doc: Doc, changes: Changes): string[] {
  const out: string[] = []
  const name = (at: Place) => shownName(font, doc, rowAt(font, doc, at)!)
  const list = (all: string[]) => all.slice(0, 4).join(", ") + (all.length > 4 ? ` and ${all.length - 4} more` : "")
  for (const [kind, word] of [["add", "added"], ["remove", "taken out"], ["rename", "renamed"]] as const) {
    const all = changes.instances.filter((i) => i.kind === kind)
    if (all.length) out.push(`${all.length} instance${all.length === 1 ? "" : "s"} ${word}: ${list(all.map((i) => name(i.at)))}`)
  }
  for (const a of font.axes) for (const v of changes.values[a.tag] ?? []) {
    const was = first.names[a.tag].find((n) => near(n.value, v.value))
    if (v.name === null) out.push(`${a.name} ${v.value} has no name any more (it was “${was!.name}”)`)
    else out.push(`${a.name} ${v.value} is “${v.name}”${v.elidable ? ", left out of the names" : was?.elidable ? ", written in the names" : ""}`)
  }
  if (changes.order) out.push(`The words of the names in this order: ${doc.order.filter((t) => doc.names[t].length).map((t) => font.axes.find((a) => a.tag === t)!.name).join(", ")}`)
  return out
}

/** Why Write can't go on: an instance with a value without a name, two with the same name. */
export function blocked(font: Font, doc: Doc, changes: Changes): string[] {
  const out: string[] = []
  const rows = doc.rows.filter((r) => r.inFont)
  const none = new Set(rows.flatMap((r) => missingOf(font, doc, r).map((a) => `${a.name} ${r.at[a.tag]}`)))
  if (none.size) out.push(`${[...none].join(", ")} ${none.size === 1 ? "has" : "have"} no name: type it in the title of the column or row, or take out the instances there.`)
  const touched = changes.instances.filter((i) => i.kind !== "remove").map((i) => rowAt(font, doc, i.at)!)
  const twice = new Set(touched.filter((r) => rows.some((x) => x !== r && shownName(font, doc, x) === shownName(font, doc, r))).map((r) => shownName(font, doc, r)))
  if (twice.size) out.push(`More than one instance is ${[...twice].map((n) => `“${n}”`).join(", ")}: give them different names.`)
  return out
}
