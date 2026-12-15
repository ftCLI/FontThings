import shutil
from pathlib import Path

import pytest

from font_things.workspace import open_workspace


def test_fonts_of_a_folder(fonts_folder: Path) -> None:
    ws = open_workspace(fonts_folder)
    assert [f.file for f in ws.fonts] == [
        "IBMPlexSans-Bold.ttf",
        "SourceSans3-It.otf",
        "SourceSans3-Regular.otf",
    ]
    assert [f.outlines for f in ws.fonts] == ["TrueType", "PostScript", "PostScript"]
    assert all(f.flavor == "" and not f.variable for f in ws.fonts)
    assert ws.errors == []
    plex = ws.fonts[0]
    assert (plex.family, plex.style, plex.weight, plex.width) == ("IBM Plex Sans", "Bold", 700, 5)
    assert (plex.version, plex.upm, plex.format, plex.hinting) == ("3.005", 1000, "TTF", "TrueType")
    assert plex.glyphs > 0
    assert [f.hinting for f in ws.fonts[1:]] == ["PostScript", "PostScript"]


def test_variable_fonts(variable_folder: Path) -> None:
    fonts = {f.file: f for f in open_workspace(variable_folder).fonts}
    cff2, ttf = fonts["SourceSans3VF-Upright.otf"], fonts["TestVF.ttf"]
    assert (cff2.format, cff2.variable, cff2.hinting) == ("OTF VF", True, "")
    assert (ttf.format, ttf.variable, ttf.hinting) == ("TTF VF", True, "")


def test_ttfautohint(fonts_folder: Path) -> None:
    from fontTools.ttLib import TTFont

    font = TTFont(fonts_folder / "IBMPlexSans-Bold.ttf")
    font["name"].setName("Version 3.005; ttfautohint (v1.8.4)", 5, 3, 1, 0x409)
    font.save(fonts_folder / "IBMPlexSans-Bold.ttf")
    assert open_workspace(fonts_folder).fonts[0].hinting == "ttfautohint"


def test_subfolders_only_when_recursive(fonts_folder: Path) -> None:
    sub = fonts_folder / "sub"
    sub.mkdir()
    shutil.move(fonts_folder / "SourceSans3-It.otf", sub / "SourceSans3-It.otf")
    assert len(open_workspace(fonts_folder).fonts) == 2
    files = [f.file for f in open_workspace(fonts_folder, recursive=True).fonts]
    assert "sub/SourceSans3-It.otf" in files and len(files) == 3


def test_web_fonts(fonts_folder: Path) -> None:
    from fontTools.ttLib import TTFont

    font = TTFont(fonts_folder / "IBMPlexSans-Bold.ttf")
    font.flavor = "woff"
    font.save(fonts_folder / "IBMPlexSans-Bold.woff")
    ws = open_workspace(fonts_folder)
    woff = {f.file: f for f in ws.fonts}["IBMPlexSans-Bold.woff"]
    assert (woff.flavor, woff.format) == ("woff", "WOFF")


def test_broken_and_other_files(fonts_folder: Path) -> None:
    (fonts_folder / "broken.otf").write_bytes(b"not a font")
    (fonts_folder / "notes.txt").write_text("hello", encoding="utf-8")
    ws = open_workspace(fonts_folder)
    assert len(ws.fonts) == 3
    assert len(ws.errors) == 1 and ws.errors[0].startswith("broken.otf: ")


def test_not_a_folder(tmp_path: Path) -> None:
    with pytest.raises(NotADirectoryError):
        open_workspace(tmp_path / "missing")
