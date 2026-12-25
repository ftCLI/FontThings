"""The values the table says writing changes are the ones ``commit`` really changes."""

import shutil
from collections.abc import Callable
from itertools import product
from pathlib import Path

import pytest
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.assistant.naming import NamingOptions
from foundrytools_cli.lib.assistant.session import commit_row
from foundrytools_cli.lib.core.font import Font

from font_things.naming.state import NamesCache, ProjectState, open_project
from font_things.naming.values import read_values, values_after_commit

FIXTURES = Path(__file__).parents[1] / "fixtures" / "fonts"


def _written(state: ProjectState) -> None:
    """Write every row to its font."""
    for row in state.rows:
        file = state.project.font_file(row)
        with Font(file) as font:
            commit_row(font, row, state.options)
            font.save(file)


def _check(state: ProjectState) -> list[bool]:
    """The table and ``commit`` agree on every row; which ones change."""
    cache = NamesCache()
    changed = []
    for row in state.rows:
        file = state.project.font_file(row)
        names = cache.names(state, row)
        with Font(file) as font:
            result = commit_row(font, row, state.options)
            copy = file.with_suffix(".tmp")
            font.save(copy)
        before = read_values(file)
        assert values_after_commit(result.name_set, before, state.options) == read_values(copy)
        copy.unlink()
        assert names.changed == result.modified, (row.file_name, names.changes)
        changed.append(names.changed)
    return changed


def test_read_values(fonts_folder: Path) -> None:
    values = read_values(fonts_folder / "IBMPlexSans-Bold.ttf")
    assert values.names[1] == "IBM Plex Sans" and values.names[2] == "Bold"
    assert values.flags["usWeightClass"] == "700"
    assert values.flags["Bold"] == "Yes" and values.flags["Italic"] == "No"


@pytest.mark.parametrize(
    ("cff", "super_family", "exclude"),
    list(product([False, True], [False, True], [set(), {4, 21}])),
)
def test_the_table_agrees_with_commit(
    fonts_folder: Path, cff: bool, super_family: bool, exclude: set[int]
) -> None:
    state = open_project(fonts_folder)
    state.options = NamingOptions(
        linked_styles=(400, 700), cff=cff, super_family=super_family, exclude_name_ids=exclude
    )
    state.rows[0].optical_size = "Caption"
    _check(state)
    _written(state)
    assert _check(state) == [False, False, False]


def _mac_names(font: TTFont) -> None:
    font["name"].setName("Old name", 4, 1, 0, 0)
    font["name"].setName("Old name", 16, 1, 0, 0)


def _only_mac_names(font: TTFont) -> None:
    font["name"].names = [n for n in font["name"].names if n.nameID != 6 or n.platformID != 3]
    font["name"].setName("SourceSans3-Regular", 6, 1, 0, 0)


def _symbol_record(font: TTFont) -> None:
    font["name"].setName("Old name", 1, 3, 0, 0x409)


def _old_os2(font: TTFont) -> None:
    font["OS/2"].version = 3
    font["OS/2"].fsSelection &= 0x7F


def _wws_bit(font: TTFont) -> None:
    font["OS/2"].version = 4
    font["OS/2"].fsSelection &= ~(1 << 8)


def _regular_bit(font: TTFont) -> None:
    font["OS/2"].fsSelection &= ~(1 << 6)


def _mac_style(font: TTFont) -> None:
    font["head"].macStyle |= 1


@pytest.mark.parametrize(
    ("change", "changes"),
    [
        (_mac_names, True),
        (_only_mac_names, True),
        (_symbol_record, True),
        (_wws_bit, True),
        (_regular_bit, True),
        (_mac_style, True),
        (_old_os2, False),
    ],
)
def test_what_differs_only_there_is_counted(
    tmp_path: Path, change: Callable[[TTFont], None], changes: bool
) -> None:
    file = tmp_path / "SourceSans3-Regular.otf"
    shutil.copy(FIXTURES / file.name, file)
    state = open_project(tmp_path)
    _written(state)
    with TTFont(file) as font:
        change(font)
        font.save(tmp_path / "new")
    (tmp_path / "new").replace(file)
    assert _check(state) == [changes]
    _written(state)
    assert _check(state) == [False]


def test_an_oblique_font_with_an_old_os2_is_written_once(tmp_path: Path) -> None:
    file = tmp_path / "SourceSans3-It.otf"
    shutil.copy(FIXTURES / file.name, file)
    with TTFont(file) as font:
        _old_os2(font)
        font.save(tmp_path / "new")
    (tmp_path / "new").replace(file)
    state = open_project(tmp_path)
    state.rows[0].is_oblique = True
    state.rows[0].slope = "Oblique"
    assert _check(state) == [True]
    _written(state)
    # The oblique bit can't be set there: it isn't a change that waits for ever.
    assert _check(state) == [False]
