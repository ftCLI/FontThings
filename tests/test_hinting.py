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
DEFAULTS = hinting.bind_params({})


def _apply(path: Path, command: str, **more: object) -> dict:
    values = {**DEFAULTS[command], **more}
    return hinting.apply_command(path, command, values, SaveOptions(overwrite=True))


def _hinting(path: Path) -> str:
    return read_font_file(path, path.parent).hinting


def _without_zones(path: Path) -> None:
    """As a font converted from TrueType: no zones, no stems, no hints."""
    with Font(path) as font:
        font.t_cff_.remove_hinting(drop_hinting_data=True)
        font.save(path)


def test_catalog() -> None:
    catalog = hinting.catalog()
    assert [c["title"] for c in catalog] == [
        "Hint automatically",
        "Remove hinting",
        "Measure zones and stems",
        "Fix overlapping stems",
    ]
    # Not for variable fonts, none of them.
    assert all("Static" in c["scope"] for c in catalog)
    assert all(p["label"] and p["help"] for c in catalog for p in c["params"])
    assert all(c["summary"] and c["description"] for c in catalog)
    with pytest.raises(OperationError):
        hinting.bind_params({"hinting.nothing": {}})
    with pytest.raises(OperationError):
        hinting.bind_params({"hinting.stems": {"tolerance": 101}})


def test_hint_and_remove(fonts_folder: Path) -> None:
    for name, maker in ((OTF, "PostScript"), (TTF, "ttfautohint")):
        path = fonts_folder / name
        assert _apply(path, "hinting.remove")["status"] == "saved"
        assert _hinting(path) == ""
        assert _apply(path, "hinting.remove")["status"] == "unchanged" or name == TTF
        report = _apply(path, "hinting.hint")
        assert report["status"] == "saved", report
        # ftcli leaves no name in the font: the hints tell it.
        assert _hinting(path) == maker


def test_hint_measures_the_zones_that_are_missing(fonts_folder: Path) -> None:
    path = fonts_folder / OTF
    _without_zones(path)
    assert hinting.read_file(path)["zones"] is False
    report = _apply(path, "hinting.hint")
    assert report["status"] == "saved" and "Zones and stems measured" in report["messages"]
    assert hinting.read_file(path)["zones"] is True
    assert _hinting(path) == "PostScript"
    # Those it has now stay as they are, unless asked.
    assert "Zones and stems measured" not in _apply(path, "hinting.hint")["messages"]
    assert "Zones and stems measured" in _apply(path, "hinting.hint", measure=True)["messages"]


def test_hint_without_letters(fonts_folder: Path) -> None:
    """With no letters the zones can't be measured: the glyphs are hinted without them."""
    path = fonts_folder / OTF
    _without_zones(path)
    with Font(path) as font:
        for table in font.ttfont["cmap"].tables:
            table.cmap = {0xE000 + i: name for i, name in enumerate(table.cmap.values())}
        font.save(path)
    report = _apply(path, "hinting.hint")
    assert report["status"] == "saved"
    assert any("not measured" in m for m in report["messages"])
    assert _hinting(path) == "PostScript"


def test_zones(fonts_folder: Path) -> None:
    path = fonts_folder / OTF
    found = hinting.zones(path, True)
    assert [r["name"] for r in found["rows"] if r["name"]][-1] in ("descender", "baseline")
    assert found["letters"] and found["width"] > 0 and not found["same"]
    assert _apply(path, "hinting.zones", hint_again=False)["status"] == "saved"
    with Font(path) as font:
        values = font.t_cff_.get_hinting_data()
    after = sorted(v for row in found["rows"] if row["after"] for v in row["after"])
    assert after == sorted([*values["BlueValues"], *(values.get("OtherBlues") or [])])
    assert values["StdVW"] == found["stems"][1]["after"]
    # Measured again they are the same: nothing to write.
    assert hinting.zones(path, True)["same"]
    assert _apply(path, "hinting.zones")["status"] == "unchanged"


def test_stems(fonts_folder: Path) -> None:
    path = fonts_folder / OTF
    report = _apply(path, "hinting.stems")
    assert report["status"] == "saved"
    assert "Overlapping stems merged" in report["messages"][0]
    assert _apply(path, "hinting.stems")["status"] == "unchanged"


def test_not_for_every_font(variable_folder: Path) -> None:
    for name in ("SourceSans3VF-Upright.otf", "TestVF.ttf"):
        original = (variable_folder / name).read_bytes()
        for c in hinting.COMMANDS:
            assert _apply(variable_folder / name, c.id)["status"] == "unchanged"
        assert (variable_folder / name).read_bytes() == original
    assert _apply(variable_folder / TTF, "hinting.stems")["status"] == "unchanged"
    assert _apply(variable_folder / TTF, "hinting.zones")["status"] == "unchanged"


def test_restricted_license(fonts_folder: Path) -> None:
    path = fonts_folder / TTF
    with TTFont(path) as font:
        font["OS/2"].fsType = 2
        font.save(path)
    assert hinting.read_file(path)["restricted"]
    options, values = SaveOptions(overwrite=True), DEFAULTS["hinting.hint"]
    report = hinting.apply_command(path, "hinting.hint", values, options)
    assert report["status"] == "unchanged"
    report = hinting.apply_command(path, "hinting.hint", values, options, ignore_restrictions=True)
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
    for name in (OTF, TTF):
        tried = hinting.try_command(
            fonts_folder / name, "hinting.remove", DEFAULTS["hinting.remove"], TEXT
        )
        assert tried.own and len(tried.glyphs) == len(TEXT)
        now = pixels.draw(tried.before, tried.glyphs, [14, 20])
        after = pixels.draw(tried.after, tried.glyphs, [14, 20])
        assert now != after
        assert now[0]["src"].startswith("data:image/png;base64,")
        assert now[0]["w"] < now[1]["w"] and now[0]["h"] < now[1]["h"]


def test_preview_is_as_the_font_written(fonts_folder: Path) -> None:
    """Only the glyphs of the text are hinted for a preview: they come out as in the font."""
    path = fonts_folder / OTF
    tried = hinting.try_command(path, "hinting.hint", DEFAULTS["hinting.hint"], TEXT)
    assert _apply(path, "hinting.hint")["status"] == "saved"
    sizes = list(pixels.SIZES)
    assert pixels.draw(tried.after, tried.glyphs, sizes) == pixels.draw(
        path.read_bytes(), tried.glyphs, sizes
    )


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
    tried = hinting.try_command(path, "hinting.hint", DEFAULTS["hinting.hint"], "\u4e00")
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
    path = fonts_folder / OTF
    original = path.read_bytes()
    api.hinting_apply("hinting.remove", [ids[OTF]])
    state = _wait(api)
    assert state["report"]["saved"] == 1 and state["report"]["overwrite"]
    assert state["undo"] == "Remove hinting on 1 font"
    assert api.snapshot()["folder"]["fonts"][ids[OTF]]["hinting"] == ""
    removed = path.read_bytes()
    state = api.hinting_undo()
    assert path.read_bytes() == original and state["redo"] == "Remove hinting on 1 font"
    assert api.snapshot()["folder"]["fonts"][ids[OTF]]["hinting"] == "PostScript"
    api.hinting_redo()
    assert path.read_bytes() == removed
    # Copies are no step.
    copies = fonts_folder / "hinted"
    api.hinting_apply("hinting.hint", [ids[OTF]], output_dir=str(copies))
    state = _wait(api)
    assert (copies / OTF).is_file() and path.read_bytes() == removed
    assert state["undo"] == "Remove hinting on 1 font"


def test_api_preview(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    state = api.hinting_set_param("hinting.remove", "drop_zones", True)
    assert state["params"]["hinting.remove"] == {"drop_zones": True}
    assert state["fonts"][str(ids[OTF])] == {"zones": True, "restricted": False}
    seen = api.hinting_pixels(ids[OTF], "hinting.remove", TEXT, [14, 99])
    assert seen is not None and len(seen["now"]) == len(seen["after"]) == 1
    zones = api.hinting_zones(ids[OTF])
    assert zones is not None and zones["rows"]
