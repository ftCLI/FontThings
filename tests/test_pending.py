"""One Write and one Undo for Fonts, Naming and Vertical metrics."""

import time
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont

from font_things.api import Api

PARTS = ["line", "names", "edits"]


def _bytes(folder: Path) -> dict[str, bytes]:
    return {p.name: p.read_bytes() for p in folder.iterdir() if p.is_file()}


def _open(folder: Path) -> Api:
    api = Api()
    api.open(str(folder))
    api.metrics_measure()
    _wait(lambda: api.metrics_state()["job"])
    api.naming("snapshot")
    return api


def _wait(job: Any) -> None:
    for _ in range(600):
        now = job()
        if not (now and now["running"]):
            return
        time.sleep(0.05)
    raise AssertionError("Still running")


def _write(api: Api, parts: list[str], *args: Any) -> dict[str, Any]:
    api.pending_write(parts, *args)
    _wait(lambda: api.pending()["job"])
    return api.pending()


def _change_all(api: Api) -> None:
    """A change in each tool: Fonts, Naming, Vertical metrics, Fonts again."""
    api.info_edit("OS/2", [0], "os2.vendor", "AAAA")
    api.naming("edit", [[1], "weight", 500])
    api.metrics_set_option("method", "bbox")
    api.info_edit("OS/2", [0], "os2.vendor", "BBBB")


def _vendor(api: Api) -> str:
    row = api.info_state("OS/2")["rows"][0]
    return str((row["after"] or row["values"])["os2.vendor"])


def test_undo_goes_through_the_tools_in_the_order_of_the_changes(fonts_folder: Path) -> None:
    api = _open(fonts_folder)
    vendor = _vendor(api)
    _change_all(api)
    kinds = []
    while step := api.pending()["undo"]:
        kinds.append(step["kind"])
        api.pending_travel()
    assert kinds == ["set", "line", "names", "set"]
    assert _vendor(api) == vendor
    assert api.metrics_state()["options"]["method"] != "bbox"
    kinds = []
    while step := api.pending()["redo"]:
        kinds.append(step["kind"])
        api.pending_travel(False)
    assert kinds == ["set", "names", "line", "set"]
    assert _vendor(api) == "BBBB"


def test_a_change_ends_the_redo_of_every_tool(fonts_folder: Path) -> None:
    api = _open(fonts_folder)
    _change_all(api)
    api.pending_travel()
    api.pending_travel()
    api.naming("edit", [[2], "weight", 300])
    assert api.pending()["redo"] is None


def test_one_write_saves_each_font_once_and_undo_puts_everything_back(
    fonts_folder: Path,
) -> None:
    api = _open(fonts_folder)
    _change_all(api)
    before = _bytes(fonts_folder)
    state = _write(api, PARTS)
    assert (state["report"]["saved"], state["report"]["failed"]) == (3, 0)
    assert state["undo"]["kind"] == "write"
    # Font 0 could still get another Unique ID: it is built from the vendor, just changed by hand.
    assert (state["parts"]["edits"]["fonts"], state["parts"]["names"]["fonts"]) == ([], [0])
    assert not state["parts"]["names"]["touched"]
    files = [f["file"] for f in api.snapshot()["folder"]["fonts"]]
    with TTFont(fonts_folder / files[0]) as font:
        assert font["OS/2"].achVendID == "BBBB"
    with TTFont(fonts_folder / files[1]) as font:
        assert font["OS/2"].usWeightClass == 500
    written = _bytes(fonts_folder)

    state = api.pending_travel()
    assert _bytes(fonts_folder) == before
    # The changes wait again, each a step of Undo as it was.
    assert state["parts"]["edits"]["fonts"] == [0]
    assert 1 in state["parts"]["names"]["fonts"]
    assert state["undo"]["kind"] == "set"
    assert _vendor(api) == "BBBB"
    api.pending_travel(False)
    assert _bytes(fonts_folder) == written


def test_the_parts_and_the_fonts_left_out_keep_waiting(fonts_folder: Path) -> None:
    api = _open(fonts_folder)
    _change_all(api)
    api.info_edit("OS/2", [2], "os2.vendor", "CCCC")
    state = _write(api, ["edits"], [0])
    assert state["report"]["saved"] == 1
    assert state["parts"]["edits"]["fonts"] == [2]
    assert state["parts"]["names"]["touched"] and 1 in state["parts"]["names"]["fonts"]
    assert state["parts"]["line"]["touched"]


def test_a_value_by_hand_wins_over_a_built_one(fonts_folder: Path) -> None:
    api = _open(fonts_folder)
    api.naming("edit", [[1], "weight", 500])
    api.info_edit("OS/2", [1], "os2.weight", 550)
    _write(api, PARTS)
    file = api.snapshot()["folder"]["fonts"][1]["file"]
    with TTFont(fonts_folder / file) as font:
        assert font["OS/2"].usWeightClass == 550


def test_copies_are_no_step(fonts_folder: Path, tmp_path: Path) -> None:
    api = _open(fonts_folder)
    _change_all(api)
    before = _bytes(fonts_folder)
    state = _write(api, PARTS, None, str(tmp_path / "copies"))
    assert state["report"]["saved"] == len(list((tmp_path / "copies").iterdir())) == 3
    assert _bytes(fonts_folder) == before
    assert state["undo"]["kind"] == "set"


def test_review_says_what_each_font_gets(fonts_folder: Path) -> None:
    api = _open(fonts_folder)
    _change_all(api)
    review = {f["id"]: f["lines"] for f in api.pending_review()}
    assert {line["part"] for line in review[0]} >= {"edits", "line"}
    assert [(e["old"] != e["new"], e["new"]) for e in review[0] if e["part"] == "edits"] == [
        (True, "BBBB")
    ]
    assert any(line["part"] == "names" for line in review[1])


def test_nothing_chosen_or_nothing_to_write(fonts_folder: Path) -> None:
    api = _open(fonts_folder)
    with pytest.raises(ValueError, match="Choose what to write"):
        api.pending_write([])
    with pytest.raises(ValueError, match="no font changes"):
        api.pending_write(["edits"])


def test_a_line_height_chosen_is_asked_about_when_the_folder_closes(fonts_folder: Path) -> None:
    api = _open(fonts_folder)
    assert api.unsaved()["fonts"] == 0
    api.metrics_set_option("method", "bbox")
    assert api.unsaved()["fonts"] == len(api.pending()["parts"]["line"]["fonts"]) > 0
