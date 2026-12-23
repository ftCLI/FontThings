# The usability rules at their source

The sources of the UI and Usability sections of CLAUDE.md, summarized. Every rule here
holds, also where those sections don't mention it. When unsure, open the
source: the text there wins over the summary, and our choices at the end
of this file win over the source.

## Nielsen: 10 usability heuristics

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

## Shneiderman: 8 golden rules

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

## Primer: UI patterns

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

## Keyboard and accessibility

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

## Where the sources disagree

- Shneiderman disables what can't be done; Primer doesn't. Here the main
  command is never disabled: clicked, it says what is missing.
- Primer advises against toasts. Here a `Toast` says how a command went,
  because it can be held, offers Undo and keeps the error until closed.
- Primer checks a field when it is left. Here a value is checked while it
  is typed, because its limits are known; what is about the whole value (a
  duplicate) is said when it is complete.
- Primer puts the button of a form at the bottom left. Here the command of
  a page is at the right of the footer, as in the dialogs.
