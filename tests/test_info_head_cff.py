"""The head values (only shown) and the CFF ones (the ftcli cff commands as edits)."""

import time
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.constants import TOP_DICT_NAMES

from font_things import cff_names
from font_things.api import Api

# The fonts of ``fonts_folder``, by id (sorted by file name).
PLEX_BOLD, SOURCE_IT, SOURCE_REGULAR = 0, 1, 2


def _open(folder: Path) -> Api:
    app = Api(str(folder))
    app.initial()
    return app


def _rows(state: dict[str, Any]) -> dict[int, dict[str, Any]]:
    return {r["id"]: r for r in state["rows"]}


def _after(state: dict[str, Any], font_id: int, key: str) -> Any:
    row = _rows(state)[font_id]
    return (row["after"] or row["values"])[key]


def _write(app: Api, tab: str) -> dict[str, Any]:
    app.info_write(tab)
    deadline = time.monotonic() + 60
    while (state := app.info_state(tab))["job"]["running"]:
        assert time.monotonic() < deadline, "the write did not finish"
        time.sleep(0.05)
    return state


def _cff_names(path: Path) -> tuple[str, dict[str, Any]]:
    cff = TTFont(path)["CFF "].cff
    top = cff.topDictIndex[0]
    return cff.fontNames[0], {
        a: getattr(top, a, None) for a in ("FullName", "FamilyName", "Notice")
    }


def test_head_is_shown_with_the_changes_of_the_other_tabs(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    state = app.info_state("head")
    italic = _rows(state)[SOURCE_IT]["values"]
    assert (italic["head.revision"], italic["head.upm"]) == ("3.052", 1000)
    assert (italic["head.italic"], italic["head.bold"]) == (True, False)
    assert italic["head.created"].startswith("2023-")
    assert {c["key"] for c in state["columns"] if c["editable"] and c["table"]} == {
        "head.bold",
        "head.italic",
    }
    with pytest.raises(ValueError, match="only shown"):
        app.info_edit("head", [SOURCE_IT], "head.upm", 2048)

    # Bold in OS/2 sets macStyle too.
    app.info_edit("OS/2", [SOURCE_IT], "os2.bold", True)
    state = app.info_state("head")
    assert _after(state, SOURCE_IT, "head.bold") is True
    assert state["edited"] == 1
    # The same edit: taken back from head.
    assert app.info_edit("head", [SOURCE_IT], "head.bold", False)["edited"] == 0


def test_bold_and_italic_set_in_head_go_to_os2_too(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_edit("head", [SOURCE_REGULAR], "head.italic", True)
    os2 = app.info_state("OS/2")
    assert (
        _after(os2, SOURCE_REGULAR, "os2.italic"),
        _after(os2, SOURCE_REGULAR, "os2.regular"),
    ) == (
        True,
        False,
    )
    state = _write(app, "head")
    assert state["report"]["saved"] == 1
    font = TTFont(fonts_folder / "SourceSans3-Regular.otf")
    assert (font["head"].macStyle & 2, font["OS/2"].fsSelection & 1) == (2, 1)


def test_the_cff_names_are_read(fonts_folder: Path) -> None:
    state = _open(fonts_folder).info_state("CFF")
    rows = _rows(state)
    italic = rows[SOURCE_IT]["values"]
    assert italic["cff.font-name"] == "SourceSans3-It"
    assert (italic["cff.family-name"], italic["cff.full-name"]) == ("Source Sans 3", None)
    # A TrueType font has no CFF table.
    assert set(rows[PLEX_BOLD]["values"].values()) == {None}
    menus = state["menus"]
    assert [m["title"] for m in menus["delete"]][:2] == ["Full name", "Family name"]
    assert menus["delete"][0]["preset"] == {"full_name": True}
    assert set(menus["others"]) == {"cff.find-replace"}
    assert {k.replace("_", "-"): v for k, v in cff_names.TOP_DICT.items()} == TOP_DICT_NAMES


def test_an_edit_is_a_set_names_command(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    state = app.info_edit("CFF", [SOURCE_IT], "cff.full-name", "Source Sans 3 Italic")
    assert _after(state, SOURCE_IT, "cff.full-name") == "Source Sans 3 Italic"
    assert state["edited"] == 1
    assert state["undo"] == {"kind": "command", "title": "Set Full name (CFF)", "fonts": 1}
    with pytest.raises(ValueError, match="PostScript name has 1 to 63"):
        app.info_edit("CFF", [SOURCE_IT], "cff.font-name", "Source Sans")
    with pytest.raises(ValueError, match="can't be empty: the font needs it"):
        app.info_edit("CFF", [SOURCE_IT], "cff.font-name", " ")
    assert app.info_undo("CFF")["edited"] == 0


def test_a_name_emptied_is_deleted(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    state = app.info_edit("CFF", [SOURCE_REGULAR], "cff.weight", " ")
    assert _after(state, SOURCE_REGULAR, "cff.weight") is None
    assert state["undo"] == {"kind": "command", "title": "Delete Weight (CFF)", "fonts": 1}
    columns = {c["key"]: c["deletable"] for c in state["columns"]}
    assert columns == {
        "cff.font-name": False,
        "cff.full-name": True,
        "cff.family-name": True,
        "cff.weight": True,
        "cff.version": True,
        "cff.notice": True,
        "cff.copyright": True,
        "cff.unique-id": True,
    }


def test_the_unique_id_is_set_and_deleted(fonts_folder: Path) -> None:
    path = fonts_folder / "SourceSans3-Regular.otf"
    font = TTFont(path)
    font["CFF "].cff.topDictIndex[0].UniqueID = 4012345
    font.save(path)
    app = _open(fonts_folder)
    state = app.info_state("CFF")
    assert state["rows"][SOURCE_REGULAR]["values"]["cff.unique-id"] == 4012345
    column = next(c for c in state["columns"] if c["key"] == "cff.unique-id")
    assert (column["editable"], column["min"], column["max"]) == (True, 0, 16777215)
    state = app.info_delete("CFF", [SOURCE_REGULAR, SOURCE_IT], "cff.unique-id")
    assert _after(state, SOURCE_REGULAR, "cff.unique-id") is None
    # Only the font that has one changes.
    assert state["edited"] == 1
    assert state["undo"]["title"] == "Delete Unique ID (CFF)"
    with pytest.raises(ValueError, match="can't be deleted"):
        app.info_delete("CFF", [SOURCE_REGULAR], "cff.font-name")
    assert TTFont(path)["CFF "].cff.topDictIndex[0].rawDict.get("UniqueID") == 4012345
    app.info_undo("CFF")

    # Typed: a number, also in a font that has none; emptied, it is deleted.
    state = app.info_edit("CFF", [SOURCE_REGULAR, SOURCE_IT], "cff.unique-id", 123)
    assert _after(state, SOURCE_REGULAR, "cff.unique-id") == 123
    assert _after(state, SOURCE_IT, "cff.unique-id") == 123
    assert state["undo"]["title"] == "Set Unique ID (CFF)"
    for wrong in (-1, 16777216, "abc", 1.5):
        with pytest.raises(ValueError):
            app.info_edit("CFF", [SOURCE_IT], "cff.unique-id", wrong)
    app.info_undo("CFF")
    for empty in (None, "", " "):
        state = app.info_edit("CFF", [SOURCE_REGULAR], "cff.unique-id", empty)
        assert _after(state, SOURCE_REGULAR, "cff.unique-id") is None
        assert state["undo"]["title"] == "Delete Unique ID (CFF)"
        app.info_undo("CFF")

    # Written: a number in the font that had none, none in the one that had it.
    app.info_edit("CFF", [SOURCE_IT], "cff.unique-id", 123)
    app.info_edit("CFF", [SOURCE_REGULAR], "cff.unique-id", None)
    _write(app, "CFF")
    it = TTFont(fonts_folder / "SourceSans3-It.otf")["CFF "].cff.topDictIndex[0]
    assert it.rawDict.get("UniqueID") == 123
    assert "UniqueID" not in TTFont(path)["CFF "].cff.topDictIndex[0].rawDict


def test_find_replace_and_delete_go_to_the_postscript_fonts(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_command("CFF", [], "cff.find-replace", {"old_string": "Source", "new_string": "Sauce"})
    state = app.info_command("CFF", [SOURCE_REGULAR], "cff.del-names", {"notice": True})
    assert (state["edited"], state["pending"]) == (2, 2)
    assert _after(state, SOURCE_IT, "cff.family-name") == "Sauce Sans 3"
    assert _after(state, SOURCE_IT, "cff.font-name") == "SauceSans3-It"
    assert _after(state, SOURCE_REGULAR, "cff.notice") is None
    assert any("differ" in m for m in _rows(state)[SOURCE_IT]["messages"])
    with pytest.raises(ValueError, match="No font with CFF names"):
        app.info_command("CFF", [PLEX_BOLD], "cff.del-names", {"notice": True})

    state = _write(app, "CFF")
    assert state["report"]["saved"] == 2
    assert _cff_names(fonts_folder / "SourceSans3-It.otf")[0] == "SauceSans3-It"
    font_name, names = _cff_names(fonts_folder / "SourceSans3-Regular.otf")
    assert (font_name, names["FamilyName"], names["Notice"]) == (
        "SauceSans3-Regular",
        "Sauce Sans 3",
        None,
    )


def test_cff_commands_that_undo_each_other_change_nothing(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_command("CFF", [], "cff.find-replace", {"old_string": "Source", "new_string": "X"})
    state = app.info_command(
        "CFF", [], "cff.find-replace", {"old_string": "X", "new_string": "Source"}
    )
    assert (state["edited"], state["pending"]) == (0, 2)
    # Set a name the font doesn't have, then delete it.
    app.info_edit("CFF", [SOURCE_IT], "cff.full-name", "Source Sans 3 Italic")
    state = app.info_command("CFF", [SOURCE_IT], "cff.del-names", {"full_name": True})
    assert state["edited"] == 0
    with pytest.raises(ValueError, match="the edits change no font"):
        app.info_write("CFF")


def test_a_variable_postscript_font_has_no_cff_names(variable_folder: Path) -> None:
    app = _open(variable_folder)
    state = app.info_command("CFF", [], "cff.del-names", {"notice": True})
    files = {r["id"]: r["file"] for r in state["rows"]}
    assert {files[i] for i in app._info_edits} == {
        "SourceSans3-It.otf",
        "SourceSans3-Regular.otf",
    }
