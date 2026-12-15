from pathlib import Path

from font_things.details import font_details
from font_things.workspace import open_workspace


def _lines(details: dict, title: str) -> dict[str, str]:
    section = next(s for s in details["sections"] if s["title"] == title)
    return dict(section["lines"])


def test_static_font(fonts_folder: Path) -> None:
    entry = open_workspace(fonts_folder).fonts[1]  # SourceSans3-It.otf
    details = font_details(entry)
    assert details["file"] == "SourceSans3-It.otf" and "error" not in details
    assert details["title"] == "Source Sans 3 Italic" and details["format"] == "OTF"
    assert _lines(details, "Names")["PostScript name"] == "SourceSans3-It"
    assert _lines(details, "Style")["Style flags"] == "italic"
    assert _lines(details, "Style")["Italic angle"] == "-11"
    assert _lines(details, "Vertical metrics")["Units per em"] == "1000"
    assert _lines(details, "File")["Hinting"] == "PostScript"
    assert "CFF" in details["tables"] and "GlyphOrder" not in details["tables"]
    assert "kern" in details["features"]
    assert not any(s["title"].startswith("Axes") for s in details["sections"])


def test_variable_font(variable_folder: Path) -> None:
    entry = next(
        f for f in open_workspace(variable_folder).fonts if f.file.endswith("VF-Upright.otf")
    )
    details = font_details(entry)
    assert _lines(details, "Axes (min · default · max)") == {"wght": "200 · 200 · 900"}
    instances = _lines(details, "Named instances")
    assert instances["Bold"] == "wght 700" and len(instances) == 7


def test_unreadable_font(fonts_folder: Path) -> None:
    entry = open_workspace(fonts_folder).fonts[0]
    entry.path.write_bytes(b"gone")
    details = font_details(entry)
    assert details["file"] == entry.file and details["error"].startswith("The font can't be read")
