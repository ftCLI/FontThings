import type { BitsTopic } from "@/tools/info/BitsPanel"

/** A value of the font tables, as Fonts shows it. */
export type Field = {
  key: string
  label?: string
  /** Seldom needed: behind "more values" in the panel, and hidden at first in the view of its topic. */
  more?: boolean
  /** A flag that is on in many fonts: on, it stays behind "more values". */
  usual?: boolean
}
export type Topic = { id: string; title: string; fields: Field[]; open?: boolean; bits?: BitsTopic }
/** The topics of the fields: the same order in the "+" menu and in the panel. */
export const TOPICS: Topic[] = [
  {
    id: "style",
    title: "Style",
    open: true,
    bits: "style",
    fields: [
      // One menu for the style name and the Regular, Bold and Italic flags: one choice of four; one by one the flags are in Bits.
      { key: "os2.ribbi", label: "RIBBI style" },
      { key: "os2.weight", label: "Weight class" },
      { key: "os2.width", label: "Width class" },
      { key: "post.italic-angle" },
      { key: "os2.oblique", more: true },
      { key: "post.fixed-pitch", label: "Monospaced", more: true },
      { key: "os2.wws", label: "WWS consistent", more: true, usual: true },
      { key: "hhea.rise", label: "Caret slope rise", more: true },
      { key: "hhea.run", label: "Caret slope run", more: true },
      { key: "hhea.offset", label: "Caret offset", more: true },
    ],
  },
  {
    id: "metrics",
    title: "Metrics",
    fields: [
      { key: "head.upm" },
      { key: "os2.x-height" },
      { key: "os2.cap-height" },
      { key: "hhea.ascent", label: "Ascender (hhea)" },
      { key: "hhea.descent", label: "Descender (hhea)" },
      { key: "hhea.line-gap", label: "Line gap (hhea)" },
      { key: "os2.typo-metrics", label: "Use typo metrics", more: true, usual: true },
      { key: "os2.avg-width", label: "Average width", more: true },
      { key: "post.underline-position", label: "Underline position", more: true },
      { key: "post.underline-thickness", label: "Underline thickness", more: true },
    ],
  },
  {
    id: "license",
    title: "Version and license",
    bits: "embedding",
    fields: [
      { key: "head.revision", label: "Font revision" },
      { key: "os2.vendor", label: "Vendor ID" },
      { key: "os2.embedding", label: "Embedding" },
      { key: "os2.no-subsetting", more: true },
      { key: "os2.bitmap-only", label: "Bitmap embedding only", more: true },
      { key: "head.created", more: true },
      { key: "head.modified", more: true },
    ],
  },
  {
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
  },
  {
    id: "technical",
    title: "Technical",
    bits: "technical",
    fields: [
      { key: "os2.unicode-ranges", label: "Unicode ranges" },
      { key: "os2.code-pages", label: "Code page ranges" },
      { key: "os2.version", label: "OS/2 table version" },
      { key: "post.format", label: "post table format" },
      { key: "os2.max-context", more: true },
      { key: "head.x-min", label: "Bounding box x min", more: true },
      { key: "head.y-min", label: "Bounding box y min", more: true },
      { key: "head.x-max", label: "Bounding box x max", more: true },
      { key: "head.y-max", label: "Bounding box y max", more: true },
      { key: "head.lowest-ppem", label: "Smallest readable size (ppem)", more: true },
      { key: "head.direction", label: "Font direction hint", more: true },
      { key: "hhea.angle", label: "Caret angle (from slope rise and run)", more: true },
    ],
  },
]
/** The name IDs shown first in Names; the others under "All names". */
export const MAIN_NAMES = [1, 16, 17, 4, 6]
export const NAME_LABEL: Record<number, string> = { 1: "Family name", 2: "Style name", 4: "Full name", 6: "PostScript name", 16: "OT family name", 17: "OT style name" }
/** The main names as columns: their values are in the rows of the name table (`names`), and an edit is a set-name command. */
export const nameKey = (id: number) => `name.${id}`
export const NAMES_TOPIC: Topic = { id: "names", title: "Names", fields: MAIN_NAMES.map((id) => ({ key: nameKey(id), label: NAME_LABEL[id] })) }
/** The topics of the views and of the "+" menu: the names first, as in the panel (which has its own Names section). */
export const VIEW_TOPICS = [NAMES_TOPIC, ...TOPICS]

/** The name of a value, as Fonts shows it: undefined for one it doesn't show. */
export const topicLabel = (key: string) => VIEW_TOPICS.flatMap((t) => t.fields).find((f) => f.key === key)?.label
/** A title in the middle of a sentence: lower case, but for the names that keep their capital. */
export const lower = (title: string) => (/^(Unicode|PostScript|Macintosh|OS\/2|CFF|ID)\b/.test(title) ? title : title.charAt(0).toLowerCase() + title.slice(1))
/** The title of a recalculation without the field (x-height, not x-height (sxHeight)). */
export const plain = (title: string) => title.replace(/ \([a-z]+[A-Z]\w*\)$/, "")
