# Architecture

FontThings is one app with several tools, built on [`foundrytools-cli`](https://github.com/ftCLI/FoundryTools-CLI) used as a library. FontThings contains no font logic and never changes that package: if the library lacks something, it is discussed first, and a change there must be useful for the command line alone.

The stack and the look are the ones of [Font Naming Assistant](https://github.com/ftCLI/FontNamingAssistant): pywebview, React, Tailwind and shadcn/ui, GitHub (Primer) colours, Mona Sans and Monaspace Neon. The theme and the components are copied, not shared through a package.

## Parts

| Part | What it holds |
| --- | --- |
| `src/font_things/workspace.py` | The open folder, shared by every tool: the fonts found in it, read once when it is opened (family, style, format, classes, version, glyphs, hinting). It keeps what the window shows about each font, never an open `Font`. |
| `src/font_things/details.py` | The Details panel of the Fonts tool: the values of `ftcli print font-info`, read from the font's file when it is shown. |
| `src/font_things/fix.py` | The Fix tool: the `fix` operations of the foundrytools-cli catalog. A check runs each fix on a copy of each font in memory (needed = the fix would change it); applying runs the chosen fixes in order and saves each font once. |
| `src/font_things/naming/` | The Naming tool: the backend of Font Naming Assistant (`project/` there), copied with the same behaviour. `NamingApi` is that app's `Api` without the folder methods: it opens the assistant project (`ftCLI_files`) on the open folder. When the code of Font Naming Assistant changes, the same change goes here. |
| `src/font_things/info.py` | The Font info tool: one tab per table, a column per value, in groups (`Group`): plain columns, flags shown as letters in one column (`flags`), or a value and its flags in one cell set from one menu (`menu`); the page can hide a group. A value is changed with the catalog operation that stands for it (`os2.set-attrs`, `os2.fsselection`, `os2.fstype`, `os2.upgrade`, `hhea.set-attrs`, `post.set-attrs`), and a recalculation (`os2.recalc-*`, `hhea.recalc-caret-offset`, with the options of its command, such as `-p` and `-gn`) is run on a copy of the font in memory, so the window shows before and after. A value that ftcli doesn't set (the caret slope angle, the post format) is only shown. The edits stay in memory (`FontEdits`) until Write, which runs the operations in a fixed order (upgrade, italic angle, recalculations, fsType, fsSelection, values) and saves each font once; the quick recalculations that follow an earlier edit (average width after the OS/2 version, caret offset after the italic angle) run again in every preview. Built so far: name (all of `ftcli name`, see `name_records.py`), OS/2 (all of `ftcli os2` but `panose`, and the typo and win metrics, which belong to Vertical metrics), hhea (all of `ftcli hhea`) and post (all of `ftcli post`). |
| `src/font_things/name_records.py` | The name tab of Font info: the records of the `name` table of a font, read as a mapping (platform/encoding/language/name ID → string) so that they go through the same caches and previews as the values of the other tabs, and the `ftcli name` commands of its toolbar (Delete, Build). The commands wait as `FontEdits.names`, in the order they were given and after the other operations (the unique ID takes a vendor ID set in OS/2); Undo takes back the last one from all the fonts it went to. Editing a string is `name set-name` on its platform and language; the trash button is `name del-names`. |
| `src/font_things/jobs.py` | `Job`: work on every font in a thread, with progress and cancel; the page polls `fix_state` while it runs. |
| `src/font_things/api.py` | `Api`: the methods the page calls. Each returns a JSON snapshot (open folder, log); the page keeps no state of its own besides the view. The Naming page calls `naming(method, args)`, limited to the methods of `NAMING_METHODS`; the project is opened the first time it is used and closed with the folder. Writing names over the fonts reads them again for the other tools and clears the Fix results; while a Fix job runs, the names are not written. The `info_*` methods hold the Font info edits by font and tab; the values read from the files are cached by file (modification time and size), so a font changed by another tool or outside the app is read again. Only one tool writes at a time. |
| `src/font_things/__main__.py` | Opens the window (pywebview) with `web/index.html` and `Api` as its `js_api`. With `--browser`, `server.py` serves the page and `POST /api/<method>` on 127.0.0.1 instead. |
| `frontend/` | The page: React 19, Vite, Tailwind 4, shadcn/ui components (`src/components/ui`). `npm run build` writes `src/font_things/web/`, which is not committed but goes into the wheel. |
| `frontend/src/tools/index.ts` | The sidebar: six sections, ten tools. A tool that isn't built yet shows what it will do and the `ftcli` commands it stands for. |
| `frontend/src/tools/<Tool>.tsx` | One page per tool: `FontsTool.tsx`, `FixTool.tsx`, `NamingTool.tsx`, `InfoTool.tsx` (its name tab and option dialogs in `tools/info/`). The Font info tabs (name, OS/2, hhea, post, head, CFF) go in the header, as in Naming. |
| `frontend/src/tools/naming/` | The pages and dialogs of Font Naming Assistant (Styles, Naming options, Write, Clean family names, Details), copied. `NamingTool.tsx` is that app's main page; its tabs (Fonts, Styles, Naming options) go in the header, after the tool's name. Differences: the Write dialog closes at once and a bar shows the progress (as in Fix; the page asks `naming("progress")` while the write runs); there is no report dialog, the log has the report (the log opens by itself on errors or warnings). |

The page calls Python through `frontend/src/lib/api.ts`: `window.pywebview.api.<name>` in the window, `fetch("/api/<name>")` in browser mode.

## Common parts

- One open folder for all the tools (Open folder, Open folder and subfolders, Close folder).
- A collapsible sidebar; the open tool and the panel state are remembered.
- The log, under the open tool: what was opened, what could not be read, and later what each tool did.
- Theme: System, Light or Dark.
