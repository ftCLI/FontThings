import json
from pathlib import Path

from foundrytools_cli.lib.assistant.naming import NamingOptions
from foundrytools_cli.lib.assistant.session import AssistantProject

from font_things.naming.state import (
    NamesCache,
    PreviewLine,
    Source,
    current_values,
    default_options,
    names_after_commit,
    open_project,
    preview_lines,
)


def _snapshot(folder: Path) -> dict[str, bytes]:
    return {str(p.relative_to(folder)): p.read_bytes() for p in folder.rglob("*") if p.is_file()}


def test_new_project_is_scanned_and_nothing_is_written(fonts_folder: Path) -> None:
    before = _snapshot(fonts_folder)
    progress: list[str] = []
    state = open_project(fonts_folder, on_progress=progress.append)
    assert state.source is Source.SCANNED
    assert not state.has_mapping_file
    assert [r.file_name for r in state.rows] == [
        "IBMPlexSans-Bold.ttf",
        "SourceSans3-It.otf",
        "SourceSans3-Regular.otf",
    ]
    assert state.options == default_options()
    assert state.options.linked_styles == (400, 700)
    assert state.errors == []
    assert progress == ["Reading the fonts…"]
    assert _snapshot(fonts_folder) == before
    assert not (fonts_folder / "ftCLI_files").exists()


def test_saved_project_is_read(fonts_folder: Path) -> None:
    project = AssistantProject(fonts_folder)
    mapping = project.create_styles_mapping()
    rows = project.scan_rows(mapping)
    rows[0].family_name = "Renamed"
    project.save_rows(rows)
    project.save_options(NamingOptions(super_family=True))
    state = open_project(fonts_folder)
    assert state.source is Source.SAVED
    assert state.has_mapping_file
    assert state.rows[0].family_name == "Renamed"
    assert state.options.super_family


def test_broken_files_fall_back_to_the_defaults(fonts_folder: Path) -> None:
    project_dir = fonts_folder / "ftCLI_files"
    project_dir.mkdir()
    (project_dir / "styles_mapping.json").write_text("{", encoding="utf-8")
    (project_dir / "fonts_data.json").write_text("[", encoding="utf-8")
    (project_dir / "assistant_options.json").write_text(
        json.dumps({"version": 99, "options": {}}), encoding="utf-8"
    )
    state = open_project(fonts_folder)
    assert state.source is Source.SCANNED
    assert not state.has_mapping_file
    assert len(state.rows) == 3
    assert len(state.errors) == 3


def test_unreadable_font_is_reported(fonts_folder: Path) -> None:
    (fonts_folder / "Broken.ttf").write_bytes(b"\x00\x01\x00\x00" + b"\x00" * 20)
    state = open_project(fonts_folder)
    assert len(state.rows) == 3
    assert all("Broken.ttf" in e for e in state.errors) and state.errors


def test_current_values(fonts_folder: Path) -> None:
    names, other = current_values(fonts_folder / "IBMPlexSans-Bold.ttf")
    assert names[1] == "IBM Plex Sans"
    assert names[2] == "Bold"
    assert other["usWeightClass"] == "700"
    assert other["Bold"] == "Yes"
    assert other["Italic"] == "No"


def test_preview_lines(fonts_folder: Path) -> None:
    state = open_project(fonts_folder)
    row = next(r for r in state.rows if r.file_name == "SourceSans3-It.otf")
    row.family_name = "Test Sans"
    lines, warnings = preview_lines(state, row)
    by_label = {line.label: line for line in lines}
    family = by_label["Family name (ID 1)"]
    assert family.current == "Source Sans 3"
    assert family.new.startswith("Test Sans")
    assert family.changed
    assert by_label["Italic"] == PreviewLine("Italic", "Yes", "Yes")
    assert not by_label["Italic"].changed
    assert isinstance(warnings, list)


def test_names_after_commit_removes_redundant_names(fonts_folder: Path) -> None:
    state = open_project(fonts_folder)
    row = next(r for r in state.rows if r.file_name == "SourceSans3-Regular.otf")
    name_set = state.project.preview(row, state.options)
    current = {1: "Old", 2: "Regular", 16: "Old", 17: "Regular", 21: "W", 22: "W"}
    after = names_after_commit(name_set, current, state.options)
    assert after[1] == name_set.names[1]
    if name_set.wws_consistent:
        assert 21 not in after and 22 not in after
    for name_id in (16, 17):
        if name_id in name_set.names and name_set.names[name_id] == after.get(name_id - 15):
            assert name_id not in after
    kept = names_after_commit(name_set, current, NamingOptions(exclude_name_ids={21, 22}))
    assert kept[21] == "W"


def test_a_font_changes_when_only_the_postscript_name_changes(fonts_folder: Path) -> None:
    # SourceSans3-It keeps its full name ("Source Sans 3 Italic") but its PostScript name
    # becomes SourceSans3-Italic.
    state = open_project(fonts_folder)
    row = next(r for r in state.rows if r.file_name == "SourceSans3-It.otf")
    names = NamesCache().names(state, row)
    assert names.current == names.new
    assert names.changed
    assert any("(ID 6)" in change for change in names.changes)


def test_class_and_flag_changes_are_listed(fonts_folder: Path) -> None:
    state = open_project(fonts_folder)
    row = next(r for r in state.rows if r.file_name == "IBMPlexSans-Bold.ttf")
    cache = NamesCache()
    assert not any(c.startswith("usWidthClass") for c in cache.names(state, row).changes)
    row.us_width_class = 4
    names = cache.names(state, row)
    assert names.changed
    assert "usWidthClass: 5 → 4" in names.changes
