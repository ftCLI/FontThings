"""The Rename and organize tool: plan, move, dates, Undo and Redo, Naming's project."""

import os
from pathlib import Path

import pytest
from foundrytools_cli.lib.assistant.fonts_data import get_fonts_data_path, read_fonts_data
from foundrytools_cli.lib.assistant.session import AssistantProject
from foundrytools_cli.lib.files import NAME_SOURCES

from font_things import files
from font_things.api import Api


def _tree(folder: Path) -> list[str]:
    return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file())


def _ids(state: dict, mode: str = "plan") -> list[int]:
    return [int(k) for k, v in state[mode].items() if v["status"] == "move"]


def test_sources_are_the_ones_of_the_lib() -> None:
    assert set(files.SOURCES) == set(NAME_SOURCES) == set(files.SOURCE_HELP)


def test_plan_changes_nothing(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    before = _tree(fonts_folder)
    state = api.files_state()
    assert state["blocked"] is None
    assert {v["to"] for v in state["plan"].values()} == {
        "IBM Plex Sans/IBMPlexSans-Bold.ttf",
        "Source Sans 3/SourceSans3-Regular.otf",
        "Source Sans 3/SourceSans3-Italic.otf",
    }
    assert "font-organizer -d" in state["command"]
    assert _tree(fonts_folder) == before


def test_options(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    api.files_set_option("folders", False)
    state = api.files_set_option("source", 3)
    assert {v["to"] for v in state["plan"].values()} == {
        "IBM Plex Sans Bold.ttf",
        "Source Sans 3.otf",
        "Source Sans 3 Italic.otf",
    }
    state = api.files_set_option("rename", False)
    assert {v["status"] for v in state["plan"].values()} == {"same"}
    with pytest.raises(ValueError):
        api.files_set_option("source", 9)
    assert api.files_reset()["options"] == files.DEFAULT_OPTIONS.to_json()


def test_move_undo_redo(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    before = _tree(fonts_folder)
    state = api.files_apply("names", _ids(api.files_state()))
    after = _tree(fonts_folder)
    assert "Source Sans 3/SourceSans3-Italic.otf" in after
    assert state["report"]["changed"] == 3
    assert state["undo"] == "Renamed and moved 3 fonts"
    # The folder is read again, with its subfolders, so the fonts stay in sight.
    assert sorted(f["file"] for f in api.snapshot()["folder"]["fonts"]) == after
    assert {v["status"] for v in state["plan"].values()} == {"same"}

    state = api.files_undo()
    assert _tree(fonts_folder) == before
    assert not (fonts_folder / "Source Sans 3").exists()
    assert state["redo"] == "Renamed and moved 3 fonts"
    api.files_redo()
    assert _tree(fonts_folder) == after


def test_taken_name_is_not_moved(fonts_folder: Path) -> None:
    (fonts_folder / "sub").mkdir()
    copy = fonts_folder / "sub" / "copy.otf"
    copy.write_bytes((fonts_folder / "SourceSans3-Regular.otf").read_bytes())
    api = Api()
    api.open(str(fonts_folder), recursive=True)
    state = api.files_state()
    by_file = {f["file"]: state["plan"][str(f["id"])] for f in api.snapshot()["folder"]["fonts"]}
    assert by_file["sub/copy.otf"]["status"] == "exists"
    assert by_file["sub/copy.otf"]["reason"] == "SourceSans3-Regular.otf gets this name too"
    every = [int(k) for k in state["plan"]]
    state = api.files_apply("names", every)
    assert state["report"] == {
        "mode": "names",
        "changed": 3,
        "total": 4,
        "failed": 0,
        "what": "renamed and moved",
    }
    assert copy.exists()


def test_dates_undo(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    font = fonts_folder / "SourceSans3-Regular.otf"
    mtime = font.stat().st_mtime
    state = api.files_state()
    assert len(_ids(state, "dates")) == 3
    state = api.files_apply("dates", _ids(state, "dates"))
    assert _ids(state, "dates") == []
    assert font.stat().st_mtime != mtime
    assert state["undo"] == "Dates of 3 fonts"
    api.files_undo()
    assert int(font.stat().st_mtime) == int(mtime)


def test_blocked_while_fonts_has_edits(fonts_folder: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    api = Api()
    api.open(str(fonts_folder))
    monkeypatch.setattr(api, "_unsaved", lambda: {"fonts": 2, "writing": False})
    state = api.files_state()
    assert state["blocked"].startswith("Fonts has edits waiting for 2 fonts")
    with pytest.raises(RuntimeError, match="Fonts has edits"):
        api.files_apply("names", [0])


def test_naming_project_follows(fonts_folder: Path) -> None:
    project = AssistantProject(fonts_folder)
    project.save_styles_mapping(project.create_styles_mapping())
    project.save_rows(project.scan_rows())
    api = Api()
    api.open(str(fonts_folder))
    api.files_apply("names", _ids(api.files_state()))
    rows = read_fonts_data(get_fonts_data_path(fonts_folder))
    assert sorted(r.file_name for r in rows) == [
        "IBM Plex Sans/IBMPlexSans-Bold.ttf",
        "Source Sans 3/SourceSans3-Italic.otf",
        "Source Sans 3/SourceSans3-Regular.otf",
    ]
    api.files_undo()
    rows = read_fonts_data(get_fonts_data_path(fonts_folder))
    assert sorted(r.file_name for r in rows) == sorted(p.name for p in fonts_folder.glob("*.?tf"))


def test_variable_fonts_keep_their_axes(variable_folder: Path) -> None:
    api = Api()
    api.open(str(variable_folder))
    state = api.files_set_option("folders", False)
    names = {v["to"] for v in state["plan"].values()}
    assert any(n.endswith("[wght].otf") for n in names)
    assert os.path.isdir(variable_folder)
