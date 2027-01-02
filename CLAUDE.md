# FontThings

Desktop app (pywebview + React) with GUI tools for foundrytools-cli.
Python in `src/font_things`, frontend in `frontend/src`.
Run it in a browser with `uv run font-things FOLDER --browser`.

## The menu

The sidebar (`tools/index.ts`) goes by topic of the font, not by command of
ftcli: what a user wants to change says where to go.

| Section | Tools and their pages |
| --- | --- |
| Overview | Fonts (Values, Glyphs, Features), Check |
| Edit | Names and style (Build names, Rules, All names, Info and license), Metrics (Line height, Heights and widths), Outlines, Glyph set, Feature tags, TTF hinting, OTF hinting (a screen of its own), Variable fonts (a screen of its own) |
| Export | Converter, Specimen |
| Files | Rename and organize, Recipes (soon) |

- A value is changed in one tool only. Fonts shows them all and changes
  none: each section has "Edit →" (`place` of its topic in
  `info/pages.ts`), and so has the menu of a row ("Edit in").
- The pages of a tool are tabs in the header (`PageTabs`, `pages` of the
  tool); those that don't fit go in "More". `go` of `App.tsx` opens a tool,
  a page of it and, in Check, a fix.
- **On the screen of a tool the side panel, on the left, is light: the list of the fonts and, when asked, a line about each (its values, its
  axes). The content has what the work needs**: the drawing, the text, the values, the controls, as wide as the window lets it. The list closes, and a
  picker takes its place. Every tool that gets a screen of its own starts from here.
  Where comparing the fonts is the work (Values, Build names, Rename and organize), the table is the content, and wide. A tool that needs both has two
  pages, "One font" and "Compare", as OTF hinting. Not: a table of fonts as wide as the page with the drawing squeezed in a panel next to it; a third
  column of details on the right, which takes its room from the content.
- Every tool will have a screen of its own, and what is now the page of FontThings will only inform, much lighter: OTF hinting was the
  first, Variable fonts the second. The others move one at a time, when asked.
- A folder just opened shows Fonts › Values, unless a tool was chosen for it
  on the start screen.
- Where values are typed they wait for Write; where commands are run they
  apply at once, with Undo. A page does one of the two, never both: Check
  fixes the files at once, the pages of the values never do.
- The weight, the width and the slope of a static font (`chosenInBuild` of `info/pages.ts`) are chosen
  in Build names, which makes the names from them: All names shows them in grey, with a button that goes
  there. Of a variable font, which Build names doesn't have, they are typed in All names (`placeFor`), and
  the footer of Build names says how many there are. What the rules give (the names, the RIBBI style) can
  be typed over in All names.
- What waits in Build names and in Line height is shown in every page of the values as it will be written (`built` of the rows,
  `built.py`), under the edits made there: "700 → 500", with "From Build names" or "From Line height" (`from_line`) in the tooltip. It is changed
  and taken back in its own page, so it has no "take back" here and is not in Changes. What the Rules or the method of the line height
  only propose (nothing changed yet) is not shown. `built.values_after` works them out without opening the font:
  `test_the_values_shown_are_the_ones_written` keeps it as the write.
- The slope is worked out in one place, Check › Slope; the italic angle
  and the caret offset by hand are in All names, with the flags of the style.
- The technical values (dates, bounding box, version of the tables, max
  context) are never typed: they are only shown, in Fonts.
- Not: a page named after a command or a table of the font when a topic
  says it (a tool Tables, of all that had no place); the same value edited in two tools
  or pages (a weight typed in All names that Build names didn't know); a page that shows the value of the file
  when another page has changed it; fonts a page leaves out without a word; two pages with one name
  (Fonts › Glyphs shows them, Glyph set changes which there are; Fonts ›
  Features shows them, Feature tags changes them).

## One window, a screen for each tool

The screen of a tool takes the place of the page of FontThings in the same window, without the sidebar, and "← FontThings"
(`BackButton`, light as Primer's ParentLink: an invisible button), first in its header, goes back. Not: a bordered "Back to FontThings", wider
than the title of the tool; windows of their own for the tools, tried and taken out (they had to be found,
closed one by one and kept in step).

- A tool with a screen of its own is a line of `OWN_TOOLS` in `own.py` and in `tools/index.ts`, and of `SCREENS` in `Root.tsx`: an API
  class of its own, its fonts, its Write, its Undo. FontThings reads again what it writes (`_own_written`).
- Fonts are opened only in FontThings, and given to the tools: `tool_open` gives those of the folder that are for the tool (`takes`)
  and the one shown, and the tool takes them when its screen is shown (`_ask`, `_take`). In FontThings (`from`) it has no Open, no
  Ctrl+O, no start screen; with no font for it, it says which ones it needs, with a button back (`NoFonts`). Not: a tool that
  opens fonts of its own from FontThings, so that the folder open there was not the one worked on.
- Another folder, or none, drops what waits in the tools as in FontThings, after one question (`unsaved`, with `where`): the tools
  are made again (`_own_leave`, `made`) and their screens with them. Read again, the folder keeps it; fonts added meanwhile
  are shown when nothing waits, and the tool says so (`OTHERS`). No file is moved while something waits in a tool.
- `Root.tsx` keeps what was opened, hidden (`<Activity>`): its state stays; its effects stop, so its keys and its questions to
  Python do too, and start again when it is shown. So an effect may run again on the same state, and its cleanup must not say
  that something is gone (`onWaiting`). A key of the window is added in an effect, never at the top of a module.
- What waits in a tool is a blue dot next to it in the sidebar (`waiting` of the snapshot, `_waits`). Closing the window asks once for
  all (`_unsaved_everywhere`), and says where.
- The page has one API in the window: a tool calls its own with `callOf`, through `tool_call`. Neither writes while the other does.
  Never call the API of a tool under the lock of `Api`, but `_waits`, `_busy` and `_writing`, which take none: it asks for it.
- Its command (`otf-hinting`, `variable-fonts`) starts it alone, with a page of its own and no way back (`startAlone`, no `from`): only
  there it opens fonts, as it has no page of FontThings.

## UI follows GitHub Primer

The UI copies GitHub's design system, Primer (primer.style).
Before adding or changing UI, find the matching Primer component
and copy its sizes, colors and states. Don't invent new styles.

- Colors: only the tokens in `frontend/src/index.css`, light and dark,
  taken from @primer/primitives. No hex values and no Tailwind palette
  colors (amber-*, emerald-*) in components. If a token is missing,
  add it with the Primer value for both themes.
- `done-emphasis` and `done-muted` (purple) are only for what is measured and chosen in the drawings of OTF hinting.
- Status colors are tokens too: `success`, `attention` (with `-muted`,
  `-border`, `-emphasis`) and `danger-muted`, `danger-border`.
- `accent` (hover) and dark `selection` are translucent, as in Primer.
  A sticky cell over them needs an opaque base: `bg-background` plus the
  color as a `linear-gradient` image.
- Components in `frontend/src/components/ui` and their Primer twins:
  - Button: the variants have Primer's names (`primary` green,
    `default`, `invisible`, `danger`), plus `selected` = a toggle that
    is on (pressed fill, normal border). Sizes: `default` = Primer's
    medium (32 px, 14 px text), `sm` = small (28 px, 12 px), `lg` = large.
  - `SegmentedControl` (`segmented-control.tsx`) = SegmentedControl: buttons with `aria-pressed`, as Primer's, never
    `role="radio"` (it promises the arrow keys).
  - ToggleSwitch = ToggleSwitch (small, label on the left): for an
    option that is on or off and applies at once (Only changed, the same words in every table). A Button `selected` stays for toggles that open a
    panel (Details).
  - Checkbox = Checkbox, Radio = Radio (never the system's radio),
    Input = TextInput, Select = Select (never a bare `<select>`).
  - Badge = Label (small, 20 px; variants `default`, `secondary`,
    `accent`, `success`, `attention`, `danger`: border and text colored,
    no fill) for states; Counter = CounterLabel (grey) for numbers.
    No hand-made pills. Several labels in a cell are a `LabelGroup`
    (`label-group.tsx` = LabelGroup, cut to its width): each whole or not
    shown, "+2" after them opens the others in a menu. Never cut a label.
  - Token (`token.tsx`) = Token with its X (xlarge, 32 px): something chosen
    that can be taken away (a stem width, a zone).
  - Dialog = Dialog: DialogHeader (title 14 px semibold, DialogDescription
    = 12 px subtitle, line under it, X), DialogBody (16 px), DialogFooter.
    A confirmation puts its text in DialogMessage, in the body.
  - Banner = Banner (`info`, `success`, `warning`, `critical`: the muted
    fill, the border and the icon of the variant): what to know before
    going on, in a dialog over the fields it is about, in a panel, or as wide as
    the page over a table (`flush`: the buttons on the right). One in a page:
    what else there is to say goes in the same one. "Nothing checked yet" is
    `info`; `warning` is for what can go wrong. No hand-made boxes
    (`test_a_notice_is_a_banner`).
  - dropdown-menu and context-menu = ActionMenu: items 32 px with 14 px
    text, `variant="danger"` for what deletes (red only when
    highlighted). An item that can be on is a `DropdownMenuChoice` (or
    `ContextMenuChoice`): the current one of several has the check mark on
    the left, in normal weight; `multiple` has a check box and keeps the
    menu open. The arrow of a menu button is `TriangleDownIcon`, never a
    chevron (that opens a section).
  - The sidebar = NavList: the current tool has the `nav-selected` fill,
    semibold text and a 4 px blue bar; section titles 12 px semibold.
    A tool not built yet (`ready: false` in `tools/index.ts`) is grey
    with the Label "Soon"; on the start screen it comes last, in a
    dashed box that opens nothing.
  - `UnderlineNav` / `UnderlineNavItem` = UnderlineNav, for the pages of a
    tool in the header (`PageTabs`): 32 px tabs, 14 px text, grey fill on hover.
  - `data-table.tsx` = DataTable's header (grey, semibold, muted
    titles, sorted column in the default color, arrow on hover), with
    a line between the titles that drags the width, as in GitHub
    Projects' table view (double click resets; widths remembered).
    Every table header uses HeaderCell, useColumnWidths, gridColumns.
    A title can carry a menu (`menu`, `onContextMenu`).
  - Selected rows: their commands take the place of the column titles
    in the table header, as in GitHub's issue list. No floating bars.
    In the pages of the values they take the row of the views instead: its cells are
    edited in place, so the column titles stay.
  - Kbd (`kbd.tsx`) = KeybindingHint: a shortcut in a box with a thin
    border, 12 px muted text, 20 px high.
  - The log panel = a Primer box: grey header with the title in
    semibold and the X of the dialogs, lines in 12 px monospace.
- Sizes: controls 32 px, radius 6, dialogs 12.
- Text: Primer's scale only (12, 14, 16, 20, 32 px). Body 14 px
  (`text-sm`, set on `body`), small 12 px (`text-xs`), titles 16 px
  (`text-base`) or 20 px (`text-xl`); no `text-[Npx]`. Section titles
  12 px semibold in sentence case, never uppercase.
- Focus: a 2 px solid outline in `ring`: inside buttons and text
  inputs, outside checkboxes and radios. After `outline-none` it needs
  `focus-visible:outline-solid` too, or nothing is drawn. A plain button has it from
  `index.css`. Never a ring.
- Current items (tab, sidebar item, toggle) keep their width when their
  weight changes: a hidden semibold copy (`data-text` + `::after`).
- Icons: GitHub's Octicons (`@primer/octicons-react`, `XxxIcon`), 16 px;
  `size={24}` for a large one (start screen) so it uses the 24 px
  drawing. Don't add lucide icons.
- A topic of the fonts that Octicons doesn't have (a curve, a ligature, the pixels, a stem) has an icon of ours, in
  `components/tool-icons.tsx`, drawn by the rules of Octicons: grid of 16, lines of 1.5 px with round ends, `currentColor`, its
  points on whole or quarter pixels, tried at 100% too. Each tool has an icon of its own (`tools/index.ts`), which its command has too.
  A command that isn't of one tool (search, filter, undo, a panel) has its Octicon. Not: another library next to Octicons, smaller and
  on a grid of 24; an icon that says something else (the sparkle of AI for the features, the pencil of "edit" for the outlines).

## Usability (Nielsen, Shneiderman)

How the tools behave, by the principles of Nielsen's 10 heuristics (N) and
Shneiderman's 8 golden rules (S). Primer says how a screen looks; this
section says how it behaves. What one tool does, the others do the same
way, and a new tool follows all of it. Names and style is also Font Naming
Assistant, whose CLAUDE.md has the same principles.

Before showing a new screen or a change of one (screenshots, a wheel, a
PR), go through the principles below and fix what breaks one. The rules
of Nielsen, Shneiderman and Primer in full, with their links, are in
`docs/usability-rules.md`: read it for a new screen or when in doubt. The PR says
which principles the change touches. A mistake found once goes under
"Not" of its principle, so that it is not made again. What a test can
check goes in `tests/test_ui_rules.py`.

### 1. The state is always in sight (N1 · S3, S4)

- A command on several fonts says how it went (`outcome`: "N of M fonts
  changed", or "nothing to change"), in a bar over the footer
  (`ReportBar`) that stays until it is closed or another command is run;
  when it changed something the bar offers Undo. What the page already
  shows gets no message (a value chosen in one cell, a box checked).
- A long work shows its progress, with Pause and Stop (`JobBar`), over the fonts: under the toolbar or, on a screen of its own, under
  the header. Not: in the footer, where it goes unseen
  (the shared Write is still there). Opening a
  folder shows how many files were read, with Cancel (`OpeningProgress`).
- The footer counts what the command of the tool would do ("8 fonts to
  change", "39 static fonts"); on opening nothing was changed yet: what
  Build names would write then is "The rules would change 8 fonts".
- A panel that shows a font shows the first of the list until one is
  clicked: it never opens empty.
- Not: a result that only the log tells; a count that says 0 on opening;
  a message that leaves by itself, or that covers the page (Primer:
  [no toasts](https://primer.style/accessibility/patterns/accessible-notifications-and-messages/)).

### 2. The words of the user, not of the file (N2)

- Name the values with words (Caret slope rise), never with the field
  alone, and keep the field (`hhea.caretSlopeRise`) in the tooltip: in
  Fonts, in the Details of Names (`LABELS` of `naming/details.py`, the
  `field` of a line) and in the names of the fixes (`TITLES` of `fix.py`).
- A label never counts zero ("Write…", not "Write 0 changed fonts…").
- A word of the trade a label can't avoid is explained where it is shown,
  behind an "i" (`ABOUT` and `BITS` in Fonts).
- Not: a field name or an id as the only label; "Add 0 instances".

### 3. Every change can be taken back (N3 · S6)

- Every change is one step of Undo and Redo (buttons with a tooltip that
  says what they take back; Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z, not while
  typing in a field). A change that changes nothing is no step.
- A write over the fonts is a step too: see Writes that can be taken back.
- Going back to the start (Revert, Read the fonts again) is in a "Start over" menu,
  each with a confirmation. Closing what keeps edits in memory asks
  first: see Work that waits.
- Esc leaves a field as it was, closes a dialog or a menu, clears the
  selection.
- Not: a confirmation dialog in the place of an Undo.

### 4. The same thing is done the same way (N4 · S1)

- The controls are the shared components (see Shared components) and
  look as Primer says: a control is never rebuilt so that it only looks
  the same.
- The row of a group (a family, a folder) is grey, 36 px high, with the
  name in semibold and its count in 12 px muted, in every table.
- A click on a row shows its font in the panel; it doesn't select it. The
  check box, Ctrl+click and Shift+click (a range) select.
- The ✕ that clears the selection is next to "N selected", so it stays in
  sight when a panel leaves little room for the commands.
- The command of a tool (Write, Apply, Convert, Export) is at the right
  of its footer. It is the only green button of the page (Primer: one primary
  button); Check, in the toolbar, is a default one.
- Side panels are resized by dragging their edge (`PanelResizer`,
  `usePanelWidth` with a key of their own; double click resets; `right` and `sizes` for one on the left of the page).
- What a click shows, a second click in the same place hides, and the
  control looks pressed meanwhile (`aria-pressed`). A menu item says what
  its click does now ("Show details", "Hide details" when they are in sight).
- A table to type in (the words of the styles, in Rules): Add puts the keyboard in the first field of the
  new row, with what it proposes selected, and goes back to a row not finished rather than start another. Enter goes to what is missing or saves the row
  (after a new one it goes to Add), Esc takes back what was typed, the up and down arrows change row. A row is saved when it is left;
  one that is wrong stays, says why under it, and never keeps the others from being saved.
- Not: a click after which nothing has the keyboard; a second menu of the row that differs from its right-click menu; a
  button that shows a column which only another part of the page can hide.

### 5. Errors are prevented (N5 · S5)

- A typed value is checked in its field while it is typed: under it the
  field says what the value can be (its limits, the rules of a name) and,
  in red, why the one typed can't be it. A wrong value keeps the field
  open, also after a click elsewhere, until it is right or Esc leaves the
  old one. In a table the field is an `EditBox` (`info/Cell.tsx`), in a
  panel or a dialog a `NumberField` in a `FormField`; their rules are in
  `lib/typed.ts` (`limits`, `typedProblem`).
- A value with a few right values is chosen from a menu, not typed.
- The command of a tool is never disabled for having nothing to do: only
  while its own work runs. Clicked, it says what is missing (`Missing`:
  the fonts not checked, no command chosen, name collisions, a filter that
  hides every font), with a button that gets there when a click can. The
  same in a dialog: a value missing or wrong is said under its field or in
  a Banner when the button is clicked. `test_ui_rules.py` fails on a
  primary Button with a `disabled` that is not its work.
- A command stays only in the fonts it changes: no edits that do nothing.
- Not: a field narrower than what it has to say; a problem said while the
  value is still being typed when it is only about the whole of it (a
  duplicate).

### 6. Seen, not remembered (N6 · S8)

- What is edited with a click shows it (EditMark: a pencil under the
  pointer, the arrow of a menu, always in sight, in the tables too);
  what is only shown is grey.
- What a command will do is shown before it runs (the Becomes column, the
  dialog of Write font by font, the effect of a fix on each font).
- The filter field finds a font by what the user sees of it (file, family,
  style, the names it will get).
- Not: an option that nothing says is there until a name is clicked (the units
  per em of Scale units per em);
  a choice that has to be typed from memory (an id, a tag) when a
  menu can list it.

### 7. Fast for who knows (N7 · S2)

- The keys of the whole window (`lib/keys.ts`): "?" shows the list of the
  keys, Ctrl+O opens a folder, F6 and Shift+F6 go from one part of the
  window to the next (`nextRegion`: the header, a `nav`, a toolbar marked
  `data-region`, a table of fonts, an `aside`, the footer). A new
  shortcut is added in `lib/shortcuts.ts`; in a tooltip or in the list it
  is written with Ctrl and shown with `keyText` or `Kbd`: on macOS it
  reads ⌘.
- In a table the arrows, Home and End move the font shown (with Shift
  they select), Space selects it, Enter opens the panel, Esc clears the
  selection, the Menu key opens the menu of the row.
- The commands of a row are in its right-click menu and behind the "⋯" at
  its end, which opens the same menu.

### 8. Only what is needed (N8)

- A table of a tool has File and one or two columns of its own; the rest
  is in the panel.
- The commands of the selection that don't fit go in "More", by the width
  measured (not by fixed breakpoints). Buttons of a toolbar that would not
  fit keep only their icon, with an `aria-label` and the tooltip (`Toolbar`). A page is tried at 900 px
  too, the narrowest the window gets: nothing may leave it.
- Not: the same information in the table and in the panel; a menu with one
  item; a view of one topic that shows the fields of another.

### 9. An error says what happened and what to do (N9)

- The reason is said where the error is: under the field, in the dialog,
  in the row. What ftcli refuses comes back to the field as the reason
  (`edit` with `typed`), not as a message far from it.
- A message of an error offers "Show log" (`onShowLog`).
- A problem that a click can fix has the button that fixes it (those
  of the panel of the values, `Missing` with `action`).
- Not: an error only in the log; "Failed" with no reason.

### 10. Help is a click away (N10)

- Help in the header (`HelpMenu`): the list of the keys and the pages of
  the documentation.
- A section that needs it says in one line what it does, at its top.

### 11. The user is in control (S7)

- Nothing is written, built or run without a click (the preview of
  Specimen is built when asked); what waits for Write says so.
- A long work can be paused and stopped, and says what stays.

## Shared components: reuse, don't rebuild

Before writing a control, find the same control in another tool and use
its component. If it has none, make one in `frontend/src/components` and
use it in every tool that needs it. Never copy a layout so it only looks
the same. `tests/test_ui_rules.py` fails when a tool builds a field by
hand. Each proposal lists the components it reuses.

- `FormField` (`form-field.tsx`) = Primer's FormControl: the label in
  semibold over the field, `limits` next to it, `help` under it.
  `ChoiceField` = a Checkbox or a Radio with its label and help.
- `NumberField` (`number-field.tsx`): every typed number, with
  `limitsText` for the limits of its FormField, `steps` (usual values,
  warned when off them) or `increment` for the arrow keys. In a dialog,
  `onEnter` runs the command and `onProblem` keeps it from running while
  the text typed is wrong.
- `FontTable` and `useFontTable` (`font-table.tsx`): the table of the fonts
  of a tool (Check, Outlines, Glyph set, Line height, Converter,
  Rename and organize): File and one or two columns of the tool (`columns`,
  `cells`), the rows by
  group when the tool groups them (`groups`: a family, a folder), the
  check boxes, the keyboard and the commands of the selection in the
  header (`commands`). A tool gives its columns and never builds the rows
  by hand; each cell it gives is a `FontCell` (`header` on the one with the
  file). On a screen of its own it takes the selection of the tool (`selection` of `useFontTable`), rows of two lines
  (`tall`), no check boxes where a font is only chosen to be shown (`single`), a menu in the row of a group (`menu`), and leaves its titles with fonts selected (`titlesStay`), when the tool counts them over the table. The last column (`end`) takes the room the others leave.
  The pages of the values (`FontsTool`) and Build names keep a table of their own
  for now.
- `Rows` (`rows.tsx`): the rows of every table of fonts, also of `FontsTool` and `NamingTool`. Over 100 rows only those in
  sight and around it are in the page, with the font the keys are on and a row being typed in: a row is 36 px high unless it says another height (`height`), and a row
  is brought in sight with `show` of its handle, never found in the page. What a font needs when it is shown is asked for
  that font alone, once the keys stop on it (`info_state` with `alone`). A page is tried with 800 fonts too. Not: a request
  about every font for each font shown (an arrow held down kept the other tools waiting for half a minute).
- A table of fonts is a grid for a screen reader (`role="grid"`, with
  `row`, `columnheader`, `rowheader` on the file and `gridcell`): the rows
  say if they are selected (`aria-selected`) and the table which one the
  keys are on (`aria-activedescendant`); every child of a row is a cell,
  one per column (`aria-colspan` where it takes several). The grid says how many rows it has (`aria-rowcount`) and each which one it is (`aria-rowindex`). FontTable does
  it; `FontsTool` and `NamingTool` do the same in their tables.
- `FontViewProvider`, `useFontView`, `FontFilters` and `useFontGroups`
  (`font-view.tsx`): what the tools share about the fonts of the open
  folder, so that a tool opened after another shows the same fonts,
  selected the same way: the filter field and the Format menu
  (`FontFilters`, `matches`), "Group by" (Family, Folder, No groups:
  `useFontGroups`), the fonts selected and the one shown. A tool never
  keeps a filter or a selection of fonts of its own (Specimen still
  does). Names numbers the rows of its project, not the fonts: the file
  tells which font a row is (`fontOf`, `rowOf`), and its filter field
  also finds a font by the names it has and will get (`finds`). A tool
  that can't
  select some fonts (the Converter: the ones it can't convert) counts
  and acts on the others ("2 selected of 3") and leaves them all
  selected for the other tools. When the folder is read again the
  selection follows the files, not their numbers. Line height
  always groups by family (its values are the family's). The pages of the
  values and Build names have tables of their own but the same groups
  (`groupKey`, `groupName`, `GroupTitle`); the row of a folder only sums
  up its columns, as it can hold several families.
- `Toolbar` and `useFit` (`toolbar.tsx`): the toolbar of every page, the header, the footer of Build names. What
  doesn't fit gets smaller a level at a time, by the width measured: `fit-1:hidden` on what goes first (Undo,
  Redo, "Group by:"), `fit-2:hidden` on the text of the other buttons, `fit-3` for the filter field; at `fit-4`
  a toolbar takes two lines. No `max-[N px]` in the tools.
  In the header the pages of a tool (`PageTabs`) go in "More" only after its buttons have given up their words.
- `OperationsPanel` (`operations-panel.tsx`): the commands of a tool next
  to its `FontTable` (Check, Outlines, Glyph set, TTF hinting): groups of one level (closed
  when nothing is needed), "Find a ..." (with more than five commands), the box of each command, the
  box of a group and "Select all" (those found, with words typed) and what
  the check found (`badge`); a command opened (a click on its
  row, or its arrow) shows what it changes (`result`), its options and what it does; closed and
  chosen, its row says the values it runs with ("Units per em: 1000", `paramsText`), and the table shows what it
  does to each font. Without `chosen` it has no boxes (Outlines). A tool gives its groups and never builds the list by
  hand.
- `ParamInput` (`param-input.tsx`): a parameter of the operations
  catalog, from its json (`_param_json`): `OperationsPanel` draws them.
- `ReportBar` (`report-bar.tsx`): how the last command went, in a bar
  just before the `<footer>` of every tool: Undo when it changed something
  (`onUndo`), "Show log" (`onShowLog`: with an error, or always), "Font by
  font" (`details`: Check). It never leaves by itself. A tool keeps the
  message (`ReportMessage`), sets it to null when another command starts
  or an edit goes well (its Undo would take back that edit), and shows
  its own errors there too.
- `HelpMenu` and `ShortcutsDialog` (`help.tsx`): Help in the header: the
  list of the keys (also with "?") and the pages of the documentation,
  opened in the browser of the system (`open_link`, only the addresses
  of `HELP_LINKS` in `api.py`). The keys are in `lib/shortcuts.ts`: a new
  shortcut is added there. A key is shown in a `Kbd`.
- `Tooltips` (`tooltips.tsx`, once, in `main.tsx`) = Primer's Tooltip, for every `title` of the app: a tool only gives
  the `title`. The keyboard on a control shows it as the pointer does (of a long one the start); F1 shows all of it and, in a table of fonts, what the
  tooltips of the current row say. In a line whose label has the tooltip and whose value has the keyboard (the panel of the
  values), `data-tip-scope` on the line gives the value that of the label. A button with only an icon has an `aria-label` too.
  Not: what is needed to go on said only in a tooltip of plain text out of a table, which the keyboard can't get to; a
  button that shows only under the pointer (`group-hover:opacity-100` goes with `focus-visible:opacity-100`).
- `PanelHeader` (`panel-header.tsx`): the top of every side panel: the title (the file of the font shown,
  where the panel is of a font), a line in 12 px under it and the X that closes the panel.
- `SideList` and `FontLink` (`side-list.tsx`): a list in the place of the panel (Changes of the
  pages of the values, Compare families of Fonts), with the fonts of each line.
- `PendingProvider`, `PendingUndoRedo` and `PendingFooter` (`pending.tsx`):
  the shared Write and Undo (see One Write).
- `UndoRedo` (`undo-redo.tsx`): the Undo and Redo buttons of a toolbar,
  with their tooltips and keys (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z; not while
  typing in a field or under a dialog). A tool gives what each takes back
  and `onTravel`.
- `FormatMenu` (`format-menu.tsx`): the Format filter next to the filter
  field. `JobBar` (`job-bar.tsx`): progress, Pause and Stop of a job.
  `ProgressBar` (`progress.tsx`) = Primer's ProgressBar: the bar itself.
  `OutputTarget` and `SaveChoicesFields` (`save-options.tsx`): where a
  write saves the fonts (over them or copies in a folder) and how.
- `WriteDialog` (`write-dialog.tsx`): the dialog of every write over the
  fonts (Check, Outlines, Glyph set, Feature tags, TTF hinting and the shared Write): the
  title, what to know first (`children` over the choice, `notes` under
  it, each a Banner), OutputTarget, SaveChoicesFields, Cancel and the
  command on the right. A tool never builds a write dialog by hand, nor
  uses OutputTarget itself. `Missing` (a title, a text, a button that
  gets there) is why a command can't run yet: WriteDialog shows it in
  the place of the choices (`missing`), `MissingDialog` alone for a
  command without a dialog (Convert, Rename, Export); `noFontShown` is
  the one of a filter that hides every font.
- `SimilarNames` (`similar-names.tsx`): the names that Word on Windows shows
  for several fonts (`snap.similar`), in the menu of the footer and in a
  Banner of the write dialog. Only a warning: it never keeps from writing.
- `components/ui`: the Primer twins listed above.

## The pages of the values

`FontsTool` draws every page that shows or edits the values of the font
tables (OS/2, hhea, post, head, CFF, name), as GitHub Projects' table view:
Fonts › Values, Names and style › Info and license and All
names, Metrics › Heights and widths. A page has the views of its
topics, a side panel with their values for the font clicked or the selected
fonts (values that differ show their range), and its commands in the row's
context menu and in the row of the views when fonts are selected. Edits
wait until Write; the backend is `info.py` and the `info_*` methods of
`api.py`.

- What a page shows and does is in `PAGES` (`info/pages.ts`): its topics, its
  `mode` (`view`: only shown; `edit`), its commands (`names`, `embedding`), a line that
  says what it is for (`about`) when it has one topic and so no views. The
  parts of `FontsTool` read it with `usePage`. Each page remembers its own
  views, columns and open sections (`stored`, `store`).
- Fonts has no Write nor Undo; its footer counts the edits that wait. A value
  there is grey and its tooltip says where it is changed (`note`).
- In a page with fewer names than the font (Info and license) a name the font
  doesn't have has an empty line, to type it. These names can be typed for
  several fonts at once (`SHARED_NAMES`).
- A column title has its menu, as in GitHub Projects (`ColumnMenu`, the
  `menu` of HeaderCell): sort up or down, move left or right, default
  width, hide. Its button shows with the pointer on the title, and a right
  click opens the same menu. Each view remembers the order and the hidden
  columns (`layouts`); the hidden ones come back from the menu at the end
  of the header ("+" in Base, the columns of the view elsewhere). File
  stays first and can't be hidden.
- A value never has two columns: a column of Base that is a field of a
  topic (Weight class, Width class, Font revision) is that field, with its
  key and its label (`BASE` of `pages.ts`), and `BASE` of `FontsTool` has only what
  is no field (Style, Format, Glyphs, Hinting).
  Nor do two columns have one title: the names of CFF say it (CFF full
  name), next to those of the name table.
- Views (the tabs over the table): Base, with the base columns and the
  fields added with "+" (only in Fonts), then one per topic
  with its fields as columns. In a narrow window the row of the views scrolls.
- A field seldom needed is `more` in its topic: in the panel it is behind
  "More values" of its section, and hidden at first in the view of its
  topic (`firstLayout`). It is in sight by itself when it is changed, has a
  problem, is on (unless `usual`: on in most fonts), is a column of Base or
  is found by the search. A new field is `more` unless most fonts need it.
- The main names (Family name, OT family name, OT style name, Full name,
  PostScript name) are values like the others: the rows of the name
  table carry them (`names`), and typing one, in the table or in the
  panel, is a set-name command on the platforms the font has. Emptied, a
  typographic name is deleted; the others can't be empty. Set again,
  a name takes the place of the one set before: one edit.
- All names, in the panel of one font, lists every record of the name
  table: a click on its text changes that record alone (`setRecord`: a
  set-name with the platform and the language of the record), in a field
  of several lines. Emptied, a record is deleted, unless the font needs
  the name. The style name is chosen from its menu there too.
  In "Add a name" the ID is chosen from a menu (the standard names, those
  the fonts have, "Another ID" for any other).
- The names have one label each, in every page (`NAME_LABEL`): "Family name" and
  "Style name" are IDs 1 and 2, "OT family name" and "OT style name" are
  IDs 16 and 17, "WWS family name" and "WWS style name" are IDs 21 and 22. Family and Style alone are the full ones of the font
  (Light Italic: IDs 21/22, or 16/17, or 1/2), as in the columns of every
  tool. The ID goes after the label: "Family name (ID 1)". "RIBBI style" is the command of the menus that sets the style name
  and its flags.
- The Regular, Bold and Italic flags and the style name (ID 2) are one
  value, in the table and in the panel: the RIBBI style (`RIBBI`, worked
  out in `merge`), in Style, a menu of four that sets them all
  (`info_style`), for one font at a time (`single`). A style name that is
  none of the four is shown as it is, with its problem. One by one the
  flags are in Bits and the name in All names; Names has no line for it.
- Not: the same choice in two sections of the panel.
- A name with a few right values is chosen, not typed: RIBBI style is a menu
  of the four (`LINKED_STYLES`), and the Bold, Italic and
  Regular flags of OS/2 and head follow the one chosen, in the same step
  of Undo (`info_style`). RIBBI style in the menu of a row is the same four,
  with the current one checked, for one font at a time: the style is of a
  font, not of a selection; Oblique is in the panel and the table. The
  other way round too: a Bold, Italic or Regular flag set or taken back
  (in Bits) takes the style name with it
  (`_info_style_follows`), but not one that is none of the four. A PostScript name that a
  font can't have (spaces, accents, brackets, over 63 characters) is
  refused with the reason, the same rule as the CFF names.
- A value a font can be without (the names of CFF but the PostScript name,
  its Unique ID) is deleted when its field is emptied (`delete` of the
  column, `deletable` in its json, `info_delete`): the field says so. The
  names of CFF are ASCII, as ftcli wants them.
- A value that is on or off is a Checkbox everywhere (the rows, the row of
  a family, the panel), never a "✓" typed; changed, it has the blue dot of
  a changed font next to it. In words it is "On" or "Off".
- The row of a family sums up each column: the value its fonts share, or
  "N values" (muted: values that differ are no problem of their own); a value set there goes to all
  the fonts of the family.
- In the panel, what is edited with a click shows it (EditMark: a pencil
  under the pointer, the arrow of a menu) and what is only shown is grey.
  A changed value has its own "take back" button when the edit is its
  own (`own` in the rows), not when it follows another edit.
- The panel has a field that finds a value by its name or its field
  (`query`: "typo", "fsSelection", "name ID 4"): only what has every word
  typed is shown, with its section open. A value shows itself as a column
  with the button at the end of its label (`showAsColumn`: in the view
  that is open when the column is its own, else in Base); a second click
  hides the column. The button shows under the pointer, pressed while the
  column is there, and stays in sight only for the columns added to Base.
  A word of the trade a label can't avoid has an "i" that shows and hides
  its line (`ABOUT`). "Bits" opens only the fields of its section (`BITS`,
  `BitsPanel`), and its tooltip says which.
- In Fonts the panel opens with Names and Style, the others closed; a page
  that edits opens them all. The view of a topic brings its section to the top, and the
  button next to the search closes or opens them all.
- Next to the filter field, the Format menu shows only the fonts of the
  kinds of file checked (TTF, OTF, WOFF2: the ones the folder has, each
  with its count) and only the variable or the static ones (`FormatMenu`,
  `kinds`, `axes`). Its button counts the filters that are on. What clears
  the filters clears them all (`clearFilters`).
- With several fonts, the panel, the cells of the selected rows and the
  row of a family type only the names they share (Family name, OT
  family name); the others change with the Names commands.
- Every edit is one step of Undo and Redo (Ctrl+Z, Ctrl+Y): a value, a
  recalculation, a command, a value taken back, all the edits
  of some fonts taken back. The step keeps the
  edits as they were before it (`Api._info_step`), and the tooltip says
  what it takes back; a new kind of edit records its own step. The
  message after a command or a recalculation offers Undo.
- Changes, opened from the count in the footer in the place of Details,
  lists the edits that wait (`info.changes`), by change or by font, each
  taken back from all its fonts or from one (`info_drop_change`).
- A font whose values contradict each other shows it (`problems.py`,
  `info_problems`): an attention icon in its row and next to the values
  in the panel, where a box says what is wrong and fixes it with a click
  when the right value can be told (`info_fix`: edits that wait, one step
  of Undo; in Fonts a link to Check, or to the page of the value when the
  font has edits that wait). The count in the footer shows only those fonts.
  The checks only compare the values read, as they are after the edits that
  wait; Check lists the ones of the files, next to what needs the glyphs.
  A new check is a function of
  `problems.find` with its title in `TITLES` and its fix in `PROBLEMS` of `value_fixes.py`. The caret is checked by its
  slope against the declared angle (0.5°); its offset needs the glyphs.
- A name with an ID that the format doesn't allow (26 to 255, or over 32767:
  Font Squirrel adds 200-203 and 55555) is a problem (`name-ids`): its fix
  deletes the names, but those that a feature, an axis or a palette points to
  (`used_name_ids`, read from the font only when the fix is asked).
- A value that the OS/2 table of the font is too old for (Oblique before
  version 4, x-height before 2: `info.NEEDS_OS2`) takes the table to version
  4 when it is written (`_upgrade_os2`), and the panel says so. The version
  is no edit of its own there: it goes back with the value.
- The fix of the style flags is `ftcli fix fs-selection` as a
  recalculation (`info.STYLE_FLAGS`), offered by the problems that need it
  and in Check: it is not in the Recalculate menus.
- Recalculate (row menu, selected fonts) lists those of
  the topics of the page, and each of those
  sections of the panel has a Recalculate button with its own (a menu only
  when they are several), for the font shown or the selected ones. Both come from `recalcsOf`: a new
  recalculation goes in the topic whose fields have it as their `recalc`.
- Slope puts right all that says how a font
  leans. It is a fix of Check (`slope.py`, in the place of
  `ftcli fix italic-angle`) and, with the same rules, the fix of a problem of
  the slope (`_info_slope`, one step of Undo): the angle measured on the glyphs (the one
  declared stays within 0.5°), the caret, Italic with the style name. It
  never turns Italic off; a font with no H stays as it is, and the bar says
  so. The caret is never offered alone: from a wrong angle it is wrong too. Its
  offset is an option of the fix, off: many italics leave it 0 on purpose.
- The commands of a row are in its right-click menu and behind the "⋯"
  at its end, which opens that same menu (`openRowMenu`): one menu, not
  two to keep alike. With fonts selected the row of the views has their
  commands of the page, in the order of the
  row menu; those seldom used, and what doesn't fit, go in "More". "View:"
  at its end changes the view and keeps the selection.
- The table takes the keyboard (`onListKey`): arrows, Home and End move
  the font, with Shift they check a range (as Shift+click on a check
  box); Space checks, Ctrl+A checks all, Enter opens the panel, Esc
  clears the selection, the Menu key opens the menu of the row. The font
  the keys act on has the focus outline while the table has the keyboard.
- A typed value is checked in its field (see Usability 5): the limits of
  the column (`limits`), the rules of the names (`hintOf`); what ftcli
  refuses comes back with `edit(..., typed)`. A new typed value uses
  EditBox, not an input of its own.

## The glyph view

Fonts › Glyphs (`fonts/GlyphsPage.tsx`, `glyphs.py`, the `glyphs_*` methods of
`api.py`): the glyphs of one font, to look at. Nothing is changed there.

- The unit is the glyph (its index), not the character: those without a code
  are there too.
- Nothing of it is read when a folder is opened. Showing a font reads its list
  (names, codes, widths); the outlines are asked for what is in sight and a
  page around it (`glyphs_paths`, HarfBuzz), at the place of the axes; at most
  `KEPT` stay in the page, and the last few fonts stay open in Python, from
  their bytes: a file kept open, or mapped by HarfBuzz (`from_file_path`),
  can't be written over nor renamed on Windows.
- The large glyph is read with fontTools as the file has it: points,
  components, anchors, hints. What reads the whole font (Composites, Empty,
  Unreachable, Overlaps) runs only when its filter is chosen.
- A composite glyph shows the points of its components where they are drawn, in grey, as they are
  changed in the glyphs it takes; the component under the pointer in the panel has them in blue. Not: a glyph
  drawn without points or contours counted because they are in its components.
- Show (`ShowMenu`: points, lines, anchors...) is in the bar over the drawing
  it changes: in the panel while the glyphs are listed, in the bar of the
  large glyph when that takes their place, also with the panel closed.
  Coordinates are off until chosen there: over a whole glyph they are noise.
- It shows the font files: edits that wait for Write are not in it.

## Active fonts

Activate and Deactivate (footer and row menu of Fonts › Values): the other apps can use the fonts
without installing them, until FontThings is closed (`active_fonts.py`, `components/active-fonts.tsx`,
the `active_*` methods of `api.py`). On Windows and macOS, and not for WOFF and WOFF2.

- The web fonts are left out on purpose: mostly copies of the desktop ones, often with fewer characters or no names,
  and many of their licenses don't cover the apps. Who needs one converts it first. The menu of their row has no Activate.
- They are the command of Fonts, at the right of its footer as in the other tools: for the selected fonts or, with
  none selected, those shown (`ActivateButtons`). They count fonts, not files, and are not shown where the system
  can't do it. Not: only among the commands of the selection, where nobody finds them.
- Copies are activated, never the files of the folder: Windows keeps an active file open, and the tools
  couldn't write it. A font written, renamed or read again is given anew (`_active_refresh`): a tool
  that writes fonts calls `_fix_fonts_changed`, or the other apps keep the old ones.
- Windows takes nearly the same time for each file, whatever is in it (up to 0.4 s): the fonts go up to
  50 at a time in a temporary TTC, TrueType apart from PostScript (it refuses a mixed one). Not: a
  call for each font.
- A font (family and style) is active in one file: activated from another one, this takes its place and the
  bar says so. Selected in several files, a dialog asks which format and which folder. A variable font
  and the static ones of its family can be active together: only a warning.
- They are of the window, not of the folder: closing it keeps them. While some are active the header has
  "Active N", with the list by folder and "Deactivate all".
- Some apps read the fonts only when they start (Word on the Mac, at times Photoshop): the bar says to restart them.
- They are deactivated when the window is already gone, so that nobody waits (`_active_close`). What a run
  that ended badly left is taken back at the next start (`clean`), but not what another window has active (`_hold`).
- On macOS they are registered for the session (`MacOS`), and Cmd+Q ends the program without coming back from
  `webview.start`: they are taken back on `NSApplicationWillTerminateNotification` (`_on_quit`).

## The features of a font

Fonts › Features (`fonts/FontFeatures.tsx`, `feature_view.py`, `feature_compare.py`, the `feature_*`
methods of `api.py`): what the features do, to look at. Nothing is changed there: Feature tags does it.

- **One font** (`FeaturesPage`): a row per feature, of GSUB and of GPOS, by what it is for (`GROUPS`), those
  an application applies by itself first. A row shows what the feature changes in this font, before
  and after, and in how many cases; the panel all of them (up to 160), a click opens the glyph in Glyphs.
  Kerning shows the pairs with their units, the strongest pairs of letters first.
- What it changes is tried with HarfBuzz (`_changed`, kept with the font): characters, ligatures and contexts
  as in Feature tags; for GPOS the letters in pairs and with their marks, only the most common ones, so
  its count is not of every pair, and the panel says so.
- A text typed shows what each feature does to it, in the place of the examples: only then the rows have a
  check box, to have several on, and there is a language to choose. A feature HarfBuzz applies by
  itself is never asked for (`_asked`): it would go on every letter, and an Arabic word would be all initial forms.
  The text is one run: a text in two directions (Arabic and Latin together) reads in the first one.
- The bar of the axes and the choice of the font are those of Glyphs (`Axes`, `FontPicker`).
- **Compare families** (`ComparePage`): how the fonts of a family differ. A feature some styles are without, one
  that leaves some characters as they are (only those the font has), a set with another name. What tells
  the upright fonts from the italic ones is apart and grey (`slope`): often it is on purpose. A family is
  always compared whole, whatever the filter shows. The fonts are read when it is opened, some at each
  call (`left`), never with the folder.

## Check

What is wrong in the fonts, in one list (`FixTool`, the `fix_*` methods of
`api.py`): the fonts in a `FontTable`, the problems in the panel on the right.

- The list has two sources, never said as two: what the values tell
  (`problems.py`), there as soon as the page opens (`fix_problems`), and what
  the `fix` commands of foundrytools-cli find on copies of the fonts in memory
  after "Check N fonts" (`check_font`). A problem that both find is one line,
  its fix (`PROBLEMS` of `value_fixes.py`: Style flags, Slope).
- "Max context too low" (`fix.MAX_CONTEXT`) is made here too, and needs the
  check: only a value lower than the features need is a problem. "Old OS/2
  table" is only for versions 0 and 1, which lack values.
- Fix runs the fixes of the problems chosen on the files, at once: one step of
  Undo and Redo (see Writes that can be taken back). Those of the values are
  operations made here (`value_fixes.py`). The `ReportBar` offers Undo and opens
  what was done font by font.
- A problem that no fix puts right in a font is still listed, never chosen nor
  counted by Fix (`hand`): a value to type (`BY_HAND`: no check box, a button
  that opens its page), or one the fix leaves as it is (a name ID in use).
- The problems are those of the files. Edits that wait for Write are not in
  them: a bar says so, and the dialog that they go on top of the fixes.
- Fixing the problems of the values needs no check and starts none; after a
  check the fonts fixed are checked again.
- The table has File and "Problems": a label per problem (`attention` when
  chosen, grey when not). A click on a label, or on a problem in the panel, turns
  the column into what is wrong in each font (`focusFix`); the others are
  grey. The ✕ of the title, or Esc, shows every problem again.
- "Group by" (of `FontFilters`, shared with the other tools): Family,
  Folder (one level, with the path of the folder; the default when the
  fonts are in subfolders) or no groups.
- Check runs on every font, or on the selected ones (`fix_check(font_ids)`):
  the fonts left out stay "Not checked" (`unchecked` of the state), the
  results of the others stay while the options are the same. The button
  then checks only the fonts not checked.
- The panel is an `OperationsPanel`: the problems in one level (`GROUPS`), the
  ones found first; a group with none is closed. "Find a problem" filters them.
  One opened shows the options of its fix and what it does. Those found are
  chosen; the choice stays until others are found.
- Fix goes to the selected fonts, or to those shown, that have a problem chosen.

## Variable fonts

The axes and the instances of variable fonts, and the fonts made from them. A screen and a command (`variable-fonts
[FONT|FOLDER...]`) of its own (see One window); `variable/` is its engine and its API (`window.py`), `VariableApp.tsx` and
`tools/variable` its screen. It took the place of a tool with a list and a panel. It is part of
FontThings. Not: another app (Variable Font Explorer was the trial of its grid), nor a second engine.

- What no table of a font can say (the role of an axis, the OS/2 class of the values of an axis of its own, the instances only to
  export, the family of the static fonts, the fonts put together by hand) is remembered in the settings of the user, by family
  (`kept.py`), never in a file next to the fonts.
- The role of an axis is asked for, never guessed: one that is not registered is another word. Nothing waits for a class until the
  axis is a weight or a width, and then only a static font needs it.
- What is changed waits in the page (`Doc` of `family.ts`), and Undo is there. Python gets only what changed (`changesOf`), and `edit.py`
  changes only those records: a font keeps the axes of STAT that fvar doesn't have (`ital`), its ranges, its linked values.
  Not: STAT built again from the axes of fvar.
- The names are composed in the page alone (`composed`); from a style Python works out the linked names, the PostScript name and the
  flags (`names.py`).
- The instances are shown in one way, the grid: a map and lines of text were tried, and the grid is the handiest. Many values are
  typed in one list (`ValuesDialog`), many instances with All or the title of a column. Not: a dialog of combinations.
- On the left the files (`FontsList.tsx`), by family: a click shows that font, so the italic has no button of its own but with the list closed
  (`onFont`). No check boxes (`single` of `FontTable`): nothing is done on several fonts at once. The ⋯ of a family (`menu` of its group) says
  which fonts go together.
- What the place shown is (its name, a text, the axes) is over the grid (`Stage.tsx`) and folds to its first line. Not: a panel of details on
  the right, which took from the grid the width that its columns need.
- The grid is one Tab stop, then the arrows. The browser draws the font from its bytes (`useFaces`): no file stays open. A font
  changed by another program is read again and what waits goes on top (`merged`).
- A family is the upright and the italic font of one folder with the same axes; by hand two are put together or worked on alone, not
  while one has changes that wait.
- An export never replaces a font that is open, and the others only if asked; Undo puts them back.
- The other tools work on variable fonts as before: their names in All names, their line height, Check.

## The Rename and organize tool

`ftcli utils font-renamer`, `font-organizer` and `sync-timestamps` on the
open folder, from `lib.files` of foundrytools-cli (`files.py`, the
`files_*` methods of `api.py`). Two modes: Names and folders (renaming
and organizing are one move: the new name in the new folder, each part
can be turned off) and Dates (the file gets head.modified, and
head.created on Windows; its folders the oldest and newest of their
fonts).

- The "Becomes" column shows where each font goes, before anything moves
  (`plan`): a name taken, now or by an earlier font of the batch, is
  struck through with the reason and that font is not moved nor
  selectable.
- Every step is one of Undo and Redo: the files go back where they were
  (the folders the move made are removed) or get their old dates.
- Nothing moves while edits wait for Write or another tool works on the
  fonts (`_files_blocked`): the bar says why. After a move the folder is
  read again (with its subfolders when fonts went into them) and the
  names project (`fonts_data.json`) follows the new paths.

## The Converter tool

- The four targets say what the new files are, from any file of the folder:
  OTF is always an `.otf`, TTF always a `.ttf`, Web is WOFF2 and WOFF (also
  from one to the other), Desktop the OTF or TTF of the outlines each font
  has. A font that needs several commands of ftcli is converted in one go;
  "Same as" lists the commands, in order.
- Grey is only a font that is already what is asked ("Already OTF",
  "Already WOFF2 and WOFF"), a variable font whose outlines would change,
  and one that would become the same file as another (`why_not`: "Same as
  X.woff2", "Also in X.ttc"). Of a WOFF2 and a WOFF with the same name the
  one of "Prefer" is converted: WOFF unless changed, as it keeps the tables
  of the original font.
- The panel shows the options that count for the target, by section
  (`sectionsOf`): "Outlines" is the first option of Web (As they are,
  TrueType, PostScript), and with the last two the options of TTF or OTF
  come under it. An option is one, whichever target shows it.
- Not: a choice in the panel that leaves every font grey until it is made;
  a conversion that needs another one first, done by hand.

## The Specimen tool

`ftcli utils build-specimen` on a family of the open folder, from
`lib.specimen` of foundrytools-cli (`specimen.py`, the `specimen_*`
methods of `api.py`); it needs the `specimen` extra (Hyperglot for the
languages, Typst for the PDF), which FontThings depends on.

- The preview is the page Export saves: built only when asked ("Build the
  preview": it can take a while, and Export doesn't need it), once per family
  (again, when asked, after its files change; `build` of `specimen_preview`)
  in a temporary folder served on 127.0.0.1
  (`PreviewServer`). The fonts, the sample text, the sections and the
  theme of the panel change it through its address (`?fonts=&sample=
  &sections=&theme=`), without building it again.
- It shows the font files: edits that wait for Write are not in it.
- The panel of the options closes with its X and with Options in the
  toolbar, as the panel of Check (`panel-open`, remembered).
- Export is at the right of the footer, as the commands of the other
  tools. It saves the web page, the PDF or both in
  `<folder>/<family>/` (by default `specimen` in the open folder, as the
  CLI; `ftCLI_files` is the assistant's), and a ZIP when asked. "One per
  font" (`per_font`, as `--per-font`) saves one specimen per font chosen, in
  `<folder>/<file name>/`. The sections chosen go in
  the settings of the page (`with_sections`); the PDF has all of them.
- Export leaves `specimen.json` in the folder of each specimen (`write_record`:
  hashes of the paths of its fonts, a stamp of their sizes and dates, the
  options; no file name, and not in the ZIP). When the fonts changed since,
  a bar over the preview says the exported specimen is older than its fonts:
  Update makes it again with those options, Update all every one of the
  folder (`specimen_exported`, `specimen_update`). The folder looked at is
  the one of the last Export (`fontthings.specimen.folder:<path>`).
- The scan of the folder skips the web fonts of a specimen in a
  subfolder (`<family>/fonts/` next to its `index.html`: `in_specimen`).

## Drawings can be enlarged

A drawing in a side panel (`GlyphsOf` of Outlines and Glyph set,
`MetricsPreview` of Line height, `Preview` of Feature tags and of TTF hinting) shows itself large in a Dialog: a double
click on it, or the `ScreenFullIcon` button over it. In the Dialog Previous
and Next, and the Left and Right arrows, go through what the panel can
show (the glyphs changed; the fonts of the table), and the panel follows.
It is a `StepsDialog` (`steps-dialog.tsx`): a tool gives the drawing and its steps, never the buttons. The keyboard starts on
Next, not in a text field (there the arrows move the cursor). Not: a button that has the keyboard and gets `disabled` at the last step (nothing
has the keyboard then): there it is `aria-disabled`.

## Outlines and Glyph set

The `font`, `cmap` and outline commands of foundrytools-cli (`ttf decompose`,
`font correct-contours`, `otf check-outlines`, `font simplify-contours`,
`font add-extremes`, `otf round-coordinates`, `font remove-glyphs`,
`cmap rebuild`, `cmap drop-mac`, `font set-production-names`,
`font sort-glyphs`, `os2 recalc-unicode-ranges`, `os2 recalc-codepage-ranges`,
`ttf scale-upm`, `otf subr`, `otf desubr`) from the operations catalog
(`outlines.py`, the `outlines_*` methods of `api.py`), as Check: the fonts in
a `FontTable`, the commands in an `OperationsPanel` on the right (Contours,
Glyphs, Character ranges, Units per em, Subroutines, in the order they are applied), each checked on
copies in memory.

- `OutlinesTool` draws both: Outlines has the commands on the contours,
  the units per em and the subroutines, Glyph set those on which glyphs there are, their names and
  their characters (`part`), with the ranges declared for them. Those are
  commands and never a problem of Check: a good font declares ranges it
  covers only in part, and a recalculation takes them away. A check or an Apply goes for the commands shown.
- The table has File and "Changes": a label per command that changes the
  font, of those checked on it (in Glyph set `attention` when the command is chosen,
  grey when not). A click on a label, or on a command in the panel, turns
  the column into what that command changes in each font (how many glyphs
  and which, or why nothing); the fonts it leaves alone are grey. The ✕
  of the title, or Esc, shows every command again. "Only changed" hides
  the fonts no command changes.
- Check and Apply go to the selected fonts, or with none selected to those
  shown (the filter field, the Format menu, "Group by" of `FontFilters`).
- Check runs only the commands chosen (Outlines: the one opened, or all with none opened), and only where they were not
  checked yet (`outlines_check(op_ids, font_ids)`; "Check again" runs them
  all again): the checks made before stay, by font and command. The panel
  says, per command, in how many of those fonts it changes something. A
  command whose values change loses its check alone ("check again",
  `changed`); a font written by a tool loses its own.
- Apply is never disabled: with no command opened (Outlines) or checked (Glyph set) it says so; the fonts
  where a chosen command was not checked go too (the command runs, only a
  font it changes is saved), and the dialog says so, with "Check first".
- The command opened in the panel shows what it changes in the font
  clicked in the table (`GlyphsOf`): the glyphs whose outlines differ
  (`_outlines`, RecordingPen), the glyphs removed, the names that change,
  the new units per em; a glyph Now and After, with its points (the new
  ones in `attention`), and a chip per glyph that draws it
  (`outlines_glyph`, a few kept). A double click on a drawing, or the
  button over them, shows both large in a Dialog (`GlyphDialog`), where
  Previous and Next (the Left and Right arrows) go through the glyphs.
- Outlines applies **one command at a time** (`single`, `ALONE` of `outlines.py`): the one opened, which the
  table shows; its name is on the button. It has no boxes: with them, two were checked and Apply ran neither. After an Apply what was checked on those
  fonts is checked again, on the new outlines. Not: several in one go. Each was checked by itself, so
  after another one it does something else: in IBM Plex Sans 462 of the 725 glyphs changed by all of
  them were as no preview showed, and Simplify and Add extremes in the other order give other outlines.
- In Glyph set Apply runs the commands chosen, in the order of the list, and saves each font once: they
  draw no outline again. In both, a write over the fonts is one step of Undo and Redo (see
  Writes that can be taken back). Copies (default `<folder>/outlines`)
  are no step. The dialog warns when Contours commands meet hinted fonts and when
  edits wait for Write.
- Round coordinates is one command for both kinds of outlines (`rounding.py`): the one of ftcli for
  PostScript fonts and, made here, the one for TrueType. There the points are whole already, except in
  a glyph with a component that is scaled or rotated: only a glyph with points between two units
  becomes a simple one. Not: rounding the implied points at half units, which would change nearly
  half the glyphs of a font to no use.
- Add and Remove subroutines (`subroutines.py`) say in the table the size of the CFF table now and after: ftcli says of every
  font that it changed it. Add leaves alone a font that would not get at least 1% smaller, and a WOFF2, which its own
  compression makes smaller without subroutines (measured: 1 to 5%); Remove one that has none. Remove is no
  problem of a font: Check with no command opened leaves it out, and it is never "needed". Never a variable font. They
  are here and not in the Converter: an OTF stays an OTF. The option of the Converter is for the fonts it makes.

## The TTF hinting tool

`hinting.py`, `pixels.py`, the `hinting_*` methods of `api.py`, `tools/hinting`: `ttf autohint` and `ttf dehint`, one at a
time as in Outlines (the one opened in the `OperationsPanel`; its name is on the button).

- **Only TrueType.** The rows of the PostScript fonts are grey and say where they are hinted, and a Banner over the table opens OTF hinting. Not:
  the PostScript fonts left out of the table without a word.
- **Never a variable font**: ttfautohint hints the default style alone and makes no `cvar`. Their rows are grey and say so; ftcli refuses them too.
- There is no Check button: what a command does to a font is told from what was read with the folder (`hinting.read`,
  `hinting` of the row, `effectOf` of the page).
- The hints of ttfautohint are recognized by how their `fpgm` starts (`TTFAUTOHINT_FPGM` of `workspace.py`), as ftcli
  leaves no name in the font. Any other TrueType hints may be handmade: the row and the dialog warn. A font with only the `prep` that turns
  the smoothing on (`SMOOTH_PREP`) is not hinted.
- The preview (`preview.tsx`, of OTF hinting too) draws a text with FreeType (`freetype-py`), now and after the command run on a copy in memory.
  It is asked 250 ms after the keys stop, and only the
  last one asked for is made (`_hinting_try`: null for the others). Not: a drawing of the browser, which leaves the hints out on macOS.
- ttfautohint asks for a permission for a font with a Restricted license: a box in the dialog
  (`ignore_restrictions`); without it the font is left as it is, and the bar says how many.
- The programs `ttfautohint` and `tx` (of cffsubr) must be in the bundle: `packaging/smoke.py` hints a font of each kind.

## OTF hinting

The hints of PostScript fonts, and the zones and the stem widths they rest on, chosen with a click on what the glyphs measure. A screen and a command
(`otf-hinting [FONT|FOLDER...]`) of its own (see One window); `stems.py` measures and writes, `ps_hints.py` makes the hints, `stemhist.py` is its API,
`StemhistApp.tsx` and `tools/stemhist` its screen. In the code it keeps its first name, stemhist; on the screen and in the docs never.

- It knows nothing of the folder, the shared Write or the tools of FontThings. Not: a page of TTF hinting and a part of One Write, as
  it was at first.
- It has no log: the bar says the reason of each font not written.
- It opens with the values of the font; the measured ones are a click away (Start from) and marked △, so that nothing is
  changed on opening.
- The fonts are always in sight on the left (`FontsList`), their names alone at first: the values of the one shown are in the page, and those of
  a family in Compare. "Values" in the title puts them under every file (rows of two lines, `tall`), and off they are in the tooltip
  of the file. Not: an arrow on each row, many clicks for what a click on the font shows already. There are **all** the values: a
  family has from one zone to eight, so they are tried on a font with many. What doesn't fit is counted ("+2"), the zones without a
  name first. The list closes; then the picker and its arrows come back, never both. "One font" and "Compare" are the two
  pages of the screen, tabs in the header (`PageTabs`). Compare (`Compare.tsx`) is the same fonts on the whole page, a column per zone.
  Not: a button that opens it and a "Close" far from it, which did not say the way back; a list with only two values, as the first drawing of it had.
- What is known already is typed, for the font shown alone: a width in an `EditBox` (`WidthBox.tsx`, "Add width"), also one that no
  stem has; the two edges of a zone in one form (`Edges`), the same for a new one (`putZone`). A click on a height closes the form.
  Not: a field for each edge, two steps of Undo for one zone.
- The zones of several fonts are side by side by their name, and those without one by their height (`zoneColumns`). Where
  the letters that name them end is asked apart, some fonts at a time (`edges`, `use-ends.ts`): the folder opens without it.
- Recalculate… (`stems_recalc.py`) has the options of `ftcli otf recalc-zones` and `otf recalc-stems`, on the selected fonts or on
  all; what comes out waits for Write, as one step. `test_recalculate_as_ftcli` keeps it as the command: an option changed there
  changes here. Its button (`SeveralButton`; in Hints it is "Change hints…") is over the list, and at the right of the other bar when the list is closed, as in Compare.
  Not: a button named "Apply to" (nothing of the font shown goes to the others); a command on every font that goes away with the list.
- Zones and stems are purple (`done-emphasis`, `done-muted`) in the drawings alone: blue is the commands, the selection and the
  current row.
- The stems are those otfautohint finds; of an italic font, on the glyphs made upright (`_deslant`), and the strip leans them
  back. The letters and the figures are measured at first: a whole font can take 7 s.
  Only the straight stems, as `otf recalc-stems`; "Include curved stems" is its `--report-all-stems` (`curves`).
- What can't be written is a problem (`problems`): said next to the title, never refused on the click, as a choice goes
  through wrong states; Write refuses it (`wrong` of the state), in the dialog. Widths less than 5 units apart are only a warning.
- The pixels are shown with the zones and the hints, never with the stems: the stem widths mostly leave those of FreeType as they are. Not: a preview
  under the histograms, which looked as if the choice did nothing. The second drawing is "After Write" (in TTF hinting "After Apply"): "After"
  alone did not say that it is a preview. Without hints the zones do nothing: there it says so, with a button that chooses New hints.
- What the drawings click is a `button` with the role of a check box and a place of its own in the keyboard (one Tab stop,
  then the arrows), not a shape of the SVG: `Tooltips` and the focus need it.
- **All the hinting of PostScript fonts is here**, a third page next to Stems and Zones: `otf autohint`, `otf dehint`, `otf fix-hintmasks`.
  Not: part of it in TTF hinting, where the same font was hinted in two places, at once in one and with Write in the other.
- What Write does to the hints is `hints` of `Choice`: nothing chosen (""), a font with hints gets new ones when its zones or stems change, as
  those it has were made for the old values, and one without stays without. Chosen (`keep`, `new`, `fix`, `remove`), it wins. `settled` takes a choice that changes
  nothing back to the values of the font. Not: a switch "Hint the glyphs again" in Zones and Stems next to the choice in Hints.
- New hints measure the zones and the stems where the font has none (`measured`), in sight in the other pages; otfautohint does without
  zones, not with the one of the baseline alone. Fix leaves alone a font with nothing to join (`apply` is false): it is no write.
- "Change hints…" (`HintsDialog`, `change_hints`) is the same choice (`HintChoices`) for several fonts, one step of Undo.
- otfautohint keeps the font in its classes and starts other processes: here it runs one font at a time in
  each process (`AUTOHINT`) and starts none of its own (`process_count=1`): several fonts at once are `apart`'s. In the preview only the glyphs
  of the text are hinted: a whole font takes seconds.
- A font written by another tool keeps what was chosen, over the values it has now (`stems_state`).

## The Feature tags tool

Three pages (`tools/features`, `features.py`, the `features_*` methods of `api.py`). Copy, Set names
and Languages are each a command with its table, panel, write dialog and step of Undo (`frame` of
`FeaturesTool`, which draws Compare families of Fonts too, without a `command`). What is chosen in one stays while another is open.

- The features of each font are read with the folder (`features.read`).
- **Copy** (`ftcli gsub copy-feature`): substitution features under another tag, for the apps that
  don't support the original one (Word has the stylistic sets, one at a time, but not the small caps
  of the font). The panel lists the sets worth making (`RECIPES` of `CopyPage.tsx`), only those the
  fonts have the features for, and "Other features" for any others; several are made at once.
  A font gets a set only with all the features it `needs`, never half of one.
  - `case` and `cpsp` never go with the small caps: they are for capitals. In Source Sans the lookups
    of `case` come first, and give the figures the height of the capitals.
  - A set has the name of its features in OpenType (Case-sensitive forms), as the name goes in the font. Not:
    a name for the use ("Text in capitals" sounded like a set that makes the text capital).
  - The new tags start as the first stylistic sets free in **all** the fonts selected, or shown (GSUB
    and GPOS), never one per font: a set must be the same in every style of a family. A tag of the
    font is never written over.
  - The original features stay. Removing them is a box that shows a warning Banner under it, and
    again in the write dialog.
- **Set names**: the names of the stylistic sets and of the character variants, family by family: ss01 of
  a family is not ss01 of another. The panel has those of the family of the font shown; a name goes to its
  fonts selected, or shown, that have the set, and one write takes the names typed in every family. The
  dialog warns when a name takes the place of different ones. Not: one name for every family in sight. It keeps its name ID, unless another feature uses it.
- **Languages**: those a font names (LangSys) without some features of their script (GSUB and GPOS), which
  a text in that language loses. None is chosen by itself: some fonts do it on purpose. The
  ligatures of Turkish and of the languages written like it are never missing (`_DOTLESS`).
- The preview (`preview.tsx`) draws what the features change in the font clicked: the characters,
  ligatures and contexts their lookups take, each shaped with HarfBuzz and kept only if its glyphs
  change (`features.preview`), also in the languages with forms of their own; in Languages, what
  changes in that language (`preview_language`). A text typed takes their place. Not: the same sample
  text for every feature, which most of them leave as it is.

## Writes that can be taken back

A tool that writes over the fonts keeps their bytes, so that the write is
one step of Undo and Redo (`history.py`, `Api._writes`): the shared Write, Check, Outlines, Glyph set,
Feature tags, TTF hinting and the Converter.

- The steps are the folder's, not the tool's: Undo in one of these tools
  takes back the last write, whichever made it, and the tooltip names it
  ("Check: 3 fixes on 8 fonts", "Write on 11 fonts"). At most 10 steps and
  1 GB; closing the folder drops them.
- A write records its step with `_writes_record` (the bytes before each
  font saved, read in the job: `before` of its result). Copies in a folder
  are no step, nor a write that changes nothing.
- A font changed since (by another tool, or outside) can't be put back:
  the step says which, and nothing is written.
- After a step the fonts are read again and every tool learns it
  (`_fonts_rewritten`); the tool that asked checks or measures them again.
  A check that was running starts again; only a write, or a recalculation
  of Fonts, keeps a step from being taken back (`_writes_blocked`).
- The message or the report of a write over the fonts offers Undo.
- What waits for Write has steps of its own (see One Write), which a write
  ends: with none left, Undo takes back the last write over the fonts and
  Redo makes it again. A write of theirs taken back leaves them as before it
  (`_PendingWrite`, the `extra` of the step): the edits, the names and the
  line height wait again, with their steps; edits made since stay, and then
  only the fonts without any get theirs back.
- A conversion never changes the fonts it converts, but writes over the
  files that have the names of the new ones: those are its step
  ("Converter: 2 files replaced"). Undo puts them back; the new files
  stay. A conversion that replaces nothing is no step.

## One Write

Names and style and Metrics share one Write and one Undo
(`components/pending.tsx`, the `pending_*` methods of `api.py`,
`waiting.py`): what is changed in one waits with what is changed in the
others, and each font is opened and saved once.

- A write has three parts, put into the font in this order: the line height,
  the names built, the edits by hand. So a value typed by hand wins over one
  that is built.
- The dialog has a check box for each part that changes some fonts, with how
  many. A part where nothing was changed (`touched`: the names the Rules would
  give, the line height its method would give) is listed unchecked, unless
  Write was clicked in its tool. "Only the N selected fonts" leaves the
  others waiting, and "What changes" lists it font by font.
- Undo takes back the last change, whichever page made it: a
  change has a number (`_step_made`), and a new one ends the Redo of all.
- A page gives `PendingUndoRedo` in its toolbar and `PendingFooter` at the
  end of its footer, reads its values again when `version` changes and calls
  `refresh` after a change of its own. A new tool whose changes wait adds
  its part here and never has a Write of its own. Check,
  Outlines, Glyph set, Feature tags and TTF hinting run commands at once: their Apply is not a part.

## Work that waits

Edits that wait for Write live in memory (`Api._info_edits`, the line height
of Metrics): closing the
folder, opening another one or closing the window drops them. Each of the
three asks first (`Api.unsaved`, the LeaveDialog of `App.tsx`; for the
window, the closing event in `__main__.py` keeps it open and the page
asks). When it can't be told (an error) they ask all the same. A new tool that keeps edits in memory adds them to `Api._unsaved`.

## Same UI as Font Naming Assistant

Names and style (Build names and Rules) and the shared components are also in
ftCLI/FontNamingAssistant (`src/font_things/naming` = its `project`,
`frontend/src/tools/naming` = its `pages`; Rules is its Styles and Naming
options in one page). A change to the tokens,
`components/ui` or the page Build names goes to both repos.

## Opening a folder

A font file is opened once, when its folder is opened (`open_workspace`):
opening it costs, where an antivirus looks at it each time. What a tool needs
of every font at once is read there too, while the file is open (the values
of the tables and of their checks, `naming/reads.py` for Names), each with the
stamp of its file: a file that changed since is read again.
`test_opening_reads_each_file_once` keeps it so. The scan takes no lock
(`Scan`): the page asks how far it is (`opening`) and can stop it
(`stop_opening`), and then what was open stays open.

## Long work on a font

Work that takes more than a moment on a font (a check, a fix, a command on the outlines, a conversion, new hints, a measure, an
export) goes in a process of its own, with `apart.run(work, …)` of `apart.py`. In a thread of the app it slowed every call of the
page: coming back to a page took seconds on Windows.

- `work` is a function of a module, and what it takes and gives can be pickled: no closure, no `self`, no font open.
- A `Job` on several fonts that don't depend on each other takes `together=apart.TOGETHER` (`_job` in `api.py`): three at once, the
  results in the order of the fonts. Not where a name of a file depends on those made before (the Converter, the exports).
- `jobs.step` reaches the progress from there too. A process that ends badly is `Ended`: the font is failed, with the reason.
- What takes less than 0.15 s a font stays in the thread (the values, the names, Feature tags, TTF hinting). What runs while
  something else works and looks at many files does it once (`_look_once`): each look waits for its turn.
- In the tests the work stays in their process (`here` of `conftest.py`), pickled all the same; `test_apart.py`, `ui_tests` and the
  smoke test of the bundle start the processes. A bundle has to call `freeze_support` (`packaging/launch.py`), or each process
  would open the app again.
- Not: a new tool with its long work in a `Job` alone.

## Docs

- `docs/manual.md` is the user manual, opened by Help: update it with every change of the UI, in the same PR. In English, for
  who uses the app: what to do and what happens, not how it is made. No PDF for now.
- Its screenshots are in `docs/images`, in the manual as `<img src="images/NAME.png" alt=… width=…>` with the caption in
  italics under it: 1280 × 760 at scale 2, light theme, the whole window (800 wide) or a dialog alone (480 to 560).
- `tests/test_manual.py` checks its links, its images, the names of the tools and pages, and the keys.

## Tests of the interface

`ui_tests` opens the app in Chromium (Playwright), on copies of the fonts of the tests, and goes the ways that lose work
when they break: open, edit, Write, Undo, close, Check, the Converter, an error of the page; the keys; every page at 900 px.
How to run them is at the top of `ui_tests/conftest.py`; `uv run pytest` alone leaves them out. In CI only on Linux.

- A new tool or page goes in `PAGES` of `test_window.py` (a test fails without it). A new kind of write gets a way there
  and back: the files changed, then Undo and the same bytes as before.
- A control is found by its role and its name, as a screen reader does, never by a class. No fixed waits for a result: `expect`.
- Few and whole: what one function gives back is tested in `tests`, a rule of the code in `test_ui_rules.py`.

## Code

- A tool that runs commands on the fonts changes and saves each with `change_font` of `saving.py`, in the job of
  `Api._change_fonts` (one step of Undo), and saves with `save_font` there, never with the one of
  the lib: over itself a font keeps its file, also a CFF font named `.ttf`.
- Never return a value from a `useEffect` arrow: some calls return a
  Promise in WebView2, and React then calls it as a cleanup.
- Python: `uv run ruff format`, `uv run ruff check .`, `uv run mypy src`;
  tests with `uv run pytest`. Frontend: `npm run typecheck` in `frontend`.
- Don't run `prettier`: the repo has no config, and its defaults rewrite
  whole files (semicolons, 80 columns). Match the style by hand.
- An icon inside a menu item needs a `text-` class of its own: the
  menu colors every svg without one muted (and sizes it 16 px).
- Change foundrytools-cli only when the change is also useful to the
  command line alone.
