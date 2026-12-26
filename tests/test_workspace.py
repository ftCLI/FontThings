import os
import shutil
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont

from font_things import api as api_module
from font_things import info
from font_things.api import Api
from font_things.naming.api import NamingApi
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


def test_opening_reads_each_file_once(
    variable_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Fonts, its checks and Naming use what was read with the folder, as if they read it again."""
    expected = NamingApi(variable_folder).snapshot()
    values = {
        (p, t): info.read_values(p, t) for p in variable_folder.glob("*.?tf") for t in info.TABS
    }
    opened: list[Any] = []
    init = TTFont.__init__

    def counted(self: TTFont, *args: Any, **kwargs: Any) -> None:
        # An empty font, made in memory, opens nothing.
        if args or kwargs.get("file"):
            opened.append(args)
        init(self, *args, **kwargs)

    monkeypatch.setattr(TTFont, "__init__", counted)
    api = Api()
    folder = api.open(str(variable_folder))
    assert folder is not None
    for tab in info.TABS:
        for row in api.info_state(tab)["rows"]:
            if tab not in info.RECORD_TABS:
                assert row["values"] == values[variable_folder / row["file"], tab]
    api.info_problems()
    assert api.naming("snapshot")["rows"] == expected["rows"]
    assert len(opened) == len(list(variable_folder.glob("*.?tf")))


def test_a_font_changed_since_is_read_again(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    path = fonts_folder / "IBMPlexSans-Bold.ttf"
    with TTFont(path) as font:
        font["OS/2"].usWeightClass = 300
        font.save(path)
    os.utime(path, (1, 1))
    rows = {r["file"]: r for r in api.naming("snapshot")["rows"]}
    assert rows[path.name]["weight"] == 300


def test_opening_can_be_stopped(fonts_folder: Path, tmp_path: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    assert api.opening() is None
    seen: list[Any] = []
    real = api_module.open_workspace

    def stopped(folder: Any, recursive: bool, scan: Any, also: Any) -> Any:
        def stop(i: int, path: Path, font: Any) -> None:
            also(i, path, font)
            seen.append(api.opening())
            api.stop_opening()

        return real(folder, recursive, scan, stop)

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(api_module, "open_workspace", stopped)
        assert api.open(str(fonts_folder)) is None
    assert [(s["done"], s["total"]) for s in seen] == [(0, len(list(fonts_folder.iterdir())))]
    assert api.opening() is None
    # What was open stays open.
    assert api.snapshot()["folder"]["path"] == str(fonts_folder)
