# FontThings

Desktop app (pywebview + React) with GUI tools for foundrytools-cli.
Python in `src/font_things`, frontend in `frontend/src`.
Run it in a browser with `uv run font-things FOLDER --browser`.

## UI follows GitHub Primer

The UI copies GitHub's design system, Primer (primer.style).
Before adding or changing UI, find the matching Primer component
and copy its sizes, colors and states. Don't invent new styles.

- Colors: only the tokens in `frontend/src/index.css`, light and dark,
  taken from @primer/primitives. No hex values and no Tailwind palette
  colors (amber-*, emerald-*) in components. If a token is missing,
  add it with the Primer value for both themes.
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
  - `.segmented` in `index.css` = SegmentedControl.
  - ToggleSwitch = ToggleSwitch (small, label on the left): for an
    option that is on or off and applies at once (Only changed, Group
    by family). A Button `selected` stays for toggles that open a
    panel (Details).
  - Checkbox = Checkbox, Radio = Radio (never the system's radio),
    Input = TextInput, Select = Select (never a bare `<select>`).
  - Badge = Label (small, 20 px; variants `default`, `secondary`,
    `accent`, `success`, `attention`, `danger`: border and text colored,
    no fill) for states; Counter = CounterLabel (grey) for numbers.
    No hand-made pills. Several labels in a cell are a `LabelGroup`
    (`label-group.tsx` = LabelGroup, cut to its width): each whole or not
    shown, "+2" after them opens the others in a menu. Never cut a label.
  - Dialog = Dialog: DialogHeader (title 14 px semibold, DialogDescription
    = 12 px subtitle, line under it, X), DialogBody (16 px), DialogFooter.
    A confirmation puts its text in DialogMessage, in the body.
  - Banner = Banner (`info`, `success`, `warning`, `critical`: the muted
    fill, the border and the icon of the variant): what to know before
    going on, in a dialog over the fields it is about. No hand-made boxes
    in a dialog.
  - dropdown-menu and context-menu = ActionMenu: items 32 px with 14 px
    text, `variant="danger"` for what deletes (red only when
    highlighted).
  - The sidebar = NavList: the current tool has the `nav-selected` fill,
    semibold text and a 4 px blue bar; section titles 12 px semibold.
    A tool not built yet (`ready: false` in `tools/index.ts`) is grey
    with the Label "Soon"; on the start screen it comes last, in a
    dashed box that opens nothing.
  - `UnderlineNav` / `UnderlineNavItem` = UnderlineNav, for the tool tabs
    in the header: 32 px tabs, 14 px text, grey fill on hover.
  - `data-table.tsx` = DataTable's header (grey, semibold, muted
    titles, sorted column in the default color, arrow on hover), with
    a line between the titles that drags the width, as in GitHub
    Projects' table view (double click resets; widths remembered).
    Every table header uses HeaderCell, useColumnWidths, gridColumns.
    A title can carry a menu (`menu`, `onContextMenu`).
  - Selected rows: their commands take the place of the column titles
    in the table header, as in GitHub's issue list. No floating bars.
    In Fonts they take the row of the views instead: its cells are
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
  `focus-visible:outline-solid` too, or nothing is drawn.
- Current items (tab, sidebar item, toggle) keep their width when their
  weight changes: a hidden semibold copy (`data-text` + `::after`).
- Icons: GitHub's Octicons (`@primer/octicons-react`, `XxxIcon`), 16 px;
  `size={24}` for a large one (start screen) so it uses the 24 px
  drawing. Don't add lucide icons.

## The rules at their source

The sources of the UI and Usability sections, summarized. Every rule here
holds, also where those sections don't mention it. When unsure, open the
source: the text there wins over the summary, and our choices at the end
of this section win over the source.

### Nielsen: 10 usability heuristics

[Source](https://www.nngroup.com/articles/ten-usability-heuristics/), with
an article on each.

- N1 [Visibility of system status](https://www.nngroup.com/articles/visibility-system-status/):
  what is going on is always said, at once if possible; nothing with
  consequences happens without saying it.
- N2 [Match with the real world](https://www.nngroup.com/articles/match-system-real-world/):
  the words, the concepts and the order of the user, not of the system; no
  word that has to be looked up.
- N3 [User control and freedom](https://www.nngroup.com/articles/user-control-and-freedom/):
  a way out of every action, clear and easy to find: Undo, Redo, Cancel.
- N4 [Consistency and standards](https://www.nngroup.com/articles/consistency-and-standards/):
  the same word, control and action mean the same thing, inside the app
  and as in other apps.
- N5 [Error prevention](https://www.nngroup.com/articles/slips/): first the
  costly errors; good defaults and constraints against slips; Undo and
  warnings against mistakes.
- N6 [Recognition rather than recall](https://www.nngroup.com/articles/recognition-and-recall/):
  elements, actions and options are in sight; nothing to remember from
  one part of the app to another; help where it is needed.
- N7 [Flexibility and efficiency](https://www.nngroup.com/articles/flexibility-efficiency-heuristic/):
  shortcuts for experts that don't get in the way of beginners; what is
  done often can be adapted.
- N8 [Aesthetic and minimalist design](https://www.nngroup.com/articles/aesthetic-minimalist-design/):
  nothing irrelevant or rarely needed: it hides what matters.
- N9 [Recognize, diagnose and recover from errors](https://www.nngroup.com/articles/error-message-guidelines/):
  plain words, no codes; exactly what is wrong; how to solve it, with a
  shortcut to the solution.
- N10 [Help and documentation](https://www.nngroup.com/articles/help-and-documentation/):
  best if not needed; else easy to search, about the task, in its
  context, with the steps to do.

### Shneiderman: 8 golden rules

[Source](https://www.cs.umd.edu/users/ben/goldenrules.html).

- S1 Consistency: the same sequence of actions in similar situations; the
  same terms, colors and layout; few exceptions, easy to understand.
- S2 Universal usability: beginners and experts, any age, disability,
  culture and device: explanations for the first, shortcuts for the others.
- S3 Informative feedback: every action has an answer: modest for the
  small and frequent ones, more substantial for the big and rare ones.
- S4 Dialogs that yield closure: a sequence of actions has a beginning, a
  middle and an end, and the end is said.
- S5 Prevent errors: serious errors can't be made; after an error, nothing
  is lost and the way to recover is simple and specific.
- S6 Easy reversal: every action, or group of actions, can be undone, so
  that the user isn't afraid to explore.
- S7 Users in control: no surprises, no tedious entry of data, nothing
  hard to reach.
- S8 Short-term memory: nothing to carry from one screen to another nor to
  type twice.

### Primer: UI patterns

[Source](https://primer.style/product/ui-patterns/). The sizes, colors and
states of each component are in its page on primer.style.

- [Saving](https://primer.style/product/ui-patterns/saving/): saving is
  explicit for text fields, groups of check boxes and radios; automatic for
  toggle switches, segmented controls and single-choice menus. The two
  aren't mixed in one form. The button has a verb that says what it does
  (never "Done") and is never disabled; one main button per form. In a
  dialog it is at the bottom right, with Cancel on its left. After an error
  the data typed stay.
- [Forms](https://primer.style/product/ui-patterns/forms/): short labels (3
  words) in sentence case; a placeholder is not a label; the caption
  doesn't repeat it. Fields one under the other, as wide as their value,
  the related ones together. A finite set of values is chosen, not typed.
  Every wrong field says why and how to fix it; from 3 errors on, a summary
  at the top.
- [Loading](https://primer.style/product/ui-patterns/loading/): under 1 s
  show nothing; 1–3 s a spinner; from 3 s a progress bar; over 10 s the
  work goes in the background and the user goes on. The indicator is where
  the content will be, without moving the layout. Start, end and failure
  are said, also to a screen reader.
- [Messages](https://primer.style/product/ui-patterns/notification-messaging/):
  a Banner for the page, a section or an error in a dialog, at its top; an
  inline message next to the field or the button it is about. After an
  error in a dialog the dialog stays open. Success is said only when it
  isn't already seen.
- [Empty states](https://primer.style/product/ui-patterns/empty-states/):
  say why it is empty and what to do next, with one main action; for an
  error, a specific text without jargon.
- [Navigation](https://primer.style/product/ui-patterns/navigation/): the
  user always knows where they are; few elements; tabs right over their
  content, UnderlineNav first and SegmentedControl where it doesn't fit;
  keyboard order = visual order; leaving with unsaved changes warns.
- [Progressive disclosure](https://primer.style/product/ui-patterns/progressive-disclosure/):
  only where needed, without moving what the user is looking at. A chevron
  opens and closes, and shows which of the two it is; the kebab ("⋯") and
  the caret are for menus only.
- [Degraded experiences](https://primer.style/product/ui-patterns/degraded-experiences/):
  when a part fails the rest works; the part says so in its place, and
  never looks empty.

### Keyboard and accessibility

- [Keyboard accessibility of Windows apps](https://learn.microsoft.com/en-us/windows/apps/design/accessibility/keyboard-accessibility):
  what the pointer does, the keyboard does (Tab to reach it, Space or Enter
  to run it); in a list or a group the arrows; F6 and Shift+F6 between the
  parts of the window; shortcuts written in tooltips and help; the focus is
  always visible.
- [WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/): the whole list, by
  level; the aim is A and AA. Often needed: nothing said by color alone
  (1.4.1), text contrast 4.5:1 (1.4.3), content shown on hover also on
  focus, and closed with Esc (1.4.13), time limits that can be held
  ([2.2.1](https://www.w3.org/WAI/WCAG21/Understanding/timing-adjustable.html)),
  name, role and state of every control (4.1.2).

### Where the sources disagree

- Shneiderman disables what can't be done; Primer doesn't. Here the main
  command is never disabled: clicked, it says what is missing.
- Primer advises against toasts. Here a `Toast` says how a command went,
  because it can be held, offers Undo and keeps the error until closed.
- Primer checks a field when it is left. Here a value is checked while it
  is typed, because its limits are known; what is about the whole value (a
  duplicate) is said when it is complete.
- Primer puts the button of a form at the bottom left. Here the command of
  a page is at the right of the footer, as in the dialogs.

## Usability (Nielsen, Shneiderman)

How the tools behave, by the principles of Nielsen's 10 heuristics (N) and
Shneiderman's 8 golden rules (S). Primer says how a screen looks; this
section says how it behaves. What one tool does, the others do the same
way, and a new tool follows all of it. Naming is also Font Naming
Assistant, whose CLAUDE.md has the same principles.

Before showing a new screen or a change of one (screenshots, a wheel, a
PR), go through the principles below and the rules at their source, and fix
what breaks one. The PR says
which principles the change touches. A mistake found once goes under
"Not" of its principle, so that it is not made again. What a test can
check goes in `tests/test_ui_rules.py`.

### 1. The state is always in sight (N1 · S3, S4)

- A command on several fonts says how it went (`outcome`: "N of M fonts
  changed", or "nothing to change"), in a message of 5 s (`Toast`); when
  it changed something the message offers Undo. The message stays while
  the pointer is on it or the keyboard in it, and an error until it is
  closed. A value chosen in one cell gives no message.
- A long work shows its progress, with Pause and Stop (`JobBar`).
- The footer counts what the command of the tool would do ("8 fonts to
  change", "39 static fonts"); on opening nothing was changed yet.
- A panel that shows a font shows the first of the list until one is
  clicked: it never opens empty.
- Not: a result that only the log tells; a count that says 0 on opening.

### 2. The words of the user, not of the file (N2)

- Name the values with words (Caret slope rise), never with the field
  alone, and keep the field (`hhea.caretSlopeRise`) in the tooltip: in
  Fonts, in the Details of Naming (`LABELS` of `naming/details.py`, the
  `field` of a line) and in the names of the fixes (`TITLES` of `fix.py`).
- A label never counts zero ("Write…", not "Write 0 changed fonts…").
- A word of the trade a label can't avoid is explained where it is shown
  (`ABOUT` and `BITS` in Fonts).
- Not: a field name or an id as the only label; "Add 0 instances".

### 3. Every change can be taken back (N3 · S6)

- Every change is one step of Undo and Redo (buttons with a tooltip that
  says what they take back; Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z, not while
  typing in a field). A change that changes nothing is no step.
- A write over the fonts is a step too: see Writes that can be taken back.
- Going back to the start (Revert, Rebuild) is in a "Start over" menu,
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
  of its footer.
- Side panels are resized by dragging their edge (`PanelResizer`,
  `usePanelWidth` with a key of their own; double click resets).
- Not: a second menu of the row that differs from its right-click menu.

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
  pointer, the arrow of a menu); what is only shown is grey.
- What a command will do is shown before it runs (the Becomes column, the
  dialog of Write font by font, the effect of a fix on each font).
- The filter field finds a font by what the user sees of it (file, family,
  style, the names it will get).
- Not: a choice that has to be typed from memory (an id, a tag) when a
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
  fit keep only their icon, with an `aria-label` and the tooltip.
- Not: the same information in the table and in the panel.

### 9. An error says what happened and what to do (N9)

- The reason is said where the error is: under the field, in the dialog,
  in the row. What ftcli refuses comes back to the field as the reason
  (`edit` with `typed`), not as a message far from it.
- A message of an error offers "Show log" (`onShowLog`).
- A problem that a click can fix has the button that fixes it (the
  problems of Fonts, `Missing` with `action`).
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
  of a tool (Fix, Outlines and glyphs, Vertical metrics, Converter, Rename
  and organize): File and one or two columns of the tool (`columns`,
  `cells`), the rows by
  group when the tool groups them (`groups`: a family, a folder), the
  check boxes, the keyboard and the commands of the selection in the
  header (`commands`). A tool gives its columns and never builds the rows
  by hand; each cell it gives is a `FontCell` (`header` on the one with the
  file). The last column (`end`) takes the room the others leave.
  Fonts and Naming keep a table of their own for now.
- A table of fonts is a grid for a screen reader (`role="grid"`, with
  `row`, `columnheader`, `rowheader` on the file and `gridcell`): the rows
  say if they are selected (`aria-selected`) and the table which one the
  keys are on (`aria-activedescendant`); every child of a row is a cell,
  one per column (`aria-colspan` where it takes several). FontTable does
  it; Fonts and Naming do the same in their tables.
- `FontViewProvider`, `useFontView`, `FontFilters` and `useFontGroups`
  (`font-view.tsx`): what the tools share about the fonts of the open
  folder, so that a tool opened after another shows the same fonts,
  selected the same way: the filter field and the Format menu
  (`FontFilters`, `matches`), "Group by" (Family, Folder, No groups:
  `useFontGroups`), the fonts selected and the one shown. A tool never
  keeps a filter or a selection of fonts of its own (Specimen still
  does). Naming numbers the rows of its project, not the fonts: the file
  tells which font a row is (`fontOf`, `rowOf`), and its filter field
  also finds a font by the names it has and will get (`finds`). A tool
  that can't
  select some fonts (the Converter: the ones it can't convert) counts
  and acts on the others ("2 selected of 3") and leaves them all
  selected for the other tools. When the folder is read again the
  selection follows the files, not their numbers. Vertical metrics
  always groups by family (its values are the family's); Fonts and
  Naming share the filter and the selection and keep their own "Group
  by family".
- `OperationsPanel` (`operations-panel.tsx`): the commands of a tool next
  to its `FontTable` (Fix, Outlines and glyphs): groups of one level (closed
  when nothing is needed), "Find a ...", the box of each command, the
  box of a group and "Select all" (those found, with words typed) and what
  the check found (`badge`); a command opened shows what it changes
  (`result`), its options and what it does, and the table shows what it
  does to each font. A tool gives its groups and never builds the list by
  hand.
- `ParamInput` (`param-input.tsx`): a parameter of the operations
  catalog, from its json (`_param_json`): `OperationsPanel` draws them.
- `Toast` (`toast.tsx`): the message of a command, over the footer: how
  it went, Undo when it changed something (`onUndo`), "Show log"
  (`onShowLog`: with an error, or always). It leaves after 5 s, but not
  while the pointer is on it or the keyboard in it; an error stays until
  closed. A tool keeps the message (`ToastMessage`) and never builds the
  box nor the timer.
- `HelpMenu` and `ShortcutsDialog` (`help.tsx`): Help in the header: the
  list of the keys (also with "?") and the pages of the documentation,
  opened in the browser of the system (`open_link`, only the addresses
  of `HELP_LINKS` in `api.py`). The keys are in `lib/shortcuts.ts`: a new
  shortcut is added there. A key is shown in a `Kbd`.
- `UndoRedo` (`undo-redo.tsx`): the Undo and Redo buttons of a toolbar,
  with their tooltips and keys (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z; not while
  typing in a field or under a dialog). A tool gives what each takes back
  and `onTravel`; `narrow` is the width under which only the icons stay.
- `FormatMenu` (`format-menu.tsx`): the Format filter next to the filter
  field. `JobBar` (`job-bar.tsx`): progress, Pause and Stop of a job.
  `OutputTarget` and `SaveChoicesFields` (`save-options.tsx`): where a
  write saves the fonts (over them or copies in a folder) and how.
- `WriteDialog` (`write-dialog.tsx`): the dialog of every write over the
  fonts (Fix, Outlines and glyphs, Vertical metrics, Fonts, Naming): the
  title, what to know first (`children` over the choice, `notes` under
  it, each a Banner), OutputTarget, SaveChoicesFields, Cancel and the
  command on the right. A tool never builds a write dialog by hand, nor
  uses OutputTarget itself. `Missing` (a title, a text, a button that
  gets there) is why a command can't run yet: WriteDialog shows it in
  the place of the choices (`missing`), `MissingDialog` alone for a
  command without a dialog (Convert, Rename, Export); `noFontShown` is
  the one of a filter that hides every font.
- `components/ui`: the Primer twins listed above.

## The Fonts tool

Fonts shows and edits the values of the font tables (OS/2, hhea, post,
head, CFF, name), as GitHub Projects' table view: a few base columns,
more fields added with "+" (by topic, the same topics as the panel), a
side panel with every value of the font clicked or of the selected fonts
(values that differ show their range), and the commands in the row's
context menu and in the row of the views when fonts are selected. Edits
wait until Write; the backend is `info.py` and the `info_*` methods of
`api.py`.

- A column title has its menu, as in GitHub Projects (`ColumnMenu`, the
  `menu` of HeaderCell): sort up or down, move left or right, default
  width, hide. Its button shows with the pointer on the title, and a right
  click opens the same menu. Each view remembers the order and the hidden
  columns (`layouts`); the hidden ones come back from the menu at the end
  of the header ("+" in Base, the columns of the view elsewhere). File
  stays first and can't be hidden.
- A value never has two columns: a column of Base that is a field of a
  topic (Weight class, Width class, Font revision) is that field, with its
  key, its label and its edits (`BASE_COLUMNS`), and `BASE` has only what
  is no field (Style, Format, Glyphs, Hinting).
  Nor do two columns have one title: the names of CFF say it (CFF full
  name), next to those of the name table.
- Views (the tabs over the table): Base, with the base columns and the
  fields added with "+", then Names and one per topic with its fields as
  columns. In a narrow window the row of the views scrolls.
- The main names (Family name, Style name, Full name, PostScript
  name, OT family name, OT style name) are values like the others: the rows of the name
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
- The names have one label each, everywhere in Fonts: "Family name" and
  "Style name" are IDs 1 and 2, "OT family name" and "OT style name" are
  IDs 16 and 17. Family and Style alone are the full ones of the font
  (Light Italic: IDs 21/22, or 16/17, or 1/2), as in the columns of every
  tool. "RIBBI style" is the command of the menus that sets the style name
  and its flags. The view of the classes and the flags is "Weight and slope".
- A name with a few right values is chosen, not typed: Style name is a menu
  of the four RIBBI styles (`LINKED_STYLES`), and the Bold, Italic and
  Regular flags of OS/2 and head follow the one chosen, in the same step
  of Undo (`info_style`). RIBBI style in the menu of a row is the same four,
  with the current one checked; Oblique is in the panel and the table. The
  other way round too: a Bold, Italic or Regular flag set or taken back
  (in the table or the panel) takes the style name with it
  (`_info_style_follows`), but not one that is none of the four. A PostScript name that a
  font can't have (spaces, accents, brackets, over 63 characters) is
  refused with the reason, the same rule as the CFF names.
- A value a font can be without (the names of CFF but the PostScript name,
  its Unique ID) is deleted when its field is emptied (`delete` of the
  column, `deletable` in its json, `info_delete`): the field says so. The
  names of CFF are ASCII, as ftcli wants them.
- The row of a family sums up each column: the value its fonts share, or
  "N values"; a value set there goes to all the fonts of the family.
- In the panel, what is edited with a click shows it (EditMark: a pencil
  under the pointer, the arrow of a menu) and what is only shown is grey.
  A changed value has its own "take back" button when the edit is its
  own (`own` in the rows), not when it follows another edit.
- The panel has a field that finds a value by its name or its field
  (`query`: "typo", "fsSelection", "name ID 4"): only what has every word
  typed is shown, with its section open. A value shows itself as a column
  with the button at the end of its label (`showAsColumn`: in the view
  that is open when the column is its own, else in Base). A word of the
  trade a label can't avoid has a line under its value (`ABOUT`), and
  "Bits" says what it opens (`BITS`).
- Next to the filter field, the Format menu shows only the fonts of the
  kinds of file checked (TTF, OTF, WOFF2: the ones the folder has, each
  with its count) and only the variable or the static ones (`FormatMenu`,
  `kinds`, `axes`). Its button counts the filters that are on. What clears
  the filters clears them all (`clearFilters`).
- With several fonts, the panel, the cells of the selected rows and the
  row of a family type only the names they share (Family name, OT
  family name); the others change with the Names commands.
- Every edit is one step of Undo and Redo (Ctrl+Z, Ctrl+Y): a value, a
  recalculation, a command, a value taken back, Reset. The step keeps the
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
  of Undo). The count in the footer shows only those fonts. The checks
  only compare values Fonts has read, as they are after the edits that
  wait; what needs the glyphs stays in Fix. A new check is a function of
  `problems.find` with its title in `TITLES`.
- Rebuild (`ftcli font rebuild`, `info.REBUILD`, `info_rebuild`) waits as
  the commands do, in the row menu and with the selection: every table is
  compiled again when the font is written. It changes no value Fonts shows,
  so the previews leave it out and the font counts as changed; a font
  already waiting for one doesn't get a second.
- The fix of the style flags is `ftcli fix fs-selection` as a
  recalculation (`info.STYLE_FLAGS`), offered by the problems that need it
  and in the Fix tool: it is not in the Recalculate menus.
- Recalculate (row menu, selected fonts) has a submenu per topic of the
  panel (Metrics, Coverage; Caret alone is an item), and each of those
  sections of the panel has a Recalculate button with its own, for the
  font shown or the selected ones. Both come from `recalcsOf`: a new
  recalculation goes in the topic whose fields have it as their `recalc`.
- The commands of a row are in its right-click menu and behind the "⋯"
  at its end, which opens that same menu (`openRowMenu`): one menu, not
  two to keep alike. With fonts selected, the commands that don't fit
  in the row of the views go in "More".
- The table takes the keyboard (`onListKey`): arrows, Home and End move
  the font, with Shift they check a range (as Shift+click on a check
  box); Space checks, Ctrl+A checks all, Enter opens the panel, Esc
  clears the selection, the Menu key opens the menu of the row. The font
  the keys act on has the focus outline while the table has the keyboard.
- A typed value is checked in its field (see Usability 5): the limits of
  the column (`limits`), the rules of the names (`hintOf`); what ftcli
  refuses comes back with `edit(..., typed)`. A new typed value uses
  EditBox, not an input of its own.
- The dialog of Write says what changes, font by font (WriteReview), and
  the footer keeps how the last write went and when (`last_write` of
  `info_state`), with the log a click away.

## The Fix tool

The `fix` commands of foundrytools-cli, from the operations catalog (the
`fix_*` methods of `api.py`): the fonts in a `FontTable`, the fixes in the
panel on the right, each checked on copies of the fonts in memory.

- The table has File and "Fixes needed": a label per fix the font needs
  (`attention` when the fix is chosen, grey when not). A click on a label,
  or on a fix in the panel, turns the column into what that fix does to
  each font (`focusFix`); the fonts it leaves alone are grey. The ✕ of the
  title, or Esc, shows every fix again.
- "Group by" (of `FontFilters`, shared with the other tools): Family,
  Folder (one level, with the path of the folder; the default when the
  fonts are in subfolders) or no groups.
- Check runs on every font, or on the selected ones (`fix_check(font_ids)`):
  the fonts left out stay "Not checked" (`unchecked` of the state), the
  results of the others stay while the options are the same. The button
  then checks only the fonts not checked.
- The panel is an `OperationsPanel`: the fixes in one level (`GROUPS`),
  the needed ones first; a group where nothing is needed is closed. "Find
  a fix" filters them. A fix opened shows its options and what it does.
- Apply goes to the selected fonts, or to those shown, where a chosen fix
  is needed. Saved over the fonts, it is one step of Undo and Redo (see
  Writes that can be taken back); the bar of the report offers Undo.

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
- Nothing moves while Fonts has edits waiting or another tool works on the
  fonts (`_files_blocked`): the bar says why. After a move the folder is
  read again (with its subfolders when fonts went into them) and the
  project of Naming (`fonts_data.json`) follows the new paths.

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
- It shows the font files: edits waiting in Fonts are not in it.
- The panel of the options closes with its X and with Options in the
  toolbar, as the panel of the commands of Fix (`panel-open`, remembered);
  under 1440 px the buttons of the toolbar keep only their icon.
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

## The Outlines and glyphs tool

The `font`, `cmap` and outline commands of foundrytools-cli (`ttf decompose`,
`font correct-contours`, `otf check-outlines`, `font simplify-contours`,
`font add-extremes`, `otf round-coordinates`, `font remove-glyphs`,
`cmap rebuild`, `cmap drop-mac`, `font set-production-names`,
`font sort-glyphs`, `ttf scale-upm`) from the operations catalog
(`outlines.py`, the `outlines_*` methods of `api.py`), as Fix: the fonts in
a `FontTable`, the commands in an `OperationsPanel` on the right (Contours,
Glyphs, Units per em, in the order they are applied), each checked on
copies in memory.

- The table has File and "Changes": a label per command that changes the
  font, of those checked on it (`attention` when the command is chosen,
  grey when not). A click on a label, or on a command in the panel, turns
  the column into what that command changes in each font (how many glyphs
  and which, or why nothing); the fonts it leaves alone are grey. The ✕
  of the title, or Esc, shows every command again. "Only changing" hides
  the fonts no command changes.
- Check and Apply go to the selected fonts, or with none selected to those
  shown (the filter field, the Format menu, "Group by" of `FontFilters`).
- Check runs only the commands checked, and only where they were not
  checked yet (`outlines_check(op_ids, font_ids)`; "Check again" runs them
  all again): the checks made before stay, by font and command. The panel
  says, per command, in how many of those fonts it changes something. A
  command whose values change loses its check alone ("check again",
  `changed`); a font written by a tool loses its own.
- Apply is never disabled: with no command checked it says so; the fonts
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
- Apply runs the commands chosen in the order of the list and saves each
  font once. Saved over the fonts, it is one step of Undo and Redo (see
  Writes that can be taken back). Copies (default `<folder>/outlines`)
  are no step. The dialog warns when Contours commands meet hinted fonts and when
  Fonts has edits waiting.

## Writes that can be taken back

A tool that writes over the fonts keeps their bytes, so that the write is
one step of Undo and Redo (`history.py`, `Api._writes`): Fix, Vertical
metrics, Outlines and glyphs, Fonts, Naming and the Converter.

- The steps are the folder's, not the tool's: Undo in one of these tools
  takes back the last write, whichever made it, and the tooltip names it
  ("Fix: 3 fixes on 8 fonts", "Vertical metrics on 11 fonts", "Fonts:
  edits on 2 fonts", "Naming: names on 4 fonts"). At most 10 steps and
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
- Fonts and Naming have steps of their own (the edits, the changes to the
  project), which a write ends: with none left, their Undo takes back the
  last write over the fonts, and Redo makes it again (`_write_step`,
  `_naming_steps`). A write of theirs taken back leaves them as before it
  (the `extra` of the step): in Fonts the edits wait again, each a step of
  Undo as it was (`_InfoWrite`; edits made since stay, and then only the
  fonts without any get theirs back); in Naming the names wait again, as
  its project keeps them, with the steps of the changes (`_NamingWrite`).
- A conversion never changes the fonts it converts, but writes over the
  files that have the names of the new ones: those are its step
  ("Converter: 2 files replaced"). Undo puts them back; the new files
  stay. A conversion that replaces nothing is no step.

## Work that waits

Edits that wait for Write live in memory (`Api._info_edits`): closing the
folder, opening another one or closing the window drops them. Each of the
three asks first (`Api.unsaved`, the LeaveDialog of `App.tsx`; for the
window, the closing event in `__main__.py` keeps it open and the page
asks). A new tool that keeps edits in memory adds them to `Api._unsaved`.
Naming's Write warns when fonts it writes over have edits waiting in Fonts
(`info_waiting`): the Write of Fonts would put them on top.

## Same UI as Font Naming Assistant

The Naming tool and the shared components are also in
ftCLI/FontNamingAssistant (`src/font_things/naming` = its `project`,
`frontend/src/tools/naming` = its `pages`). A change to the tokens,
`components/ui` or the Naming tool goes to both repos.

## Code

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
