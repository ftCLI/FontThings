"""
Fonts made available to the other apps without installing them, until the app is closed.

Windows takes a font from any file (``AddFontResource``) and gives it to every app of the session,
until it is removed or the user signs out. It keeps the file open meanwhile: so a copy is given,
never the file of the folder, which the tools can go on writing, renaming and deleting. When the
file changes, a new copy takes the place of the old one.
"""

import contextlib
import shutil
import sys
import tempfile
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import IO, Any, Protocol

Json = dict[str, Any]
#: The copies of every run of the app are in a folder each, in this one.
COPIES = Path(tempfile.gettempdir()) / "font-things-active"
#: In the folder of a run, open as long as the app runs: Windows doesn't delete an open file.
RUNNING = "running"


class System(Protocol):
    """What the system does with a font file; each says whether it worked."""

    def add(self, file: Path) -> bool: ...
    def remove(self, file: Path) -> bool: ...
    def tell(self) -> None:
        """Tell the other apps that the fonts changed."""
        ...

    def installed(self) -> set[str]:
        """The full names of the fonts installed, in lower case."""
        ...


class Windows:
    """Fonts of the session, with the functions of GDI: no installation, no registry."""

    def __init__(self) -> None:
        import ctypes  # noqa: PLC0415
        from ctypes import wintypes  # noqa: PLC0415

        gdi32: Any = ctypes.WinDLL("gdi32")  # type: ignore[attr-defined,unused-ignore]
        user32: Any = ctypes.WinDLL("user32")  # type: ignore[attr-defined,unused-ignore]
        self._add, self._remove = gdi32.AddFontResourceW, gdi32.RemoveFontResourceW
        for function in (self._add, self._remove):
            function.argtypes = [wintypes.LPCWSTR]
            function.restype = ctypes.c_int
        self._notify = user32.SendNotifyMessageW
        self._notify.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        self._notify.restype = wintypes.BOOL

    def add(self, file: Path) -> bool:
        return bool(self._add(str(file)))

    def remove(self, file: Path) -> bool:
        return bool(self._remove(str(file)))

    def tell(self) -> None:
        # WM_FONTCHANGE to every window, without waiting for their answer: an app that hangs
        # would keep this one waiting.
        self._notify(0xFFFF, 0x001D, 0, 0)

    def installed(self) -> set[str]:
        import winreg  # noqa: PLC0415

        reg: Any = winreg
        names: set[str] = set()
        for root in (reg.HKEY_LOCAL_MACHINE, reg.HKEY_CURRENT_USER):
            with (
                contextlib.suppress(OSError),
                reg.OpenKey(root, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts") as key,
            ):
                for i in range(reg.QueryInfoKey(key)[1]):
                    names |= names_of_entry(reg.EnumValue(key, i)[0])
        return names


def names_of_entry(entry: str) -> set[str]:
    """The fonts of a value of the registry: ``Cambria & Cambria Math (TrueType)``."""
    return {n.strip().lower() for n in entry.rsplit(" (", 1)[0].split(" & ") if n.strip()}


def this_system() -> System | None:
    """The system the app runs on, or ``None`` where fonts can't be activated yet."""
    return Windows() if sys.platform == "win32" else None


@dataclass
class Active:
    path: Path
    copy: Path
    #: Time and size of the file when it was copied.
    stamp: tuple[int, int]
    family: str
    style: str

    def json(self) -> Json:
        return {
            "path": str(self.path),
            "file": self.path.name,
            "folder": str(self.path.parent),
            "family": self.family,
            "style": self.style,
        }


def _stamp(path: Path) -> tuple[int, int]:
    s = path.stat()
    return s.st_mtime_ns, s.st_size


class ActiveFonts:
    """The fonts given to the other apps, of any folder, by the path of their file."""

    def __init__(self, system: System | None, copies: Path = COPIES) -> None:
        self.system = system
        self.fonts: dict[Path, Active] = {}
        self._copies = copies
        self._folder: Path | None = None
        self._running: IO[bytes] | None = None
        self._count = 0

    def clean(self) -> None:
        """Deactivate and delete what a run of the app that ended badly left behind."""
        if self.system is None or not self._copies.is_dir():
            return
        left = False
        for folder in self._copies.iterdir():
            if folder == self._folder:
                continue
            try:
                (folder / RUNNING).unlink(missing_ok=True)
            except OSError:
                continue  # Another window of the app is open, with fonts of its own.
            for copy in folder.glob("*"):
                left |= self.system.remove(copy)
            shutil.rmtree(folder, ignore_errors=True)
        if left:
            self.system.tell()

    def activate(self, fonts: Iterable[tuple[Path, str, str]]) -> list[tuple[Path, str]]:
        """Activate these files (path, family, style); returns those that can't be, with why."""
        failed: list[tuple[Path, str]] = []
        added = False
        for path, family, style in fonts:
            if path in self.fonts:
                continue
            try:
                self.fonts[path] = self._add(path, family, style)
                added = True
            except OSError as e:
                failed.append((path, str(e)))
        self._tell(added)
        return failed

    def deactivate(self, paths: Iterable[Path]) -> int:
        """Take these fonts back from the other apps; returns how many were active."""
        gone = [self.fonts.pop(p) for p in list(paths) if p in self.fonts]
        for font in gone:
            self._drop(font)
        self._tell(bool(gone))
        return len(gone)

    def refresh(self, names: Callable[[Path], tuple[str, str] | None]) -> list[Path]:
        """
        Give the apps the fonts as their files are now: a file written since gets a new copy, one
        that is no longer there is deactivated. ``names`` gives the family and the style of a
        file, if it is known. Returns the files whose fonts changed.
        """
        changed: list[Path] = []
        for path, font in list(self.fonts.items()):
            try:
                if _stamp(path) == font.stamp:
                    continue
            except OSError:
                pass
            changed.append(path)
            self._drop(self.fonts.pop(path))
            family, style = names(path) or (font.family, font.style)
            with contextlib.suppress(OSError):
                self.fonts[path] = self._add(path, family, style)
        self._tell(bool(changed))
        return changed

    def moved(self, moves: Iterable[tuple[Path, Path]]) -> None:
        """Files renamed or moved: the font is the same, only its file has another path."""
        new = dict(moves)
        followed: dict[Path, Active] = {}
        for path, font in self.fonts.items():
            font.path = new.get(path, path)
            followed[font.path] = font
        self.fonts = followed

    def close(self) -> None:
        """The app ends: no font stays active."""
        self.deactivate(list(self.fonts))
        if self._running is not None:
            self._running.close()
            self._running = None
        if self._folder is not None:
            # A copy that an app still has open stays: the next run deletes it.
            shutil.rmtree(self._folder, ignore_errors=True)
            self._folder = None

    def _add(self, path: Path, family: str, style: str) -> Active:
        if self.system is None:
            raise OSError("this system can't activate fonts yet")
        if self._folder is None:
            self._copies.mkdir(parents=True, exist_ok=True)
            self._folder = Path(tempfile.mkdtemp(dir=self._copies))
            self._running = (self._folder / RUNNING).open("wb")
        # Each copy has a name of its own: an app can still have the last one open.
        self._count += 1
        copy = self._folder / f"{self._count}{path.suffix.lower()}"
        stamp = _stamp(path)
        shutil.copyfile(path, copy)
        if not self.system.add(copy):
            copy.unlink(missing_ok=True)
            raise OSError("Windows refuses this font")
        return Active(path, copy, stamp, family, style)

    def _drop(self, font: Active) -> None:
        if self.system is not None:
            self.system.remove(font.copy)
        with contextlib.suppress(OSError):
            font.copy.unlink()

    def _tell(self, changed: bool) -> None:
        if changed and self.system is not None:
            self.system.tell()
