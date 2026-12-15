import shutil
from pathlib import Path

import pytest
from foundrytools_cli.lib.batch import FontStatus, SaveOptions
from foundrytools_cli.lib.core.font import Font

from font_things.naming.apply import CollisionError, apply_rows
from font_things.naming.state import open_project


def test_apply_writes_the_checked_rows(fonts_folder: Path) -> None:
    state = open_project(fonts_folder)
    for row in state.rows:
        row.family_name = "Test Family"
    unchecked = next(r for r in state.rows if r.file_name == "IBMPlexSans-Bold.ttf")
    unchecked.selected = False
    before = (fonts_folder / "IBMPlexSans-Bold.ttf").read_bytes()

    report = apply_rows(state, SaveOptions(overwrite=True))

    assert report.count(FontStatus.SAVED) == 2
    assert (fonts_folder / "IBMPlexSans-Bold.ttf").read_bytes() == before
    with Font(fonts_folder / "SourceSans3-Regular.otf") as font:
        assert font.t_name.get_debug_name(1) == "Test Family"
        assert font.t_name.get_debug_name(2) == "Regular"
    with Font(fonts_folder / "SourceSans3-It.otf") as font:
        assert font.t_name.get_debug_name(1) == "Test Family"
        assert font.t_name.get_debug_name(2) == "Italic"
    # A second run changes nothing.
    again = apply_rows(state, SaveOptions(overwrite=True))
    assert again.count(FontStatus.UNCHANGED) == 2


def test_apply_to_a_folder(fonts_folder: Path, tmp_path: Path) -> None:
    state = open_project(fonts_folder)
    for row in state.rows:
        row.family_name = "Copy Family"
    out = tmp_path / "out"
    original = (fonts_folder / "SourceSans3-Regular.otf").read_bytes()
    report = apply_rows(state, SaveOptions(output_dir=out, overwrite=True))
    assert report.count(FontStatus.SAVED) == 3
    assert (fonts_folder / "SourceSans3-Regular.otf").read_bytes() == original
    assert sorted(p.name for p in out.iterdir()) == sorted(r.file_name for r in state.rows)


def test_apply_refuses_collisions(fonts_folder: Path) -> None:
    state = open_project(fonts_folder)
    for row in state.rows:
        row.family_name = "Same"
        row.is_italic = row.is_oblique = False
        row.slp = row.slope = ""
        row.us_weight_class, row.wgt, row.weight = 400, "Rg", "Regular"
    with pytest.raises(CollisionError) as error:
        apply_rows(state, SaveOptions())
    assert error.value.collisions


def test_missing_and_broken_fonts_are_reported(fonts_folder: Path) -> None:
    state = open_project(fonts_folder)
    (fonts_folder / "SourceSans3-It.otf").unlink()
    (fonts_folder / "IBMPlexSans-Bold.ttf").write_bytes(b"not a font")
    report = apply_rows(state, SaveOptions(overwrite=True))
    assert report.missing == ["SourceSans3-It.otf"]
    failed = [f for f in report.fonts if f.status is FontStatus.FAILED]
    assert [f.file.name for f in failed] == ["IBMPlexSans-Bold.ttf"]


def test_copies_keep_the_subfolders(tmp_path: Path) -> None:
    fixtures = Path(__file__).parents[1] / "fixtures" / "fonts"
    folder = tmp_path / "fonts"
    for sub in ("a", "b"):
        (folder / sub).mkdir(parents=True)
        shutil.copy(fixtures / "SourceSans3-Regular.otf", folder / sub / "SourceSans3-Regular.otf")
    state = open_project(folder, recursive=True)
    assert len(state.rows) == 2
    for row in state.rows:
        row.family_name = "Family " + Path(row.file_name).parent.name.upper()
    out = tmp_path / "out"

    report = apply_rows(state, SaveOptions(output_dir=out, overwrite=True))

    assert report.count(FontStatus.SAVED) == 2
    for sub in ("a", "b"):
        with Font(out / sub / "SourceSans3-Regular.otf") as font:
            assert font.t_name.get_debug_name(1) == f"Family {sub.upper()}"
