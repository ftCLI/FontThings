/**
 * The rules of a typed value, the same in every field: the cells of Fonts (EditBox), the options
 * of the Converter, the parameters of Fix and of the dialogs of Fonts (NumberField).
 */

/** What a field takes: its kind and limits, and what an empty field does. */
export type Limits = {
  kind: string
  min: number | null
  max: number | null
  /** Emptied, the value is deleted from the font. */
  deletable?: boolean
  /** What an empty field means ("as the font"): it can be left empty. */
  empty?: string
}

/** What a typed value can be, from the limits ftcli knows: said under the field before anything is wrong. `range`: the limits alone. */
export function limits(column: Limits, range = false): string | null {
  if (column.kind === "text") return "1 to 4 letters, digits or marks, without accents"
  if (column.kind !== "int" && column.kind !== "float") return null
  const what = column.kind === "int" ? "A whole number" : "A number"
  // A value the font can be without: emptied, it is deleted.
  const empty = range ? "" : column.empty ? `; empty: ${column.empty}` : column.deletable ? "; empty to delete it" : ""
  if (column.min !== null && column.max !== null) return `${what} from ${column.min} to ${column.max}${empty}`
  if (column.min !== null) return `${what}, ${column.min} or more${empty}`
  if (column.max !== null) return `${what}, ${column.max} at most${empty}`
  return null
}

/**
 * Why a text can't be the value of a column of numbers or of the vendor ID, or null. `sure`:
 * more typing won't make it right, so it is said at once; the rest (a number not yet finished)
 * waits for Enter.
 */
export function typedProblem(column: Limits, text: string): { reason: string; sure: boolean } | null {
  // The limits alone: what an empty field does is not a reason.
  const can = limits(column, true)
  if (column.kind === "text") return /^[\x20-\x7e]{1,4}$/.test(text) ? null : { reason: can ?? "", sure: text !== "" }
  if (column.kind !== "int" && column.kind !== "float") return null
  if ((column.deletable || column.empty) && text === "") return null
  // A decimal comma is read as a point.
  const t = text.replace(",", ".")
  const whole = column.kind === "int"
  const what = can ? can[0].toLowerCase() + can.slice(1) : whole ? "a whole number" : "a number, as -12.5"
  if (!/\d/.test(t) && /^[-+]?\.?$/.test(t)) return { reason: can ?? (whole ? "Type a whole number" : "Type a number"), sure: false }
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return { reason: `Only digits: ${what}`, sure: true }
  const n = Number(t)
  if (whole && !Number.isInteger(n)) return { reason: `No decimals: ${what}`, sure: true }
  if (column.max !== null && n > column.max) return { reason: `Too high: ${what}`, sure: n > 0 }
  if (column.min !== null && n < column.min) return { reason: `Too low: ${what}`, sure: n < 0 }
  return null
}
