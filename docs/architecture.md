# Architecture

FontThings is one app with several tools, built on [`foundrytools-cli`](https://github.com/ftCLI/FoundryTools-CLI) used as a library. FontThings contains no font logic. A new font feature goes into foundrytools-cli first, where the command line gets it too.

## Packages

| Package | What it holds | May import |
| --- | --- | --- |
| `fontthings.app` | Main window, sidebar, tool registry, preferences | PySide6, `fontthings.widgets` |
| `fontthings.widgets` | Qt widgets that know nothing about fonts: theme, icons, tables, file pickers, log, drop zones | PySide6 and the standard library only |
| `fontthings.bridge` | Qt code on the library: the worker that runs the batch engine in a thread, forms generated from the operations catalog, font lists from `lib.utils.inspection` | everything except `fontthings.tools` |
| `fontthings.tools.<tool>` | One tool each: converter, toolbox, assistant… | everything except other tools |

`tests/test_layering.py` checks these rules.

## Tools

Each tool module registers a `ToolSpec` (id, title, icon, factory) in `fontthings.app.registry`, and is listed in `fontthings.tools.registry_loader.TOOL_MODULES`. A tool's widget is built the first time the tool is opened. A tool that isn't finished is registered with `hidden=True`. It appears only when `FONTTHINGS_SHOW_HIDDEN=1` is set, so it doesn't hold back a release of the others.

`fontthings --tool <id>` opens a tool at start, and `fontthings --list-tools` lists the ids.

## Threads

A tool never shares a `Font` between threads. The worker opens its own fonts, and the window reads only preview data.
