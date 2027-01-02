import type { Axis, Font, Place } from "./api"

/** How finely an axis moves: by whole numbers, or by less when its range is short (ital 0 to 1). */
export function stepOf(axis: Axis): number {
  const range = axis.max - axis.min
  return range >= 20 ? 1 : range >= 2 ? 0.1 : 0.01
}

/** A value of the axis: within its limits, without the tail of a sum of decimals. */
export function fit(axis: Axis, value: number): number {
  return Math.min(axis.max, Math.max(axis.min, Number(value.toFixed(3))))
}

export const defaults = (font: Font): Place => Object.fromEntries(font.axes.map((a) => [a.tag, a.default]))

export const settings = (at: Place): string => Object.entries(at).map(([tag, v]) => `"${tag}" ${v}`).join(", ")

/** "wght 640 · wdth 128": the axes that are not at their default. */
export function describe(font: Font, at: Place): string {
  const moved = font.axes.filter((a) => at[a.tag] !== a.default).map((a) => `${a.tag} ${at[a.tag]}`)
  return moved.length ? moved.join(" · ") : "Default"
}

/** One value: the font keeps more decimals than the page shows. */
export const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.002

export const same = (font: Font, a: Place, b: Place): boolean => font.axes.every((x) => near(a[x.tag] ?? x.default, b[x.tag] ?? x.default))

/** An axis that plays goes from end to end and back, and starts from where it is. */
export function played(axis: Axis, from: number, seconds: number, length = 4): number {
  const range = axis.max - axis.min
  const turn = (((from - axis.min) / range + seconds / length) % 2 + 2) % 2
  const value = axis.min + range * (turn > 1 ? 2 - turn : turn)
  const step = stepOf(axis)
  return fit(axis, Math.round(value / step) * step)
}
