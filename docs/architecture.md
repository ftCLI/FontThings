# Architecture

FontThings is one app with several tools, built on [`foundrytools-cli`](https://github.com/ftCLI/FoundryTools-CLI) used as a library. FontThings contains no font logic. A new font feature goes into foundrytools-cli first, where the command line gets it too.

## Packages

| Package | What it holds | May import |
| --- | --- | --- |
| `font_things.app` | Main window, sidebar, tool registry, preferences | PySide6, `font_things.widgets` |
| `font_things.widgets` | Qt widgets that know nothing about fonts: theme, icons, tables, file pickers, log, drop zones | PySide6 and the standard library only |
| `font_things.bridge` | Qt code on the library: the worker that runs the batch engine in a thread, forms generated from the operations catalog, font lists from `lib.utils.inspection` | everything except `font_things.tools` |
| `font_things.tools.<tool>` | One tool each: converter, toolbox, assistant… | everything except other tools |

`tests/test_layering.py` checks these rules.

## Tools

Each tool module registers a `ToolSpec` (id, title, icon, factory) in `font_things.app.registry`, and is listed in `font_things.tools.registry_loader.TOOL_MODULES`. A tool's widget is built the first time the tool is opened. A tool that isn't finished is registered with `hidden=True`. It appears only when `FONT_THINGS_SHOW_HIDDEN=1` is set, so it doesn't hold back a release of the others.

`font-things --tool <id>` opens a tool at start, and `font-things --list-tools` lists the ids.

## Threads

A tool never shares a `Font` between threads. The worker opens its own fonts, and the window reads only preview data.

## Look

The theme, style sheet, icons and shared widgets come from Fontvertx 1.2.1 (`gui/`), without its font logic:

| Module | What it holds |
| --- | --- |
| `widgets.styles` | Light ("Morbido") and dark ("Ardesia") palettes, sizes, fonts and the application style sheet |
| `widgets.theme` | Follows the system color scheme while the app runs |
| `widgets.icons` | Material Symbols from `assets/icons`, tinted with palette tokens, sharp at any scale |
| `widgets.tooltips`, `widgets.app_style` | Tooltip colors, wrapping and timing; the Fusion-based app style |
| `widgets.controls` | Scroll bars, elided labels, buttons, spin boxes, combo boxes, folder button, drop zone, file table |
| `widgets.column_widths`, `widgets.drop_zone_frame` | Column sizing of the file table; the dashed drop-zone frame |

`font_things.app.appearance` loads the bundled fonts (Inter for the UI, JetBrains Mono for paths and numbers) and applies the style before the window is built. A widget that fixes a color when it is created has a `refresh_theme()` method, which is called after a theme switch.

The Fontvertx modules that hold conversion state (file list, instance tree, run status, log, settings) move with the converter tool.

Bundled assets and their licenses: `assets/fonts/inter` and `assets/fonts/jetbrains_mono` (SIL Open Font License, `OFL.txt` in each folder), `assets/icons` (Material Symbols, Apache License 2.0, see `NOTICE.txt`).
