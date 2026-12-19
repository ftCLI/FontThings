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
    with pytest.raises(ValueError, match="use Delete"):
        app.info_edit("CFF", [SOURCE_IT], "cff.weight", " ")
    with pytest.raises(ValueError, match="only shown"):
        app.info_edit("CFF", [SOURCE_IT], "cff.unique-id", 1)
    assert app.info_undo("CFF")["edited"] == 0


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
