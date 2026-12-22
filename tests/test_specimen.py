"""The Specimen tool: families, preview served on 127.0.0.1, export of web page, PDF and ZIP."""

import json
import os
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
        # Nothing is built until it is asked for.
        assert api.specimen_preview("IBM Plex Sans", build=False)["url"] is None
        url = api.specimen_preview("IBM Plex Sans")["url"]
        assert url.startswith("http://127.0.0.1:") and url.endswith("/index.html")
        with urllib.request.urlopen(url) as response:  # noqa: S310 - the local preview
            assert b"IBM Plex Sans" in response.read()
        assert api.specimen_preview("IBM Plex Sans")["url"] == url
        # Built once, it shows without asking, until its fonts change.
        assert api.specimen_preview("IBM Plex Sans", build=False)["url"] == url
        font = fonts_folder / api.snapshot()["folder"]["fonts"][0]["file"]
        stat = font.stat()
        os.utime(font, ns=(stat.st_atime_ns, stat.st_mtime_ns + 5_000_000_000))
        assert api.specimen_preview("IBM Plex Sans", build=False)["url"] is None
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


def test_update_exports_again_what_changed(fonts_folder: Path, tmp_path: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    plex = api.specimen_state()["families"][0]["fonts"]
    options = {"sections": ["styles"], "glyph_view": False, "zip": True}
    api.specimen_export("IBM Plex Sans", plex, str(tmp_path), options)
    api.specimen_export("IBM Plex Sans", plex[:1], str(tmp_path), {**options, "per_font": True})
    record = json.loads((tmp_path / "IBM-Plex-Sans" / "specimen.json").read_text("utf-8"))
    assert record["options"]["sections"] == ["styles"]
    # The record names no font file and stays out of the ZIP.
    assert "IBMPlex" not in json.dumps(record)
    with zipfile.ZipFile(tmp_path / "IBM-Plex-Sans.zip") as z:
        assert "IBM-Plex-Sans/specimen.json" not in z.namelist()
    found = api.specimen_exported(str(tmp_path))["specimens"]
    assert [(s["family"], s["per_font"], s["outdated"]) for s in found] == [
        ("IBM Plex Sans", False, False),
        ("IBM Plex Sans", True, False),
    ]
    assert api.specimen_update(str(tmp_path))["outcome"] == "Nothing to update"

    # A font of the family is written again: both specimens are older than it.
    first = fonts_folder / api.snapshot()["folder"]["fonts"][plex[0]]["file"]
    os.utime(first, ns=(first.stat().st_atime_ns, first.stat().st_mtime_ns + 5_000_000_000))
    page = tmp_path / "IBM-Plex-Sans" / "index.html"
    page.write_text("old", encoding="utf-8")
    found = api.specimen_exported(str(tmp_path))["specimens"]
    assert [s["outdated"] for s in found] == [True, True]
    result = api.specimen_update(str(tmp_path), ["IBM-Plex-Sans"])
    assert result["updated"] == ["IBM-Plex-Sans"]
    assert result["outcome"] == "1 specimen updated"
    assert _data(page.read_text("utf-8"))["settings"]["sections"] == ["styles"]
    found = api.specimen_exported(str(tmp_path))["specimens"]
    assert [s["outdated"] for s in found] == [False, True]
    assert len(api.specimen_update(str(tmp_path))["updated"]) == 1
    assert not any(s["outdated"] for s in api.specimen_exported(str(tmp_path))["specimens"])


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


def test_help_opens_only_the_documentation(monkeypatch: pytest.MonkeyPatch) -> None:
    opened: list[str] = []
    monkeypatch.setattr("webbrowser.open", opened.append)
    api = Api()
    assert api.open_link("https://github.com/ftCLI/FontThings") == {"ok": True}
    for url in ("https://example.com", "http://github.com/ftCLI/", "file:///etc/passwd"):
        with pytest.raises(ValueError, match="documentation"):
            api.open_link(url)
    assert opened == ["https://github.com/ftCLI/FontThings"]
