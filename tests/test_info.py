import math
import time
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fontTools.ttLib import TTFont
from fontTools.ttLib.sfnt import SFNTReader
from fontTools.ttLib.ttFont import reorderFontTables

from font_things import info
from font_things.api import Api
from font_things.info import FontEdits

# The fonts of ``fonts_folder``, by id (sorted by file name).
PLEX_BOLD, SOURCE_IT, SOURCE_REGULAR = 0, 1, 2


def _open(folder: Path) -> Api:
    app = Api(str(folder))
    app.initial()
    return app


def _rows(state: dict[str, Any]) -> dict[int, dict[str, Any]]:
    return {r["id"]: r for r in state["rows"]}


def _wait(app: Api, tab: str = "OS/2") -> dict[str, Any]:
    deadline = time.monotonic() + 60
    state = app.info_state(tab)
    while state["job"] and state["job"]["running"]:
        assert time.monotonic() < deadline, "the job did not finish"
        time.sleep(0.05)
        state = app.info_state(tab)
    return state


def test_the_values_of_each_font_are_read(fonts_folder: Path) -> None:
    state = _open(fonts_folder).info_state("OS/2")
    assert [t["id"] for t in state["tabs"]] == ["name", "OS/2", "hhea", "post", "head", "CFF"]
    assert all(t["built"] for t in state["tabs"])
    keys = [c["key"] for c in state["columns"]]
    assert keys[:4] == ["os2.version", "os2.weight", "os2.width", "os2.vendor"]
    rows = _rows(state)
    assert rows[PLEX_BOLD]["values"]["os2.weight"] == 700
    assert rows[PLEX_BOLD]["values"]["os2.bold"] is True
    assert rows[SOURCE_IT]["values"]["os2.italic"] is True
    assert rows[SOURCE_REGULAR]["values"]["os2.vendor"] == "ADBO"
    assert all(r["after"] is None for r in rows.values())
    assert state["edited"] == 0
    assert {r["id"] for r in state["recalcs"]} == {
        k for k in info.RECALCS if k.startswith("os2.") or k == info.STYLE_FLAGS
    }


def test_each_column_is_in_one_group(fonts_folder: Path) -> None:
    state = _open(fonts_folder).info_state("OS/2")
    in_groups = [key for g in state["groups"] for key in g["columns"]]
    assert sorted(in_groups) == sorted(c["key"] for c in state["columns"] if c["table"])
    kinds = {g["id"]: g["kind"] for g in state["groups"]}
    assert kinds == {
        "classes": "columns",
        "fstype": "menu",
        "fsselection": "flags",
        "heights": "columns",
        "ranges": "columns",
    }
    # The flags shown as letters have one, different from the others of their group.
    for g in state["groups"]:
        if g["kind"] == "flags":
            letters = [c["letter"] for c in state["columns"] if c["key"] in g["columns"]]
            assert all(letters) and len(set(letters)) == len(letters)


def test_the_legacy_fsselection_flags_are_not_shown(fonts_folder: Path) -> None:
    # Bits 1-4 (underscore, negative, outlined, strikeout), as the bits 2-6 of macStyle in head.
    state = _open(fonts_folder).info_state("OS/2")
    group = next(g for g in state["groups"] if g["id"] == "fsselection")
    letters = [c["letter"] for c in state["columns"] if c["key"] in group["columns"]]
    assert letters == ["I", "B", "R", "O", "W", "T"]


def test_the_bits_panel_has_every_style_bit_and_the_fields(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    state = app.info_state("OS/2")
    panel = {c["key"]: c for c in state["columns"] if not c["table"]}
    assert set(panel) == {
        "os2.underscore",
        "os2.negative",
        "os2.outlined",
        "os2.strikeout",
        "os2.fs-selection-bits",
        "os2.fs-type-bits",
    }
    assert all(panel[k]["editable"] for k in ("os2.underscore", "os2.outlined"))
    assert not panel["os2.fs-selection-bits"]["editable"]
    row = _rows(state)[PLEX_BOLD]
    fs = int(TTFont(fonts_folder / "IBMPlexSans-Bold.ttf")["OS/2"].fsSelection)
    assert row["values"]["os2.fs-selection-bits"] == fs
    # A legacy bit set from the panel: the field after writing has it, the rest stays.
    after = _rows(app.info_edit("OS/2", [PLEX_BOLD], "os2.strikeout", True))[PLEX_BOLD]["after"]
    assert after["os2.fs-selection-bits"] == fs | 1 << 4
    head = _rows(app.info_state("head"))[PLEX_BOLD]["values"]
    assert head["head.mac-style-bits"] == int(
        TTFont(fonts_folder / "IBMPlexSans-Bold.ttf")["head"].macStyle
    )
    assert head["head.flags-bits"] == int(
        TTFont(fonts_folder / "IBMPlexSans-Bold.ttf")["head"].flags
    )


def test_underline_in_the_head_tab_sets_both_fields(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    state = app.info_state("head")
    panel = {c["key"] for c in state["columns"] if not c["table"]}
    assert panel == {"head.underscore", "head.outline", "head.mac-style-bits", "head.flags-bits"}
    app.info_edit("head", [PLEX_BOLD], "head.underscore", True)
    app.info_write("head")
    _wait(app, "head")
    font = TTFont(fonts_folder / "IBMPlexSans-Bold.ttf")
    assert font["head"].macStyle & 1 << 2
    assert font["OS/2"].fsSelection & 1 << 1


def test_the_modified_date_is_updated_on_request(fonts_folder: Path) -> None:
    def modified(name: str) -> int:
        return int(TTFont(fonts_folder / name)["head"].modified)

    app = _open(fonts_folder)
    before = modified("SourceSans3-Regular.otf"), modified("SourceSans3-It.otf")
    app.info_edit("OS/2", [SOURCE_REGULAR], "os2.weight", 410)
    app.info_write("OS/2")
    _wait(app)
    assert modified("SourceSans3-Regular.otf") == before[0]
    app.info_edit("OS/2", [SOURCE_REGULAR, SOURCE_IT], "os2.weight", 420)
    app.info_write("OS/2", None, stamp=True)
    _wait(app)
    assert modified("SourceSans3-Regular.otf") > before[0]
    assert modified("SourceSans3-It.otf") > before[1]


def test_a_write_is_taken_back_with_its_edits(fonts_folder: Path) -> None:
    def weight(name: str) -> int:
        return int(TTFont(fonts_folder / name)["OS/2"].usWeightClass)

    path = fonts_folder / "SourceSans3-Regular.otf"
    original = path.read_bytes()
    app = _open(fonts_folder)
    app.info_edit("OS/2", [SOURCE_REGULAR], "os2.weight", 410)
    app.info_edit("OS/2", [SOURCE_REGULAR], "os2.width", 4)
    state = app.info_state("OS/2")
    assert state["undo"]["kind"] == "set" and state["pending"] == 1
    app.info_write("OS/2")
    state = _wait(app)
    assert weight("SourceSans3-Regular.otf") == 410 and state["pending"] == 0
    assert state["report"]["overwrite"] is True
    # No edit is left to take back: Undo takes back the write.
    assert state["undo"] == {"kind": "write", "title": "Fonts: edits on 1 font", "fonts": 1}
    written = path.read_bytes()

    # The font is as it was, and its edits wait again, each a step of Undo as before.
    state = app.info_undo("OS/2")
    assert path.read_bytes() == original
    assert state["pending"] == 1 and state["undo"]["kind"] == "set"
    assert state["redo"] == {"kind": "write", "title": "Fonts: edits on 1 font", "fonts": 1}
    assert _rows(state)[SOURCE_REGULAR]["after"]["os2.weight"] == 410
    # The other tools see the same step.
    assert app.fix_state()["redo"] == "Fonts: edits on 1 font"

    state = app.info_redo("OS/2")
    assert path.read_bytes() == written
    assert state["pending"] == 0 and state["undo"]["kind"] == "write"

    # Taken back from another tool while other edits wait: those stay, the font gets its own.
    app.info_edit("OS/2", [SOURCE_IT], "os2.weight", 300)
    app.fix_undo()
    state = app.info_state("OS/2")
    assert path.read_bytes() == original and state["pending"] == 2
    rows = _rows(state)
    assert rows[SOURCE_REGULAR]["after"]["os2.weight"] == 410
    assert rows[SOURCE_IT]["after"]["os2.weight"] == 300


def test_copies_are_not_a_step_of_undo(fonts_folder: Path, tmp_path: Path) -> None:
    app = _open(fonts_folder)
    app.info_edit("OS/2", [SOURCE_REGULAR], "os2.weight", 410)
    app.info_write("OS/2", str(tmp_path / "out"))
    state = _wait(app)
    assert state["report"]["overwrite"] is False
    assert state["undo"]["kind"] == "set" and app.fix_state()["undo"] is None


def _table_order(path: Path) -> list[str]:
    with path.open("rb") as f:
        reader = SFNTReader(f)
        return [tag for tag, entry in sorted(reader.tables.items(), key=lambda t: t[1].offset)]


def test_the_tables_are_ordered_on_request(fonts_folder: Path) -> None:
    path = fonts_folder / "SourceSans3-Regular.otf"
    recommended = _table_order(path)
    # The same font with its tables stored by tag.
    with path.open("rb") as f:
        data = BytesIO(f.read())
    with path.open("wb") as f:
        reorderFontTables(data, f, sorted(recommended))
    by_tag = _table_order(path)
    assert by_tag != recommended

    app = _open(fonts_folder)
    app.info_edit("OS/2", [SOURCE_REGULAR], "os2.weight", 410)
    app.info_write("OS/2", None, False)
    _wait(app)
    assert _table_order(path) == by_tag
    app.info_edit("OS/2", [SOURCE_REGULAR], "os2.weight", 420)
    app.info_write("OS/2")
    _wait(app)
    assert _table_order(path) == recommended


def test_an_edit_waits_and_shows_the_values_after_writing(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    state = app.info_edit("OS/2", [SOURCE_IT, SOURCE_REGULAR], "os2.weight", 300)
    rows = _rows(state)
    assert rows[SOURCE_IT]["values"]["os2.weight"] == 400
    assert rows[SOURCE_IT]["after"]["os2.weight"] == 300
    assert rows[PLEX_BOLD]["after"] is None
    assert state["edited"] == 2
    # Nothing is written.
    assert TTFont(fonts_folder / "SourceSans3-It.otf")["OS/2"].usWeightClass == 400

    # Back to the value of the font: no edit left.
    state = app.info_edit("OS/2", [SOURCE_IT], "os2.weight", 400)
    assert _rows(state)[SOURCE_IT]["after"] is None
    assert state["edited"] == 1


def test_the_side_effects_of_an_operation_are_shown(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    rows = _rows(app.info_edit("OS/2", [SOURCE_IT], "os2.regular", True))
    after = rows[SOURCE_IT]["after"]
    assert (after["os2.regular"], after["os2.italic"]) == (True, False)
    # Setting Italic again takes Regular back: nothing changes.
    state = app.info_edit("OS/2", [SOURCE_IT], "os2.italic", True)
    assert _rows(state)[SOURCE_IT]["after"] is None
    assert state["edited"] == 0


@pytest.mark.parametrize(
    ("key", "value", "message"),
    [
        ("os2.weight", 0, "less than 1"),
        ("os2.vendor", "TOOLONG", "vendor ID"),
        ("os2.embedding", 3, "not one of"),
        ("os2.avg-width", 500, "only recalculated"),
        ("os2.regular", False, "can only be set"),
    ],
)
def test_a_wrong_value_is_refused(fonts_folder: Path, key: str, value: Any, message: str) -> None:
    app = _open(fonts_folder)
    with pytest.raises(ValueError, match=message):
        app.info_edit("OS/2", [SOURCE_IT], key, value)
    assert app.info_state()["edited"] == 0


def test_a_recalculation_is_an_edit_too(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_edit("OS/2", [PLEX_BOLD], "os2.x-height", 1)
    app.info_recalc("OS/2", [], "os2.recalc-x-height")
    state = _wait(app)
    rows = _rows(state)
    # The value set by hand gives way to the recalculation.
    after = rows[PLEX_BOLD]["after"]
    assert after is None or after["os2.x-height"] != 1
    assert any(e["text"].startswith("Recalculated x-height") for e in app.snapshot()["log"])


def test_a_recalculation_takes_the_options_of_its_command(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    options = {r["id"]: r["params"] for r in app.info_state("OS/2")["recalcs"]}
    assert [(p["name"], p["flag"]) for p in options["os2.recalc-x-height"]] == [
        ("glyph_name", "-gn")
    ]
    assert options["os2.recalc-avg-width"] == []

    app.info_recalc("OS/2", [SOURCE_IT], "os2.recalc-x-height", {"glyph_name": "H"})
    row = _rows(_wait(app))[SOURCE_IT]
    assert row["after"]["os2.x-height"] > row["values"]["os2.x-height"]
    assert any("(-gn H" in e["text"] for e in app.snapshot()["log"])

    # An empty option is left out: the command's default.
    app.info_recalc("OS/2", [SOURCE_IT], "os2.recalc-x-height", {"glyph_name": ""})
    _wait(app)


def test_wrong_options_of_a_recalculation_are_refused(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    with pytest.raises(ValueError, match="foo"):
        app.info_recalc("OS/2", [], "os2.recalc-x-height", {"foo": 1})


def test_the_options_of_a_recalculation_are_used_again_when_writing(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_recalc("OS/2", [SOURCE_IT], "os2.recalc-x-height", {"glyph_name": "H"})
    after = _rows(_wait(app))[SOURCE_IT]["after"]
    assert after is not None
    app.info_write("OS/2")
    _wait(app)
    height = _rows(app.info_state("OS/2"))[SOURCE_IT]["values"]["os2.x-height"]
    assert height == after["os2.x-height"]


def test_hhea_and_post_are_read(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    hhea = _rows(app.info_state("hhea"))[SOURCE_IT]["values"]
    assert (hhea["hhea.rise"], hhea["hhea.run"], hhea["hhea.offset"]) == (1000, 194, -47)
    assert hhea["hhea.angle"] == pytest.approx(-10.98)
    post = _rows(app.info_state("post"))[SOURCE_IT]["values"]
    assert post["post.italic-angle"] == -11.0
    assert post["post.fixed-pitch"] is False
    assert post["post.format"] == "3"


def test_an_edit_shows_no_warning_for_what_the_table_already_shows(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    state = app.info_edit("post", [SOURCE_IT], "post.underline-thickness", 60)
    row = _rows(state)[SOURCE_IT]
    assert row["after"]["post.underline-thickness"] == 60
    assert row["messages"] == []


def test_a_value_that_ftcli_does_not_set_is_only_shown(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    for key in ("hhea.angle", "post.format"):
        with pytest.raises(ValueError, match="only shown"):
            app.info_edit("hhea" if key.startswith("hhea") else "post", [SOURCE_IT], key, 1)


def test_editing_the_italic_angle_recalculates_the_whole_caret(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    state = app.info_edit("post", [SOURCE_IT], "post.italic-angle", -20)
    assert _rows(state)[SOURCE_IT]["after"]["post.italic-angle"] == -20.0
    after = _rows(app.info_state("hhea"))[SOURCE_IT]["after"]
    upm = TTFont(fonts_folder / "SourceSans3-It.otf")["head"].unitsPerEm
    assert after["hhea.rise"] == upm
    assert after["hhea.run"] == round(math.tan(math.radians(20)) * upm)
    assert after["hhea.angle"] == pytest.approx(-20, abs=0.1)

    app.info_write("post")
    _wait(app)
    font = TTFont(fonts_folder / "SourceSans3-It.otf")
    assert font["post"].italicAngle == -20.0
    assert (font["hhea"].caretSlopeRise, font["hhea"].caretSlopeRun) == (
        after["hhea.rise"],
        after["hhea.run"],
    )
    assert font["hhea"].caretOffset == after["hhea.offset"]


def test_an_upright_angle_makes_the_caret_vertical_and_putting_it_back_drops_the_caret(
    fonts_folder: Path,
) -> None:
    app = _open(fonts_folder)
    angle = TTFont(fonts_folder / "SourceSans3-It.otf")["post"].italicAngle
    app.info_edit("post", [SOURCE_IT], "post.italic-angle", 0)
    after = _rows(app.info_state("hhea"))[SOURCE_IT]["after"]
    assert (after["hhea.rise"], after["hhea.run"], after["hhea.offset"]) == (1, 0, 0)

    state = app.info_edit("post", [SOURCE_IT], "post.italic-angle", round(angle, 2))
    assert state["pending"] == 0


def test_a_caret_value_set_by_hand_leaves_the_other_two_recalculated(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_edit("post", [SOURCE_IT], "post.italic-angle", -20)
    recalculated = _rows(app.info_state("hhea"))[SOURCE_IT]["after"]
    font = TTFont(fonts_folder / "SourceSans3-It.otf")

    app.info_edit("hhea", [SOURCE_IT], "hhea.run", 300)
    after = _rows(app.info_state("hhea"))[SOURCE_IT]["after"]
    assert after["hhea.run"] == 300
    assert after["hhea.rise"] == recalculated["hhea.rise"]
    assert after["hhea.offset"] == recalculated["hhea.offset"]

    # The run the font has now is an edit too: it is not the recalculated one.
    app.info_edit("hhea", [SOURCE_IT], "hhea.run", font["hhea"].caretSlopeRun)
    after = _rows(app.info_state("hhea"))[SOURCE_IT]["after"]
    assert after["hhea.run"] == font["hhea"].caretSlopeRun != recalculated["hhea.run"]
    assert after["hhea.offset"] == recalculated["hhea.offset"]


def test_a_caret_recalculation_asked_for_stays_when_the_angle_goes_back(
    fonts_folder: Path,
) -> None:
    app = _open(fonts_folder)
    angle = TTFont(fonts_folder / "SourceSans3-It.otf")["post"].italicAngle
    app.info_edit("hhea", [SOURCE_IT], "hhea.run", 0)
    app.info_recalc("hhea", [SOURCE_IT], "hhea.recalc-caret")
    _wait(app, "hhea")
    asked = _rows(app.info_state("hhea"))[SOURCE_IT]["after"]

    app.info_edit("post", [SOURCE_IT], "post.italic-angle", -20)
    app.info_edit("post", [SOURCE_IT], "post.italic-angle", round(angle, 2))
    assert _rows(app.info_state("hhea"))[SOURCE_IT]["after"] == asked


def test_the_caret_recalculation_sets_slope_and_offset_from_the_angle(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    # Not offered alone: it is part of the slope.
    assert app.info_state("hhea")["recalcs"] == []
    assert [r["id"] for r in app.info_state("post")["recalcs"]] == ["post.recalc-slope"]
    app.info_edit("hhea", [SOURCE_IT], "hhea.rise", 1)
    app.info_edit("hhea", [SOURCE_IT], "hhea.run", 0)
    app.info_recalc("hhea", [SOURCE_IT], "hhea.recalc-caret")
    # The values set by hand give way to the recalculation.
    row = _rows(_wait(app, "hhea"))[SOURCE_IT]
    after = row["after"] or row["values"]
    font = TTFont(fonts_folder / "SourceSans3-It.otf")
    upm, angle = font["head"].unitsPerEm, font["post"].italicAngle
    assert after["hhea.rise"] == upm
    assert after["hhea.run"] == round(math.tan(math.radians(-angle)) * upm)
    # How it went: the font has the right caret already, the recalculation changes nothing.
    report = app.info_state("hhea")["report"]
    assert (report["changed"], report["total"], report["failed"]) == (0, 1, 0)


def test_writing_saves_the_fonts_and_the_other_tools_read_them_again(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.fix_check()
    app.info_edit("OS/2", [SOURCE_IT], "os2.vendor", "TEST")
    app.info_edit("OS/2", [SOURCE_IT, SOURCE_REGULAR], "os2.width", 4)
    deadline = time.monotonic() + 60
    while (job := app.fix_state()["job"]) and job["running"]:
        assert time.monotonic() < deadline
        time.sleep(0.05)
    assert app.fix_state()["results"] is not None

    assert app.info_state()["last_write"] is None
    started = time.time()
    app.info_write("OS/2")
    state = _wait(app)
    assert state["report"] == {
        "saved": 2,
        "unchanged": 0,
        "failed": 0,
        "cancelled": False,
        "overwrite": True,
    }
    assert state["edited"] == 0
    rows = _rows(state)
    assert rows[SOURCE_IT]["values"]["os2.vendor"] == "TEST"
    assert rows[SOURCE_REGULAR]["values"]["os2.width"] == 4
    os2 = TTFont(fonts_folder / "SourceSans3-It.otf")["OS/2"]
    assert (os2.achVendID, os2.usWidthClass) == ("TEST", 4)
    fonts = {f["file"]: f for f in app.snapshot()["folder"]["fonts"]}
    assert fonts["SourceSans3-Regular.otf"]["width"] == 4
    # The fonts changed: their last check is dropped, and the next check is only of them.
    fix = app.fix_state()
    assert fix["unchecked"] == [SOURCE_IT, SOURCE_REGULAR]
    assert set(fix["results"]) == {str(PLEX_BOLD)}
    fix = app.fix_check()
    assert fix["job"]["total"] == 2
    while (job := app.fix_state()["job"]) and job["running"]:
        assert time.monotonic() < deadline
        time.sleep(0.05)
    fix = app.fix_state()
    assert fix["unchecked"] == [] and set(fix["results"]) == {str(i) for i in (0, 1, 2)}
    log = [e["text"] for e in app.snapshot()["log"]]
    assert log[-1] == "Fonts written: 2 saved, 0 unchanged, 0 failed"
    # How the write went stays after the next job, until the folder changes.
    app.info_recalc("OS/2", [SOURCE_IT], "os2.recalc-avg-width")
    after = _wait(app)
    assert "saved" not in after["report"]
    last = after["last_write"]
    assert (last["saved"], last["failed"], last["copies"]) == (2, 0, None)
    assert started <= last["at"] <= time.time()


def test_writing_copies_keeps_the_fonts_and_the_edits(fonts_folder: Path, tmp_path: Path) -> None:
    app = _open(fonts_folder)
    app.info_edit("OS/2", [SOURCE_IT], "os2.weight", 300)
    app.info_write("OS/2", str(tmp_path / "out"))
    state = _wait(app)
    assert state["report"]["saved"] == 1
    assert state["last_write"]["copies"] == str(tmp_path / "out")
    assert TTFont(tmp_path / "out" / "SourceSans3-It.otf")["OS/2"].usWeightClass == 300
    assert TTFont(fonts_folder / "SourceSans3-It.otf")["OS/2"].usWeightClass == 400
    assert state["edited"] == 1


def test_a_font_changed_outside_is_read_again(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    assert _rows(app.info_state())[SOURCE_IT]["values"]["os2.weight"] == 400
    font = TTFont(fonts_folder / "SourceSans3-It.otf")
    font["OS/2"].usWeightClass = 500
    font.save(fonts_folder / "SourceSans3-It.otf")
    assert _rows(app.info_state())[SOURCE_IT]["values"]["os2.weight"] == 500


def test_reset_drops_the_edits(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_edit("OS/2", [SOURCE_IT, SOURCE_REGULAR], "os2.weight", 300)
    assert app.info_reset("OS/2", [SOURCE_IT])["edited"] == 1
    assert app.info_reset("OS/2")["edited"] == 0


def test_one_value_goes_back_and_the_other_edits_stay(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_edit("OS/2", [SOURCE_IT, SOURCE_REGULAR], "os2.weight", 300)
    state = app.info_edit("OS/2", [SOURCE_IT], "os2.vendor", "TEST")
    # The values that have an edit of their own are told, font by font.
    assert _rows(state)[SOURCE_IT]["own"] == ["os2.weight", "os2.vendor"]
    assert _rows(state)[PLEX_BOLD]["own"] == []
    state = app.info_reset_value("OS/2", [SOURCE_IT], "os2.weight")
    rows = _rows(state)
    assert rows[SOURCE_IT]["own"] == ["os2.vendor"]
    assert rows[SOURCE_IT]["after"]["os2.weight"] == rows[SOURCE_IT]["values"]["os2.weight"]
    assert rows[SOURCE_IT]["after"]["os2.vendor"] == "TEST"
    assert rows[SOURCE_REGULAR]["after"]["os2.weight"] == 300
    # The last edit of a font: the font has none left.
    assert app.info_reset_value("OS/2", [SOURCE_IT], "os2.vendor")["pending"] == 1

    with pytest.raises(ValueError, match="Unknown value"):
        app.info_reset_value("OS/2", [SOURCE_IT], "os2.nothing")
    with pytest.raises(ValueError, match="another edit"):
        app.info_reset_value("OS/2", [SOURCE_IT], "os2.width")


def test_the_angle_goes_back_with_its_caret_and_a_recalculation_alone(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_edit("post", [SOURCE_IT], "post.italic-angle", -20)
    # The caret follows the angle: it has no edit of its own to take back.
    assert _rows(app.info_state("hhea"))[SOURCE_IT]["own"] == []
    with pytest.raises(ValueError, match="another edit"):
        app.info_reset_value("hhea", [SOURCE_IT], "hhea.run")
    assert app.info_reset_value("post", [SOURCE_IT], "post.italic-angle")["pending"] == 0

    # A value that is only recalculated: its recalculation goes back.
    font = TTFont(fonts_folder / "SourceSans3-It.otf")
    font["OS/2"].sxHeight += 10
    font.save(fonts_folder / "SourceSans3-It.otf")
    app = _open(fonts_folder)
    app.info_recalc("OS/2", [SOURCE_IT], "os2.recalc-x-height")
    state = _wait(app)
    assert (state["pending"], _rows(state)[SOURCE_IT]["own"]) == (1, ["os2.x-height"])
    assert app.info_reset_value("OS/2", [SOURCE_IT], "os2.x-height")["pending"] == 0


def test_undo_and_redo_go_through_every_kind_of_edit(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_edit("OS/2", [SOURCE_IT, SOURCE_REGULAR], "os2.weight", 300)
    app.info_edit("OS/2", [SOURCE_IT], "os2.vendor", "TEST")
    app.info_command("name", [SOURCE_IT], "name.set-name", {"name_id": 19, "name_string": "A"})
    state = app.info_reset("OS/2", [SOURCE_IT])
    assert state["undo"] == {"kind": "reset", "fonts": 1}
    assert _rows(state)[SOURCE_IT]["after"] is None

    # Back, one step at a time: Reset, the command, the vendor, the weight.
    state = app.info_undo("OS/2")
    assert _rows(state)[SOURCE_IT]["after"]["os2.vendor"] == "TEST"
    assert app.info_state("name")["rows"][SOURCE_IT]["changes"] == 1
    assert state["undo"] == {"kind": "command", "title": "Sample text: “A”", "fonts": 1}
    state = app.info_undo("OS/2")
    assert app.info_state("name")["rows"][SOURCE_IT]["changes"] == 0
    assert state["undo"] == {"kind": "set", "key": "os2.vendor", "fonts": 1}
    state = app.info_undo("OS/2")
    assert _rows(state)[SOURCE_IT]["after"]["os2.vendor"] != "TEST"
    assert _rows(state)[SOURCE_IT]["after"]["os2.weight"] == 300
    state = app.info_undo("OS/2")
    assert (state["pending"], state["undo"]) == (0, None)
    assert state["redo"] == {"kind": "set", "key": "os2.weight", "fonts": 2}

    # Forward again, then a new edit: what was taken back after it is gone.
    state = app.info_redo("OS/2")
    assert _rows(state)[SOURCE_REGULAR]["after"]["os2.weight"] == 300
    state = app.info_edit("OS/2", [SOURCE_IT], "os2.width", 4)
    assert state["redo"] is None
    # An edit that changes nothing is not a step.
    state = app.info_edit("OS/2", [PLEX_BOLD], "os2.weight", 700)
    assert state["undo"] == {"kind": "set", "key": "os2.width", "fonts": 1}


def test_a_recalculation_is_one_step_of_undo(fonts_folder: Path) -> None:
    font = TTFont(fonts_folder / "SourceSans3-It.otf")
    font["OS/2"].sxHeight += 10
    font.save(fonts_folder / "SourceSans3-It.otf")
    app = _open(fonts_folder)
    app.info_recalc("OS/2", [], "os2.recalc-x-height")
    state = _wait(app)
    assert state["undo"] == {"kind": "recalc", "title": "x-height (sxHeight)", "fonts": 1}
    assert app.info_undo("OS/2")["pending"] == 0
    assert app.info_redo("OS/2")["pending"] == 1


def test_the_edits_that_wait_are_listed_and_taken_back_one_by_one(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    assert app.info_changes() == []
    app.info_edit("OS/2", [SOURCE_IT, SOURCE_REGULAR], "os2.weight", 300)
    app.info_edit("OS/2", [PLEX_BOLD], "os2.weight", 650)
    app.info_edit("post", [SOURCE_IT], "post.italic-angle", -20)
    app.info_command("name", [], "name.find-replace", {"old_string": "Sans", "new_string": "S"})
    app.info_command("name", [SOURCE_IT], "name.set-name", {"name_id": 19, "name_string": "A"})
    lines = app.info_changes()
    assert [(c["id"], c["kind"], c["fonts"]) for c in lines] == [
        ("set:os2.weight", "set", [PLEX_BOLD, SOURCE_IT, SOURCE_REGULAR]),
        ("set:post.italic-angle", "set", [SOURCE_IT]),
        # The caret that follows the angle has no line: the commands, in their order.
        (lines[2]["id"], "command", [PLEX_BOLD, SOURCE_IT, SOURCE_REGULAR]),
        (lines[3]["id"], "command", [SOURCE_IT]),
    ]
    # The fonts don't get the same weight; the angle is one value.
    assert (lines[0]["title"], lines[0]["value"]) == (info.COLUMNS["os2.weight"].name, None)
    assert lines[1]["value"] == -20.0
    assert [c["title"] for c in lines[2:]] == ["Replace “Sans” with “S”", "Sample text: “A”"]

    # One command goes, from one font: the one after it stays.
    state = app.info_drop_change("name", lines[2]["id"], [SOURCE_IT])
    assert state["undo"] == {
        "kind": "drop",
        "change": "command",
        "title": "Replace “Sans” with “S”",
        "fonts": 1,
    }
    assert app.info_changes()[2]["fonts"] == [PLEX_BOLD, SOURCE_REGULAR]
    assert _records_after(app, SOURCE_IT, 19) == "A"
    # A value goes from every font that has it; the angle takes its caret with it.
    state = app.info_drop_change("OS/2", "set:os2.weight")
    assert state["undo"] == {
        "kind": "drop",
        "change": "set",
        "title": lines[0]["title"],
        "key": "os2.weight",
        "fonts": 3,
    }
    app.info_drop_change("post", "set:post.italic-angle")
    assert [c["kind"] for c in app.info_changes()] == ["command", "command"]
    assert _rows(app.info_state("hhea"))[SOURCE_IT]["after"] is not None
    assert not _rows(app.info_state("hhea"))[SOURCE_IT]["own"]
    with pytest.raises(ValueError, match="no longer there"):
        app.info_drop_change("OS/2", "set:os2.weight")
    # And Undo puts a dropped line back.
    app.info_undo("OS/2")
    assert app.info_changes()[0]["id"] == "set:post.italic-angle"


def _records_after(app: Api, font_id: int, name_id: int) -> str | None:
    records = app.info_state("name", font_id)["records"]
    return next(
        (r["after"] for r in records if r["name_id"] == name_id and r["status"] != "deleted"), None
    )


def test_nothing_is_written_while_another_tool_writes(
    fonts_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    app = _open(fonts_folder)
    with pytest.raises(ValueError, match="Nothing to write"):
        app.info_write("OS/2")
    app.info_edit("OS/2", [SOURCE_IT], "os2.weight", 300)
    monkeypatch.setattr(app, "_fix_job", SimpleNamespace(finished=False))
    with pytest.raises(RuntimeError, match="Wait for the running check"):
        app.info_write("OS/2")
    monkeypatch.setattr(app, "_fix_job", None)
    # And the other tools wait for the write.
    monkeypatch.setattr(app, "_info_job", SimpleNamespace(finished=False))
    with pytest.raises(RuntimeError, match="Wait for the fonts"):
        app.fix_apply(["fix.monospace"], [SOURCE_IT])
    with pytest.raises(RuntimeError, match="Wait for the fonts"):
        app.naming("write", [None, [SOURCE_IT]])


def test_the_operations_run_in_order() -> None:
    edits = FontEdits(
        params={"os2.set-attrs": {"x_height": 500}, "os2.upgrade": {"target_version": 4}},
        recalcs={"os2.recalc-avg-width": 500},
    )
    assert [op for op, _ in edits.calls()] == [
        "os2.upgrade",
        "os2.recalc-avg-width",
        "os2.set-attrs",
    ]


def _old_os2(path: Path, version: int) -> None:
    font = TTFont(path)
    font["OS/2"].version = version
    font.save(path)


def test_a_value_upgrades_the_os2_table_that_lacks_it(fonts_folder: Path) -> None:
    path = sorted(fonts_folder.iterdir())[SOURCE_IT]
    _old_os2(path, 3)
    app = _open(fonts_folder)
    row = _rows(app.info_edit("OS/2", [SOURCE_IT], "os2.oblique", True))[SOURCE_IT]
    assert not row["error"]
    assert (row["after"]["os2.oblique"], row["after"]["os2.version"]) == (True, info.NEW_OS2)
    assert any("from version 3 to 4" in m for m in row["messages"])
    # Taken back, the table stays as it is.
    app.info_reset_value("OS/2", [SOURCE_IT], "os2.oblique")
    assert app.info_state("OS/2")["pending"] == 0
    app.info_edit("OS/2", [SOURCE_IT], "os2.oblique", True)
    app.info_write("OS/2")
    _wait(app)
    assert TTFont(path)["OS/2"].version == info.NEW_OS2


def test_a_value_the_os2_table_has_does_not_upgrade_it(fonts_folder: Path) -> None:
    _old_os2(sorted(fonts_folder.iterdir())[SOURCE_IT], 3)
    app = _open(fonts_folder)
    row = _rows(app.info_edit("OS/2", [SOURCE_IT], "os2.x-height", 400))[SOURCE_IT]
    assert (row["after"]["os2.x-height"], row["after"]["os2.version"]) == (400, 3)


def _slope(app: Api, font_id: int) -> tuple[Any, ...]:
    """Angle, caret, Italic (OS/2 and head) and style name of a font after its edits."""

    def row(tab: str) -> Any:
        return _rows(app.info_state(tab))[font_id]

    def values(tab: str) -> Any:
        return row(tab)["after"] or row(tab)["values"]

    caret = tuple(values("hhea")[k] for k in ("hhea.rise", "hhea.run", "hhea.offset"))
    italic = values("OS/2")["os2.italic"], values("head")["head.italic"]
    return values("post")["post.italic-angle"], caret, italic, row("name")["names"]["2"]["after"]


def test_the_slope_is_measured_on_the_glyphs_in_one_step(fonts_folder: Path) -> None:
    path = fonts_folder / "SourceSans3-It.otf"
    font = TTFont(path)
    # A slanted font that says it is upright and Regular, everywhere.
    font["post"].italicAngle = 0
    font["hhea"].caretSlopeRise, font["hhea"].caretSlopeRun = 1, 0
    font["hhea"].caretOffset = 0
    font["OS/2"].fsSelection = 0x40
    font["head"].macStyle = 0
    for record in font["name"].names:
        if record.nameID == 2:
            record.string = "Regular"
    font.save(path)
    app = _open(fonts_folder)
    before = _slope(app, SOURCE_IT)
    state = app.info_recalc("post", [SOURCE_IT], "post.recalc-slope")
    assert state["outcome"] == {"changed": 1, "total": 1, "failed": 0, "upright": 0}
    angle, (rise, run, offset), italic, style = _slope(app, SOURCE_IT)
    assert angle == -11.3
    assert (rise, run) == (1000, round(math.tan(math.radians(11.3)) * 1000))
    assert offset < 0
    assert (italic, style) == ((True, True), "Italic")
    app.info_undo("post")
    assert _slope(app, SOURCE_IT) == before
    assert app.info_state("post")["undo"] is None

    app.info_redo("post")
    app.info_write("post")
    _wait(app)
    font = TTFont(path)
    assert font["post"].italicAngle == pytest.approx(-11.3, abs=0.001)
    assert font["hhea"].caretSlopeRun == run
    assert font["OS/2"].fsSelection & 0x41 == 1


def test_the_slope_of_a_right_font_stays(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    # -11 declared, -11.25 measured: the declared one is right.
    angle = _slope(app, SOURCE_IT)[0]
    app.info_recalc("post", [SOURCE_IT], "post.recalc-slope")
    assert _slope(app, SOURCE_IT)[0] == angle
    state = app.info_recalc("post", [SOURCE_IT], "post.recalc-slope")
    assert state["outcome"]["changed"] == 0
    # What changes nothing is no step of Undo.
    app = _open(fonts_folder)
    if app.info_recalc("post", [SOURCE_IT], "post.recalc-slope")["outcome"]["changed"] == 0:
        assert app.info_state("post")["undo"] is None


def test_the_slope_never_turns_italic_off(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    regular = next(
        i
        for i, r in enumerate(app.info_state("post")["rows"])
        if r["values"] and r["values"]["post.italic-angle"] == 0 and _measurable(app, i)
    )
    app.info_edit("OS/2", [regular], "os2.italic", True)
    app.info_edit("post", [regular], "post.italic-angle", -9)
    state = app.info_recalc("post", [regular], "post.recalc-slope")
    assert state["outcome"]["upright"] == 1
    angle, caret, italic, _ = _slope(app, regular)
    assert (angle, caret, italic) == (0, (1, 0, 0), (True, True))


def _measurable(app: Api, font_id: int) -> bool:
    assert app._workspace is not None
    return 0x48 in TTFont(app._workspace.fonts[font_id].path).getBestCmap()


def test_a_whole_number_fits_its_field() -> None:
    """Over 16 bits the font could not be saved: it is refused when it is typed."""
    for tab in info.TABS:
        for column in info.TABS[tab]:
            if column.op and column.kind == "int":
                least, most = info.limits(column)
                assert least is not None and most is not None, column.key
                with pytest.raises(ValueError):
                    info.check_value(column, int(most) + 1)
                assert info.check_value(column, most) == most
