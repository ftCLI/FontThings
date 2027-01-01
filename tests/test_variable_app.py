"""Variable Font Explorer, a program of its own, started on the fonts of the folder."""

import shutil
import sys
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont

from font_things import variable_app
from font_things.api import Api


class Running:
    """A program started: ``ended`` when its window is closed."""

    ended = False

    def poll(self) -> int | None:
        return 0 if self.ended else None


@pytest.fixture
def started(monkeypatch: pytest.MonkeyPatch) -> list[tuple[list[str], Running]]:
    calls: list[tuple[list[str], Running]] = []

    def start(program: str, fonts: list[Path]) -> Any:
        calls.append(([p.name for p in fonts], Running()))
        return calls[-1][1]

    monkeypatch.setattr(variable_app, "command", lambda: "variable-font-explorer")
    monkeypatch.setattr(variable_app, "start", start)
    return calls


def test_the_font_shown_comes_first(started: list[Any], variable_folder: Path) -> None:
    api = Api(str(variable_folder))
    api.initial()
    assert api._workspace is not None
    fonts = api._workspace.fonts
    variable = [i for i, f in enumerate(fonts) if f.variable]
    assert api.open_variable(variable[-1]) == {"status": "started"}
    names = started[0][0]
    assert names[0] == fonts[variable[-1]].path.name
    assert sorted(names) == sorted(fonts[i].path.name for i in variable)
    # Not a second window by a double click, unless it is asked.
    assert api.open_variable() == {"status": "open"}
    assert api.open_variable(None, True) == {"status": "started"}
    started[-1][1].ended = True
    assert api.open_variable() == {"status": "started"}
    assert len(started) == 3


def test_without_a_folder_or_the_app(started: list[Any], monkeypatch: pytest.MonkeyPatch) -> None:
    api = Api()
    assert api.open_variable() == {"status": "started"}
    assert started[0][0] == []
    monkeypatch.setattr(variable_app, "command", lambda: None)
    assert api.open_variable(None, True) == {"status": "missing"}


def test_the_fonts_it_writes_are_read_again(started: list[Any], variable_folder: Path) -> None:
    api = Api(str(variable_folder))
    api.initial()
    api.open_variable()
    assert api.outside_writes() == 0
    path = variable_folder / "TestVF.ttf"
    with TTFont(path) as font:
        font["name"].setName("Another", 1, 3, 1, 0x409)
        font["name"].removeNames(nameID=16)
        font.save(path)
    assert api.outside_writes() == 1
    assert api._workspace is not None
    assert "Another" in {f.family for f in api._workspace.fonts}
    assert api.outside_writes() == 1


def test_it_is_looked_for_next_to_fontthings_first(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    name = variable_app.COMMAND + (".exe" if sys.platform == "win32" else "")
    for folder in ("here", "path"):
        (tmp_path / folder).mkdir()
        (tmp_path / folder / name).write_bytes(b"")
        (tmp_path / folder / name).chmod(0o755)
    monkeypatch.setenv("PATH", str(tmp_path / "path"))
    monkeypatch.setattr(sys, "executable", str(tmp_path / "here" / "python"))
    assert Path(variable_app.command() or "").parent.name == "here"
    shutil.rmtree(tmp_path / "here")
    assert Path(variable_app.command() or "").parent.name == "path"
    monkeypatch.setenv("PATH", "")
    assert variable_app.command() is None


def test_too_many_fonts_are_given_by_folder(tmp_path: Path) -> None:
    few = [tmp_path / "a.ttf", tmp_path / "b.ttf"]
    assert variable_app.arguments(few) == [str(p) for p in few]
    assert variable_app.arguments([tmp_path / f"{i}.ttf" for i in range(9000)]) == [str(tmp_path)]
