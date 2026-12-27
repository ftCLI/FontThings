"""The user manual follows the app: its links, its images, the tools and pages, the keys."""

import re
from pathlib import Path

ROOT = Path(__file__).parent.parent
MANUAL = (ROOT / "docs/manual.md").read_text(encoding="utf-8")
SHORTCUTS = (ROOT / "frontend/src/lib/shortcuts.ts").read_text(encoding="utf-8")
TOOLS = (ROOT / "frontend/src/tools/index.ts").read_text(encoding="utf-8")


def _anchor(title: str) -> str:
    """The anchor GitHub gives to a title."""
    return re.sub(r"[^\w\- ]", "", title.lower()).replace(" ", "-")


def test_the_links_of_the_contents_go_to_a_section() -> None:
    titles = {_anchor(t) for t in re.findall(r"^#+ (.+)$", MANUAL, re.M)}
    links = re.findall(r"\]\(#([^)]+)\)", MANUAL)
    assert links
    assert [link for link in links if link not in titles] == []
    sections = re.findall(r"^## (\d+\. .+)$", MANUAL, re.M)
    assert [_anchor(s) for s in sections] == links


def test_each_image_is_there_and_used() -> None:
    used = set(re.findall(r'<img src="images/([^"]+)"', MANUAL))
    assert used == {p.name for p in (ROOT / "docs/images").iterdir()}


def test_every_tool_and_page_is_in_the_manual() -> None:
    names = set(re.findall(r'title: "([^"]+)"', TOOLS))
    assert {"Fonts", "Check", "Converter"} <= names
    assert [n for n in sorted(names) if n not in MANUAL] == []


def test_every_key_of_help_is_in_the_manual() -> None:
    keys = re.findall(r'^\s*(?:keys: \[)?\["([^"]+)", "', SHORTCUTS, re.M)
    assert len(keys) > 15
    text = MANUAL[MANUAL.index("\n## 19.") :]
    parts = {k for key in keys for k in key.split(", ")}
    assert [k for k in sorted(parts) if k not in text] == []


def test_help_opens_the_manual() -> None:
    assert "FontThings/blob/main/docs/manual.md" in SHORTCUTS
