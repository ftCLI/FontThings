"""
The rules of CLAUDE.md that a test can check in the code of the page: a tool builds its fields
with the shared components (``components/form-field.tsx``, ``components/number-field.tsx``),
its table of fonts with ``components/font-table.tsx``, its list of commands with
``components/operations-panel.tsx``, its Undo and Redo with ``components/undo-redo.tsx``, its
write dialog with ``components/write-dialog.tsx`` and its message with
``components/report-bar.tsx``, never with a layout of its own that only looks the same. And the
button of a command is never disabled for having nothing to do: the dialog it opens says what is
missing.
"""

import re
from pathlib import Path

import pytest

from font_things import info

TOOLS = Path(__file__).parent.parent / "frontend" / "src" / "tools"
#: Naming is also Font Naming Assistant, which doesn't have FormField yet.
SKIPPED = {"naming"}

#: Hand-made copies of FormField and ChoiceField, and what to use instead.
HAND_MADE = {
    r'<label[^>]*className="[^"]*\bgrid gap-1\b': "a label over its field: use FormField",
    r'className="[^"]*\bflex items-start gap-2\.5\b': "a box and its help: use ChoiceField",
    r"text-xs font-normal text-muted-foreground": "limits next to a label: FormField's limits",
    r'<label className="flex[^"]*items-center[^"]*">\s*<(?:Radio|Checkbox)\b': (
        "a box and its label: use ChoiceField"
    ),
    r"\binputMode=": "a number typed in an Input: use NumberField",
    r"Overwrite the fonts": "where to write: use OutputTarget",
    r"\bdata-font=": "a table of fonts: use FontTable (components/font-table.tsx)",
    r"Filter by file": "the filter of the fonts: use FontFilters (components/font-view.tsx)",
    r"<ParamInput\b": "the options of a command: use OperationsPanel (operations-panel.tsx)",
    r"<RedoIcon\b": "the Undo and Redo buttons: use UndoRedo (components/undo-redo.tsx)",
    r"<OutputTarget\b": "the dialog of a write: use WriteDialog (components/write-dialog.tsx)",
    r"border-b border-danger-border bg-danger-muted": (
        "how a command went: use ReportBar (components/report-bar.tsx)"
    ),
    r"Next <ChevronRightIcon\b": (
        "Previous and Next of a large drawing: use StepsDialog (components/steps-dialog.tsx)"
    ),
    r'<img\b[^>]*alt=""': "a drawing with no words for a screen reader: say what it is in alt",
    r"\b[Tt]oast\b": "a message that leaves by itself: use ReportBar (components/report-bar.tsx)",
}
#: The table's cells type their values in EditBox (Cell.tsx), the other way of typing a number.
#: Fonts edits its cells in place and Naming is also Font Naming Assistant: tables of their own.
ALLOWED = {
    ("info/Cell.tsx", r"\binputMode="),
    ("FontsTool.tsx", r"\bdata-font="),
    ("NamingTool.tsx", r"\bdata-font="),
    ("FontsTool.tsx", r"Filter by file"),
    # The large glyph there is a page, not a dialog.
    ("fonts/GlyphsPage.tsx", r"Next <ChevronRightIcon\b"),
}


def _files() -> list[Path]:
    return sorted(p for p in TOOLS.rglob("*.tsx") if not SKIPPED & set(p.relative_to(TOOLS).parts))


@pytest.mark.parametrize("path", _files(), ids=lambda p: str(p.relative_to(TOOLS)))
def test_fields_use_the_shared_components(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    found = [
        f"line {text.count(chr(10), 0, m.start()) + 1}: {why}"
        for pattern, why in HAND_MADE.items()
        if (path.relative_to(TOOLS).as_posix(), pattern) not in ALLOWED
        for m in re.finditer(pattern, text)
    ]
    if "<NumberField" in text and "FormField" not in text:
        found.append("a NumberField without FormField: put it in a FormField, with its limits")
    if "<FontTable" in text and "<FontCell" not in text:
        found.append("the cells of a FontTable: a FontCell each, or a screen reader finds none")
    assert not found, "\n".join(found)


#: What may disable the button of a command: its own work that runs, and nothing else.
RUNNING = r"(?:props\.)?(?:running|busy|working|isWriting|updating)"


def _opening_tags(text: str, name: str) -> list[tuple[int, str]]:
    """The opening tags of a component, with their line (a ``>`` inside ``{...}`` ends none)."""
    tags = []
    for m in re.finditer(rf"<{name}\b", text):
        depth, end = 0, m.end()
        while end < len(text) and (depth or text[end] != ">"):
            depth += {"{": 1, "}": -1}.get(text[end], 0)
            end += 1
        tags.append((text.count("\n", 0, m.start()) + 1, text[m.start() : end]))
    return tags


@pytest.mark.parametrize(
    "path", sorted(TOOLS.rglob("*.tsx")), ids=lambda p: str(p.relative_to(TOOLS))
)
def test_a_command_is_not_disabled_for_having_nothing_to_do(path: Path) -> None:
    """
    Primer (Saving, Forms): the button of the main command stays enabled, and says what is
    missing when clicked (``Missing`` of ``components/write-dialog.tsx``, a note under the
    field). Only its own work that runs disables it.
    """
    found = []
    for line, tag in _opening_tags(path.read_text(encoding="utf-8"), "Button"):
        if 'variant="primary"' not in tag:
            continue
        if re.search(r"\bdisabled(?!=)", tag):
            found.append(f"line {line}: a primary button that is always disabled")
        for m in re.finditer(r"\bdisabled=\{(.*?)\}(?=\s|$)", tag, re.S):
            if not re.fullmatch(rf"{RUNNING}(?: \|\| {RUNNING})*", m.group(1).strip()):
                found.append(
                    f"line {line}: disabled={{{m.group(1)}}}: keep the button enabled and say "
                    "what is missing when it is clicked (Missing, MissingDialog)"
                )
    assert not found, "\n".join(found)


SOURCES = TOOLS.parent


@pytest.mark.parametrize(
    "path", sorted(SOURCES.rglob("*.tsx")), ids=lambda p: str(p.relative_to(SOURCES))
)
def test_a_focus_outline_is_drawn(path: Path) -> None:
    """
    Focus is a 2 px solid outline. Tailwind's ``outline-none`` also takes the style away, so
    ``focus-visible:outline-2`` after it draws nothing without ``focus-visible:outline-solid``.
    """
    found = [
        f"line {n}: a button without its focus outline (outline-2 with outline-solid, never a ring)"
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
        if "focus-visible:ring" in line
        or (
            "outline-none" in line
            and "focus-visible:outline-2" in line
            and "focus-visible:outline-solid" not in line
        )
        or (
            re.search(r'<button className="(?!group )[^"]*outline-none', line)
            and "focus-visible:" not in line
        )
    ]
    assert not found, "\n".join(found)


@pytest.mark.parametrize(
    "path", sorted(TOOLS.rglob("*.tsx")), ids=lambda p: str(p.relative_to(TOOLS))
)
def test_the_line_of_a_menu_is_the_shared_one(path: Path) -> None:
    """A line drawn by hand, wider than its menu, gave the menu a horizontal scrollbar."""
    found = [
        f"line {n}: use DropdownMenuSeparator or ContextMenuSeparator"
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
        if 'role="separator"' in line
    ]
    assert not found, "\n".join(found)


#: The pages of the values of the fonts, and their topics.
PAGES = (TOOLS / "info" / "pages.ts").read_text(encoding="utf-8")


def _topics() -> str:
    return PAGES[PAGES.index("const NAMES: Topic") : PAGES.index("export const EVERY_TOPIC")]


def test_every_value_says_where_it_is_changed() -> None:
    """The tool and the page of each topic are in the menu, and are a page that changes it."""
    menu = (TOOLS / "index.ts").read_text(encoding="utf-8")
    places = re.findall(r'place: \{ tool: "(\w+)"(?:, page: "(\w+)")?', _topics())
    # The technical values are only shown: no tool changes them.
    assert len(places) == _topics().count(": Topic = {") - 1
    for tool, page in places:
        entry = re.search(rf'id: "{tool}",\s+title(.*?)ready:', menu, re.S)
        assert entry, tool
        assert not page or f'id: "{page}"' in entry[1], f"{tool}: no page {page}"


def test_every_recalculation_is_in_a_topic() -> None:
    """The Recalculate menus list the recalculations by topic: one of no topic would be nowhere."""
    code = (TOOLS / "FontsTool.tsx").read_text(encoding="utf-8")
    topics = _topics()
    shown = set(re.findall(r'key: "([^"]+)"', topics))
    columns = [c for groups in info.GROUPS.values() for g in groups for c in g.columns]
    for op_id in info.RECALCS:
        keys = {c.key for c in columns if c.recalc == op_id}
        # The style flags are one field, the RIBBI style.
        keys |= {info.RIBBI} if op_id == info.STYLE_FLAGS else set()
        assert keys & shown, f"{op_id}: add its values to a topic of info/pages.ts"
    assert f'STYLE_FLAGS = "{info.STYLE_FLAGS}"' in code


def test_fonts_has_no_value_in_two_columns() -> None:
    """A column of Base that is a value of the panel is that field, not a copy of it."""
    code = (TOOLS / "FontsTool.tsx").read_text(encoding="utf-8")
    base = re.search(r"const BASE: .*?= \[\n(.*?)\n\]", code, re.S)
    columns = re.search(r"const BASE = \[(.*?)\]", PAGES)
    topics = _topics()
    assert base and columns
    own = set(re.findall(r'id: "([^"]+)"', base[1]))
    fields = set(re.findall(r'key: "([^"]+)"', topics))
    # What the folder reads of a font that is also a field: shown with the key of the field.
    assert not own & {"weight", "width", "version"}
    assert set(re.findall(r'"([^"]+)"', columns[1])) <= own | fields
    # Two columns with one title would look like the same value twice (the names, and those of CFF).
    names = PAGES[PAGES.index("const NAME_LABEL") : PAGES.index("const nameKey")]
    titles = [
        *re.findall(r'title: "([^"]+)"', base[1]),
        *re.findall(r'label: "([^"]+)"', topics),
        *re.findall(r'\d+: "([^"]+)"', names),
    ]
    assert len(titles) == len(set(titles))


@pytest.mark.parametrize("path", sorted(SOURCES.rglob("*.tsx")), ids=lambda p: p.name)
def test_menus_follow_primer(path: Path) -> None:
    """A menu button has the triangle; an item that can be on is a Choice, with its mark."""
    code = path.read_text(encoding="utf-8")
    for trigger in re.findall(r"<DropdownMenuTrigger.*?</DropdownMenuTrigger>", code, re.S):
        assert "ChevronDownIcon" not in trigger, "use TriangleDownIcon"
    for item in re.findall(
        r"<(?:Dropdown|Context)MenuItem\b.*?</(?:Dropdown|Context)MenuItem>", code, re.S
    ):
        assert not re.search(r"<(?:CheckIcon|Checkbox)\b", item), (
            "use DropdownMenuChoice or ContextMenuChoice"
        )


def test_the_ribbi_style_has_one_place():
    """The style name is part of the RIBBI style: the panel has no other choice of it."""
    names = re.search(r"const NAMES: Topic = \{.*?fields: \[([\d, ]+)\]", PAGES, re.S)
    assert names and "2" not in names[1].split(", ")
    topics = _topics()
    assert topics.count('"os2.ribbi"') == 1


@pytest.mark.parametrize("path", _files(), ids=lambda p: str(p.relative_to(TOOLS)))
def test_a_toolbar_fits_by_the_width_measured(path: Path) -> None:
    """Every toolbar is a Toolbar: with breakpoints of the window its buttons went out of it."""
    code = path.read_text(encoding="utf-8")
    assert 'data-region="toolbar"' not in code, "use Toolbar (components/toolbar.tsx)"
    assert not re.search(r"max-\[\d+px\]:hidden", code), "use fit-1:hidden to fit-3:hidden"


def test_the_style_of_a_static_font_is_chosen_in_one_page() -> None:
    """Weight, width and slope: Build names chooses them, All names only shows them."""
    chosen = re.search(r"const CHOSEN_IN_BUILD = \[(.*?)\]", PAGES)
    assert chosen
    keys = set(re.findall(r'"([^"]+)"', chosen[1]))
    assert keys == {"os2.weight", "os2.width", "os2.italic", "os2.oblique"}
    code = (TOOLS / "FontsTool.tsx").read_text(encoding="utf-8")
    # A cell, the row of a family and the panel: the three places where a value is typed.
    assert code.count("chosenInBuild(") >= 3


@pytest.mark.parametrize("path", sorted(TOOLS.rglob("*.tsx")), ids=lambda p: p.name)
def test_one_primary_button_in_a_page(path: Path) -> None:
    """Primer: one primary button in sight, the command of the footer of a page or a dialog."""
    code = path.read_text(encoding="utf-8")
    for button in re.finditer(r'variant=(?:"primary"|\{[^}]*"primary")', code):
        before = code[: button.start()]
        opened = max(before.rfind("<footer"), before.rfind("<DialogFooter"))
        closed = max(before.rfind("</footer>"), before.rfind("</DialogFooter>"))
        assert opened > closed, "a primary button out of the footer: use the default variant"


def test_a_notice_is_a_banner() -> None:
    """The muted fill with its border is Primer's Banner (``ui/banner.tsx``), never made by hand."""
    own = ("components/ui/banner.tsx", "components/report-bar.tsx")
    found = [
        f"{path.relative_to(SOURCES).as_posix()} line {n}: use Banner"
        for path in sorted(SOURCES.rglob("*.tsx"))
        if path.relative_to(SOURCES).as_posix() not in own
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
        if re.search(r"border-(attention|danger|accent|success)-border bg-\w+-muted", line)
    ]
    assert not found, "\n".join(found)


def test_the_header_of_a_panel_is_the_shared_one() -> None:
    """The title of a side panel, its line and its X are ``PanelHeader``."""
    found = [
        path.relative_to(SOURCES).as_posix()
        for path in sorted(TOOLS.rglob("*.tsx"))
        if re.search(r'aria-label="Close( the panel)?"', path.read_text(encoding="utf-8"))
    ]
    assert not found, f"use PanelHeader: {found}"


def test_the_tooltips_are_the_shared_ones() -> None:
    """``Tooltips`` (``tooltips.tsx``) shows every ``title``, to the keyboard too: no other one."""
    assert "<Tooltips />" in (SOURCES / "main.tsx").read_text(encoding="utf-8")
    found = [
        path.relative_to(SOURCES).as_posix()
        for path in sorted(SOURCES.rglob("*.tsx"))
        if path.name != "tooltips.tsx"
        and re.search(r'role="tooltip"|\bTooltip\b', path.read_text(encoding="utf-8"))
    ]
    assert not found, f"give a title: {found}"


def test_a_button_with_only_an_icon_has_a_name() -> None:
    """Its title is no name: it is taken away while the pointer is on it."""
    found = []
    for path in sorted(SOURCES.rglob("*.tsx")):
        text = path.read_text(encoding="utf-8")
        for name in ("button", "Button"):
            for line, tag in _opening_tags(text, name):
                start = text.index(tag) + len(tag)
                only_icon = re.match(rf"\s*>?\s*<\w*Icon\b[^>]*/>\s*</{name}>", text[start:])
                if only_icon and "aria-label" not in tag:
                    found.append(f"{path.relative_to(SOURCES).as_posix()} line {line}")
    assert not found, f"add an aria-label: {found}"


def test_the_tables_draw_the_rows_in_sight() -> None:
    """The rows of a table of fonts are ``Rows``: one out of sight is not in the page."""
    for name in ("components/font-table.tsx", "tools/FontsTool.tsx", "tools/NamingTool.tsx"):
        text = (SOURCES / name).read_text(encoding="utf-8")
        assert "<Rows" in text, name
        assert not re.search(r"data-font=[^\n]*scrollIntoView", text), (
            f"{name}: use RowsHandle.show"
        )


def test_the_color_of_an_error_is_a_token() -> None:
    """``text-danger`` is no token: the reason under a field was drawn in black."""
    found = [
        str(p.relative_to(TOOLS))
        for p in TOOLS.parent.rglob("*.tsx")
        if re.search(r"\btext-danger(?![-\w])", p.read_text(encoding="utf-8"))
    ]
    assert not found, f"use text-destructive: {found}"


def test_a_segmented_control_is_the_shared_one() -> None:
    """Primer's are buttons with ``aria-pressed``; a radio promises the arrow keys."""
    found = [
        path.relative_to(SOURCES).as_posix()
        for path in sorted(SOURCES.rglob("*.tsx"))
        if path.name != "segmented-control.tsx"
        and re.search(r'className="segmented|role="radio"', path.read_text(encoding="utf-8"))
    ]
    assert not found, f"use SegmentedControl: {found}"


def test_a_button_without_its_words_when_collapsed_has_a_name() -> None:
    """The sidebar collapsed: the title alone is no name (see the rule of the icons)."""
    found = [
        f"{path.relative_to(SOURCES).as_posix()} line {line}"
        for path in sorted(SOURCES.rglob("*.tsx"))
        for line, tag in _opening_tags(path.read_text(encoding="utf-8"), "button")
        if "title={collapsed" in tag and "aria-label={collapsed" not in tag
    ]
    assert not found, f"add an aria-label: {found}"


def test_each_tool_has_an_icon_of_its_own() -> None:
    text = (TOOLS / "index.ts").read_text(encoding="utf-8")
    icons = re.findall(r"\bicon: (\w+Icon)\b", text)
    icons = [icon for icon in icons if icon != "ToolIcon"]  # the type of the field
    assert len(icons) == len(re.findall(r"\btitle: \"[^\"]+\",\s+summary:", text))
    assert len(icons) == len(set(icons)), "two tools with one icon"
    sparkle = "the sparkle says AI, the pencil says edit: see components/tool-icons.tsx"
    assert not {"SparkleIcon", "PencilIcon"} & set(icons), sparkle
