import shutil
import time
from pathlib import Path

import pytest
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import OperationError

from font_things import hinting, pixels
from font_things.api import Api
from font_things.workspace import SMOOTH_PREP, hinting_of, read_font_file

SYMBOL = Path(__file__).parent / "fixtures" / "symbol" / "TestSymbol.ttf"
OTF = "SourceSans3-Regular.otf"
TTF = "IBMPlexSans-Bold.ttf"
TEXT = "Hamburgefonstiv"


def _apply(path: Path, command: str) -> dict:
    return hinting.apply_command(path, command, SaveOptions(overwrite=True))


def _hinting(path: Path) -> str:
    return read_font_file(path, path.parent).hinting


def test_catalog() -> None:
    catalog = hinting.catalog()
    assert [c["title"] for c in catalog] == [
        "Hint automatically",
        "Remove hinting",
    ]
    assert all(c["scope"] == ["TrueType", "Static"] for c in catalog)
    assert all(c["summary"] and c["description"] for c in catalog)
    with pytest.raises(OperationError):
        hinting.command("hinting.nothing")


def test_hint_and_remove(fonts_folder: Path) -> None:
    path = fonts_folder / TTF
    assert _apply(path, "hinting.remove")["status"] == "saved"
    assert _hinting(path) == ""
    report = _apply(path, "hinting.hint")
    assert report["status"] == "saved", report
    # ftcli leaves no name in the font: the hints tell it.
    assert _hinting(path) == "ttfautohint"


def test_not_for_every_font(variable_folder: Path) -> None:
    """Not for the variable fonts, nor for the PostScript ones, which are in OTF hinting."""
    for name in ("SourceSans3VF-Upright.otf", "TestVF.ttf", OTF):
        original = (variable_folder / name).read_bytes()
        for c in hinting.COMMANDS:
            assert _apply(variable_folder / name, c.id)["status"] == "unchanged"
        assert (variable_folder / name).read_bytes() == original


def test_restricted_license(fonts_folder: Path) -> None:
    path = fonts_folder / TTF
    with TTFont(path) as font:
        font["OS/2"].fsType = 2
        font.save(path)
    assert hinting.read_file(path)["restricted"]
    options = SaveOptions(overwrite=True)
    report = hinting.apply_command(path, "hinting.hint", options)
    assert report["status"] == "unchanged"
    report = hinting.apply_command(path, "hinting.hint", options, ignore_restrictions=True)
    assert report["status"] == "saved", report


def test_who_made_the_hints(fonts_folder: Path) -> None:
    path = fonts_folder / TTF
    with Font(path) as font:
        assert hinting_of(font) in ("TrueType", "ttfautohint")
        # The prep of the fonts with no hints is not one.
        for tag in ("fpgm", "cvt "):
            font.del_table(tag)
        font.ttfont["prep"].program.fromBytecode(SMOOTH_PREP)
        assert hinting_of(font) == ""
        font.ttfont["prep"].program.fromBytecode(b"\x00" + SMOOTH_PREP)
        assert hinting_of(font) == "TrueType"


def test_preview(fonts_folder: Path) -> None:
    tried = hinting.try_command(fonts_folder / TTF, "hinting.remove", TEXT)
    assert tried.own and len(tried.glyphs) == len(TEXT)
    now = pixels.draw(tried.before, tried.glyphs, [14, 20])
    after = pixels.draw(tried.after, tried.glyphs, [14, 20])
    assert now != after
    assert now[0]["src"].startswith("data:image/png;base64,")
    assert now[0]["w"] < now[1]["w"] and now[0]["h"] < now[1]["h"]


def test_preview_of_a_symbol_font(tmp_path: Path) -> None:
    path = tmp_path / SYMBOL.name
    shutil.copy(SYMBOL, path)
    with TTFont(path) as font:
        symbols = font["cmap"].getcmap(3, 0).cmap
        ids, own = pixels.glyphs_of(font, "\u4e00")
        assert not own and ids
        # Typed as letters, its characters are those from U+F000.
        typed = "".join(chr(c - 0xF000) for c in symbols if c > 0xF020)[:3]
        assert pixels.glyphs_of(font, typed)[1]
    tried = hinting.try_command(path, "hinting.hint", "\u4e00")
    assert pixels.draw(tried.after, tried.glyphs, [14])


def _wait(api: Api) -> dict:
    deadline = time.monotonic() + 60
    state = api.hinting_state()
    while state["job"] and state["job"]["running"]:
        assert time.monotonic() < deadline, "the job did not finish"
        time.sleep(0.02)
        state = api.hinting_state()
    return state


def test_api_apply_undo_redo(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    path = fonts_folder / TTF
    original = path.read_bytes()
    hinted = _hinting(path)
    api.hinting_apply("hinting.remove", [ids[TTF]])
    state = _wait(api)
    assert state["report"]["saved"] == 1 and state["report"]["overwrite"]
    assert state["undo"] == "Remove hinting on 1 font"
    assert api.snapshot()["folder"]["fonts"][ids[TTF]]["hinting"] == ""
    removed = path.read_bytes()
    state = api.hinting_undo()
    assert path.read_bytes() == original and state["redo"] == "Remove hinting on 1 font"
    assert api.snapshot()["folder"]["fonts"][ids[TTF]]["hinting"] == hinted
    api.hinting_redo()
    assert path.read_bytes() == removed
    # Copies are no step.
    copies = fonts_folder / "hinted"
    api.hinting_apply("hinting.hint", [ids[TTF]], output_dir=str(copies))
    state = _wait(api)
    assert (copies / TTF).is_file() and path.read_bytes() == removed
    assert state["undo"] == "Remove hinting on 1 font"


def test_api_preview(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    assert api.hinting_state()["fonts"][str(ids[TTF])] == {"restricted": False}
    seen = api.hinting_pixels(ids[TTF], "hinting.remove", TEXT, [14, 99])
    assert seen is not None and len(seen["now"]) == len(seen["after"]) == 1
