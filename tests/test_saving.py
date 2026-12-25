import shutil
from pathlib import Path

import pytest
from foundrytools_cli.lib.batch import FontStatus, SaveOptions
from foundrytools_cli.lib.core.font import Font

from font_things.naming.apply import apply_rows
from font_things.naming.state import open_project
from font_things.saving import save_font

CFF = Path(__file__).parent / "fixtures" / "fonts" / "SourceSans3-Regular.otf"


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    """A folder with a CFF font in a file named .ttf."""
    (tmp_path / "fonts").mkdir()
    shutil.copy(CFF, tmp_path / "fonts" / "a.ttf")
    return tmp_path / "fonts"


def test_a_font_written_over_itself_keeps_its_file(folder: Path) -> None:
    with Font(folder / "a.ttf") as font:
        font.t_os_2.table.usWeightClass = 450
        assert save_font(font, SaveOptions(overwrite=True)) == folder / "a.ttf"
    assert [p.name for p in folder.iterdir()] == ["a.ttf"]
    with Font(folder / "a.ttf") as font:
        assert font.t_os_2.table.usWeightClass == 450


def test_naming_writes_the_file_of_the_font(folder: Path) -> None:
    state = open_project(folder)
    state.rows[0].family_name = "Acme"
    report = apply_rows(state, SaveOptions(overwrite=True))
    assert report.count(FontStatus.SAVED) == 1
    assert report.fonts[0].out_file == folder / "a.ttf"
    assert not (folder / "a.otf").exists()
    with Font(folder / "a.ttf") as font:
        assert font.t_name.get_debug_name(1) == "Acme"


def test_a_copy_gets_the_extension_of_its_outlines(folder: Path, tmp_path: Path) -> None:
    with Font(folder / "a.ttf") as font:
        assert save_font(font, SaveOptions(output_dir=tmp_path / "out")).name == "a.otf"
