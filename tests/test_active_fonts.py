import shutil
from pathlib import Path

import pytest
from fontTools.ttLib import TTCollection, TTFont

from font_things import active_fonts
from font_things.active_fonts import ActiveFonts, names_of_entry
from font_things.api import Api


class Fake:
    """A system that remembers the files it was given."""

    def __init__(self) -> None:
        self.loaded: dict[Path, bytes] = {}
        self.told = 0
        self.refused: set[bytes] = set()
        self.calls = 0
        self.names: set[str] = set()

    def mixed(self, file: Path) -> bool:
        """As Windows: no collection with both kinds of outlines."""
        if file.suffix != ".ttc":
            return False
        return len({f.sfntVersion for f in TTCollection(file).fonts}) > 1

    def add(self, file: Path) -> bool:
        content = file.read_bytes()
        self.calls += 1
        if any(r in content for r in self.refused) or self.mixed(file):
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
    system.refused = {ws.fonts[0].path.read_bytes()[-400:]}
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


def _many(folder: Path, n: int) -> list[tuple[Path, str, str]]:
    folder.mkdir()
    source = Path(__file__).parent / "fixtures" / "fonts" / "SourceSans3-Regular.otf"
    fonts = []
    for i in range(n):
        path = folder / f"{i}.otf"
        font = TTFont(source, recalcTimestamp=False)
        font["head"].fontRevision = float(i + 1)
        font.save(path)
        fonts.append((path, "Many", str(i)))
    return fonts


def _given(system: Fake) -> list[int]:
    """The fonts the system has now, by the number in them."""
    numbers = []
    for file in system.loaded:
        fonts = TTCollection(file).fonts if file.suffix == ".ttc" else [TTFont(file)]
        numbers += [int(f["head"].fontRevision) - 1 for f in fonts]
    return sorted(numbers)


def test_many_fonts_go_in_one_call(
    system: Fake, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(active_fonts, "MOST_FONTS", 4)
    fonts = _many(tmp_path / "many", 6)
    active = ActiveFonts(system, tmp_path / "copies")
    assert active.activate(fonts) == []
    assert system.calls == 2
    assert _given(system) == list(range(6))
    # One is taken back: those that were with it stay.
    assert active.deactivate([fonts[1][0]]) == 1
    assert _given(system) == [0, 2, 3, 4, 5]
    assert len(active.fonts) == 5
    # One is written: the others are as they were.
    font = TTFont(fonts[2][0])
    font["head"].fontRevision = 101.0
    font.save(fonts[2][0])
    assert active.refresh(lambda p: None) == [fonts[2][0]]
    assert _given(system) == [0, 3, 4, 5, 100]
    active.close()
    assert not system.loaded
    assert active.progress is None


def test_a_refused_font_does_not_keep_the_others_out(system: Fake, tmp_path: Path) -> None:
    fonts = _many(tmp_path / "many", 5)
    bad = TTFont(fonts[3][0])
    bad["name"].setName("REFUSED", 5, 1, 0, 0)
    bad.save(fonts[3][0])
    system.refused = {b"REFUSED"}
    active = ActiveFonts(system, tmp_path / "copies")
    assert [p for p, _ in active.activate(fonts)] == [fonts[3][0]]
    assert _given(system) == [0, 1, 2, 4]


def test_the_progress_reaches_the_end(system: Fake, tmp_path: Path) -> None:
    active = ActiveFonts(system, tmp_path / "copies")
    seen: list[tuple[str, int, int]] = []
    advance = active._advance

    def record(fonts: int) -> None:
        advance(fonts)
        p = active.progress
        assert p is not None
        seen.append((p["title"], p["done"], p["total"]))

    active._advance = record  # type: ignore[method-assign]
    fonts = _many(tmp_path / "many", 3)
    active.activate(fonts)
    assert seen[-1] == ("Activating", 3, 3)
    active.deactivate([fonts[0][0]])
    assert seen[-1] == ("Deactivating", 5, 5)
