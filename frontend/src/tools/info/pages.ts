import type { ToolId } from "@/tools"
import type { BitsTopic } from "@/tools/info/BitsPanel"

/** A value of the font tables, as a page shows it. */
export type Field = {
  key: string
  label?: string
  /** Seldom needed: behind "more values" in the panel, and hidden at first in the view of its topic. */
  more?: boolean
  /** A flag that is on in many fonts: on, it stays behind "more values". */
  usual?: boolean
}
/** Where a value is changed: a tool and one of its pages. */
export type Place = { tool: ToolId; page?: string; title: string; /** The fix to show there. */ focus?: string }
export type Topic = {
  id: string
  title: string
  fields: Field[]
  open?: boolean
  bits?: BitsTopic
  /** The tool that changes its values: Fonts, which only shows them, says it and goes there. None: they are only shown. */
  place?: Place
}

/** The names of the font, by ID, as every tool calls them. */
export const NAME_LABEL: Record<number, string> = {
  1: "Family name",
  2: "Style name",
  4: "Full name",
  6: "PostScript name",
  16: "OT family name",
  17: "OT style name",
  0: "Copyright",
  7: "Trademark",
  8: "Manufacturer",
  9: "Designer",
  10: "Description",
  11: "Vendor URL",
  12: "Designer URL",
  13: "License",
  14: "License URL",
}
/** The names as columns: their values are in the rows of the name table (`names`), and an edit is a set-name command. */
export const nameKey = (id: number) => `name.${id}`
export const nameIdOf = (key: string) => (key.startsWith("name.") ? Number(key.slice(5)) : null)
const nameField = (id: number): Field => ({ key: nameKey(id), label: NAME_LABEL[id] })

const NAMES: Topic = {
  id: "names",
  title: "Names",
  fields: [1, 16, 17, 4, 6].map(nameField),
  place: { tool: "names", page: "names", title: "Names and style" },
}
const STYLE: Topic = {
  id: "style",
  title: "Style",
  open: true,
  fields: [
    { key: "os2.ribbi", label: "RIBBI style" },
    { key: "os2.weight", label: "Weight class" },
    { key: "os2.width", label: "Width class" },
    { key: "os2.italic", label: "Italic" },
    { key: "os2.oblique", label: "Oblique" },
    { key: "os2.wws", label: "WWS consistent", more: true, usual: true },
  ],
  place: { tool: "names", page: "names", title: "Names and style" },
}
const SLOPE: Topic = {
  id: "slope",
  title: "Slope",
  fields: [
    { key: "post.italic-angle", label: "Italic angle" },
    { key: "hhea.rise", label: "Caret slope rise" },
    { key: "hhea.run", label: "Caret slope run" },
    { key: "hhea.offset", label: "Caret offset" },
    { key: "hhea.angle", label: "Caret angle (from slope rise and run)", more: true },
  ],
  place: { tool: "check", title: "Check › Slope", focus: "fix.italic-angle" },
}
/** The values of the slope typed with the style: the caret slope follows the angle. */
const BY_HAND = SLOPE.fields.filter((f) => f.key === "post.italic-angle" || f.key === "hhea.offset")
const LINE: Topic = {
  id: "line",
  title: "Line height",
  fields: [
    { key: "hhea.ascent", label: "Ascender (hhea)" },
    { key: "hhea.descent", label: "Descender (hhea)" },
    { key: "hhea.line-gap", label: "Line gap (hhea)" },
    { key: "os2.typo-metrics", label: "Use typo metrics" },
  ],
  place: { tool: "metrics", page: "line", title: "Metrics › Line height" },
}
const HEIGHTS: Topic = {
  id: "heights",
  title: "Heights and widths",
  fields: [
    { key: "os2.x-height", label: "x-height" },
    { key: "os2.cap-height", label: "Cap height" },
    { key: "os2.avg-width", label: "Average width" },
    { key: "post.fixed-pitch", label: "Monospaced" },
    { key: "post.underline-position", label: "Underline position" },
    { key: "post.underline-thickness", label: "Underline thickness" },
  ],
  place: { tool: "metrics", page: "heights", title: "Metrics › Heights and widths" },
}
const CREDITS: Topic = {
  id: "names",
  title: "Credits and license",
  fields: [0, 7, 8, 9, 11, 12, 10, 13, 14].map(nameField),
  place: { tool: "names", page: "info", title: "Names and style › Info and license" },
}
const VERSION: Topic = {
  id: "license",
  title: "Version and embedding",
  bits: "embedding",
  fields: [
    { key: "head.revision", label: "Font revision" },
    { key: "os2.vendor", label: "Vendor ID" },
    { key: "os2.embedding", label: "Embedding" },
    { key: "os2.no-subsetting", more: true },
    { key: "os2.bitmap-only", label: "Bitmap embedding only", more: true },
  ],
  place: { tool: "names", page: "info", title: "Names and style › Info and license" },
}
const CFF: Topic = {
  id: "cff",
  title: "CFF names",
  fields: [
    { key: "cff.font-name", label: "CFF PostScript name" },
    { key: "cff.full-name", label: "CFF full name" },
    { key: "cff.family-name", label: "CFF family name" },
    { key: "cff.weight", label: "CFF weight" },
    { key: "cff.version", label: "CFF version", more: true },
    { key: "cff.notice", label: "CFF notice", more: true },
    { key: "cff.copyright", label: "CFF copyright", more: true },
    { key: "cff.unique-id", label: "CFF unique ID", more: true },
  ],
  place: { tool: "names", page: "all", title: "Names and style › All names" },
}
const COVERAGE: Topic = {
  id: "coverage",
  title: "Character ranges",
  fields: [
    { key: "os2.unicode-ranges", label: "Unicode ranges" },
    { key: "os2.code-pages", label: "Code page ranges" },
  ],
  place: { tool: "glyphs", title: "Glyph set › Character ranges", focus: "os2.recalc-unicode-ranges" },
}
const TABLES: Topic = {
  id: "tables",
  title: "Technical values",
  bits: "technical",
  fields: [
    { key: "head.upm" },
    { key: "os2.version", label: "OS/2 table version" },
    { key: "post.format", label: "post table format" },
    { key: "head.created" },
    { key: "head.modified" },
    { key: "os2.max-context", more: true },
    { key: "head.x-min", label: "Bounding box x min", more: true },
    { key: "head.y-min", label: "Bounding box y min", more: true },
    { key: "head.x-max", label: "Bounding box x max", more: true },
    { key: "head.y-max", label: "Bounding box y max", more: true },
    { key: "head.lowest-ppem", label: "Smallest readable size (ppem)", more: true },
    { key: "head.direction", label: "Font direction hint", more: true },
  ],
}

/** Every topic, in the order of the menu: what Fonts shows, and where each value is changed. */
export const EVERY_TOPIC = [NAMES, STYLE, SLOPE, LINE, HEIGHTS, VERSION, CFF, COVERAGE, TABLES]
export const placeOf = (key: string): Place | null => [...EVERY_TOPIC, CREDITS].find((t) => t.fields.some((f) => f.key === key))?.place ?? (key.startsWith("os2.bold") || key === "os2.regular" || key === "name.2" ? STYLE.place! : null)
/** What the rules of Build names start from: of a static font it is chosen there, and All names only shows it. */
const CHOSEN_IN_BUILD = ["os2.weight", "os2.width", "os2.italic", "os2.oblique"]
export const chosenInBuild = (key: string, variable: boolean) => CHOSEN_IN_BUILD.includes(key) && !variable
const ALL_NAMES: Place = { tool: "names", page: "all", title: "All names" }
export const BUILD_NAMES: Place = { tool: "names", page: "names", title: "Build names" }
/** Where a place leads for some fonts: Build names has no variable fonts, whose values are in All names. */
export const placeFor = (place: Place, variable: boolean): Place => (variable && place.tool === "names" && place.page === "names" ? { ...ALL_NAMES, title: place.title } : place)
/** The page where the value of a problem is typed: a name in All names, not where it is built, and the angle there too, not where it is measured. */
export const typedIn = (key: string, variable: boolean): Place => {
  const place = placeOf(key)
  if (chosenInBuild(key, variable)) return BUILD_NAMES
  return !place || place === STYLE.place || key.startsWith("name.") || BY_HAND.some((f) => f.key === key) ? ALL_NAMES : place
}

export type InfoPage = {
  /** Its settings are remembered under this. */
  id: string
  /** `view`: the values are only shown. `edit`: they are changed here and wait for Write. */
  mode: "view" | "edit"
  /** What the page is for, in a line over the table: a page of one topic has no views there. */
  about?: string
  topics: Topic[]
  /** The view with the columns the user chooses. */
  base?: string[]
  /** What the table shows of the font itself, before the values of the topic. */
  lead: string[]
  /** The commands of the selected fonts and of a row. */
  names?: boolean
  embedding?: boolean
  /** The file, its tables and features at the end of the panel. */
  file?: boolean
}
const BASE = ["style", "format", "os2.weight", "os2.width", "head.revision", "glyphs", "hinting"]
export const PAGES = {
  values: { id: "fonts", mode: "view", topics: EVERY_TOPIC, base: BASE, lead: [], file: true },
  info: { id: "info", mode: "edit", topics: [CREDITS, VERSION], lead: [], embedding: true },
  all: { id: "all-names", mode: "edit", topics: [NAMES, { ...STYLE, fields: [...STYLE.fields, ...BY_HAND] }, CFF], lead: [], names: true },
  heights: { id: "heights", mode: "edit", about: "The heights of the letters, their average width and the underline. The line height doesn't use them.", topics: [HEIGHTS], lead: ["style"] },
} satisfies Record<string, InfoPage>
export type InfoPageId = keyof typeof PAGES

/** A page with what follows from its topics. */
export type OpenPage = InfoPage & {
  /** The topics with a section of their own in the panel: the names have the first, with lines of another kind. */
  sections: Topic[]
  /** The views of the table: Base (its columns and those added with "+"), then one per topic with its fields as columns. */
  views: { id: string; title: string }[]
  /** The names of the first section of the panel. */
  mainNames: number[]
  /** What the user left in this page. */
  stored: (key: string) => string | null
  store: (key: string, value: string) => void
}
export function openPage(id: InfoPageId): OpenPage {
  const page: InfoPage = PAGES[id]
  return {
    ...page,
    sections: page.topics.filter((t) => t.id !== "names"),
    views: [...(page.base ? [{ id: "base", title: "Base" }] : []), ...page.topics.map((t) => ({ id: t.id, title: t.title }))],
    mainNames: (page.topics.find((t) => t.id === "names")?.fields ?? []).map((f) => nameIdOf(f.key)!),
    stored: (key) => localStorage.getItem(`fontthings.${page.id}.${key}`),
    store: (key, value) => localStorage.setItem(`fontthings.${page.id}.${key}`, value),
  }
}

/** The name of a value, as the pages show it: undefined for one they don't show. */
export const topicLabel = (key: string) => [...EVERY_TOPIC, CREDITS].flatMap((t) => t.fields).find((f) => f.key === key)?.label
/** A title in the middle of a sentence: lower case, but for the names that keep their capital. */
export const lower = (title: string) => (/^(Unicode|PostScript|Macintosh|OS\/2|CFF|ID)\b/.test(title) ? title : title.charAt(0).toLowerCase() + title.slice(1))
/** The title of a recalculation without the field (x-height, not x-height (sxHeight)). */
export const plain = (title: string) => title.replace(/ \([a-z]+[A-Z]\w*\)$/, "")
