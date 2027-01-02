import type { HelpLink, ShortcutGroup } from "@/components/help"

/** The keys of FontThings, for the list of Help: a new shortcut is added here. */
export const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Everywhere",
    keys: [
      ["?", "Show this list"],
      ["Ctrl+O", "Open a folder"],
      ["F1", "Show the tooltip of the control in use or, in a table, those of the current row"],
      ["F6, Shift+F6", "Go to the next or the previous part of the window"],
      ["Ctrl+Z", "Undo the last change, or the last write over the fonts"],
      ["Ctrl+Y, Ctrl+Shift+Z", "Redo"],
      ["Esc", "Close a menu or a dialog"],
    ],
  },
  {
    title: "Fonts",
    keys: [
      ["Menu, Shift+F10", "Open the menu of the font"],
      ["Enter", "In a field: set the value typed"],
      ["Esc", "In a field: leave the value as it was"],
    ],
  },
  {
    title: "Build names",
    keys: [
      ["Ctrl+F", "Go to the filter"],
      ["Ctrl+I", "Show or hide Details"],
    ],
  },
  {
    title: "Table of fonts",
    keys: [
      ["↑, ↓", "Show the previous or the next font"],
      ["Home, End", "Show the first or the last font"],
      ["Shift+↑, Shift+↓", "Select the fonts on the way"],
      ["Space", "Select or deselect the font shown"],
      ["Ctrl+A", "Select all the fonts shown"],
      ["Ctrl+click", "Select or deselect a font"],
      ["Shift+click", "Select a range of fonts"],
      ["Enter", "Open the side panel"],
      ["Esc", "Clear the selection"],
    ],
  },
  {
    title: "Outlines and Glyph set",
    keys: [["←, →", "In the large drawing: the previous or the next glyph"]],
  },
]

/** The keys of OTF hinting, on its own screen. */
export const STEMHIST_SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Everywhere",
    keys: [
      ["?", "Show this list"],
      ["Ctrl+O", "Open fonts"],
      ["F1", "Show the tooltip of the control in use"],
      ["F6, Shift+F6", "Go to the next or the previous part of the window"],
      ["Ctrl+Z", "Undo the last choice, or the last write over the fonts"],
      ["Ctrl+Y, Ctrl+Shift+Z", "Redo"],
      ["Esc", "Close a menu or a dialog"],
    ],
  },
  {
    title: "Stems and zones",
    keys: [
      ["←, →", "Go through the widths; in the large drawing, the fonts"],
      ["↑, ↓", "Go through the heights"],
      ["Space", "Choose the width or the height, or leave it out"],
    ],
  },
  {
    title: "List of the fonts, Compare",
    keys: [
      ["↑, ↓, Home, End", "Show another font"],
      ["Shift+↑, Shift+↓", "Select the fonts on the way"],
      ["Space", "Select or deselect the font shown"],
      ["Ctrl+A", "Select all the fonts"],
      ["Enter", "In Compare: open the font"],
      ["Esc", "Clear the selection"],
    ],
  },
]

/** The keys of Variable fonts, on its own screen. */
export const VARIABLE_SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Everywhere",
    keys: [
      ["?", "Show this list"],
      ["Ctrl+O", "Open fonts"],
      ["F1", "Show the tooltip of the control in use"],
      ["F6, Shift+F6", "Go to the next or the previous part of the window"],
      ["Ctrl+Z", "Undo the last change or the last write over the fonts"],
      ["Ctrl+Y, Ctrl+Shift+Z", "Redo"],
      ["Esc", "Close a menu or a dialog"],
    ],
  },
  {
    title: "The list of the fonts",
    keys: [["↑, ↓", "Show the previous or the next font"]],
  },
  {
    title: "The grid",
    keys: [
      ["←, →, ↑, ↓", "Go to the next square"],
      ["Space", "Put the instance in the font, or take it out"],
      ["Enter", "Show the preview and the axes"],
    ],
  },
]

/** In FontThings a tool opens no fonts: it has those of the folder. */
export const withoutOpen = (groups: ShortcutGroup[]): ShortcutGroup[] => groups.map((g) => ({ ...g, keys: g.keys.filter(([key]) => key !== "Ctrl+O") }))

export const HELP_LINKS: HelpLink[] = [
  { label: "User manual", url: "https://github.com/ftCLI/FontThings/blob/main/docs/manual.md" },
  { label: "ftcli documentation", url: "https://foundrytools-cli.readthedocs.io/en/stable/" },
  { label: "FontThings on GitHub", url: "https://github.com/ftCLI/FontThings" },
]
