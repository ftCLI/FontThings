import type { StemsChoice, StemsGlyph, StemsState, StemsZone } from "@/lib/api"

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

/** What a zone is for, by the letters that end in it. */
export function zoneName(z: StemsZone, glyphs: StemsGlyph[]): string {
  if (z.kind === "baseline") return "Baseline"
  const ends = (letters: string, side: "low" | "high") => glyphs.some((g) => g.code !== null && g.code < 128 && letters.includes(String.fromCharCode(g.code)) && g[side] >= z.low && g[side] <= z.high)
  if (z.kind === "bottom") return ends("gpqy", "low") ? "Descender" : "Other zone"
  if (ends("xzo", "high")) return "x-height"
  if (ends("HIO", "high")) return ends("170", "high") ? "Caps, figures" : "Cap height"
  if (ends("170", "high")) return "Figures"
  if (ends("bdhl", "high")) return "Ascender"
  return "Other zone"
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

/** The values of one tab taken from others: the measured ones, those of the font, or none. */
export function startFrom(choice: StemsChoice, from: StemsChoice | null, what: "stems" | "zones" | "both"): StemsChoice {
  const next = { ...choice }
  if (what !== "zones") Object.assign(next, { std_h: from?.std_h ?? null, snap_h: from?.snap_h ?? [], std_v: from?.std_v ?? null, snap_v: from?.snap_v ?? [] })
  if (what !== "stems") next.zones = from?.zones ?? []
  return next
}
