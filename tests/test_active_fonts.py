import io
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from fontTools.ttLib import TTCollection, TTFont

from font_things import active_fonts
from font_things.active_fonts import ActiveFonts, Source, names_of_entry
from font_things.api import Api


def _open(file: Path) -> list[TTFont]:
    """The fonts of a file, from its bytes: Windows doesn't delete a file that is open."""
    content = io.BytesIO(file.read_bytes())
    return TTCollection(content).fonts if file.suffix == ".ttc" else [TTFont(content)]


class Fake:
    """A system that remembers the files it was given."""

    name = "Windows"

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
        return len({f.sfntVersion for f in _open(file)}) > 1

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
    assert state["report"]["text"].endswith("has to be restarted")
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
    assert "only on Windows and macOS" in api.active_set([2], True)["report"]["text"]


def test_what_a_run_left_is_cleaned(system: Fake, tmp_path: Path, fonts_folder: Path) -> None:
    left = tmp_path / "copies" / "old"
    left.mkdir(parents=True)
    copy = left / "1.ttf"
    shutil.copy(fonts_folder / "IBMPlexSans-Bold.ttf", copy)
    system.add(copy)
    ActiveFonts(system, tmp_path / "copies").clean()
    assert not system.loaded
    assert not left.exists()


def test_the_fonts_of_another_window_stay(system: Fake, tmp_path: Path, fonts_folder: Path) -> None:
    other = ActiveFonts(system, tmp_path / "copies")
    font = Source(fonts_folder / "IBMPlexSans-Bold.ttf", "IBM Plex Sans", "Bold", "TTF")
    other.activate([font])
    ActiveFonts(system, tmp_path / "copies").clean()
    assert len(system.loaded) == 1
    other.close()
    assert not system.loaded


def test_names_of_the_registry() -> None:
    assert names_of_entry("Cambria & Cambria Math (TrueType)") == {"cambria", "cambria math"}


def test_not_on_linux(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(active_fonts.sys, "platform", "linux")
    assert active_fonts.this_system() is None


def _many(folder: Path, n: int) -> list[Source]:
    folder.mkdir()
    source = Path(__file__).parent / "fixtures" / "fonts" / "SourceSans3-Regular.otf"
    fonts = []
    for i in range(n):
        path = folder / f"{i}.otf"
        font = TTFont(source, recalcTimestamp=False)
        font["head"].fontRevision = float(i + 1)
        font.save(path)
        fonts.append(Source(path, "Many", str(i), "OTF"))
    return fonts


def _given(system: Fake) -> list[int]:
    """The fonts the system has now, by the number in them."""
    numbers = []
    for file in system.loaded:
        numbers += [int(f["head"].fontRevision) - 1 for f in _open(file)]
    return sorted(numbers)


def test_many_fonts_go_in_one_call(
    system: Fake, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(active_fonts, "MOST_FONTS", 4)
    fonts = _many(tmp_path / "many", 6)
    active = ActiveFonts(system, tmp_path / "copies")
    assert active.activate(fonts) == ([], [])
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
    assert [p for p, _ in active.activate(fonts)[0]] == [fonts[3][0]]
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


@pytest.fixture
def twice(fonts_folder: Path) -> Path:
    """A folder with fonts also in TTF, in a subfolder, and one twice in OTF."""
    (fonts_folder / "ttf").mkdir()
    (fonts_folder / "copy").mkdir()
    for name in ("Regular", "It"):
        font = TTFont(fonts_folder / "IBMPlexSans-Bold.ttf")
        names = TTFont(fonts_folder / f"SourceSans3-{name}.otf")
        font["name"], font["OS/2"], font["head"].macStyle = (
            names["name"],
            names["OS/2"],
            names["head"].macStyle,
        )
        font.save(fonts_folder / "ttf" / f"SourceSans3-{name}.ttf")
    shutil.copy(fonts_folder / "SourceSans3-It.otf", fonts_folder / "copy")
    return fonts_folder


def _files(api: Api) -> set[str]:
    assert api._workspace is not None
    folder = api._workspace.folder
    return {p.relative_to(folder).as_posix() for p in api._active.fonts}


def test_a_font_in_two_files_is_asked_and_active_once(
    twice: Path, tmp_path: Path, system: Fake
) -> None:
    api = Api()
    api._active = ActiveFonts(system, tmp_path / "copies")
    api.open(str(twice), True)
    assert api._workspace is not None
    every = list(range(len(api._workspace.fonts)))
    state = api.active_set(every, True)
    assert state["fonts"] == []
    assert state["report"] is None
    doubles = state["doubles"]
    assert doubles["count"] == 2
    assert doubles["formats"] == [{"value": "OTF", "count": 2}, {"value": "TTF", "count": 2}]
    assert list(doubles["folders"]) == ["OTF"]
    root = api._workspace.folder  # Resolved: not always the path given.
    assert {f["value"] for f in doubles["folders"]["OTF"]} == {str(root), str(root / "copy")}

    prefer = {"format": "OTF", "folder": str(root / "copy")}
    state = api.active_set(every, True, prefer)
    assert _files(api) == {
        "IBMPlexSans-Bold.ttf",
        "SourceSans3-Regular.otf",
        "copy/SourceSans3-It.otf",
    }
    assert "3 left out" in state["report"]["text"]

    # The TTF of a font whose OTF is active takes its place, without a question.
    ttf = [i for i in every if api._workspace.fonts[i].file.startswith("ttf/")]
    state = api.active_set(ttf, True)
    assert _files(api) == {
        "IBMPlexSans-Bold.ttf",
        "ttf/SourceSans3-Regular.ttf",
        "ttf/SourceSans3-It.ttf",
    }
    assert "2 took the place of the OTF version" in state["report"]["text"]


def test_a_refused_font_leaves_the_one_it_would_replace(system: Fake, tmp_path: Path) -> None:
    first, second = _many(tmp_path / "many", 2)
    second = second._replace(style=first.style)
    active = ActiveFonts(system, tmp_path / "copies")
    active.activate([first])
    system.refused = {second.path.read_bytes()[-400:], b"OTTO"}
    failed, replaced = active.activate([second])
    assert [p for p, _ in failed] == [second.path]
    assert replaced == []
    assert list(active.fonts) == [first.path]


def test_a_variable_font_does_not_replace_the_static_ones(system: Fake, tmp_path: Path) -> None:
    static, variable = _many(tmp_path / "many", 2)
    variable = variable._replace(style=static.style, format="OTF VF")
    active = ActiveFonts(system, tmp_path / "copies")
    active.activate([static])
    assert active.activate([variable]) == ([], [])
    assert len(active.fonts) == 2
    assert active.variable_and_static({"Many"}) == ["Many"]


def _windows_has(family: str) -> bool:
    """Whether GDI finds the family: else it takes another one in its place."""
    import ctypes

    gdi32 = ctypes.WinDLL("gdi32")
    for name in ("CreateCompatibleDC", "CreateFontW", "SelectObject"):
        getattr(gdi32, name).restype = ctypes.c_void_p
    gdi32.SelectObject.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    gdi32.GetTextFaceW.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_wchar_p]
    gdi32.DeleteDC.argtypes = gdi32.DeleteObject.argtypes = [ctypes.c_void_p]
    dc = gdi32.CreateCompatibleDC(None)
    font = gdi32.CreateFontW(20, 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 0, 0, ctypes.c_wchar_p(family))
    before = gdi32.SelectObject(dc, font)
    face = ctypes.create_unicode_buffer(64)
    gdi32.GetTextFaceW(dc, 64, face)
    gdi32.SelectObject(dc, before)
    gdi32.DeleteObject(font)
    gdi32.DeleteDC(dc)
    return face.value == family


def _mac_has(family: str) -> bool:
    """Whether another program finds the font, by its PostScript name."""
    font = f'$.NSFont.fontWithNameSize("{family.replace(" ", "")}", 12)'
    script = f'ObjC.import("AppKit"); !{font}.isNil()'
    done = subprocess.run(
        ["osascript", "-l", "JavaScript", "-e", script], capture_output=True, text=True, check=True
    )
    return done.stdout.strip() == "true"


_system_has = _mac_has if sys.platform == "darwin" else _windows_has


@pytest.mark.skipif(sys.platform not in ("win32", "darwin"), reason="the fonts of the system")
def test_the_system_has_the_active_fonts(tmp_path: Path) -> None:
    sources = []
    for i in range(3):
        for file, form in (("IBMPlexSans-Bold.ttf", "TTF"), ("SourceSans3-Regular.otf", "OTF")):
            family = f"FontThings Test {i}"
            font = TTFont(Path(__file__).parent / "fixtures" / "fonts" / file)
            for record in font["name"].names:
                if record.nameID in (1, 3, 4, 6, 16):
                    record.string = family if record.nameID != 6 else family.replace(" ", "")
            path = tmp_path / f"{i}{form}{Path(file).suffix}"
            font.save(path)
            sources.append(Source(path, family, "Regular", form))
    families = [f"FontThings Test {i}" for i in range(3)]
    active = ActiveFonts(active_fonts.this_system(), tmp_path / "copies")
    try:
        assert active.activate([s for s in sources if s.format == "OTF"]) == ([], [])
        assert all(_system_has(f) for f in families)
        # The TTF of one takes the place of its OTF, and the others stay.
        failed, replaced = active.activate([s for s in sources if s.format == "TTF"][:1])
        assert (failed, [s.format for s in replaced]) == ([], ["OTF"])
        assert all(_system_has(f) for f in families)
        # Taken back alone: those that were with it stay.
        assert active.deactivate([sources[3].path]) == 1
        assert [_system_has(f) for f in families] == [True, False, True]
        # The files of the folder are free.
        for source in sources:
            source.path.unlink()
    finally:
        active.close()
    assert not any(_system_has(f) for f in families)


@pytest.mark.skipif(sys.platform != "darwin", reason="the fonts of macOS")
def test_the_installed_fonts_of_macos() -> None:
    system = active_fonts.this_system()
    assert system is not None
    assert "helvetica" in system.installed()


@pytest.mark.skipif(sys.platform != "darwin", reason="macOS ends the program itself")
def test_quitting_on_macos_runs_what_is_left(tmp_path: Path) -> None:
    code = f"""
from pathlib import Path
import AppKit
from PyObjCTools import AppHelper
from font_things.__main__ import _on_quit
_on_quit(lambda: Path({str(tmp_path / "done")!r}).touch())
app = AppKit.NSApplication.sharedApplication()
AppHelper.callAfter(app.terminate_, None)
app.run()
Path({str(tmp_path / "after")!r}).touch()
"""
    subprocess.run([sys.executable, "-c", code], check=True, timeout=60)
    assert [p.name for p in tmp_path.iterdir()] == ["done"]
