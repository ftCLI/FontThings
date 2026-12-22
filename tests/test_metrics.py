"""The Vertical metrics tool: measure, plan, options, write."""

import time
from pathlib import Path

import pytest
from fontTools.ttLib import TTFont

from font_things import metrics
from font_things.api import Api


def _measured(api: Api) -> dict:
    state = api.metrics_measure()
    for _ in range(600):
        if not (state["job"] and state["job"]["running"]):
            break
        time.sleep(0.05)
        state = api.metrics_state()
    return state


def _plan(api: Api) -> dict:
    state = _measured(api)
    assert state["plan"] is not None
    return state["plan"]


def test_plan_groups_by_family_and_changes_nothing(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    before = {p.name: p.read_bytes() for p in fonts_folder.iterdir()}
    plan = _plan(api)
    names = [f["name"] for f in plan["families"]]
    assert names == ["IBM Plex Sans", "Source Sans 3"]
    source = next(f for f in plan["families"] if f["key"] == "Source Sans 3")
    assert source["sources"]["ascender"]["glyph"] == "Agrave"
    assert source["sources"]["ascender"]["file"].startswith("SourceSans3-")
    font = plan["fonts"]["1"]
    assert font["family"] == "Source Sans 3"
    assert font["status"] == "change"
    assert font["metrics"]["typo_ascender"] == 909
    assert font["current"]["typo_ascender"] == 1000
    assert {p.name: p.read_bytes() for p in fonts_folder.iterdir()} == before


def test_single_family_and_method(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    _measured(api)
    plan = api.metrics_set_option("single_family", True)["plan"]
    assert [f["key"] for f in plan["families"]] == [""]
    assert plan["families"][0]["name"] == "All the fonts"
    state = api.metrics_set_option("method", "bbox")
    assert state["commands"]["*"] == "ftcli fix vertical-metrics -m bbox --single-family FOLDER"
    with pytest.raises(ValueError):
        api.metrics_set_option("method", "nope")
    with pytest.raises(ValueError):
        api.metrics_set_option("min_line_height", 9)


def test_manual_values_for_one_family(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    _measured(api)
    plan = api.metrics_set_manual("Source Sans 3", "ascender", 950)["plan"]
    assert plan["fonts"]["1"]["metrics"]["typo_ascender"] == 950
    assert plan["fonts"]["0"]["metrics"]["typo_ascender"] != 950  # IBM Plex Sans
    with pytest.raises(ValueError):
        api.metrics_set_manual("Source Sans 3", "descender", 10)
    state = api.metrics_set_manual("Source Sans 3", "ascender", None)
    assert state["plan"]["fonts"]["1"]["metrics"]["typo_ascender"] == 909
    assert state["plan"]["families"][1]["manual"] == {}


def test_write_then_nothing_to_change(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    _measured(api)
    state = api.metrics_write([0, 1, 2])
    for _ in range(600):
        if not state["job"]["running"]:
            break
        time.sleep(0.05)
        state = api.metrics_state()
    assert state["report"]["saved"] == 3
    with TTFont(fonts_folder / "SourceSans3-Regular.otf") as font:
        assert font["OS/2"].sTypoAscender == 909
        assert font["OS/2"].version == 4
    # The fonts written are measured again, and need nothing more.
    plan = _plan(api)
    assert {f["status"] for f in plan["fonts"].values()} == {"ok"}


def test_write_undo_redo(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    _measured(api)
    before = {p.name: p.read_bytes() for p in fonts_folder.iterdir() if p.is_file()}
    state = api.metrics_write([0, 1, 2])
    for _ in range(600):
        if not state["job"]["running"]:
            break
        time.sleep(0.05)
        state = api.metrics_state()
    assert state["report"]["saved"] == 3 and state["report"]["overwrite"] is True
    assert state["undo"] == "Vertical metrics on 3 fonts"
    written = {p.name: p.read_bytes() for p in fonts_folder.iterdir() if p.is_file()}
    assert written != before

    state = api.metrics_undo()
    assert {p.name: p.read_bytes() for p in fonts_folder.iterdir() if p.is_file()} == before
    assert state["undo"] is None and state["redo"] == "Vertical metrics on 3 fonts"
    # The fonts put back are measured again: they need their metrics again.
    plan = _plan(api)
    assert "change" in {f["status"] for f in plan["fonts"].values()}
    api.metrics_redo()
    assert {p.name: p.read_bytes() for p in fonts_folder.iterdir() if p.is_file()} == written


def test_notes_of_a_font_without_reference_glyphs(variable_folder: Path) -> None:
    api = Api()
    snap = api.open(str(variable_folder))
    vf = next(f["id"] for f in snap["folder"]["fonts"] if f["file"] == "TestVF.ttf")
    font = _plan(api)["fonts"][str(vf)]
    texts = [n["text"] for n in font["notes"]]
    assert "OS/2 table upgraded from version 3 to 4" in texts
    assert any(t.startswith("no reference glyph for the ascender") for t in texts)


def test_check_manual() -> None:
    assert metrics.check_manual("line_gap", 0) == 0
    for name, value in (("line_gap", -1), ("ascender", 1.5), ("ascender", True), ("x", 1)):
        with pytest.raises(ValueError):
            metrics.check_manual(name, value)


def test_preview_glyphs(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    _measured(api)
    glyphs = api.metrics_glyphs(1)  # SourceSans3-It.otf
    names = [g["name"] for g in glyphs["glyphs"]]
    assert names[:3] == ["H", "d", "g"]
    assert "Agrave" in names and len(names) == len(set(names))
    assert glyphs["upm"] == 1000 and all(g["path"] for g in glyphs["glyphs"])
