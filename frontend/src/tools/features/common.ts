import type { FixReport } from "@/lib/api"
import type { ReportMessage } from "@/components/report-bar"

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The features in words; the stylistic sets and the character variants are counted by nameOf. */
const NAMES: Record<string, string> = {
  aalt: "Access all alternates",
  afrc: "Alternative fractions",
  fina: "Terminal forms",
  half: "Half forms",
  init: "Initial forms",
  isol: "Isolated forms",
  medi: "Medial forms",
  mgrk: "Mathematical Greek",
  nalt: "Alternate annotation forms",
  ornm: "Ornaments",
  rclt: "Required contextual alternates",
  rlig: "Required ligatures",
  c2sc: "Small caps from capitals",
  calt: "Contextual alternates",
  case: "Case-sensitive forms",
  clig: "Contextual ligatures",
  ccmp: "Glyph composition",
  dlig: "Discretionary ligatures",
  dnom: "Denominators",
  frac: "Fractions",
  hist: "Historical forms",
  hlig: "Historical ligatures",
  liga: "Standard ligatures",
  lnum: "Lining figures",
  locl: "Localized forms",
  numr: "Numerators",
  onum: "Old-style figures",
  ordn: "Ordinals",
  pnum: "Proportional figures",
  rvrn: "Required variation alternates",
  salt: "Stylistic alternates",
  sinf: "Scientific inferiors",
  size: "Optical size",
  smcp: "Small caps",
  subs: "Subscript",
  sups: "Superscript",
  swsh: "Swash",
  titl: "Titling",
  tnum: "Tabular figures",
  zero: "Slashed zero",
}
export const SETS = Array.from({ length: 20 }, (_, i) => `ss${String(i + 1).padStart(2, "0")}`)
export const isSet = (tag: string) => SETS.includes(tag)
export const nameOf = (tag: string) => NAMES[tag] ?? (isSet(tag) ? `Stylistic set ${Number(tag.slice(2))}` : /^cv\d\d$/.test(tag) ? `Character variant ${Number(tag.slice(2))}` : "Other feature")
/** A stylistic set or a character variant: the features with a name of their own. */
export const canHaveName = (tag: string) => isSet(tag) || /^cv(0[1-9]|[1-9]\d)$/.test(tag)

/** The features of GPOS, which are not in the list of those to copy. */
const POSITIONS: Record<string, string> = { abvm: "Marks above", blwm: "Marks below", cpsp: "Capital spacing", curs: "Cursive positioning", kern: "Kerning", mark: "Accents on letters", mkmk: "Accents on accents" }
/** "Small caps (smcp)" */
export const inWords = (tag: string) => `${titleOf(tag)} (${tag})`

/** "Small caps" */
export const titleOf = (tag: string) => POSITIONS[tag] ?? nameOf(tag)

const LANGUAGES = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" })
const SCRIPTS = new Intl.DisplayNames(["en"], { type: "script", fallback: "none" })
/** Those the names of the browser leave out. */
const MORE_LANGUAGES: Record<string, string> = {
  CHP: "Chipewyan",
  IPPH: "Phonetic transcription",
  ISM: "Inari Sami",
  KSM: "Kildin Sami",
  LSM: "Lule Sami",
  NSM: "Northern Sami",
  PGR: "Polytonic Greek",
  SAT: "Santali",
  SKS: "Skolt Sami",
  SLA: "Slavey",
  SSM: "Southern Sami",
}
const inEnglish = (names: Intl.DisplayNames, code: string) => {
  try {
    return code ? names.of(code) : undefined
  } catch {
    return undefined
  }
}
/** A language of a font in words ("Spanish"), or its tag when it has no name. The scripts of India have two tags, an old and a new one: the new one is said. */
export const languageName = (l: { key: string; code: string }) => {
  const [script, tag] = l.key.split("/")
  return `${MORE_LANGUAGES[tag] ?? inEnglish(LANGUAGES, l.code) ?? tag}${/\d$/.test(script) ? ` (${script})` : ""}`
}
export const scriptName = (l: { key: string; script: string }) => inEnglish(SCRIPTS, l.script) ?? l.key.split("/")[0]

/** The stylistic sets first, then the character variants. */
export const bySet = (a: string, b: string) => Number(a.startsWith("cv")) - Number(b.startsWith("cv")) || a.localeCompare(b)

/** How a command went, in a line. */
export function outcome(report: FixReport & { total: number }): ReportMessage {
  const parts = [report.saved ? `${report.saved} of ${plural(report.total, "font")} changed` : "Nothing to change"]
  if (report.cancelled) parts.push("stopped")
  if (report.failed) parts.push(`${report.failed} failed`)
  return { text: parts.join(" · "), error: report.failed > 0, undo: report.saved > 0 && report.overwrite }
}
