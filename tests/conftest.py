import shutil
from pathlib import Path

import pytest

FIXTURES = Path(__file__).parent / "fixtures" / "fonts"
FONTS = ("IBMPlexSans-Bold.ttf", "SourceSans3-Regular.otf", "SourceSans3-It.otf")


@pytest.fixture
def fonts_folder(tmp_path: Path) -> Path:
    """A folder with three fonts and no ftCLI_files."""
    folder = tmp_path / "fonts"
    folder.mkdir()
    for name in FONTS:
        shutil.copy(FIXTURES / name, folder / name)
    return folder


@pytest.fixture
def variable_folder(fonts_folder: Path) -> Path:
    """The three fonts of ``fonts_folder``, plus a CFF2 and a TrueType variable font."""
    for name in ("SourceSans3VF-Upright.otf", "TestVF.ttf"):
        shutil.copy(FIXTURES / name, fonts_folder / name)
    return fonts_folder
