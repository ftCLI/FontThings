import time
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont

from font_things import info, problems
from font_things.api import Api

PLEX_BOLD, SOURCE_IT, SOURCE_REGULAR = 0, 1, 2

#: A regular font where everything agrees.
GOOD = {
    "os2.bold": False,
    "os2.italic": False,
    "os2.regular": True,
    "os2.oblique": False,
    "head.bold": False,
    "head.italic": False,
    "post.italic-angle": 0.0,
    "hhea.rise": 1,
    "hhea.run": 0,
    "name.2": "Regular",
    "name.6": "Family-Regular",
    "cff.font-name": "Family-Regular",
}


#: The values of an italic that agree: 12° is a run of 213 on 1000.
ITALIC = {
    "name.2": "Bold Italic",
    "post.italic-angle": -12.0,
    "hhea.rise": 1000,
    "hhea.run": 213,
}


def _open(folder: Path) -> Api:
    app = Api(str(folder))
    app.initial()
    return app


def _wait(app: Api) -> dict[str, Any]:
    for _ in range(600):
        state = app.info_state("OS/2")
        if not (state["job"] or {}).get("running"):
            return state
        time.sleep(0.05)
    raise AssertionError("The job did not end.")


def _found(app: Api, font_id: int) -> list[str]:
    return [p["id"] for p in app.info_problems().get(str(font_id), [])]


def _ids(**values: Any) -> list[str]:
    return [p.id for p in problems.find({**GOOD, **values})]


def test_a_font_where_the_values_agree_has_no_problems() -> None:
    assert problems.find(GOOD) == []
    bold_italic = {"os2.bold": True, "os2.italic": True, "os2.regular": False}
    mac = {"head.bold": True, "head.italic": True}
    assert _ids(**bold_italic, **mac, **ITALIC) == []
    # A table the font doesn't have, or a tab not read: its checks are skipped.
    assert problems.find({}) == []
    assert problems.find({"os2.bold": None, "os2.italic": None, "os2.regular": None}) == []


@pytest.mark.parametrize(
    "values, found",
    [
        ({"os2.regular": False}, ["no-style-flag"]),
        ({"os2.bold": True, "head.bold": True, "name.2": "Bold"}, ["regular-with-style"]),
        ({"head.bold": True}, ["mac-style"]),
        ({"name.2": "Regulares"}, ["style-name"]),
        ({"name.2": None}, ["style-name"]),
        ({"name.2": "Bold"}, ["style-and-flags"]),
        ({"post.italic-angle": -12.0}, ["slanted-not-italic"]),
        ({"post.italic-angle": -12.0, "os2.oblique": True}, ["caret-and-angle"]),
        (
            {"post.italic-angle": -12.0, "os2.oblique": True, "hhea.rise": 1000, "hhea.run": 213},
            [],
        ),
        # Within half a degree (11.6°) it is the same slope; an upright caret can have any rise.
        (
            {"post.italic-angle": -12.0, "os2.oblique": True, "hhea.rise": 1000, "hhea.run": 205},
            [],
        ),
        ({"hhea.rise": 1000}, []),
        ({"hhea.rise": 1000, "hhea.run": 213}, ["caret-and-angle"]),
        ({"hhea.rise": 0}, ["caret-and-angle"]),
        ({"hhea.rise": -1}, ["caret-and-angle"]),
        ({"hhea.rise": None, "hhea.run": None}, []),
        (
            {"os2.italic": True, "os2.regular": False, "head.italic": True, "name.2": "Italic"},
            ["italic-not-slanted"],
        ),
        ({"name.6": "Family Regular", "cff.font-name": None}, ["postscript-name"]),
        ({"name.6": None}, ["no-postscript-name"]),
        ({"cff.font-name": "Family-Book"}, ["cff-name"]),
        ({"cff.font-name": None}, []),
        ({"name.records": {"3/1/1033/1": "Family ", "1/0/0/1": "Family"}}, ["name-spaces"]),
        ({"name.records": {"3/1/1033/1": "Family", "3/1/1033/5": None}}, []),
        ({"name.records": {"3/1/1033/25": "A", "3/1/1033/256": "B", "3/1/1033/32767": "C"}}, []),
        ({"name.records": {"3/1/1033/26": "Reserved"}}, ["name-ids"]),
        ({"name.records": {"1/0/0/32768": "Too high"}}, ["name-ids"]),
    ],
)
def test_what_is_found(values: dict[str, Any], found: list[str]) -> None:
    assert _ids(**values) == found
    assert all(p.json()["title"] for p in problems.find({**GOOD, **values}))


def test_a_problem_says_what_is_wrong_and_how_to_fix_it() -> None:
    (problem,) = problems.find({**GOOD, "os2.regular": False})
    assert problem.json() == {
        "id": "no-style-flag",
        "title": "No style flag is on",
        "text": "No style flag is on: a font that is not bold or italic has Regular on.",
        "values": "",
        "keys": ["os2.regular"],
        "fixes": [{"id": "style-flags", "label": "Fix the style flags", "recalc": True}],
    }
    (problem,) = problems.find({**GOOD, "name.2": "Bold"})
    assert problem.text == "Style name is “Bold”, but the flags say Regular."
    assert [f["id"] for f in problem.json()["fixes"]] == ["flags-from-style", "style-from-flags"]
    (problem,) = problems.find({**GOOD, "os2.bold": True, "os2.regular": False, "head.bold": True})
    assert problem.text == "Style name is “Regular”, but Bold is on in the flags."


def test_the_caret_says_how_it_leans() -> None:
    slanted = {"post.italic-angle": -12.0, "os2.oblique": True}
    (problem,) = problems.find({**GOOD, **slanted})
    assert problem.text.startswith("The caret is upright, but the italic angle is -12.")
    assert [f["label"] for f in problem.json()["fixes"]] == ["Recalculate the slope"]
    (problem,) = problems.find({**GOOD, "hhea.rise": 1000, "hhea.run": 213})
    assert problem.text.startswith("The caret leans by -12°, but the italic angle is 0.")


def test_names_with_spaces_at_the_ends_are_named() -> None:
    (problem,) = problems.find({"name.records": {"3/1/1033/1": "Family ", "1/0/0/1": " Family"}})
    assert problem.text == "Family name “ Family” starts or ends with a space."
    assert problem.keys == ("name.1",)
    assert [f["label"] for f in problem.json()["fixes"]] == ["Strip the spaces"]
    records = {"3/1/1033/4": "Family Bold ", "3/1/1033/0": "\tCopyright", "3/1/1033/259": "Alt "}
    (problem,) = problems.find({"name.records": records})
    assert problem.text == ("3 names start or end with a space: Copyright, Full name, Name ID 259.")
    assert problem.keys == ("name.0", "name.4")


def _break_flags(path: Path) -> None:
    """No style flag in fsSelection, and Bold in macStyle only."""
    font = TTFont(path)
    font["OS/2"].fsSelection &= ~0b1100001
    font["head"].macStyle |= 1
    font.save(path)


def test_the_fonts_of_the_folder_have_no_problems(fonts_folder: Path) -> None:
    assert _open(fonts_folder).info_problems() == {}


def test_a_caret_that_is_not_the_angle_is_found_and_fixed(fonts_folder: Path) -> None:
    path = fonts_folder / "SourceSans3-It.otf"
    font = TTFont(path)
    right = (font["hhea"].caretSlopeRise, font["hhea"].caretSlopeRun)
    font["hhea"].caretSlopeRise, font["hhea"].caretSlopeRun = 1, 0
    font.save(path)
    app = _open(fonts_folder)
    assert _found(app, SOURCE_IT) == ["caret-and-angle"]

    app.info_fix("post", [], "slope")
    assert app.info_problems() == {}
    after = app.info_state("hhea")["rows"][SOURCE_IT]["after"]
    assert after["hhea.run"] / after["hhea.rise"] == pytest.approx(right[1] / right[0], abs=0.01)


def test_broken_style_flags_are_found_and_fixed(fonts_folder: Path) -> None:
    _break_flags(fonts_folder / "SourceSans3-Regular.otf")
    app = _open(fonts_folder)
    assert list(app.info_problems()) == [str(SOURCE_REGULAR)]
    assert _found(app, SOURCE_REGULAR) == ["no-style-flag", "mac-style"]

    app.info_fix("OS/2", [], "style-flags")
    state = _wait(app)
    assert state["report"]["changed"] == 1 and state["report"]["total"] == 1
    row = state["rows"][SOURCE_REGULAR]
    assert row["after"]["os2.regular"] is True and "os2.regular" in row["own"]
    # The problems follow the edits that wait.
    assert app.info_problems() == {}
    assert [c["title"] for c in app.info_changes()] == ["Style flags (fsSelection)"]
    app.info_undo("OS/2")
    assert _found(app, SOURCE_REGULAR) == ["no-style-flag", "mac-style"]
    app.info_redo("OS/2")

    app.info_write("OS/2")
    _wait(app)
    font = TTFont(fonts_folder / "SourceSans3-Regular.otf")
    assert font["OS/2"].fsSelection & 0b1100001 == 0b1000000
    assert font["head"].macStyle & 0b11 == 0
    assert app.info_problems() == {}


def test_a_flag_set_by_hand_is_a_fix_too(fonts_folder: Path) -> None:
    _break_flags(fonts_folder / "SourceSans3-Regular.otf")
    app = _open(fonts_folder)
    app.info_edit("OS/2", [SOURCE_REGULAR], "os2.regular", True)
    assert app.info_problems() == {}


def test_style_and_flags_that_differ_are_fixed_either_way(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    # The Style name alone, as before the flags followed it.
    app.info_command(
        "name", [SOURCE_IT], "name.set-name", {"name_id": 2, "name_string": "Bold Italic"}
    )
    assert _found(app, SOURCE_IT) == ["style-and-flags"]

    state = app.info_fix("OS/2", [SOURCE_IT], "flags-from-style")
    assert state["rows"][SOURCE_IT]["after"]["os2.bold"] is True
    assert state["undo"] == {
        "kind": "command",
        "title": "Set the flags as the style name",
        "fonts": 1,
    }
    assert app.info_problems() == {}

    app.info_undo("OS/2")
    app.info_fix("OS/2", [], "style-from-flags")
    names = app.info_state("name")["rows"][SOURCE_IT]["names"]
    assert (names["2"]["after"] or names["2"]["string"]) == "Italic"
    assert app.info_problems() == {} and app.info_state("OS/2")["edited"] == 0

    with pytest.raises(ValueError, match="No font with this problem"):
        app.info_fix("OS/2", [], "style-from-flags")
    with pytest.raises(ValueError, match="Unknown fix"):
        app.info_fix("OS/2", [], "magic")


def test_the_style_follows_a_flag_set_by_hand(fonts_folder: Path) -> None:
    # As the variable italics that come with the Style Regular and the Italic flag on.
    path = fonts_folder / "SourceSans3-It.otf"
    font = TTFont(path)
    for record in font["name"].names:
        if record.nameID == 2:
            record.string = "Regular"
    font.save(path)
    app = _open(fonts_folder)
    assert _found(app, SOURCE_IT) == ["style-and-flags"]

    def style() -> str | None:
        after: str | None = app.info_state("name")["rows"][SOURCE_IT]["names"]["2"]["after"]
        return after

    app.info_edit("OS/2", [SOURCE_IT], "os2.italic", False)
    assert style() == "Regular"
    # Italic on again: the Style follows, in the same step, and nothing is wrong any more.
    state = app.info_edit("OS/2", [SOURCE_IT], "os2.italic", True)
    assert (style(), state["styles"]) == ("Italic", 1)
    assert state["undo"] == {"kind": "set", "key": "os2.italic", "fonts": 1}
    assert app.info_problems() == {}
    app.info_undo("OS/2")
    assert style() == "Regular"
    app.info_redo("OS/2")
    assert style() == "Italic" and app.info_problems() == {}

    app.info_edit("head", [SOURCE_IT], "head.bold", True)
    assert style() == "Bold Italic" and app.info_problems() == {}


def test_the_style_goes_back_with_its_flag(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_edit("OS/2", [SOURCE_REGULAR], "os2.italic", True)
    app.info_edit("OS/2", [SOURCE_REGULAR], "os2.bold", True)

    def style() -> str | None:
        after: str | None = app.info_state("name")["rows"][SOURCE_REGULAR]["names"]["2"]["after"]
        return after

    assert style() == "Bold Italic"
    app.info_reset_value("OS/2", [SOURCE_REGULAR], "os2.italic")
    assert style() == "Bold"
    state = app.info_reset_value("OS/2", [SOURCE_REGULAR], "os2.bold")
    assert style() == "Regular" and state["edited"] == 0 and app.info_changes() == []
    app.info_undo("OS/2")
    assert style() == "Bold"


def test_a_style_that_is_none_of_the_four_does_not_follow(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_command(
        "name", [SOURCE_REGULAR], "name.set-name", {"name_id": 2, "name_string": "Light"}
    )
    state = app.info_edit("OS/2", [SOURCE_REGULAR], "os2.italic", True)
    assert state["styles"] == 0
    names = app.info_state("name")["rows"][SOURCE_REGULAR]["names"]
    assert names["2"]["after"] == "Light"


def test_the_style_is_set_in_the_record_it_is_read_from(fonts_folder: Path) -> None:
    # British English only: no second record in American English next to it.
    path = fonts_folder / "SourceSans3-It.otf"
    font = TTFont(path)
    font["name"].removeNames(nameID=2)
    font["name"].setName("Regular", 2, 3, 1, 0x809)
    font.save(path)
    app = _open(fonts_folder)
    app.info_fix("OS/2", [SOURCE_IT], "style-from-flags")
    records = app.info_state("name", SOURCE_IT)["records"]
    assert [(r["language"], r["after"]) for r in records if r["name_id"] == 2] == [
        ("en-GB", "Italic")
    ]
    assert app.info_problems() == {}


def test_the_cff_name_follows_the_postscript_name(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_command(
        "name", [SOURCE_IT], "name.set-name", {"name_id": 6, "name_string": "SourceSans3-Italic"}
    )
    assert _found(app, SOURCE_IT) == ["cff-name"]
    state = app.info_fix("CFF", [SOURCE_IT], "cff-name")
    assert state["rows"][SOURCE_IT]["after"]["cff.font-name"] == "SourceSans3-Italic"
    assert app.info_problems() == {}


def test_spaces_at_the_ends_of_a_name_are_found_and_stripped(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    # Typed in a command: the name of one font ends with a space, on the platforms it has.
    app.info_command(
        "name", [SOURCE_IT], "name.set-name", {"name_id": 1, "name_string": "Source Sans 3 "}
    )
    assert _found(app, SOURCE_IT) == ["name-spaces"]
    (problem,) = app.info_problems()[str(SOURCE_IT)]
    assert problem["text"] == "Family name “Source Sans 3 ” starts or ends with a space."
    state = app.info_fix("name", [], "strip-names")
    assert app.info_problems() == {}
    assert state["undo"]["title"] == "Strip the spaces"
    app.info_undo("name")
    assert _found(app, SOURCE_IT) == ["name-spaces"]


def _add_names(path: Path, names: dict[int, str], used: int | None = None) -> None:
    """Names with these IDs in the font; ``used``: the one that a stylistic set points to."""
    font = TTFont(path)
    for name_id, text in names.items():
        font["name"].setName(text, name_id, 3, 1, 0x409)
    if used is not None:
        records = font["GSUB"].table.FeatureList.FeatureRecord
        next(r for r in records if r.FeatureTag == "ss01").Feature.FeatureParams.UINameID = used
    font.save(path)


def test_names_with_ids_not_valid_are_found_and_deleted(fonts_folder: Path) -> None:
    files = sorted(fonts_folder.iterdir())
    names = {200: "Webfont 1.0", 55555: "Font Squirrel"}
    _add_names(files[SOURCE_IT], names)
    _add_names(files[SOURCE_REGULAR], names, used=200)
    app = _open(fonts_folder)
    assert _found(app, SOURCE_IT) == _found(app, SOURCE_REGULAR) == ["name-ids"]
    (problem,) = app.info_problems()[str(SOURCE_IT)]
    assert problem["values"] == "200, 55555"
    assert problem["text"].startswith(
        "2 names have an ID that a font can't use: 200 “Webfont 1.0”, 55555 “Font Squirrel”."
    )
    state = app.info_fix("name", [], "delete-names")
    assert state["undo"]["title"] == "Delete these names"
    assert _found(app, SOURCE_IT) == []
    # The name of a stylistic set stays: it is still said, and there is nothing left to delete.
    (problem,) = app.info_problems()[str(SOURCE_REGULAR)]
    assert problem["values"] == "200"
    with pytest.raises(ValueError, match="they stay"):
        app.info_fix("name", [SOURCE_REGULAR], "delete-names")
    # Both fonts in one step.
    app.info_undo("name")
    assert _found(app, SOURCE_IT) == _found(app, SOURCE_REGULAR) == ["name-ids"]


def test_the_values_alone_say_what_differs() -> None:
    found = problems.find(
        {info.ITALIC_ANGLE: -11, "os2.italic": True, "hhea.rise": 1, "hhea.run": 0}
    )
    assert [p.values for p in found] == ["Caret 0°, italic angle -11°"]
    found = problems.find({"name.2": "Bold", "os2.bold": False, "os2.italic": False})
    assert [p.values for p in found] == ["Style name “Bold”, flags Regular"]


def test_the_ribbi_style_is_taken_back_whole(fonts_folder: Path) -> None:
    app = _open(fonts_folder)

    def style() -> str | None:
        after: str | None = app.info_state("name")["rows"][SOURCE_REGULAR]["names"]["2"]["after"]
        return after

    app.info_style("name", [SOURCE_REGULAR], "Bold Italic", None)
    state = app.info_reset_value("OS/2", [SOURCE_REGULAR], info.RIBBI)
    row = state["rows"][SOURCE_REGULAR]
    after = row["after"] or row["values"]
    assert [after[k] for k in ("os2.bold", "os2.italic", "os2.regular")] == [False, False, True]
    assert style() == "Regular"
    assert state["undo"]["key"] == info.RIBBI
    app.info_undo("OS/2")
    assert style() == "Bold Italic"
