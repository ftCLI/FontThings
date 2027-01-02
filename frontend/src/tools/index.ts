import { ArrowSwitchIcon, ChecklistIcon, CheckCircleIcon, FileMovedIcon, IdBadgeIcon, SlidersIcon, TypographyIcon } from "@primer/octicons-react"
import { FeaturesIcon, GlyphSetIcon, MetricsIcon, OtfHintingIcon, OutlinesIcon, SpecimenIcon, TtfHintingIcon, type ToolIcon } from "@/components/tool-icons"

export type ToolId = "fonts" | "check" | "names" | "metrics" | "outlines" | "glyphs" | "features" | "hinting" | "converter" | "specimen" | "files" | "recipes"

export type Tool = {
  id: ToolId
  title: string
  /** One line, on the start screen. */
  summary: string
  icon: ToolIcon
  /** Its pages, as tabs in the header; the first one opens at first. */
  pages?: { id: string; title: string }[]
  /** The ftcli commands the tool does, as the command line names them. */
  commands: string[]
  /** False until the tool is built: the page says so. */
  ready: boolean
}

export type OwnToolId = "stemhist" | "variable"
/** A tool with a screen of its own (`Root.tsx`), in the place of this page: with its fonts, its Write and its Undo. */
export type OwnTool = { id: OwnToolId; title: string; summary: string; icon: ToolIcon }

/** `own`: those with a screen of their own, listed after its tools. */
export type Section = { title: string; tools: Tool[]; own?: OwnTool[] }

export const OWN_TOOLS: OwnTool[] = [
  { id: "stemhist", title: "OTF hinting", summary: "Zones, stems and hints of OTF fonts", icon: OtfHintingIcon },
  { id: "variable", title: "Variable fonts", summary: "Instances, axis names, static fonts", icon: SlidersIcon },
]

/** The sidebar, by topic of the font: look at it, change it, export it, and its files. The order is the one of the start screen. */
export const SECTIONS: Section[] = [
  {
    title: "Overview",
    tools: [
      {
        id: "fonts",
        title: "Fonts",
        summary: "Values, glyphs and features",
        icon: TypographyIcon,
        pages: [
          { id: "values", title: "Values" },
          { id: "glyphs", title: "Glyphs" },
          { id: "features", title: "Features" },
        ],
        commands: ["print font-info", "print font-names", "print instances"],
        ready: true,
      },
      {
        id: "check",
        title: "Check",
        summary: "What is wrong, and its fix",
        icon: CheckCircleIcon,
        commands: ["fix (18 commands)"],
        ready: true,
      },
    ],
  },
  {
    title: "Edit",
    own: OWN_TOOLS,
    tools: [
      {
        id: "names",
        title: "Names and style",
        summary: "Names, weight, italic, license",
        icon: IdBadgeIcon,
        pages: [
          { id: "names", title: "Build names" },
          { id: "rules", title: "Rules" },
          { id: "all", title: "All names" },
          { id: "info", title: "Info and license" },
        ],
        commands: ["assistant", "name", "cff"],
        ready: true,
      },
      {
        id: "metrics",
        title: "Metrics",
        summary: "Line height, heights and widths",
        icon: MetricsIcon,
        pages: [
          { id: "line", title: "Line height" },
          { id: "heights", title: "Heights and widths" },
        ],
        commands: ["fix vertical-metrics", "os2", "post"],
        ready: true,
      },
      { id: "outlines", title: "Outlines", summary: "Contours, units per em and subroutines", icon: OutlinesIcon, commands: ["font", "otf check-outlines", "otf round-coordinates", "otf subr", "otf desubr", "ttf decompose", "ttf scale-upm"], ready: true },
      {
        id: "glyphs",
        title: "Glyph set",
        summary: "Which glyphs, names, characters",
        icon: GlyphSetIcon,
        commands: ["font remove-glyphs", "font sort-glyphs", "font set-production-names", "cmap", "os2 recalc-unicode-ranges", "os2 recalc-codepage-ranges"],
        ready: true,
      },
      {
        id: "features",
        title: "Feature tags",
        summary: "Small caps and sets, for every app",
        icon: FeaturesIcon,
        pages: [
          { id: "copy", title: "Copy" },
          { id: "names", title: "Set names" },
          { id: "languages", title: "Languages" },
        ],
        commands: ["gsub copy-feature"],
        ready: true,
      },
      { id: "hinting", title: "TTF hinting", summary: "TrueType, sharper at small sizes", icon: TtfHintingIcon, commands: ["ttf autohint", "ttf dehint"], ready: true },
    ],
  },
  {
    title: "Export",
    tools: [
      { id: "converter", title: "Converter", summary: "OTF, TTF, web and desktop", icon: ArrowSwitchIcon, commands: ["converter ttf2otf", "converter otf2ttf"], ready: true },
      { id: "specimen", title: "Specimen", summary: "A web page and a PDF of the family", icon: SpecimenIcon, commands: ["utils build-specimen"], ready: true },
    ],
  },
  {
    title: "Files",
    tools: [
      { id: "files", title: "Rename and organize", summary: "Rename, organize, timestamps", icon: FileMovedIcon, commands: ["utils font-renamer", "utils font-organizer", "utils sync-timestamps"], ready: true },
      { id: "recipes", title: "Recipes", summary: "Save steps, run again", icon: ChecklistIcon, commands: ["run"], ready: false },
    ],
  },
]

export const TOOLS: Tool[] = SECTIONS.flatMap((s) => s.tools)
export const toolById = (id: string): Tool | undefined => TOOLS.find((t) => t.id === id)
