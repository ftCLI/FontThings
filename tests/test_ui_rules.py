"""
The rules of CLAUDE.md that a test can check in the code of the page: a tool builds its fields
with the shared components (``components/form-field.tsx``, ``components/number-field.tsx``),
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
    r'className="[^"]*\bflex items-start gap-2\.5\b': "a check box or a radio and its help: ChoiceField",
    r"text-xs font-normal text-muted-foreground": "limits next to a label: FormField's limits",
}


def _files() -> list[Path]:
    return sorted(p for p in TOOLS.rglob("*.tsx") if not SKIPPED & set(p.relative_to(TOOLS).parts))


@pytest.mark.parametrize("path", _files(), ids=lambda p: str(p.relative_to(TOOLS)))
def test_fields_use_the_shared_components(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    found = [
        f"line {text.count(chr(10), 0, m.start()) + 1}: {why}"
        for pattern, why in HAND_MADE.items()
        for m in re.finditer(pattern, text)
    ]
    if "<NumberField" in text and "FormField" not in text:
        found.append("a NumberField without FormField: put it in a FormField, with its limits")
    assert not found, "\n".join(found)
