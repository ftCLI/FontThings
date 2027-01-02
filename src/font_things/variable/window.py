"""
Variable fonts, the screen: the fonts open there, their Write and its Undo, the exports. It starts
alone (``variable-fonts [FONT...]``) or from FontThings, and shares nothing with its tools but the
code. What is changed waits in the page, which gives it here only to write it.
"""

import base64
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from io import BytesIO
from pathlib import Path
from typing import Any

from fontTools.ttLib import TTFont

from font_things.variable import edit, export, files
from font_things.variable.files import NotWritten, Written
from font_things.variable.font import NotReadable, read, variable_in
from font_things.variable.kept import Kept
from font_things.workspace import OTHERS

Json = dict[str, Any]
Stamp = tuple[int, int]
#: What the dialog that opens fonts lists.
FILES = "Fonts (*.ttf;*.otf;*.woff;*.woff2)"
#: The writes over the fonts that Undo can take back: each keeps its fonts twice.
STEPS = 10
HELP_LINKS = ("https://github.com/ftCLI/", "https://foundrytools-cli.readthedocs.io/")
#: How long closing the window waits for the font being made.
QUIT_WAIT = 30.0


def _stamp(path: Path) -> Stamp:
    try:
        st = path.stat()
    except OSError:
        return (0, -1)
    return (st.st_mtime_ns, st.st_size)


class VariableApi:
    """What the page calls. Attributes and methods with an underscore are not seen by it."""

    def __init__(
        self,
        paths: Sequence[Path | str] = (),
        on_written: Callable[[list[Path]], None] | None = None,
        blocked: Callable[[], str | None] | None = None,
        kept: Path | None = None,
    ) -> None:
        self._asked = [str(p) for p in paths]
        #: FontThings reads again the fonts written here, and says when it is writing them itself.
        self._on_written = on_written
        self._blocked = blocked
        #: In FontThings, its variable fonts (when they have to be taken) and the one to show.
        self._given: list[Path] | None = None
        self._shown: Path | None = None
        # Of the window, set when it opens.
        self._files_dialog: Callable[[], Sequence[str] | None] | None = None
        self._folder_dialog: Callable[[], str | None] | None = None
        self._close_window: Callable[[], None] | None = None
        self._quit_asked = self._quit_confirmed = False
        self._lock = threading.Lock()
        #: The fonts open by their id, with the stamp of their file when it was read.
        self._fonts: dict[int, tuple[Path, Json, Stamp]] = {}
        self._next = 1
        #: What is remembered; without a file, until the window is closed.
        self._kept = Kept(kept)
        self._writes: dict[int, list[Written]] = {}
        #: The fonts with changes that wait for Write, as the page says.
        self._waiting: set[int] = set()
        self._saving = False
        self._job: Json = {"running": False}
        self._stop = threading.Event()
        #: Cleared while the export is paused.
        self._go = threading.Event()
        self._go.set()
        #: The files the last export took the place of.
        self._replaced: list[Written] = []

    # The fonts -------------------------------------------------------------------------------

    def initial(self) -> Json:
        """
        The page has started, or FontThings shows it again: the fonts given are opened, and the
        page is told once which one to show (``show``) and what went wrong (``notice``).
        """
        paths, self._asked = self._asked, []
        shown, self._shown = self._shown, None
        notice, problems = self._take()
        if paths:
            try:
                problems = self.open(paths)["problems"]
            except ValueError as e:
                notice = str(e)
        with self._lock:
            show = next((i for i, f in self._fonts.items() if f[0] == shown), None)
        return {**self._state(problems, show), "notice": notice, "kept": self._kept.all()}

    def _ask(self, paths: Sequence[Path], shown: Path | None) -> None:
        """FontThings gives the variable fonts of its folder, and the one to show."""
        with self._lock:
            self._given = [p.resolve() for p in paths]
            self._shown = shown.resolve() if shown is not None else None

    def _take(self) -> tuple[str | None, list[str]]:
        """
        Open the fonts FontThings gave, in the place of those open; none, when it has no variable
        one. While something waits for Write those open stay. Gives what to say: of that, and of
        the fonts that can't be opened.
        """
        with self._lock:
            if self._given is None or set(self._given) == {p for p, *_ in self._fonts.values()}:
                return None, []
            if self._waiting or self._busy():
                return OTHERS.format("Variable fonts"), []
            paths, self._given = self._given, None
            self._fonts = {}
        if not paths:
            return None, []
        try:
            return None, self.open([str(p) for p in paths])["problems"]
        except ValueError as e:
            return str(e), []

    def open(self, paths: list[str]) -> Json:
        """
        Open these fonts, and the variable ones of these folders, in the place of those open. With
        none that can be opened, what was open stays; ``problems`` says which were not opened.
        """
        wanted: list[Path] = []
        problems: list[str] = []
        for given in paths:
            path = _path(given).resolve()
            inside = variable_in(path) if path.is_dir() else [path]
            if not inside:
                problems.append(f"There is no variable font in {path}.")
            wanted += inside
        found: list[tuple[Path, Json, Stamp]] = []
        for path in dict.fromkeys(wanted):
            stamp = _stamp(path)
            try:
                found.append((path, read(path), stamp))
            except NotReadable as e:
                problems.append(str(e))
        if not found:
            raise ValueError(" ".join(problems) or "No font was chosen.")
        with self._lock:
            if self._busy():
                raise RuntimeError("Wait for the export to finish.")
            self._fonts = {}
            for path, info, stamp in found:
                self._fonts[self._next] = (path, _listed(self._next, info, stamp), stamp)
                self._next += 1
            self._writes, self._replaced = {}, []
            self._waiting = set()
            self._job = {"running": False}
        return self._state(problems)

    def pick_fonts(self) -> Json | None:
        picked = self._files_dialog() if self._files_dialog is not None else None
        return self.open([str(p) for p in picked]) if picked else None

    def pick_folder(self) -> Json | None:
        picked = self._folder_dialog() if self._folder_dialog is not None else None
        return self.open([picked]) if picked else None

    def pick_output_folder(self) -> str | None:
        return self._folder_dialog() if self._folder_dialog is not None else None

    def fresh(self) -> Json | None:
        """
        The fonts whose files FontThings or another program changed, read again when the window
        comes back to the front; ``None`` when they are all as they were.
        """
        with self._lock:
            if self._busy():
                return None
            old = [i for i, (p, _, stamp) in self._fonts.items() if _stamp(p) != stamp]
        problems: list[str] = []
        for font_id in old:
            try:
                self._read_again([font_id])
            except NotReadable as e:
                problems.append(str(e))
                with self._lock:
                    path, info, _ = self._fonts[font_id]
                    self._fonts[font_id] = (path, info, _stamp(path))
        return self._state(problems) if old else None

    def data(self, font_id: int) -> str:
        """The bytes of a font, for the page to draw with."""
        return base64.b64encode(self._bytes(font_id)).decode("ascii")

    def keep(self, name: str, value: Any) -> None:
        """Remember something for the next time."""
        self._kept.put(name, value)

    # Write -----------------------------------------------------------------------------------

    def waiting(self, font_ids: list[int]) -> None:
        """The page says which fonts have changes that wait for Write."""
        self._waiting = set(font_ids) & self._fonts.keys()

    def _restarted(self) -> None:
        """The page was loaded again: what waited was in it."""
        self._waiting = set()

    def _waits(self) -> int:
        """How many fonts wait for Write. It takes no lock: FontThings asks under its own."""
        return len(self._waiting)

    def write(
        self,
        font_ids: list[int],
        names: list[str],
        changes: Json,
        output_dir: str | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Put the changes in the fonts (``names``: the family of each one): in their files, as one
        write that :meth:`travel` takes back, or in copies. All are made before one is written.
        """
        with self._lock:
            if self._saving:
                raise RuntimeError("Wait for the write to finish.")
            self._check_blocked()
            self._saving = True
        try:
            made = self._made(
                font_ids, names, edit.Changes.from_json(changes), reorder_tables, stamp
            )
            if output_dir is not None:
                folder, out = _folder(output_dir), list[Path]()
                for w in made:
                    taken = [*self._paths(), *out]
                    to = export.file_of(folder, w.path.stem, w.path.suffix, taken, True)
                    files.write(to, w.after)
                    out.append(to)
                return {"opened": None, "write": None, "files": [str(p) for p in out]}
            files.put(made)
            self._read_again(font_ids)
        finally:
            self._saving = False
        with self._lock:
            write, self._next = self._next, self._next + 1
            self._writes[write] = made
            while len(self._writes) > STEPS:
                del self._writes[min(self._writes)]
        self._written([w.path for w in made])
        return {"opened": self._state(), "write": write, "files": []}

    def _made(
        self,
        font_ids: list[int],
        names: list[str],
        what: edit.Changes,
        reorder_tables: bool,
        stamp: bool,
    ) -> list[Written]:
        made: list[Written] = []
        for font_id, family in zip(font_ids, names, strict=True):
            before, path = self._bytes(font_id), self._path(font_id)
            try:
                font = TTFont(BytesIO(before), recalcTimestamp=stamp)
                edit.apply(font, what, font_id, family)
                made.append(Written(path, before, _bytes_of(font, reorder_tables)))
            except ValueError as e:
                raise ValueError(f"{path.name}: {e}") from e
        return made

    def travel(self, write: int, back: bool) -> Json:
        """Undo (``back``) or Redo of a write over the fonts."""
        if write not in self._writes:
            raise ValueError(f"Only the last {STEPS} writes can be taken back")
        self._check_blocked()
        fonts = self._writes[write]
        files.put(fonts, back)
        paths = {f.path for f in fonts}
        with self._lock:
            ids = [i for i, (p, *_) in self._fonts.items() if p in paths]
        self._read_again(ids)
        self._written(list(paths))
        return self._state()

    def _written(self, paths: list[Path]) -> None:
        if paths and self._on_written is not None:
            self._on_written(paths)

    def _check_blocked(self) -> None:
        if self._blocked is not None and (reason := self._blocked()):
            raise RuntimeError(f"FontThings is writing the fonts. {reason}")

    def _busy(self) -> bool:
        return self._saving or bool(self._job["running"])

    def _writing(self) -> bool:
        """Whether the fonts themselves are being written: the exports make new files."""
        return self._saving

    # Exporting ---------------------------------------------------------------------------------

    def plan_static(self, items: list[Json], formats: list[str], folder: str) -> list[Json]:
        """What an export would make, font by font: its file, and why it can't be made."""
        seen: set[str] = set()
        found: list[Json] = []
        for item in items:
            one: Json = {"file": "", "problem": None, "exists": False}
            found.append(one)
            try:
                stem = _static(item).stem
            except ValueError as e:
                one["problem"] = str(e)
                continue
            one["file"] = stem
            if stem.lower() in seen:
                one["problem"] = f"Another instance is {stem} too: give one of them another name"
            seen.add(stem.lower())
            if folder.strip():
                one["exists"] = any(
                    (_path(folder) / f"{stem}{self._suffix(item['id'], f)}").exists()
                    for f in formats
                )
        return found

    def export_static(
        self,
        items: list[Json],
        formats: list[str],
        folder: str,
        replace: bool,
        overlaps: str = "keep",
    ) -> Json:
        """
        Start making a static font of each item (``id``, ``at``, ``family``, ``style`` and what
        only the page knows of the style: ``more``).
        """
        plan = self.plan_static(items, formats, "")
        problem = next((p["problem"] for p in plan if p["problem"]), None)
        if problem:
            raise ValueError(problem)
        todo = [_static(i) for i in items]
        sources = {w.font_id: self._bytes(w.font_id) for w in todo}

        def make(k: int) -> tuple[TTFont, str]:
            return export.make_static(sources[todo[k].font_id], todo[k], overlaps), todo[k].stem

        titles = [f"{w.family} {w.style}" for w in todo]
        return self._start(titles, make, formats, _folder(folder), replace)

    def export_smaller(
        self, items: list[Json], changes: Json, formats: list[str], folder: str, replace: bool
    ) -> Json:
        """
        Start making a variable font with less of its axes of each item (``id``, ``was``,
        ``family``, ``style``, ``limits``), with the changes that wait for Save.
        """
        what = edit.Changes.from_json(changes)
        todo = [
            export.Smaller(
                i["id"],
                {t: (float(a), float(d), float(b)) for t, (a, d, b) in i["limits"].items()},
                i["was"],
                " ".join(i["family"].split()),
                i["style"],
                _style(i),
            )
            for i in items
        ]
        sources = {w.font_id: self._bytes(w.font_id) for w in todo}

        def make(k: int) -> tuple[TTFont, str]:
            return export.make_smaller(sources[todo[k].font_id], todo[k], what)

        # How large each font is: only a desktop one tells what was saved, a web one is compressed.
        sizes = [
            len(sources[w.font_id]) if self._path(w.font_id).suffix[1:] in ("ttf", "otf") else 0
            for w in todo
        ]
        titles = [w.family for w in todo]
        return self._start(titles, make, formats, _folder(folder), replace, sizes)

    def job(self) -> Json:
        """How the export is going."""
        with self._lock:
            return {**self._job}

    def _leave(self) -> None:
        """FontThings leaves the folder: an export stops after the font being made."""
        self.stop()

    def stop(self) -> None:
        """Stop the export after the font being made; the files made stay."""
        self._stop.set()
        self._go.set()

    def pause(self, on: bool) -> Json:
        """Pause the export after the font being made, or go on."""
        if on:
            self._go.clear()
        else:
            self._go.set()
        self._tell(paused=on)
        return self.job()

    def put_back(self) -> Json:
        """The files that the last export took the place of are as before; the new ones stay."""
        self._check_blocked()
        files.put(self._replaced, back=True)
        written = [w.path for w in self._replaced]
        self._replaced = []
        self._written(written)
        self._tell(replaced=0)
        return self.job()

    def _start(
        self,
        titles: list[str],
        make: Callable[[int], tuple[TTFont, str]],
        formats: Sequence[str],
        folder: Path,
        replace: bool,
        sizes: Sequence[int] = (),
    ) -> Json:
        if not formats or not titles:
            raise ValueError("Choose at least one format and one instance")
        self._check_blocked()
        with self._lock:
            if self._job["running"]:
                raise ValueError("Another export is running")
            self._stop.clear()
            self._go.set()
            self._replaced = []
            self._job = {
                "running": True,
                "done": 0,
                "total": len(titles),
                "now": titles[0],
                "files": 0,
                "folder": str(folder),
                "problems": [],
                "stopped": False,
                "paused": False,
                "replaced": 0,
                #: Of the desktop fonts made, how large they were and are.
                "sizes": None,
            }

        def run() -> None:
            out: list[Path] = []
            problems: list[str] = []
            replaced: list[Written] = []
            was = now = 0
            try:
                for k, title in enumerate(titles):
                    self._go.wait()
                    if self._stop.is_set():
                        break
                    self._tell(now=title)
                    try:
                        font, stem = make(k)
                        for name in formats:
                            suffix = f".{name}" if export.FLAVORS[name] else export.extension(font)
                            font.flavor = export.FLAVORS[name]
                            path = export.file_of(
                                folder, stem, suffix, [*self._paths(), *out], replace
                            )
                            data = _bytes_of(font)
                            before = path.read_bytes() if path.exists() else None
                            files.write(path, data)
                            if before is not None:
                                replaced.append(Written(path, before, data))
                            if k < len(sizes) and sizes[k] and name == "desktop":
                                was, now = was + sizes[k], now + len(data)
                            out.append(path)
                    except Exception as e:  # noqa: BLE001 - said in the bar; the others go on
                        problems.append(f"{title}: {e}")
                    self._tell(done=k + 1, files=len(out), problems=[*problems])
            finally:
                done = self.job()["done"]
                self._replaced = replaced
                self._written([w.path for w in replaced])
                self._tell(
                    running=False,
                    paused=False,
                    stopped=done < len(titles),
                    replaced=len(replaced),
                    sizes=[was, now] if was else None,
                )

        # Taken before it starts: a small export can end first, and the page waits for the end only
        # of one that it was told is running.
        started = self.job()
        threading.Thread(target=run, daemon=True).start()
        return started

    def _tell(self, **now: Any) -> None:
        with self._lock:
            self._job.update(now)

    # Inside ----------------------------------------------------------------------------------

    def _path(self, font_id: int) -> Path:
        with self._lock:
            if font_id not in self._fonts:
                raise ValueError("This font is no longer open.")
            return self._fonts[font_id][0]

    def _paths(self) -> list[Path]:
        with self._lock:
            return [p for p, *_ in self._fonts.values()]

    def _suffix(self, font_id: int, name: str) -> str:
        with self._lock:
            desktop = self._fonts[font_id][1]["desktop"].lower()
        return f".{desktop if name == 'desktop' else name}"

    def _bytes(self, font_id: int) -> bytes:
        path = self._path(font_id)
        try:
            return path.read_bytes()
        except OSError as e:
            raise NotWritten(f"{path.name} can't be read: is it still in {path.parent}?") from e

    def _read_again(self, font_ids: Sequence[int]) -> None:
        for font_id in font_ids:
            path = self._path(font_id)
            stamp = _stamp(path)
            info = _listed(font_id, read(path), stamp)
            with self._lock:
                self._fonts[font_id] = (path, info, stamp)

    def _state(self, problems: Sequence[str] = (), show: int | None = None) -> Json:
        with self._lock:
            fonts = [info for _, info, _ in self._fonts.values()]
        return {"fonts": fonts, "show": show, "problems": list(problems)}

    # The window ------------------------------------------------------------------------------

    def unsaved(self) -> Json:
        """What opening other fonts or closing the window loses or stops."""
        return {"fonts": len(self._waiting), "writing": self._busy()}

    def _may_close_window(self) -> bool:
        """As the one of FontThings (:class:`font_things.api.Api`): the page asks first."""
        if self._quit_confirmed or self._quit_asked:
            return True
        self._quit_asked = bool(self._waiting) or self._busy()
        return not self._quit_asked

    def quit_asked(self) -> Json:
        """The page shows its question about closing the window: what would be lost."""
        self._quit_asked = False
        return self.unsaved()

    def quit(self) -> None:
        """Close the window, whatever waits: the user said so. The font in hand is finished."""
        self._quit_confirmed = True
        self.stop()
        end = time.monotonic() + QUIT_WAIT
        while self._busy() and time.monotonic() < end:
            time.sleep(0.05)
        if self._close_window is not None:
            self._close_window()

    def open_link(self, url: str) -> Json:
        """Open a page of the documentation (the Help menu) in the browser of the system."""
        if not url.startswith(HELP_LINKS):
            raise ValueError("Not a page of the documentation")
        import webbrowser  # noqa: PLC0415

        webbrowser.open(url)
        return {"ok": True}


def _listed(font_id: int, info: Json, stamp: Stamp) -> Json:
    """A font for the page, which draws it again when its ``stamp`` is another one."""
    return {"id": font_id, "stamp": "-".join(map(str, stamp)), **info}


def _path(typed: str) -> Path:
    return Path(typed.strip().strip('"')).expanduser()


def _folder(typed: str) -> Path:
    folder = _path(typed)
    if not typed.strip() or not folder.is_absolute():
        raise ValueError("Choose the folder of the new files")
    if folder.exists() and not folder.is_dir():
        raise ValueError(f"{folder} is a file, not a folder")
    return folder.resolve()


def _static(item: Mapping[str, Any]) -> export.Static:
    at = {t: float(v) for t, v in item["at"].items()}
    return export.Static(item["id"], at, item["family"], item["style"], _style(item))


def _style(item: Mapping[str, Any]) -> export.Style:
    return export.Style(**(item.get("more") or {}))


def _bytes_of(font: TTFont, reorder_tables: bool = True) -> bytes:
    out = BytesIO()
    font.save(out, reorderTables=reorder_tables)
    return out.getvalue()
