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


def _shown(api: Api, tab: str, font_id: int = 1) -> dict[str, Any]:
    """The values of a font as the pages show them: the file, the edits, what is built."""
    row = api.info_state(tab)["rows"][font_id]
    return {**(row["after"] or row["values"]), **row["built"]}


def test_what_waits_in_build_names_is_shown_with_the_values(fonts_folder: Path) -> None:
    api = _open(fonts_folder)
    assert not any(row["built"] for row in api.info_state("OS/2")["rows"])
    api.naming("edit", [[1], "weight", 500])
    row = api.info_state("OS/2")["rows"][1]
    assert row["built"]["os2.weight"] == 500 != row["values"]["os2.weight"]
    # Not an edit of these pages: nothing of theirs to take back.
    assert not row["modified"] and row["own"] == []
    names = api.info_state("name", 1)
    assert "name.4" in names["rows"][1]["built"]
    assert any(r["status"] == "changed" for r in names["records"])
    api.pending_travel(True)
    assert not any(row["built"] for row in api.info_state("OS/2")["rows"])


def test_an_edit_is_shown_over_the_names_built(fonts_folder: Path) -> None:
    api = _open(fonts_folder)
    was = api.info_state("name")["rows"][1]["names"]["4"]["string"]
    api.naming("edit", [[1], "weight", 500])
    built = api.info_state("name")["rows"][1]["names"]["4"]["after"]
    assert built != was
    # Typed as the file has it: an edit all the same, that wins over the name built.
    api.info_command("name", [1], "name.set-name", {"name_id": 4, "name_string": was})
    row = api.info_state("name")["rows"][1]
    assert row["names"]["4"]["after"] == was and "name.4" not in row["built"]
    assert 1 in api.pending()["parts"]["edits"]["fonts"]
    assert _shown(api, "OS/2")["os2.weight"] == 500
    _write(api, PARTS)
    assert api.info_state("name")["rows"][1]["names"]["4"]["string"] == was


def test_the_values_shown_are_the_ones_written(fonts_folder: Path) -> None:
    api = _open(fonts_folder)
    ids = list(range(len(api.naming("snapshot")["rows"])))
    api.naming("edit", [ids, "weight", 600])
    api.naming("edit", [ids[:1], "slope", "italic"])
    waits = api.pending()["parts"]["names"]["fonts"]
    assert waits
    tabs = ("OS/2", "head", "CFF", "post", "hhea")
    shown = {(t, i): _shown(api, t, i) for t in tabs for i in waits}
    records = {i: api.info_state("name", i)["records"] for i in waits}
    _write(api, ["names"])
    for (tab, i), values in shown.items():
        now = api.info_state(tab)["rows"][i]["values"]
        skip = {"head.modified", "head.revision"}
        assert {k: v for k, v in values.items() if k not in skip} == {
            k: v for k, v in now.items() if k not in skip
        }, (tab, i)
    for i, before in records.items():
        after = {r["key"]: r["string"] for r in api.info_state("name", i)["records"]}
        assert {r["key"]: r["after"] for r in before if r["after"] is not None} == after


def test_a_line_height_that_waits_is_shown_with_the_values(fonts_folder: Path) -> None:
    api = _open(fonts_folder)
    ids = range(len(api.info_state("hhea")["rows"]))
    # What the method would give is no choice yet.
    assert not any(row["built"] for row in api.info_state("hhea")["rows"])
    api.metrics_set_option("method", "bbox")
    api.naming("edit", [[1], "weight", 500])
    api.info_edit("hhea", [1], "hhea.offset", 7)
    waits = api.pending()["parts"]["line"]["fonts"]
    assert waits
    row = api.info_state("hhea")["rows"][1]
    assert "hhea.ascent" in row["built"] and set(row["from_line"]) == set(row["built"])
    assert row["own"] == ["hhea.offset"]
    os2 = api.info_state("OS/2")["rows"][1]
    assert "os2.weight" in os2["built"] and "os2.weight" not in os2["from_line"]
    shown = {(t, i): _shown(api, t, i) for t in ("OS/2", "hhea") for i in ids}
    _write(api, PARTS)
    for (tab, i), values in shown.items():
        assert values == api.info_state(tab)["rows"][i]["values"], (tab, i)
    assert not any(row["built"] for row in api.info_state("hhea")["rows"])


def test_a_line_height_upgrades_an_old_os2_table_in_what_is_shown(fonts_folder: Path) -> None:
    path = sorted(p for p in fonts_folder.iterdir() if p.suffix in (".ttf", ".otf"))[0]
    font = TTFont(path)
    os2 = font["OS/2"]
    os2.version, os2.fsSelection = 1, os2.fsSelection & 0x7F
    for name in ("sxHeight", "sCapHeight", "usDefaultChar", "usBreakChar", "usMaxContext"):
        if hasattr(os2, name):
            delattr(os2, name)
    font.save(path)
    api = _open(fonts_folder)
    files = [f["file"] for f in api.info_state("OS/2")["rows"]]
    i = files.index(path.name)
    api.metrics_set_option("method", "bbox")
    row = api.info_state("OS/2")["rows"][i]
    assert row["built"]["os2.version"] == 4 and "os2.x-height" in row["from_line"]
    shown = _shown(api, "OS/2", i)
    _write(api, ["line"])
    assert api.info_state("OS/2")["rows"][i]["values"] == shown


def test_what_waits_is_told_while_a_write_changes_the_files(
    fonts_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A font written between two looks at the files: the page asking how far it is got an error."""
    api = _open(fonts_folder)
    api.metrics_set_option("method", "bbox")
    measured = iter([api._metrics_current(api._require())])
    monkeypatch.setattr(api, "_metrics_current", lambda _: next(measured, None))
    with api._lock:
        assert api._line_waiting(api._require())
