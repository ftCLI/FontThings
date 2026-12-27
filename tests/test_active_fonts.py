import shutil
from pathlib import Path

import pytest

from font_things import active_fonts
from font_things.active_fonts import ActiveFonts, names_of_entry
from font_things.api import Api


class Fake:
    """A system that remembers the files it was given."""

    def __init__(self) -> None:
        self.loaded: dict[Path, bytes] = {}
        self.told = 0
        self.refused: set[bytes] = set()
        self.names: set[str] = set()

    def add(self, file: Path) -> bool:
        content = file.read_bytes()
        if content in self.refused:
            return False
        self.loaded[file] = content
        return True

    def remove(self, file: Path) -> bool:
        return self.loaded.pop(file, None) is not None

    def tell(self) -> None:
        self.told += 1

    def installed(self) -> set[str]:
        return self.names


@pytest.fixture
def system() -> Fake:
    return Fake()


@pytest.fixture
def api(fonts_folder: Path, tmp_path: Path, system: Fake) -> Api:
    api = Api()
    api._active = ActiveFonts(system, tmp_path / "copies")
    api.open(str(fonts_folder))
    return api


def _ids(state: dict) -> set[int]:
    return {f["id"] for f in state["fonts"]}


def test_copies_are_activated_and_closing_takes_them_back(
    api: Api, system: Fake, fonts_folder: Path, tmp_path: Path
) -> None:
    state = api.active_set([0, 1], True)
    assert _ids(state) == {0, 1}
    assert state["report"]["text"].startswith("2 fonts activated")
    assert system.told == 1
    assert not any(p.is_relative_to(fonts_folder) for p in system.loaded)
    api.close()
    assert len(api.active_state()["fonts"]) == 2  # Of a folder that is closed.
    api._active_close()
    assert not system.loaded
    assert list((tmp_path / "copies").iterdir()) == []


def test_a_font_written_is_given_again(api: Api, system: Fake) -> None:
    api.active_set([0], True)
    assert api._workspace is not None
    path = api._workspace.fonts[0].path
    old = next(iter(system.loaded))
    path.write_bytes(path.read_bytes() + b"\0\0\0\0")
    api._fix_fonts_changed([0])
    ((copy, content),) = system.loaded.items()
    assert copy != old
    assert content == path.read_bytes()


def test_a_font_renamed_stays_active_and_one_deleted_does_not(api: Api, system: Fake) -> None:
    api.active_set([0, 1], True)
    assert api._workspace is not None
    ws = api._workspace
    first, second = ws.fonts[0].path, ws.fonts[1].path
    target = first.with_name("Other" + first.suffix)
    first.rename(target)
    api._files_followed(ws, [(first, target)])
    second.unlink()
    state = api.reload()
    assert state is not None
    (font,) = api.active_state()["fonts"]
    assert font["file"] == target.name
    assert font["id"] is not None
    assert len(system.loaded) == 1


def test_what_cannot_be_activated_is_said(api: Api, system: Fake) -> None:
    assert api._workspace is not None
    ws = api._workspace
    system.refused = {ws.fonts[0].path.read_bytes()}
    system.names = {f"{ws.fonts[1].family} {ws.fonts[1].style}".lower()}
    report = api.active_set([0, 1], True)["report"]
    assert "1 font activated" in report["text"]
    assert "1 refused by Windows" in report["text"]
    assert "1 also installed" in report["text"]
    assert report["error"]
    api._active.system = None
    assert "only on Windows" in api.active_set([2], True)["report"]["text"]


def test_what_a_run_left_is_cleaned(system: Fake, tmp_path: Path, fonts_folder: Path) -> None:
    left = tmp_path / "copies" / "old"
    left.mkdir(parents=True)
    copy = left / "1.ttf"
    shutil.copy(fonts_folder / "IBMPlexSans-Bold.ttf", copy)
    system.add(copy)
    ActiveFonts(system, tmp_path / "copies").clean()
    assert not system.loaded
    assert not left.exists()


def test_names_of_the_registry() -> None:
    assert names_of_entry("Cambria & Cambria Math (TrueType)") == {"cambria", "cambria math"}


def test_only_windows_for_now(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(active_fonts.sys, "platform", "darwin")
    assert active_fonts.this_system() is None
