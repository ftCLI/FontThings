"""
OTF hinting: the zones, the stem widths and the hints of the static PostScript fonts, on a screen of
its own. It starts alone (``otf-hinting [FONT...]``) or from FontThings, and
shares nothing with its tools but the code: it has its own Write and its own Undo.

What is measured and written is in :mod:`font_things.stems`; here are the fonts open, what waits
for Write, the steps of Undo and the window.
"""

import os
import threading
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

from fontTools.ttLib import TTFont
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font

from font_things import apart, pixels, stems, stems_recalc
from font_things.history import Step, WriteHistory
from font_things.jobs import Job
from font_things.saving import change_font
from font_things.workspace import OTHERS, ps_hinted

Json = dict[str, Any]
#: What the dialog that opens fonts lists.
FILES = "PostScript fonts (*.otf;*.woff;*.woff2)"
SUFFIXES = (".otf", ".woff", ".woff2", ".ttf")
#: The fonts measured that are kept, and the steps of Undo.
KEPT, STEPS = 6, 100
HELP_LINKS = ("https://github.com/ftCLI/", "https://foundrytools-cli.readthedocs.io/")
#: How long closing the window waits for the font being written.
QUIT_WAIT = 30.0
Stamp = tuple[int, int]


@dataclass(frozen=True)
class Entry:
    path: Path
    family: str
    #: The values it has, and the stamp of the file they were read from.
    now: stems.Choice = stems.Choice()
    hinted: bool = False
    stamp: Stamp = (0, -1)
    #: The place in its family: from the lightest, an upright one before its italic.
    place: tuple[int, bool] = (400, False)


@dataclass(frozen=True)
class _Choices:
    """What waits for Write: a step of Undo goes back to it."""

    title: str
    works: dict[Path, stems.Work]


@dataclass(frozen=True)
class _Before:
    """What waited before a write: it waits again when the write is taken back."""

    undo: tuple[_Choices, ...]
    works: dict[Path, stems.Work]


def _stamp(path: Path) -> Stamp:
    try:
        st = path.stat()
    except OSError:
        return (0, -1)
    return (st.st_mtime_ns, st.st_size)


def _postscript(path: Path) -> bool:
    """Told from the first bytes: a folder can have hundreds of other fonts."""
    with path.open("rb") as file:
        head = file.read(8)
    return b"OTTO" in (head[:4], head[4:8] if head[:4] in (b"wOFF", b"wOF2") else b"")


def read_entry(path: Path) -> Entry | None:
    """A font that can be opened here; ``None`` for a TrueType or a variable one."""
    if not _postscript(path):
        return None
    stamp = _stamp(path)
    with TTFont(path, lazy=True) as font:
        if "CFF " not in font or "fvar" in font:
            return None
        family = font["name"].getBestFamilyName() if "name" in font else None
        os2 = font.get("OS/2")
        place = (os2.usWeightClass, bool(os2.fsSelection & 0x201)) if os2 else (400, False)
        now, hinted = stems.read_now(font), ps_hinted(font)
        return Entry(path, family or "", now, hinted, stamp, place)


def write_font(path: Path, work: stems.Work, options: SaveOptions, stamp: bool) -> Json:
    """Write into a font what was chosen for it, in another process (:mod:`font_things.apart`)."""

    def change(font: Font) -> list[str]:
        messages: list[str] = []
        changed = stems.apply(font, work, messages)
        return [*messages, "Written"] if changed else []

    return change_font(path, change, options, stamp)


class StemhistApi:
    """What the page calls. Attributes and methods with an underscore are not seen by it."""

    def __init__(
        self,
        paths: Sequence[Path | str] = (),
        on_written: Callable[[list[Path]], None] | None = None,
        blocked: Callable[[], str | None] | None = None,
    ) -> None:
        self._paths = [str(p) for p in paths]
        #: FontThings reads again the fonts written here, and says when it is writing them itself.
        self._on_written = on_written
        self._blocked = blocked
        #: In FontThings, its fonts that are for this tool (when they have to be taken) and the one
        #: to show.
        self._given: list[Path] | None = None
        self._shown: Path | None = None
        # Of the window, set when it opens.
        self._files_dialog: Callable[[], Sequence[str] | None] | None = None
        self._folder_dialog: Callable[[], str | None] | None = None
        self._close_window: Callable[[], None] | None = None
        self._quit_asked = self._quit_confirmed = False
        self._lock = threading.RLock()
        #: The measures and the previews of the font shown: one at a time, the last one asked for.
        self._measuring = threading.Lock()
        self._fonts: list[Entry] = []
        self._skipped: list[str] = []
        self._measured: dict[tuple[Any, ...], stems.Measured] = {}
        self._edges: dict[tuple[Path, Stamp], Json] = {}
        self._asked = self._asked_pixels = 0
        self._works: dict[Path, stems.Work] = {}
        self._undo: list[_Choices] = []
        self._redo: list[_Choices] = []
        self._writes = WriteHistory()
        self._job: Job | None = None
        self._report: Json | None = None

    # The fonts -------------------------------------------------------------------------------

    def initial(self) -> Json:
        """
        The page has started, or FontThings shows it again: the fonts given are opened, and the
        page is told once which one to show (``show``) and what went wrong (``notice``).
        """
        paths, self._paths = self._paths, []
        shown, self._shown = self._shown, None
        notice = self._take()
        # FontThings may have written them meanwhile.
        self._read_again()
        if paths:
            try:
                self.open(paths)
            except (ValueError, OSError) as e:
                notice = str(e)
        state = self.state()
        ids = [i for i, f in enumerate(self._fonts) if f.path == shown]
        return {**state, "show": ids[0] if ids else None, "notice": notice}

    def _ask(self, paths: Sequence[Path], shown: Path | None) -> None:
        """FontThings gives the fonts of its folder that are for this tool, and the one to show."""
        with self._lock:
            self._given = [p.resolve() for p in paths]
            self._shown = shown.resolve() if shown is not None else None

    def _take(self) -> str | None:
        """
        Open the fonts FontThings gave, in the place of those open; none, when it has none for
        this tool. While something waits for Write those open stay, and this says so.
        """
        with self._lock:
            if self._given is None or set(self._given) == {f.path for f in self._fonts}:
                return None
            if self._works or self._busy():
                return OTHERS.format("OTF hinting")
            paths, self._given = self._given, None
            self._fonts, self._skipped = [], []
            if paths:
                try:
                    self.open([str(p) for p in paths])
                except (ValueError, OSError) as e:
                    return str(e)
            return None

    def pick_fonts(self) -> Json | None:
        picked = self._files_dialog() if self._files_dialog is not None else None
        return self.open([str(p) for p in picked]) if picked else None

    def pick_folder(self) -> Json | None:
        picked = self._folder_dialog() if self._folder_dialog is not None else None
        return self.open([picked]) if picked else None

    def pick_output_folder(self) -> str | None:
        return self._folder_dialog() if self._folder_dialog is not None else None

    def open(self, paths: list[str]) -> Json:
        """
        Open these fonts, and those of these folders, in the place of the ones open. Nothing is
        written. With none that can be opened, what was open stays.
        """
        files: list[Path] = []
        for given in paths:
            path = Path(given).expanduser().resolve()
            if path.is_dir():
                found = (p for p in path.iterdir() if p.suffix.lower() in SUFFIXES)
                files += sorted((p for p in found if p.is_file()), key=lambda p: p.name.lower())
            elif path.is_file():
                files.append(path)
            else:
                raise ValueError(f"Not found: {path}")
        fonts: list[Entry] = []
        skipped: list[str] = []
        for path in dict.fromkeys(files):
            try:
                entry = read_entry(path)
            except Exception:  # noqa: BLE001 - a broken font is left out as the others
                entry = None
            if entry is None:
                skipped.append(path.name)
            else:
                fonts.append(entry)
        if not fonts:
            raise ValueError("No static PostScript font here: only they have zones and stems.")
        with self._lock:
            self._check_idle()
            self._fonts, self._skipped = fonts, skipped
            self._measured, self._works = {}, {}
            self._undo, self._redo = [], []
            self._writes = WriteHistory()
            self._job = self._report = None
            return self.state()

    def _read_again(self) -> None:
        """The values of the fonts whose file is another one now."""
        with self._lock:
            for i, font in enumerate(self._fonts):
                if _stamp(font.path) == font.stamp:
                    continue
                try:
                    read = read_entry(font.path)
                except Exception:  # noqa: BLE001 - what is wrong with it is said when it is shown
                    read = None
                self._fonts[i] = read or font

    def edges(self, font_ids: list[int]) -> Json:
        """
        Where some letters of these fonts end, by font id: the page names their zones with them.
        It is no part of opening the fonts, as the glyphs have to be drawn.
        """
        found: Json = {}
        for i in font_ids:
            with self._lock:
                font = self._entry(i)
            key = (font.path, font.stamp)
            if key not in self._edges:
                try:
                    self._edges[key] = stems.read_edges(font.path)
                except Exception:  # noqa: BLE001 - its zones have no name
                    self._edges[key] = {"upm": 1000, "ends": {}}
            found[str(i)] = self._edges[key]
        return found

    def _folder(self) -> Path:
        """The folder that holds all the fonts: copies keep the subfolders from there."""
        return Path(os.path.commonpath([f.path.parent for f in self._fonts]))

    def _entry(self, font_id: int) -> Entry:
        if not 0 <= font_id < len(self._fonts):
            raise ValueError("This font is no longer open.")
        return self._fonts[font_id]

    def state(self) -> Json:
        """The fonts open, what waits, what Undo and Redo do next, and how a write goes."""
        with self._lock:
            folder = self._folder() if self._fonts else None
            return {
                "folder": str(folder) if folder else "",
                "fonts": [
                    {
                        "id": i,
                        "file": f.path.relative_to(folder).as_posix() if folder else "",
                        "family": f.family,
                        "place": list(f.place),
                        "values": (w.choice if (w := self._works.get(f.path)) else f.now).json(),
                        "hinted": f.hinted,
                        "hints": w.hints if w else "keep",
                    }
                    for i, f in enumerate(self._fonts)
                ],
                "skipped": self._skipped,
                "changed": [i for i, f in enumerate(self._fonts) if f.path in self._works],
                "wrong": [
                    {"id": i, "text": f"{f.path.name}: {text}"}
                    for i, f in enumerate(self._fonts)
                    if (text := self._problem(f.path))
                ],
                "undo": self._undo[-1].title if self._undo else self._writes.undo_title,
                "redo": self._redo[-1].title if self._redo else self._writes.redo_title,
                "job": self._job.progress() if self._job is not None else None,
                "report": self._report,
            }

    def _problem(self, path: Path) -> str | None:
        """Why what was chosen can't be written."""
        work = self._works.get(path)
        return next((p["text"] for p in work.problems() if p["stops"]), None) if work else None

    # What is chosen --------------------------------------------------------------------------

    def stems_state(self, font_id: int, whole: bool = False, curves: bool = False) -> Json | None:
        """
        What is measured on a font (its letters and figures, or its ``whole`` glyph set; with
        ``curves`` the round strokes too), the values it has, those foundrytools-cli would choose
        and those chosen here; ``None`` when another font was asked for meanwhile.
        """
        with self._lock:
            path = self._entry(font_id).path
            self._asked += 1
            asked = self._asked
        key = (path, _stamp(path), whole, curves)
        with self._measuring:
            if key not in self._measured:
                if asked != self._asked:
                    return None
                measured = apart.run(stems.measure, path, whole, curves)
                while len(self._measured) >= KEPT:
                    self._measured.pop(next(iter(self._measured)))
                self._measured[key] = measured
            measured = self._measured[key]
        with self._lock:
            work = self._works.get(path)
            if work is not None and (work.now, work.hinted) != (measured.now, measured.hinted):
                # Another program wrote the font: what was chosen waits over the values of now.
                self._put(path, measured, work.choice)
            return {**measured.json(), **self._chosen(path, measured)}

    def stems_choose(
        self, font_id: int, choice: Json, whole: bool = False, curves: bool = False
    ) -> Json:
        """Choose the zones and the stems of a font: one step of Undo, that waits for Write."""
        with self._lock:
            self._check_idle()
            path = self._entry(font_id).path
            measured = self._measured.get((path, _stamp(path), whole, curves))
            if measured is None:
                raise RuntimeError("The font has changed: it is measured again.")
            chosen = stems.choice_of(choice)
            before = dict(self._works)
            old = before[path].choice if path in before else measured.now
            self._put(path, measured, chosen)
            new = self._works[path].choice if path in self._works else measured.now
            if new != old:
                title = f"{stems.step_title(old, new)} of {path.name}"
                self._undo.append(_Choices(title, before))
                del self._undo[:-STEPS]
                self._redo = []
            return self._chosen(path, measured)

    def recalculate(self, font_ids: list[int] | None, options: Json) -> Json:
        """
        Measure the zones, the stems or both of all the fonts, or only of ``font_ids``, in a thread,
        with the options of ftcli. What changes waits for Write, as one step of Undo; stopped, none
        changes.
        """
        asked = stems_recalc.options_of(options)
        with self._lock:
            self._check_idle()
            chosen = range(len(self._fonts)) if font_ids is None else sorted(set(font_ids))
            paths = [self._entry(i).path for i in chosen]
            if not paths:
                raise ValueError("No font to recalculate.")
            before = dict(self._works)

            def do(path: Path) -> Json:
                waiting = before[path].choice if path in before else None
                try:
                    found = apart.run(stems_recalc.recalculate, path, waiting, asked)
                except Exception as e:  # noqa: BLE001 - the others go on, and the page says why
                    return {"path": path, "error": str(e) or type(e).__name__}
                return {"path": path, "found": found}

            self._report = None
            self._job = Job(
                "recalculate",
                paths,
                do,
                lambda job: self._recalculated(job, asked, before),
                name=lambda p: str(p.name),
                together=apart.TOGETHER,
            ).start()
            return self.state()

    def change_hints(
        self,
        font_ids: list[int] | None,
        hints: str,
        fix_stems: bool = True,
        tolerance: int = stems.DEFAULT_TOLERANCE,
        drop: bool = False,
    ) -> Json:
        """
        New hints for all the fonts, or only for ``font_ids``, or those they have fixed or removed
        (``drop``: with the zones and the stems). It waits for Write, as one step of Undo. A font
        with no zones gets those measured first, which takes a thread.
        """
        if hints not in stems.HINTS:
            raise ValueError(f"Unknown change of the hints: {hints}")
        with self._lock:
            self._check_idle()
            chosen = range(len(self._fonts)) if font_ids is None else sorted(set(font_ids))
            paths = [self._entry(i).path for i in chosen]
            if not paths:
                raise ValueError("No font to change.")
            before = dict(self._works)

            def do(path: Path) -> Json:
                try:
                    work = before.get(path) or stems.read_work(path)
                    if hints == "new" and not work.choice.zones:
                        work = self._with_values(path, work)
                except Exception as e:  # noqa: BLE001 - the others go on, and the page says why
                    return {"path": path, "error": str(e) or type(e).__name__}
                choice = replace(work.choice, hints=hints, fix_stems=fix_stems, tolerance=tolerance)
                if hints == "remove" and drop and work.hinted:
                    choice = stems.without_values(choice)
                choice = stems.settled(choice, work.now, work.hinted)
                return {"path": path, "work": replace(work, choice=choice)}

            self._report = None
            self._job = Job(
                "hints",
                paths,
                do,
                lambda job: self._hints_changed(job, hints, before),
                name=lambda p: str(p.name),
                together=apart.TOGETHER,
            ).start()
            return self.state()

    def _with_values(self, path: Path, work: stems.Work) -> stems.Work:
        """With the zones and the stems measured; as it is when a font has no Latin letters."""
        try:
            options = stems_recalc.Options()
            return apart.run(stems_recalc.recalculate, path, work.choice, options).work
        except ValueError:
            return work

    def _hints_changed(self, job: Job, hints: str, before: dict[Path, stems.Work]) -> None:
        works = {} if job.cancelled else {r["path"]: r["work"] for r in job.results if "work" in r}
        with self._lock:
            changed = 0
            for path, work in works.items():
                changed += work.choice != (before[path].choice if path in before else work.now)
                if work.choice == work.now:
                    self._works.pop(path, None)
                else:
                    self._works[path] = work
            if changed:
                what = {
                    "new": "New hints for",
                    "fix": "Fixed the overlapping stems of",
                    "remove": "Removed the hints of",
                    "keep": "Left the hints of",
                }[hints]
                fonts = f"{changed} font{'' if changed == 1 else 's'}"
                self._undo.append(_Choices(f"{what} {fonts}", before))
                del self._undo[:-STEPS]
                self._redo = []
            self._report = {
                "kind": "hints",
                "changed": changed,
                "total": len(job.items),
                "failed": [f"{r['path'].name}: {r['error']}" for r in job.results if "error" in r],
                "cancelled": job.cancelled,
            }

    def _recalculated(
        self, job: Job, asked: stems_recalc.Options, before: dict[Path, stems.Work]
    ) -> None:
        good = [] if job.cancelled else [r for r in job.results if "found" in r]
        works = [r["found"].work for r in good]
        if asked.zones and asked.family:
            works = stems_recalc.with_families(r["found"] for r in good)
        with self._lock:
            changed = 0
            for path, work in zip([r["path"] for r in good], works, strict=True):
                old = before[path].choice if path in before else work.now
                changed += work.choice != old
                if work.choice == work.now:
                    self._works.pop(path, None)
                else:
                    self._works[path] = work
            if changed:
                what = " and ".join(
                    name for name, on in (("zones", asked.zones), ("stems", asked.stems)) if on
                )
                fonts = f"{changed} font{'' if changed == 1 else 's'}"
                self._undo.append(_Choices(f"Recalculated {what} of {fonts}", before))
                del self._undo[:-STEPS]
                self._redo = []
            self._report = {
                "kind": "recalculate",
                "changed": changed,
                "total": len(job.items),
                "failed": [f"{r['path'].name}: {r['error']}" for r in job.results if "error" in r],
                "cancelled": job.cancelled,
            }

    def _put(self, path: Path, measured: stems.Measured, choice: stems.Choice) -> None:
        work = stems.work_of(measured, choice)
        if work.choice == measured.now:
            self._works.pop(path, None)
        else:
            self._works[path] = work

    def _chosen(self, path: Path, measured: stems.Measured) -> Json:
        work = self._works.get(path)
        shown = work or stems.work_of(measured, measured.now)
        return {
            "choice": shown.choice.json(),
            "hints": shown.hints,
            "changed": work is not None,
            "problems": shown.problems(),
        }

    def stems_pixels(self, font_id: int, text: str, sizes: list[int]) -> Json | None:
        """
        A text pixel by pixel, now and with what was chosen, at each size; ``None`` when another
        preview was asked for meanwhile, or nothing was chosen that can be written.
        """
        sizes = [size for size in sizes if size in pixels.SIZES]
        with self._lock:
            path = self._entry(font_id).path
            work = self._works.get(path)
            if self._problem(path):
                return None
            self._asked_pixels += 1
            asked = self._asked_pixels
        with self._measuring:
            if asked != self._asked_pixels:
                return None
            tried = stems.try_choice(path, work, text)
        now = pixels.draw(tried.before, tried.glyphs, sizes)
        after = now if work is None else pixels.draw(tried.after, tried.glyphs, sizes)
        return {"own": tried.own, "messages": [], "now": now, "after": after}

    # Undo, Redo and Write --------------------------------------------------------------------

    def travel(self, back: bool = True) -> Json:
        """Undo or Redo the last choice; with none left, the last write over the fonts."""
        written: list[Path] = []
        with self._lock:
            self._check_idle()
            source, target = (self._undo, self._redo) if back else (self._redo, self._undo)
            if source:
                step = source.pop()
                target.append(replace(step, works=dict(self._works)))
                self._works = step.works
            elif (write := self._travel_write(back)) is not None:
                written = [f.path for f in write.fonts]
                before: _Before = write.extra
                if back:
                    self._undo = [] if self._works else list(before.undo)
                    self._works = {**before.works, **self._works}
                else:
                    for path, work in before.works.items():
                        now = self._works.get(path)
                        if path in written and now is not None and now.choice == work.choice:
                            del self._works[path]
                    self._undo = []
                self._redo = []
        if written:
            self._read_again()
        self._tell(written)
        return self.state()

    def _travel_write(self, back: bool) -> Step | None:
        self._check_blocked()
        return self._writes.travel(back)

    def review(self) -> list[Json]:
        """What each font gets from a write: a line for each value, now and after."""
        with self._lock:
            found = []
            for i, font in enumerate(self._fonts):
                if (work := self._works.get(font.path)) is None:
                    continue
                lines: list[Json] = [
                    {"label": label, "old": old, "new": new} for label, old, new in work.lines()
                ]
                found.append({"id": i, "file": font.path.name, "lines": lines})
            return found

    def write(
        self,
        font_ids: list[int] | None = None,
        output_dir: str | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Write what waits into the fonts, all of them or only ``font_ids``, in a thread: over the
        originals, as one step of Undo, or as copies in ``output_dir``.
        """
        with self._lock:
            self._check_idle()
            self._check_blocked()
            chosen = range(len(self._fonts)) if font_ids is None else sorted(set(font_ids))
            paths = [p for i in chosen if (p := self._entry(i).path) in self._works]
            if not paths:
                raise ValueError("Nothing to write: no font changes.")
            if wrong := [f"{p.name}: {text}" for p in paths if (text := self._problem(p))]:
                raise ValueError("Nothing was written: " + "; ".join(wrong))
            works = {p: self._works[p] for p in paths}
            before = _Before(tuple(self._undo), dict(works))
            folder = self._folder()

            def do(path: Path) -> Json:
                out = Path(output_dir).expanduser() if output_dir else None
                if out is not None:
                    out = out / path.parent.relative_to(folder)
                save = SaveOptions(output_dir=out, overwrite=True, reorder_tables=reorder_tables)
                try:
                    done = apart.run(write_font, path, works[path], save, stamp)
                except apart.Ended as e:
                    done = {"status": "failed", "messages": [str(e)]}
                return {"path": path, "file": path.name, **done}

            self._report = None
            self._job = Job(
                "write",
                paths,
                do,
                lambda job: self._written(job, output_dir, before),
                name=lambda p: str(p.name),
                together=apart.TOGETHER,
            ).start()
            # Under the lock, which its end waits for: the page has to be told that it runs.
            return self.state()

    def _written(self, job: Job, output_dir: str | None, before: _Before) -> None:
        saved = [r for r in job.results if r["status"] == "saved"]
        failed = [r for r in job.results if r["status"] == "failed"]
        same = [r for r in job.results if r["status"] == "unchanged"]
        with self._lock:
            self._report = {
                "kind": "write",
                "saved": len(saved),
                "unchanged": len(same),
                "failed": [f"{r['file']}: {r['messages'][-1]}" for r in failed],
                "cancelled": job.cancelled,
                "overwrite": output_dir is None,
            }
            if output_dir is not None:
                return
            for r in saved + same:
                self._works.pop(r["path"], None)
            if not saved:
                return
            self._undo, self._redo = [], []
            self._writes.record(
                lambda n: f"Write on {n} font{'' if n == 1 else 's'}",
                {r["path"]: r["before"] for r in saved if "before" in r},
                before,
            )
        self._read_again()
        self._tell([r["path"] for r in saved])

    def _tell(self, paths: list[Path]) -> None:
        if paths and self._on_written is not None:
            self._on_written(paths)

    def _leave(self) -> None:
        """FontThings leaves the folder: what runs stops after the font it is on."""
        if self._job is not None:
            self._job.cancel()

    def pause(self, paused: bool) -> Json:
        """Stop the write or the recalculation after the font it is on, until it goes on."""
        if self._job is not None:
            self._job.pause(paused)
        return self.state()

    def cancel(self) -> Json:
        """Stop the write or the recalculation after the font it is on."""
        if self._job is not None:
            self._job.cancel()
        return self.state()

    def _waits(self) -> int:
        """How many fonts wait for Write. It takes no lock: FontThings asks under its own."""
        return len(self._works)

    def _restarted(self) -> None:
        """The page was loaded again: what waits is here, and stays."""

    def _busy(self) -> bool:
        """Whether its fonts are being written or measured."""
        return self._job is not None and not self._job.finished

    def _writing(self) -> bool:
        return self._busy() and self._job is not None and self._job.kind == "write"

    def _check_idle(self) -> None:
        if self._busy():
            work = "write" if self._writing() else "recalculation"
            raise RuntimeError(f"Wait for the {work} to finish.")

    def _check_blocked(self) -> None:
        if self._blocked is not None and (reason := self._blocked()):
            raise RuntimeError(f"FontThings is writing the fonts. {reason}")

    # The window ------------------------------------------------------------------------------

    def unsaved(self) -> Json:
        """What opening other fonts or closing the window loses or stops."""
        with self._lock:
            return {"fonts": len(self._works), "writing": self._writing()}

    def _may_close_window(self) -> bool:
        """As the one of FontThings (:class:`font_things.api.Api`): the page asks first."""
        with self._lock:
            if self._quit_confirmed or self._quit_asked:
                return True
            self._quit_asked = bool(self._works or self._writing())
            return not self._quit_asked

    def quit_asked(self) -> Json:
        """The page shows its question about closing the window: what would be lost."""
        with self._lock:
            self._quit_asked = False
            return self.unsaved()

    def quit(self) -> None:
        """Close the window, whatever waits: the user said so. The font in hand is finished."""
        self._quit_confirmed = True
        if self._job is not None:
            self._job.cancel()
            self._job.wait(QUIT_WAIT)
        if self._close_window is not None:
            self._close_window()

    def open_link(self, url: str) -> Json:
        """Open a page of the documentation (the Help menu) in the browser of the system."""
        if not url.startswith(HELP_LINKS):
            raise ValueError("Not a page of the documentation")
        import webbrowser  # noqa: PLC0415

        webbrowser.open(url)
        return {"ok": True}
