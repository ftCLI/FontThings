"""The Specimen tool: families, preview served on 127.0.0.1, export of web page, PDF and ZIP."""

import json
import re
import urllib.request
import zipfile
from pathlib import Path

import pytest

from font_things import specimen
from font_things.api import Api


def _data(page: str) -> dict:
    match = re.search(r"const D = (\{.*?\});\n", page, re.S)
    assert match
    return json.loads(match.group(1).replace("<\\/", "</"))


def test_families(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    state = api.specimen_state()
    assert [f["name"] for f in state["families"]] == ["IBM Plex Sans", "Source Sans 3"]
    assert state["sections"][0] == "tester"
    assert state["folder"] == str(fonts_folder.resolve() / "specimen")


def test_with_sections() -> None:
    page = 'const D = {"family":"A \\"settings\\":{","settings":{"sample":"x"}};'
    assert specimen.with_sections(page, specimen.SECTIONS) == page
    out = specimen.with_sections(page, ["glyphs", "tester"])
    assert '"settings":{"sections":["tester","glyphs"],"sample":"x"}' in out


def test_preview_is_served_and_cached(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    try:
        url = api.specimen_preview("IBM Plex Sans")["url"]
        assert url.startswith("http://127.0.0.1:") and url.endswith("/index.html")
        with urllib.request.urlopen(url) as response:  # noqa: S310 - the local preview
            assert b"IBM Plex Sans" in response.read()
        assert api.specimen_preview("IBM Plex Sans")["url"] == url
    finally:
        api.quit()


def test_preview_of_an_unknown_family(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    with pytest.raises(ValueError):
        api.specimen_preview("Nope")


def test_open_only_the_preview() -> None:
    with pytest.raises(ValueError):
        Api().specimen_open("https://example.com")


def test_export_web_with_sections_and_zip(fonts_folder: Path, tmp_path: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    family = next(f for f in api.specimen_state()["families"] if f["name"] == "Source Sans 3")
    result = api.specimen_export(
        "Source Sans 3",
        family["fonts"][:1],
        str(tmp_path),
        {"sections": ["styles", "glyphs"], "glyph_view": False, "zip": True, "theme": "dark"},
    )
    out = tmp_path / "Source-Sans-3"
    assert result["folder"] == str(out)
    data = _data((out / "index.html").read_text(encoding="utf-8"))
    assert data["settings"]["sections"] == ["styles", "glyphs"]
    assert data["settings"]["theme"] == "dark"
    assert len(data["fonts"]) == 1
    assert "outlines" not in data
    with zipfile.ZipFile(tmp_path / "Source-Sans-3.zip") as z:
        assert "Source-Sans-3/index.html" in z.namelist()
    assert any("Saved" in e["text"] for e in api.log())


def test_export_pdf(fonts_folder: Path, tmp_path: Path) -> None:
    pytest.importorskip("typst")
    api = Api()
    api.open(str(fonts_folder))
    ids = api.specimen_state()["families"][0]["fonts"]
    api.specimen_export("IBM Plex Sans", ids, str(tmp_path), {"web": False, "pdf": True})
    pdf = tmp_path / "IBM-Plex-Sans" / "IBM-Plex-Sans.pdf"
    assert pdf.read_bytes()[:5] == b"%PDF-"
    assert not (tmp_path / "IBM-Plex-Sans" / "index.html").exists()


def test_export_per_font(fonts_folder: Path, tmp_path: Path) -> None:
    pytest.importorskip("typst")
    api = Api()
    api.open(str(fonts_folder))
    ids = api.specimen_state()["families"][0]["fonts"][:2]
    options = {"pdf": True, "glyph_view": False, "per_font": True}
    result = api.specimen_export("IBM Plex Sans", ids, str(tmp_path), options)
    assert result["folder"] == str(tmp_path)
    stems = [Path(api.snapshot()["folder"]["fonts"][i]["file"]).stem for i in ids]
    for stem in stems:
        assert (tmp_path / stem / f"{stem}.pdf").read_bytes()[:5] == b"%PDF-"
        assert len(_data((tmp_path / stem / "index.html").read_text("utf-8"))["fonts"]) == 1
    assert not (tmp_path / "IBM-Plex-Sans").exists()


def test_export_needs_something(fonts_folder: Path, tmp_path: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    ids = api.specimen_state()["families"][0]["fonts"]
    with pytest.raises(ValueError):
        api.specimen_export("IBM Plex Sans", ids, str(tmp_path), {"web": False})
    assert not api.specimen_state()["exporting"]


def test_scan_skips_the_fonts_of_a_specimen(fonts_folder: Path) -> None:
    api = Api()
    count = len(api.open(str(fonts_folder), recursive=True)["folder"]["fonts"])
    ids = api.specimen_state()["families"][0]["fonts"]
    api.specimen_export("IBM Plex Sans", ids, str(fonts_folder / "specimen"), {"glyph_view": False})
    assert list((fonts_folder / "specimen" / "IBM-Plex-Sans" / "fonts").glob("*.woff2"))
    assert len(api.open(str(fonts_folder), recursive=True)["folder"]["fonts"]) == count
    # Opened by itself, the folder of the web fonts shows them.
    fonts = fonts_folder / "specimen" / "IBM-Plex-Sans" / "fonts"
    assert len(api.open(str(fonts))["folder"]["fonts"]) == len(ids)
