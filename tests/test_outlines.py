import time
from pathlib import Path

import pytest
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.operations import OperationError

from font_things import outlines
from font_things.api import Api


def test_catalog() -> None:
    catalog = outlines.catalog()
    assert [c["id"] for c in catalog] == [c.id for c in outlines.COMMANDS]
    by_id = {c["id"]: c for c in catalog}
    remove = by_id["font.remove-glyphs"]
    assert [p["name"] for p in remove["params"]] == ["glyph_names", "unreachable_only"]
    assert remove["params"][0]["multiple"] and remove["params"][0]["label"] == "Names"
    assert by_id["font.correct-contours"]["cli"] == "font correct-contours"
    assert by_id["otf.check-outlines"]["scope"] == ["PostScript", "Static"]


def test_bind_params() -> None:
    params = outlines.bind_params({})
    assert params["ttf.scale-upm"]["target_upm"] == 1000
    assert params["font.remove-glyphs"]["unreachable_only"] is True
    params = outlines.bind_params({"font.sort-glyphs": {"sort_by": "alphabetical"}})
    assert params["font.sort-glyphs"] == {"sort_by": "alphabetical"}
    with pytest.raises(OperationError):
        outlines.bind_params({"font.nothing": {}})
    with pytest.raises(OperationError):
        outlines.bind_params({"font.sort-glyphs": {"sort_by": "size"}})


def test_check_font(fonts_folder: Path) -> None:
    params = outlines.bind_params({"otf.check-outlines": {}})
    report = outlines.check_font(fonts_folder / "SourceSans3-Regular.otf", params)
    assert report["ttf.decompose"] == {
        "status": "n/a",
        "reason": "TrueType fonts only",
        "messages": [],
        "items": [],
    }
    extremes = report["font.add-extremes"]
    assert extremes["status"] == "needed" and "question" in extremes["items"]
    assert report["cmap.rebuild"]["status"] == "needed"
    assert all(" → U+" in item for item in report["cmap.rebuild"]["items"])
    assert report["font.sort-glyphs"]["items"][0].endswith("glyphs move")
    # No names and not only the unreachable glyphs: the command says what it needs.
    params = outlines.bind_params({"font.remove-glyphs": {"unreachable_only": False}})
    report = outlines.check_font(fonts_folder / "SourceSans3-Regular.otf", params)
    assert report["font.remove-glyphs"]["status"] == "missing"


def test_glyph_drawings(fonts_folder: Path) -> None:
    before, after = outlines.run_on_copy(
        fonts_folder / "SourceSans3-Regular.otf",
        "font.add-extremes",
        outlines.bind_params({})["font.add-extremes"],
    )
    drawings = outlines.glyph_drawings(before, after, "question")
    assert drawings["upm"] == 1000
    assert len(drawings["after"]["pts"]) > len(drawings["before"]["pts"])
    assert drawings["before"]["d"].startswith("M")


def _wait(api: Api) -> dict:
    deadline = time.monotonic() + 120
    state = api.outlines_state()
    while state["job"] and state["job"]["running"]:
        assert time.monotonic() < deadline, "the job did not finish"
        time.sleep(0.05)
        state = api.outlines_state()
    return state


def test_apply_undo_redo(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    font_id = ids["SourceSans3-Regular.otf"]
    api.outlines_check(["font.add-extremes"], [font_id])
    state = _wait(api)
    path = fonts_folder / "SourceSans3-Regular.otf"
    original = path.read_bytes()
    assert state["results"][str(font_id)]["font.add-extremes"]["status"] == "needed"

    api.outlines_apply(["font.add-extremes"], [font_id])
    state = _wait(api)
    assert state["report"]["saved"] == 1 and state["report"]["overwrite"]
    assert state["undo"] == "Add extremes on 1 font"
    changed = path.read_bytes()
    assert changed != original
    # The font is checked again after the write: nothing left to add.
    state = _wait(api)
    assert state["results"][str(font_id)]["font.add-extremes"]["status"] == "ok"

    state = api.outlines_undo()
    assert path.read_bytes() == original
    assert state["undo"] is None and state["redo"] == "Add extremes on 1 font"
    state = _wait(api)
    assert state["results"][str(font_id)]["font.add-extremes"]["status"] == "needed"
    api.outlines_redo()
    assert path.read_bytes() == changed
    _wait(api)

    # A font changed by another program can't be put back.
    path.write_bytes(original)
    with pytest.raises(RuntimeError, match="changed after this step"):
        api.outlines_undo()


def test_apply_copies_has_no_undo(fonts_folder: Path, tmp_path: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    out = tmp_path / "out"
    api.outlines_apply(["cmap.rebuild"], [ids["SourceSans3-Regular.otf"]], str(out))
    state = _wait(api)
    assert state["report"]["saved"] == 1 and not state["report"]["overwrite"]
    assert (out / "SourceSans3-Regular.otf").is_file()
    assert state["undo"] is None


def test_outlines_glyph(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    drawings = api.outlines_glyph(ids["SourceSans3-Regular.otf"], "font.add-extremes", "question")
    assert drawings["glyph"] == "question" and drawings["after"] is not None


def test_check_only_what_is_asked(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    regular, it = ids["SourceSans3-Regular.otf"], ids["SourceSans3-It.otf"]
    api.outlines_check(["font.add-extremes"], [regular])
    state = _wait(api)
    assert list(state["results"]) == [str(regular)]
    assert list(state["results"][str(regular)]) == ["font.add-extremes"]

    # Another command, another font: only what was not checked runs; the first check stays.
    api.outlines_check(["font.add-extremes", "cmap.drop-mac"], [regular, it])
    assert api.outlines_state()["job"]["total"] == 2
    state = _wait(api)
    assert set(state["results"][str(regular)]) == {"font.add-extremes", "cmap.drop-mac"}
    assert set(state["results"][str(it)]) == {"font.add-extremes", "cmap.drop-mac"}
    # Nothing left to check: no job.
    before = api.outlines_state()["job"]
    assert api.outlines_check(["cmap.drop-mac"], [regular])["job"] == before

    # A parameter changed: only that command loses its check.
    state = api.outlines_set_param("font.add-extremes", "tolerance", 2)
    assert state["changed"] == ["font.add-extremes"]
    assert set(state["results"][str(regular)]) == {"cmap.drop-mac"}
    api.outlines_check(["font.add-extremes"], [regular])
    state = _wait(api)
    assert state["changed"] == []
    assert "font.add-extremes" in state["results"][str(regular)]
    with pytest.raises(ValueError, match="Check the box"):
        api.outlines_check([], [regular])


def test_the_character_ranges_are_named(fonts_folder: Path) -> None:
    path = fonts_folder / "SourceSans3-Regular.otf"
    font = TTFont(path)
    # Thai, which the font has no letter of, and no Latin 1.
    font["OS/2"].setUnicodeRanges(font["OS/2"].getUnicodeRanges() | {24})
    font["OS/2"].setCodePageRanges(font["OS/2"].getCodePageRanges() - {0})
    font.save(path)
    ids = ["os2.recalc-unicode-ranges", "os2.recalc-codepage-ranges"]
    params = outlines.bind_params({})
    report = outlines.check_font(path, params, ids)
    assert "Remove Thai" in report[ids[0]]["items"]
    assert "Add Latin 1" in report[ids[1]]["items"]
    assert (
        outlines.apply_commands(path, ids, params, SaveOptions(overwrite=True))["status"] == "saved"
    )
    again = outlines.check_font(path, params, ids)
    assert [again[i]["status"] for i in ids] == ["ok", "ok"]
