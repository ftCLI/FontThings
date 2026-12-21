import type { Icon } from "@primer/octicons-react"
import { ArrowSwitchIcon, BrowserIcon, ChecklistIcon, FileMovedIcon, HashIcon, PencilIcon, TableIcon, ToolsIcon, TypographyIcon, UnfoldIcon } from "@primer/octicons-react"

export type ToolId = "fonts" | "specimen" | "converter" | "fix" | "metrics" | "naming" | "outlines" | "hinting" | "files" | "recipes"

export type Tool = {
  id: ToolId
  title: string
  /** One line, on the start screen. */
  summary: string
  icon: Icon
  /** The ftcli commands the tool does, as the command line names them. */
  commands: string[]
  /** False until the tool is built: the page says so. */
  ready: boolean
}

export type Section = { title: string; tools: Tool[] }

/** The sidebar: six sections, eleven tools. The order is the one of the start screen. */
export const SECTIONS: Section[] = [
  {
    title: "Overview",
    tools: [
      {
        id: "fonts",
        title: "Fonts",
        summary: "All fonts and their values",
        icon: TableIcon,
        commands: ["print font-info", "print font-names", "print instances", "name", "os2", "hhea", "post", "cff"],
        ready: true,
      },
      { id: "specimen", title: "Specimen", summary: "A web page and a PDF of the family", icon: BrowserIcon, commands: ["utils build-specimen"], ready: true },
    ],
  },
  {
    title: "Convert",
    tools: [
      {
        id: "converter",
        title: "Converter",
        summary: "TTF and OTF",
        icon: ArrowSwitchIcon,
        commands: ["converter ttf2otf", "converter otf2ttf"],
        ready: true,
      },
    ],
  },
  {
    title: "Check and fix",
    tools: [
      { id: "fix", title: "Fix", summary: "Fontspector-style fixes", icon: ToolsIcon, commands: ["fix (18 commands)"], ready: true },
      { id: "metrics", title: "Vertical metrics", summary: "Family vertical metrics", icon: UnfoldIcon, commands: ["fix vertical-metrics"], ready: true },
    ],
  },
  {
    title: "Edit",
    tools: [
      { id: "naming", title: "Naming", summary: "Font Naming Assistant", icon: TypographyIcon, commands: ["assistant init", "assistant ui", "assistant commit"], ready: true },
      { id: "outlines", title: "Outlines and glyphs", summary: "Contours, glyphs, cmap", icon: PencilIcon, commands: ["font", "cmap", "otf check-outlines", "otf round-coordinates", "ttf decompose", "ttf scale-upm"], ready: true },
      { id: "hinting", title: "Hinting", summary: "TrueType and PostScript", icon: HashIcon, commands: ["otf autohint", "otf dehint", "otf recalc-stems", "otf recalc-zones", "otf subr", "otf desubr", "ttf autohint", "ttf dehint"], ready: false },
    ],
  },
  {
    title: "Files",
    tools: [{ id: "files", title: "Rename and organize", summary: "Rename, organize, timestamps", icon: FileMovedIcon, commands: ["utils font-renamer", "utils font-organizer", "utils sync-timestamps"], ready: true }],
  },
  {
    title: "Automate",
    tools: [{ id: "recipes", title: "Recipes", summary: "Save steps, run again", icon: ChecklistIcon, commands: ["run"], ready: false }],
  },
]

export const TOOLS: Tool[] = SECTIONS.flatMap((s) => s.tools)
export const toolById = (id: string): Tool | undefined => TOOLS.find((t) => t.id === id)
