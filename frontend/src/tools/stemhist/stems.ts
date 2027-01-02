import type { Ends, StemhistFont, StemsChoice, StemsGlyph, StemsState, StemsZone } from "./api"

/** Horizontal stems (the bar of H) or vertical ones (its posts). */
export type Way = "h" | "v"
export type Measures = Pick<StemsState, "glyphs" | "max_zone">

/** A stem this far from a width chosen is brought to it by the hints at small sizes. */
export const NEAR = 2

export const widthOf = ([low, high]: [number, number]) => high - low
export const stemsOf = (choice: StemsChoice, way: Way) => (way === "h" ? { std: choice.std_h, snap: choice.snap_h } : { std: choice.std_v, snap: choice.snap_v })
const withStems = (choice: StemsChoice, way: Way, std: number | null, snap: number[]): StemsChoice => (way === "h" ? { ...choice, std_h: std, snap_h: snap } : { ...choice, std_v: std, snap_v: snap })

/** How many stems have each width. */
export function countWidths(glyphs: StemsGlyph[], way: Way): Map<number, number> {
  const found = new Map<number, number>()
  for (const g of glyphs) for (const s of g[way]) found.set(widthOf(s), (found.get(widthOf(s)) ?? 0) + 1)
  return found
}

/** A width taken, or left when it was: the first one is the standard, and the one left gives its place to the nearest. */
export function toggleWidth(choice: StemsChoice, way: Way, width: number): StemsChoice {
  const { std, snap } = stemsOf(choice, way)
  if (!snap.includes(width)) return withStems(choice, way, std ?? width, [...snap, width].sort((a, b) => a - b))
  const left = snap.filter((w) => w !== width)
  const nearest = [...left].sort((a, b) => Math.abs(a - width) - Math.abs(b - width))[0] ?? null
  return withStems(choice, way, std === width ? nearest : std, left)
}

export const standard = (choice: StemsChoice, way: Way, width: number) => withStems(choice, way, width, stemsOf(choice, way).snap)

/** The glyphs that end at each height. */
export function heightsOf(glyphs: StemsGlyph[]): Map<number, StemsGlyph[]> {
  const found = new Map<number, StemsGlyph[]>()
  for (const g of glyphs)
    for (const y of new Set([g.low, g.high])) {
      const there = found.get(y)
      if (there) there.push(g)
      else found.set(y, [g])
    }
  return found
}

export const zoneAt = (zones: StemsZone[], y: number) => zones.find((z) => y >= z.low && y <= z.high)
export const zoneText = (z: StemsZone) => (z.low === z.high ? String(z.low) : `${z.low} to ${z.high}`)

/** Where the letters end, as `zoneName` needs them. */
export const endsOf = (glyphs: StemsGlyph[]): Ends => Object.fromEntries(glyphs.flatMap((g) => (g.code !== null && g.code < 128 ? [[String.fromCharCode(g.code), [g.low, g.high]]] : [])))

const OTHER = "Other zone"
/** What a zone is for, by the letters that end in it: those of `NAMING` in stems.py. */
export function zoneName(z: StemsZone, ends: Ends): string {
  if (z.kind === "baseline") return "Baseline"
  const some = (letters: string, side: 0 | 1) => [...letters].some((c) => ends[c] && ends[c][side] >= z.low && ends[c][side] <= z.high)
  if (z.kind === "bottom") return some("gpqy", 0) ? "Descender" : OTHER
  if (some("xzo", 1)) return "x-height"
  if (some("HIO", 1)) return some("170", 1) ? "Caps, figures" : "Cap height"
  if (some("170", 1)) return "Figures"
  if (some("bdhl", 1)) return "Ascender"
  return OTHER
}

/** The edge where the flat glyphs end: the round ones go past it. */
export const flatOf = (z: StemsZone) => (z.kind === "top" ? z.low : z.high)

/** A zone of several fonts, each at its own height. */
export type ZoneColumn = { name: string; /** About where it is, in ems. */ at: number; zones: Map<number, StemsZone> }
export type EndsOf = Map<number, { upm: number; ends: Ends }>
/** Two zones without a name are the same one in two fonts when they are this near, in ems. */
const SAME = 0.025

/**
 * The zones of some fonts side by side, from the lowest: those with one name in one column, the
 * others with the nearest ones. A font without a zone has no place in its column.
 */
export function zoneColumns(fonts: StemhistFont[], ends: EndsOf): ZoneColumn[] {
  const columns: ZoneColumn[] = []
  for (const font of fonts) {
    const known = ends.get(font.id)
    const upm = known?.upm ?? 1000
    for (const z of font.values.zones) {
      const at = flatOf(z) / upm
      // The figures as tall as the capitals have no zone of their own.
      const name = zoneName(z, known?.ends ?? {}).replace("Caps, figures", "Cap height")
      const free = columns.filter((c) => c.name === name && !c.zones.has(font.id))
      const near = name === OTHER ? free.filter((c) => Math.abs(c.at - at) <= SAME && [...c.zones.values()][0].kind === z.kind).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0] : free[0]
      if (near) {
        near.at = (near.at * near.zones.size + at) / (near.zones.size + 1)
        near.zones.set(font.id, z)
      } else columns.push({ name, at, zones: new Map([[font.id, z]]) })
    }
  }
  return columns.sort((a, b) => a.at - b.at)
}

/** The columns there is room for: those without a name are left out first, from the highest. */
export function columnsIn(columns: ZoneColumn[], room: number): ZoneColumn[] {
  if (columns.length <= room) return columns
  const left = [...columns]
  while (left.length > Math.max(1, room)) {
    const other = left.map((c) => c.name).lastIndexOf(OTHER)
    left.splice(other < 0 ? left.length - 1 : other, 1)
  }
  return left
}

/** The widths of a font one way, the standard one among them. */
export const widthsOf = (v: StemsChoice, way: "h" | "v"): number[] => [...new Set([...v[`snap_${way}`], ...(v[`std_${way}`] === null ? [] : [v[`std_${way}`]!])])].sort((a, b) => a - b)

/** The widths there is room for, in px, the standard one always among them, and how many are left out. */
export function widthsIn(snap: number[], std: number | null, room: number): { shown: number[]; more: number } {
  const size = (w: number) => String(w).length * 7 + 6
  const total = (list: number[]) => list.reduce((n, w) => n + size(w), 0)
  if (total(snap) <= room) return { shown: snap, more: 0 }
  const shown = [...snap]
  while (shown.length > 1 && total(shown) + 24 > room) shown.splice(shown[shown.length - 1] === std ? shown.length - 2 : shown.length - 1, 1)
  return { shown, more: snap.length - shown.length }
}

/**
 * A height clicked. Out of the zones it makes the nearest one reach it, when that stays as low as
 * a zone can be, or starts one; in a zone it takes its nearest edge there. The edge itself is
 * taken back, and the only height of a zone takes the zone away.
 */
export function clickHeight(choice: StemsChoice, y: number, { glyphs, max_zone }: Measures): StemsChoice {
  const inside = zoneAt(choice.zones, y)
  const put = (old: StemsZone | null, zone: StemsZone | null): StemsChoice => ({
    ...choice,
    zones: [...choice.zones.filter((z) => z !== old), ...(zone ? [zone] : [])].sort((a, b) => a.low - b.low || a.high - b.high),
  })
  if (inside) {
    const { low, high } = inside
    if (low === high) return put(inside, null)
    if (y === low) return put(inside, { ...inside, low: high })
    if (y === high) return put(inside, { ...inside, high: low })
    return put(inside, y - low < high - y ? { ...inside, low: y } : { ...inside, high: y })
  }
  const reach = (z: StemsZone) => Math.max(z.high, y) - Math.min(z.low, y)
  const nearest = [...choice.zones].sort((a, b) => reach(a) - reach(b))[0]
  if (nearest && reach(nearest) <= max_zone) return put(nearest, { ...nearest, low: Math.min(nearest.low, y), high: Math.max(nearest.high, y) })
  const tops = glyphs.filter((g) => g.high === y).length
  const bottoms = glyphs.filter((g) => g.low === y).length
  const base = !choice.zones.some((z) => z.kind === "baseline") && y <= 0 && y >= -max_zone
  return put(null, { low: y, high: y, kind: base ? "baseline" : tops >= bottoms && y > 0 ? "top" : "bottom" })
}

/** No zone and no stem. */
export const noValues = (c: StemsChoice) => c.std_h === null && c.std_v === null && !c.zones.length

/** The values of one tab taken from others: the measured ones, those of the font, or none. */
export function startFrom(choice: StemsChoice, from: StemsChoice | null, what: "stems" | "zones" | "both"): StemsChoice {
  const next = { ...choice }
  if (what !== "zones") Object.assign(next, { std_h: from?.std_h ?? null, snap_h: from?.snap_h ?? [], std_v: from?.std_v ?? null, snap_v: from?.snap_v ?? [] })
  if (what !== "stems") next.zones = from?.zones ?? []
  return next
}

/** A zone typed by hand, or one (`old`) with its edges typed again. */
export function putZone(choice: StemsChoice, old: StemsZone | null, low: number, high: number, { glyphs, max_zone }: Measures): StemsChoice {
  const inside = (y: number) => y >= low && y <= high
  const tops = glyphs.filter((g) => inside(g.high)).length
  const bottoms = glyphs.filter((g) => inside(g.low)).length
  const base = !choice.zones.some((z) => z.kind === "baseline") && high <= 0 && low >= -max_zone
  const kind = old?.kind ?? (base ? "baseline" : tops >= bottoms && high > 0 ? "top" : "bottom")
  return { ...choice, zones: [...choice.zones.filter((z) => !(old && z.low === old.low && z.high === old.high)), { low, high, kind }].sort((a, b) => a.low - b.low || a.high - b.high) }
}
