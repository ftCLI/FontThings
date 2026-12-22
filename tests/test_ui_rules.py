"""
The rules of CLAUDE.md that a test can check in the code of the page: a tool builds its fields
with the shared components (``components/form-field.tsx``, ``components/number-field.tsx``),
its table of fonts with ``components/font-table.tsx``, its list of commands with
``components/operations-panel.tsx`` and its Undo and Redo with ``components/undo-redo.tsx``,
never with a layout of its own that only looks the same.
"""

import re
from pathlib import Path

import pytest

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
}
#: The table's cells type their values in EditBox (Cell.tsx), the other way of typing a number.
#: Fonts edits its cells in place and Naming is also Font Naming Assistant: tables of their own.
ALLOWED = {
    ("info/Cell.tsx", r"\binputMode="),
    ("FontsTool.tsx", r"\bdata-font="),
    ("NamingTool.tsx", r"\bdata-font="),
    ("FontsTool.tsx", r"Filter by file"),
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
