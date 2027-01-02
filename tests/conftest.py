import pickle
import shutil
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from font_things import apart

FIXTURES = Path(__file__).parent / "fixtures" / "fonts"
FONTS = ("IBMPlexSans-Bold.ttf", "SourceSans3-Regular.otf", "SourceSans3-It.otf")


def _here(work: Callable[..., Any], *args: Any) -> Any:
    """The work as ``apart.run`` does it, in this process: pickled there and back all the same."""
    work, args = pickle.loads(pickle.dumps((work, args)))
    with apart._one:
        return pickle.loads(pickle.dumps(work(*args)))


@pytest.fixture(autouse=True)
def here(monkeypatch: pytest.MonkeyPatch) -> None:
    """The long work stays in the process of the tests; ``test_apart.py`` looks at the others."""
    monkeypatch.setattr(apart, "run", _here)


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
