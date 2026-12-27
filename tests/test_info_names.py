"""The names of the fonts: the records of each font, and the ftcli name commands as edits."""

import time
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont

from font_things.api import Api

# The fonts of ``fonts_folder``, by id (sorted by file name).
PLEX_BOLD, SOURCE_IT, SOURCE_REGULAR = 0, 1, 2


def _open(folder: Path) -> Api:
    app = Api(str(folder))
    app.initial()
    return app


def _records(state: dict[str, Any]) -> dict[tuple[int, str], dict[str, Any]]:
    """The records of the font in focus, by name ID and platform."""
    return {(r["name_id"], r["platform"]): r for r in state["records"]}


def _write(app: Api) -> dict[str, Any]:
    app.info_write("name")
    deadline = time.monotonic() + 60
    while (state := app.info_state("name"))["job"]["running"]:
        assert time.monotonic() < deadline, "the write did not finish"
        time.sleep(0.05)
    return state


def test_the_records_of_the_font_in_focus_are_listed(fonts_folder: Path) -> None:
    state = _open(fonts_folder).info_state("name", SOURCE_IT)
    assert [t["id"] for t in state["tabs"] if t["built"]][0] == "name"
    assert state["focus"] == SOURCE_IT
    family = _records(state)[(1, "Windows")]
    assert family["name"] == "Family name"
    assert (family["language"], family["string"], family["status"]) == ("en", "Source Sans 3", "")
    assert family["set"] == {"name_id": 1, "platform_id": 3, "language_string": "en"}
    assert [r["name_id"] for r in state["records"]] == sorted(
        r["name_id"] for r in state["records"]
    )
    # Only the font in focus has its records in the state.
    assert all(r["values"] == {} and r["after"] is None for r in state["rows"])
    assert {m["id"] for m in state["menus"]["build"]} >= {"name.build-full-name"}


def test_a_command_waits_and_shows_the_records_after_it(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_command(
        "name",
        [],
        "name.find-replace",
        {"old_string": "Source", "new_string": "Sauce", "name_ids": [1, 4]},
    )
    state = app.info_state("name", SOURCE_REGULAR)
    assert {r["id"]: r["changes"] for r in state["rows"]} == {
        PLEX_BOLD: 0,
        SOURCE_IT: 2,
        SOURCE_REGULAR: 2,
    }
    family = _records(state)[(1, "Windows")]
    assert (family["string"], family["after"], family["status"]) == (
        "Source Sans 3",
        "Sauce Sans 3",
        "changed",
    )
    # Nothing is written yet.
    assert TTFont(fonts_folder / "SourceSans3-Regular.otf")["name"].getDebugName(1) == (
        "Source Sans 3"
    )


def test_records_are_set_added_and_deleted_and_written_once(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    record = _records(app.info_state("name", SOURCE_IT))[(3, "Windows")]
    app.info_command("name", [SOURCE_IT], "name.del-names", record["remove"])
    app.info_command(
        "name", [SOURCE_IT], "name.set-name", {"name_id": 19, "name_string": "Hamburgefonstiv"}
    )
    family = _records(app.info_state("name", SOURCE_IT))[(1, "Windows")]
    app.info_command(
        "name", [SOURCE_IT], "name.set-name", {**family["set"], "name_string": "Sauce"}
    )

    records = _records(app.info_state("name", SOURCE_IT))
    assert records[(3, "Windows")]["status"] == "deleted"
    assert (records[(19, "Windows")]["status"], records[(19, "Windows")]["after"]) == (
        "added",
        "Hamburgefonstiv",
    )
    assert records[(1, "Windows")]["after"] == "Sauce"

    state = _write(app)
    assert state["report"]["saved"] == 1
    name = TTFont(fonts_folder / "SourceSans3-It.otf")["name"]
    assert name.getName(3, 3, 1, 0x409) is None
    assert name.getDebugName(19) == "Hamburgefonstiv"
    assert name.getDebugName(1) == "Sauce"
    assert not _records(app.info_state("name", SOURCE_IT))[(1, "Windows")]["status"]


def test_undo_takes_back_the_last_command_from_all_its_fonts(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    assert app.info_state("name")["undo"] is None
    app.info_command("name", [SOURCE_IT], "name.set-name", {"name_id": 19, "name_string": "One"})
    app.info_command("name", [], "name.find-replace", {"old_string": "Sans", "new_string": "Sauce"})
    app.info_command(
        "name", [SOURCE_IT, SOURCE_REGULAR], "name.set-name", {"name_id": 19, "name_string": "Two"}
    )
    assert _records(app.info_state("name", SOURCE_IT))[(19, "Windows")]["after"] == "Two"

    state = app.info_undo("name")
    assert state["undo"] == {"kind": "command", "title": "Replace “Sans” with “Sauce”", "fonts": 3}
    assert state["redo"] == {"kind": "command", "title": "Sample text: “Two”", "fonts": 2}
    assert _records(app.info_state("name", SOURCE_IT))[(19, "Windows")]["after"] == "One"
    assert (19, "Windows") not in _records(app.info_state("name", SOURCE_REGULAR))
    app.info_undo("name")
    app.info_undo("name")
    assert app.info_state("name")["undo"] is None
    assert app.info_state("name")["edited"] == 0
    with pytest.raises(ValueError, match="Nothing to undo"):
        app.info_undo("name")
    # Redo makes the three commands again, in their order.
    for _ in range(3):
        app.info_redo("name")
    assert _records(app.info_state("name", SOURCE_IT))[(19, "Windows")]["after"] == "Two"
    with pytest.raises(ValueError, match="Nothing to redo"):
        app.info_redo("name")


def test_the_options_are_checked_by_the_command(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    with pytest.raises(ValueError, match="Find: a value is required"):
        app.info_command("name", [], "name.find-replace", {"old_string": "", "new_string": "x"})
    with pytest.raises(ValueError, match="Unknown command"):
        app.info_command("name", [], "os2.set-attrs", {})
    with pytest.raises(ValueError):
        app.info_command(
            "name", [], "name.set-name", {"name_id": 1, "name_string": "x", "platform_id": 2}
        )
    # An empty new string removes the old one.
    app.info_command("name", [], "name.find-replace", {"old_string": " 3", "new_string": ""})
    family = _records(app.info_state("name", SOURCE_IT))[(1, "Windows")]
    assert family["after"] == "Source Sans"


def test_the_names_are_built_after_the_values_of_the_other_tabs(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_edit("OS/2", [SOURCE_REGULAR], "os2.vendor", "TEST")
    app.info_command("name", [SOURCE_REGULAR], "name.build-unique-id")
    unique = _records(app.info_state("name", SOURCE_REGULAR))[(3, "Windows")]["after"]
    assert ";TEST;" in unique


def test_a_command_stays_only_in_the_fonts_it_changes(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    state = app.info_command("name", [], "name.strip-names")
    assert state["outcome"] == {"changed": 0, "total": 3}
    assert (state["edited"], state["pending"], state["undo"]) == (0, 0, None)
    with pytest.raises(ValueError, match="Nothing to undo"):
        app.info_undo("name")

    # Two of three fonts have the string: the third one keeps no edit.
    state = app.info_command(
        "name", [], "name.find-replace", {"old_string": "Source", "new_string": "Sauce"}
    )
    assert state["outcome"] == {"changed": 2, "total": 3}
    assert (state["edited"], state["pending"]) == (2, 2)
    assert state["undo"] == {
        "kind": "command",
        "title": "Replace “Source” with “Sauce”",
        "fonts": 2,
    }
    assert app.info_undo("name")["pending"] == 0


def test_commands_that_change_nothing_are_not_counted_or_written(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    # Each of the two changes the font, and together they leave it as it is.
    app.info_command(
        "name", [SOURCE_IT], "name.set-name", {"name_id": 19, "name_string": "Hamburgefonstiv"}
    )
    app.info_command("name", [SOURCE_IT], "name.del-names", {"name_ids": [19]})
    app.info_command("name", [], "name.strip-names")
    state = app.info_state("name", SOURCE_IT)
    assert (state["edited"], state["pending"]) == (0, 1)
    assert not any(r["modified"] for r in state["rows"])
    with pytest.raises(ValueError, match="the edits change no font"):
        app.info_write("name")

    # One font that changes: only that one is written, the edits of the others are done.
    app.info_command(
        "name", [SOURCE_REGULAR], "name.set-name", {"name_id": 19, "name_string": "Sauce"}
    )
    state = app.info_state("name")
    assert (state["edited"], state["pending"]) == (1, 2)
    italic = (fonts_folder / "SourceSans3-It.otf").stat().st_mtime_ns
    state = _write(app)
    assert state["job"]["total"] == 1
    assert (state["report"]["saved"], state["report"]["unchanged"]) == (1, 1)
    # The edits are written: Undo takes back the write, of the font it changed.
    assert (state["edited"], state["pending"]) == (0, 0)
    assert state["undo"] == {"kind": "write", "title": "Fonts: edits on 1 font", "fonts": 1}
    assert (fonts_folder / "SourceSans3-It.otf").stat().st_mtime_ns == italic
    assert TTFont(fonts_folder / "SourceSans3-Regular.otf")["name"].getDebugName(19) == "Sauce"


def test_a_command_says_how_many_fonts_it_changes(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    app.info_state("name")
    state = app.info_command("name", [], "name.strip-names")
    assert state["outcome"] == {"changed": 0, "total": 3}

    state = app.info_command(
        "name", [SOURCE_IT, SOURCE_REGULAR], "name.set-name", {"name_id": 19, "name_string": "A"}
    )
    assert state["outcome"] == {"changed": 2, "total": 2}
    # The same again changes nothing more, in fonts that already have edits.
    state = app.info_command(
        "name", [SOURCE_IT, PLEX_BOLD], "name.set-name", {"name_id": 19, "name_string": "A"}
    )
    assert state["outcome"] == {"changed": 1, "total": 2}


def test_the_name_ids_of_the_fonts_from_256_on_include_those_the_edits_add(
    fonts_folder: Path,
) -> None:
    app = _open(fonts_folder)
    own = {
        r.nameID
        for i, f in ((PLEX_BOLD, "IBMPlexSans-Bold.ttf"), (SOURCE_IT, "SourceSans3-It.otf"))
        for r in TTFont(fonts_folder / f)["name"].names
        if r.nameID >= 256
    }
    found = app.info_name_ids([PLEX_BOLD, SOURCE_IT])
    assert {int(k) for k in found} == own
    assert all(isinstance(v, str) for v in found.values())

    app.info_command(
        "name", [SOURCE_IT], "name.set-name", {"name_id": 300, "name_string": "Three hundred"}
    )
    assert app.info_name_ids([SOURCE_IT])["300"] == "Three hundred"
    assert "300" not in app.info_name_ids([PLEX_BOLD])


def test_the_main_names_of_every_font_are_in_the_rows(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    names = {r["id"]: r["names"] for r in app.info_state("name")["rows"]}
    # Those of the font, then the ones of Info and license.
    credits = {"0", "7", "8", "9", "10", "11", "12", "13", "14"}
    assert set(names[SOURCE_IT]) == {"1", "2", "4", "6", "16", "17"} | credits
    family = names[SOURCE_IT]["1"]
    assert family == {"string": "Source Sans 3", "after": "Source Sans 3", "set": {"name_id": 1}}
    assert names[SOURCE_IT]["2"]["string"] == "Italic"
    # A name the font doesn't have is empty, and can be set.
    assert names[SOURCE_IT]["16"] == {"string": None, "after": None, "set": {"name_id": 16}}

    app.info_command(
        "name", [SOURCE_IT, SOURCE_REGULAR], "name.set-name", {**family["set"], "name_string": "S"}
    )
    assert app.info_state("name")["undo"]["title"] == "Family name: “S”"
    # The line of the change says which value of the table it is.
    assert [(c["title"], c.get("keys")) for c in app.info_changes()] == [
        ("Family name: “S”", ["name.1"])
    ]
    app.info_command("name", [SOURCE_IT], "name.del-names", {"name_ids": [4]})
    names = {r["id"]: r["names"] for r in app.info_state("name")["rows"]}
    assert (names[SOURCE_IT]["1"]["string"], names[SOURCE_IT]["1"]["after"]) == (
        "Source Sans 3",
        "S",
    )
    assert names[SOURCE_REGULAR]["1"]["after"] == "S"
    assert names[PLEX_BOLD]["1"]["after"] == names[PLEX_BOLD]["1"]["string"]
    assert names[SOURCE_IT]["4"]["string"] and names[SOURCE_IT]["4"]["after"] is None


def test_a_main_name_is_set_on_the_platforms_the_font_has(fonts_folder: Path) -> None:
    path = fonts_folder / "SourceSans3-It.otf"
    font = TTFont(path)
    font["name"].setName("Source Sans 3", 1, 1, 0, 0)
    font.save(path)
    app = _open(fonts_folder)
    family = app.info_state("name", SOURCE_IT)["rows"][SOURCE_IT]["names"]["1"]
    app.info_command("name", [SOURCE_IT], "name.set-name", {**family["set"], "name_string": "S"})
    records = app.info_state("name", SOURCE_IT)["records"]
    assert {r["platform"]: r["after"] for r in records if r["name_id"] == 1} == {
        "Macintosh": "S",
        "Windows": "S",
    }


def test_a_name_set_again_is_one_edit(fonts_folder: Path) -> None:
    app = _open(fonts_folder)
    style = app.info_state("name", SOURCE_IT)["rows"][SOURCE_IT]["names"]["2"]
    assert style["string"] == "Italic"

    def set_style(value: str) -> None:
        app.info_command(
            "name", [SOURCE_IT], "name.set-name", {**style["set"], "name_string": value}
        )

    set_style("Bold")
    set_style("Bold Italic")
    # The second one takes the place of the first: one line in the changes.
    assert [c["title"] for c in app.info_changes()] == ["Style name: “Bold Italic”"]
    assert app.info_state("name", SOURCE_IT)["rows"][SOURCE_IT]["names"]["2"]["after"] == (
        "Bold Italic"
    )
    # Back to what the font has: nothing waits, and Undo still goes back one step.
    set_style("Italic")
    assert app.info_changes() == []
    assert app.info_state("name")["edited"] == 0
    app.info_undo("name")
    assert [c["title"] for c in app.info_changes()] == ["Style name: “Bold Italic”"]
    # Another name set between the two doesn't keep the first.
    family = app.info_state("name", SOURCE_IT)["rows"][SOURCE_IT]["names"]["1"]
    app.info_command("name", [SOURCE_IT], "name.set-name", {**family["set"], "name_string": "S"})
    set_style("Bold")
    assert [c["title"] for c in app.info_changes()] == ["Family name: “S”", "Style name: “Bold”"]
    # A command that reads the names does: the first may have fed it.
    app.info_command("name", [SOURCE_IT], "name.build-full-name", {})
    set_style("Regular")
    titles = [c["title"] for c in app.info_changes()]
    assert titles[1] == "Style name: “Bold”" and titles[-1] == "Style name: “Regular”"
    assert len(titles) == 4


def test_a_style_sets_the_name_and_the_flags_in_one_step(fonts_folder: Path) -> None:
    app = _open(fonts_folder)

    def style(font: int) -> tuple[str | None, dict[str, bool]]:
        name = app.info_state("name", font)["rows"][font]["names"]["2"]
        row = app.info_state("OS/2", font)["rows"][font]
        values = {**row["values"], **(row["after"] or {})}
        return name["after"] or name["string"], {
            k: bool(values[f"os2.{k}"]) for k in ("bold", "italic", "regular")
        }

    assert style(SOURCE_IT) == ("Italic", {"bold": False, "italic": True, "regular": False})
    record = app.info_state("name", SOURCE_IT)["rows"][SOURCE_IT]["names"]["2"]["set"]
    state = app.info_style("name", [SOURCE_IT], "Bold", record)
    assert state["flags"] == 1
    assert style(SOURCE_IT) == ("Bold", {"bold": True, "italic": False, "regular": False})
    assert state["undo"]["title"] == "Style name: “Bold”"
    # Regular clears the other two flags.
    app.info_style("name", [SOURCE_IT], "Regular", record)
    assert style(SOURCE_IT) == ("Regular", {"bold": False, "italic": False, "regular": True})
    # One step each: Undo goes back to Bold with its flags, then to the font as it is.
    app.info_undo("name")
    assert style(SOURCE_IT) == ("Bold", {"bold": True, "italic": False, "regular": False})
    app.info_undo("name")
    assert style(SOURCE_IT) == ("Italic", {"bold": False, "italic": True, "regular": False})
    assert app.info_state("name")["undo"] is None
    # The style the font has, name and flags: nothing waits.
    state = app.info_style("name", [SOURCE_IT], "Italic", record)
    assert state["flags"] == 0 and state["edited"] == 0 and app.info_changes() == []
    # Flags that already agree are left alone.
    state = app.info_style("name", [SOURCE_REGULAR], "Regular")
    assert state["flags"] == 0 and state["edited"] == 0
    with pytest.raises(ValueError, match="RIBBI style"):
        app.info_style("name", [SOURCE_IT], "Regulares")


def test_the_names_of_one_font_alone(fonts_folder: Path) -> None:
    """What the panel asks for at each font: the same, without the rows of the others."""
    app = _open(fonts_folder)
    every, alone = app.info_state("name", SOURCE_IT), app.info_state("name", SOURCE_IT, True)
    assert [row["id"] for row in alone["rows"]] == [SOURCE_IT]
    assert alone["rows"][0] == every["rows"][SOURCE_IT]
    assert alone["records"] == every["records"]
