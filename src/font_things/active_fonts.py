"""
Fonts made available to the other apps without installing them, until the app is closed.

Windows takes a font from any file (``AddFontResource``) and gives it to every app of the session,
until it is removed or the user signs out. It keeps the file open meanwhile: so a copy is given,
never the file of the folder, which the tools can go on writing, renaming and deleting. When the
file changes, a new copy takes the place of the old one.

Each file given, and each taken back, costs Windows from 0.04 to 0.4 s, whatever is in it: so the
fonts go many at a time, in collections (TTC) made for this. One collection has the outlines of one
kind: Windows refuses those with both.

A font is active in one file at a time: the TTF of a font whose OTF is active takes its place
(:attr:`Source.font`), as an app would show one of the two, and not say which.
"""

import contextlib
import io
import shutil
import struct
import sys
import tempfile
import threading
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import IO, Any, NamedTuple, Protocol

from fontTools.ttLib import TTCollection, TTFont, TTLibError

Json = dict[str, Any]
#: The copies of every run of the app are in a folder each, in this one.
COPIES = Path(tempfile.gettempdir()) / "font-things-active"
#: In the folder of a run, open as long as the app runs: Windows doesn't delete an open file.
RUNNING = "running"
#: The most fonts, and bytes, of a collection: progress goes by collection, and a font that changes
#: has its whole collection made again.
MOST_FONTS = 50
MOST_BYTES = 64 * 1024 * 1024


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


class Source(NamedTuple):
    """The file of a font."""

    path: Path
    family: str
    style: str
    #: As the tables show it: TTF, OTF, "TTF VF".
    format: str

    @property
    def variable(self) -> bool:
        return self.format.endswith("VF")

    @property
    def font(self) -> tuple[str, str, bool]:
        """
        Which font it is, in whatever file: the family and the style. A variable font is never
        the same as a static one: it has the other styles too.
        """
        return self.family.lower(), self.style.lower(), self.variable


@dataclass
class Active:
    source: Source
    #: The copy it is in, with others.
    copy: Path
    #: Time and size of the file when it was copied.
    stamp: tuple[int, int]

    @property
    def path(self) -> Path:
        return self.source.path

    def json(self) -> Json:
        return {
            "path": str(self.path),
            "file": self.path.name,
            "folder": str(self.path.parent),
            "family": self.source.family,
            "style": self.source.style,
            "format": self.source.format,
        }


@dataclass
class _Read:
    """A font to give, as its file was read."""

    source: Source
    content: bytes
    stamp: tuple[int, int]

    @property
    def postscript(self) -> bool:
        return self.content[:4] == b"OTTO"


def _stamp(path: Path) -> tuple[int, int]:
    s = path.stat()
    return s.st_mtime_ns, s.st_size


def _collection(fonts: list[bytes]) -> bytes:
    """The fonts in one file, their tables as they are."""
    collection = TTCollection()
    collection.fonts = [
        TTFont(io.BytesIO(f), lazy=True, recalcBBoxes=False, recalcTimestamp=False) for f in fonts
    ]
    out = io.BytesIO()
    collection.save(out, shareTables=False)
    return out.getvalue()


def doubles(sources: Iterable[Source]) -> list[list[Source]]:
    """The fonts that are in more than one of these files, with their files."""
    files: dict[tuple[str, str, bool], list[Source]] = {}
    for s in sources:
        files.setdefault(s.font, []).append(s)
    return [f for f in files.values() if len(f) > 1]


def one_each(sources: list[Source], form: str, folder: str) -> list[Source]:
    """
    One file for each font: of those it is in, the one of this format and, among these, of this
    folder; else the first.
    """
    left_out: set[Path] = set()
    for files in doubles(sources):
        best = min(files, key=lambda s: (s.format != form, str(s.path.parent) != folder))
        left_out |= {s.path for s in files if s is not best}
    return [s for s in sources if s.path not in left_out]


def _batches(fonts: list[_Read]) -> list[list[_Read]]:
    batches: list[list[_Read]] = []
    for kind in (False, True):
        size = 0
        batch: list[_Read] = []
        for font in fonts:
            if font.postscript != kind:
                continue
            if batch and (len(batch) == MOST_FONTS or size + len(font.content) > MOST_BYTES):
                batches.append(batch)
                batch, size = [], 0
            batch.append(font)
            size += len(font.content)
        if batch:
            batches.append(batch)
    return batches


class ActiveFonts:
    """
    The fonts given to the other apps, of any folder, by the path of their file. One thread at a
    time changes them; ``progress`` can be asked meanwhile.
    """

    def __init__(self, system: System | None, copies: Path = COPIES) -> None:
        self.system = system
        self.fonts: dict[Path, Active] = {}
        #: What is being done: ``title``, ``done`` and ``total`` (fonts).
        self.progress: Json | None = None
        self._copies = copies
        self._folder: Path | None = None
        self._running: IO[bytes] | None = None
        self._count = 0
        self._closed = False
        self._lock = threading.RLock()

    def clean(self) -> None:
        """Deactivate and delete what a run of the app that ended badly left behind."""
        with self._lock:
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

    def activate(self, fonts: Iterable[Source]) -> tuple[list[tuple[Path, str]], list[Source]]:
        """
        Activate these files, one for each font. Returns those that can't be, with why, and the
        files that were active and gave their place to these.
        """
        with self._lock, self._working("Activating"):
            new = [f for f in fonts if f.path not in self.fonts]
            failed = self._give(new, len(new))
            refused = {path for path, _ in failed}
            given = {f.font for f in new if f.path not in refused}
            paths = {f.path for f in new}
            # The files they take the place of go after: a font refused leaves the one it had.
            old = [
                a.source
                for a in self.fonts.values()
                if a.source.font in given and a.path not in paths
            ]
            self._replace({s.path for s in old}, [])
            self._tell(bool(given))
            return failed, old

    def variable_and_static(self, families: set[str]) -> list[str]:
        """Which of these families are active both in a variable font and in static ones."""
        kinds: dict[str, set[bool]] = {}
        for font in list(self.fonts.values()):
            kinds.setdefault(font.source.family, set()).add(font.source.variable)
        return sorted(f for f in families if len(kinds.get(f, ())) > 1)

    def deactivate(self, paths: Iterable[Path]) -> int:
        """Take these fonts back from the other apps; returns how many were active."""
        with self._lock, self._working("Deactivating"):
            gone = {p for p in list(paths) if p in self.fonts}
            self._replace(gone, [])
            self._tell(bool(gone))
            return len(gone)

    def refresh(self, names: Callable[[Path], Source | None]) -> list[Path]:
        """
        Give the apps the fonts as their files are now: a file written since is copied again, one
        that is no longer there is deactivated. ``names`` gives a file as it is now, if it is
        known. Returns the files whose fonts changed.
        """
        if not self.fonts:
            return []
        with self._lock, self._working("Updating"):
            changed: list[Path] = []
            again: list[Source] = []
            for path, font in self.fonts.items():
                try:
                    if _stamp(path) == font.stamp:
                        continue
                    again.append(names(path) or font.source)
                except OSError:
                    pass
                changed.append(path)
            self._replace(set(changed), again)
            self._tell(bool(changed))
            return changed

    def moved(self, moves: Iterable[tuple[Path, Path]]) -> None:
        """Files renamed or moved: the font is the same, only its file has another path."""
        with self._lock:
            new = dict(moves)
            followed: dict[Path, Active] = {}
            for path, font in self.fonts.items():
                font.source = font.source._replace(path=new.get(path, path))
                followed[font.path] = font
            self.fonts = followed

    def close(self) -> None:
        """The app ends: no font stays active."""
        with self._lock:
            self.deactivate(list(self.fonts))
            self._closed = True
            if self._running is not None:
                self._running.close()
                self._running = None
            if self._folder is not None:
                # A copy that an app still has open stays: the next run deletes it.
                shutil.rmtree(self._folder, ignore_errors=True)
                self._folder = None

    @contextlib.contextmanager
    def _working(self, title: str) -> Iterator[None]:
        self.progress = {"title": title, "done": 0, "total": 0}
        try:
            yield
        finally:
            self.progress = None

    def _advance(self, fonts: int) -> None:
        if self.progress is not None:
            self.progress = {**self.progress, "done": self.progress["done"] + fonts}

    def _replace(self, gone: set[Path], new: list[Source]) -> None:
        """
        Take back the fonts ``gone`` and give the ``new`` ones. A copy goes whole: the fonts that
        were in it and stay are given again first, so that no app misses them.
        """
        old = {self.fonts[p].copy for p in gone}
        going = [f for f in self.fonts.values() if f.copy in old]
        stay = [f.source for f in going if f.path not in gone]
        if self.progress is not None:
            more = len(going) + len(stay) + len(new)
            self.progress = {**self.progress, "total": self.progress["total"] + more}
        for font in going:
            del self.fonts[font.path]
        if stay or new:
            self._give(stay + new)
        for copy in old:
            if self.system is not None:
                self.system.remove(copy)
            with contextlib.suppress(OSError):
                copy.unlink()
            self._advance(sum(1 for f in going if f.copy == copy))

    def _give(self, fonts: list[Source], total: int | None = None) -> list[tuple[Path, str]]:
        """Copy these files in as few as possible and give the copies to the system."""
        if self.system is None or self._closed:
            return [(path, "fonts can't be activated now") for path, *_ in fonts]
        if total is not None and self.progress is not None:
            self.progress = {**self.progress, "total": total}
        failed: list[tuple[Path, str]] = []
        read: list[_Read] = []
        for source in fonts:
            try:
                stamp = _stamp(source.path)
                read.append(_Read(source, source.path.read_bytes(), stamp))
            except OSError as e:
                failed.append((source.path, str(e)))
                self._advance(1)
        waiting = _batches(read)
        while waiting:
            batch = waiting.pop(0)
            if self._give_batch(batch):
                self._advance(len(batch))
            elif len(batch) == 1:
                failed.append((batch[0].source.path, "Windows refuses this font"))
                self._advance(1)
            else:
                # Windows refuses a collection for one of its fonts: the halves tell which.
                half = len(batch) // 2
                waiting[:0] = [batch[:half], batch[half:]]
        return failed

    def _give_batch(self, batch: list[_Read]) -> bool:
        if self.system is None:
            return False
        if self._folder is None:
            self._copies.mkdir(parents=True, exist_ok=True)
            self._folder = Path(tempfile.mkdtemp(dir=self._copies))
            self._running = (self._folder / RUNNING).open("wb")
        # Each copy has a name of its own: an app can still have the last one open.
        self._count += 1
        suffix = ".ttc" if len(batch) > 1 else batch[0].source.path.suffix.lower()
        copy = self._folder / f"{self._count}{suffix}"
        try:
            content = (
                batch[0].content if len(batch) == 1 else _collection([f.content for f in batch])
            )
            copy.write_bytes(content)
            given = self.system.add(copy)
        except (OSError, TTLibError, AssertionError, KeyError, ValueError, struct.error):
            given = False
        if not given:
            with contextlib.suppress(OSError):
                copy.unlink()
            return False
        for f in batch:
            self.fonts[f.source.path] = Active(f.source, copy, f.stamp)
        return True

    def _tell(self, changed: bool) -> None:
        if changed and self.system is not None:
            self.system.tell()
