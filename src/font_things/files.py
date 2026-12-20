"""
The Rename and organize tool: ``ftcli utils font-renamer``, ``font-organizer`` and
``sync-timestamps`` on the fonts of the open folder, from :mod:`foundrytools_cli.lib.files`.

Each font is read once (:func:`read_font`, kept while its file stays the same): the name each
source gives it, the folder each way of organizing gives it, its dates. :func:`plan` tells, font
by font, where it goes (or the dates it gets) without moving anything; :func:`move` and
:func:`set_dates` do it, and return what Undo needs to put things back.

Renaming and organizing are one move: the font gets its new name in its new folder.
"""

from dataclasses import dataclass, field
from datetime import datetime
from itertools import product
from pathlib import Path
from typing import Any

from fontTools.misc.timeTools import epoch_diff
from foundrytools_cli.lib import Font
from foundrytools_cli.lib.assistant.fonts_data import (
    get_fonts_data_path,
    read_fonts_data,
    relative_file_name,
    resolve_file_name,
    write_fonts_data,
)
from foundrytools_cli.lib.files import (
    NAME_SOURCES,
    MoveStatus,
    file_timestamps,
    head_timestamps,
    move_file,
    organized_dir,
    plan_moves,
    remove_empty_dirs,
    renamed_file,
    set_created_timestamp,
    set_modified_timestamp,
)

Json = dict[str, Any]

#: The sources of a name, as the menu shows them (the numbers of ``font-renamer -s``).
SOURCES: dict[int, str] = {
    1: "Family-Style",
    2: "PostScript name",
    3: "Full name",
    4: "CFF fontNames",
    5: "CFF FullName",
    6: "Macintosh 5:3:3",
}
SOURCE_HELP: dict[int, str] = {
    1: "The family and style names, without spaces: IBMPlexSans-BoldItalic",
    2: "The PostScript name (name ID 6)",
    3: "The full name (name ID 4), with its spaces",
    4: "The font name of the CFF table; TrueType fonts take Family-Style",
    5: "The FullName of the CFF table; TrueType fonts take Family-Style",
    6: "The LaserWriter file name of the classic Mac OS: HelveBolObl",
}
assert set(SOURCES) == set(NAME_SOURCES)

#: The ways of organizing: (manufacturer, revision, extension).
Layout = tuple[bool, bool, bool]
LAYOUTS: list[Layout] = [(m, r, e) for m, r, e in product((False, True), repeat=3)]


@dataclass(frozen=True)
class Options:
    rename: bool = True
    source: int = 1
    folders: bool = True
    manufacturer: bool = False
    revision: bool = False
    extension: bool = False
    delete_empty: bool = True

    def to_json(self) -> Json:
        return {
            "rename": self.rename,
            "source": self.source,
            "folders": self.folders,
            "manufacturer": self.manufacturer,
            "revision": self.revision,
            "extension": self.extension,
            "delete_empty": self.delete_empty,
        }

    @property
    def layout(self) -> Layout:
        return (self.manufacturer, self.revision, self.extension)

    def command(self) -> str:
        """The command lines that do the same."""
        lines = []
        if self.rename:
            lines.append(f"ftcli utils font-renamer -s {self.source} -r FOLDER")
        if self.folders:
            flags = [
                f
                for f, on in (
                    ("-m", self.manufacturer),
                    ("-rev", self.revision),
                    ("-e", self.extension),
                    ("-d", self.delete_empty),
                )
                if on
            ]
            lines.append(" ".join(["ftcli utils font-organizer", *flags, "-r FOLDER"]))
        return "\n".join(lines)


DEFAULT_OPTIONS = Options()


def bind_options(current: Options, name: str, value: Any) -> Options:
    """The options with one changed; a wrong value raises ``ValueError``."""
    data = current.to_json()
    if name not in data:
        raise ValueError(f"No option {name!r}.")
    if name == "source":
        if value not in SOURCES:
            raise ValueError(f"The source of the name is one of {', '.join(map(str, SOURCES))}.")
    elif not isinstance(value, bool):
        raise ValueError(f"{name} is on or off.")
    data[name] = value
    return Options(**data)


@dataclass(frozen=True)
class FontNames:
    """What a font gets from each source and each way of organizing, and its dates."""

    #: The file name each source gives (with the extension).
    names: dict[int, str]
    #: The folder each way of organizing gives, relative to the open folder.
    dirs: dict[Layout, str]
    #: head.created and head.modified (seconds since 1904).
    head: tuple[int, int]
    #: The created (Windows only) and modified timestamps of the file now.
    file: tuple[int | None, int]
    #: Why a source can't name the font (a variable font always gets Family[axes]).
    notes: dict[int, str] = field(default_factory=dict)


def read_font(path: Path, folder: Path) -> FontNames:
    """Read what :func:`plan` needs of a font. Raises ``OSError`` or a fontTools error."""
    font = Font(path, lazy=True)
    try:
        names: dict[int, str] = {}
        notes: dict[int, str] = {}
        for source in SOURCES:
            try:
                names[source] = renamed_file(font, source).name
            except (ValueError, RuntimeError, AttributeError, KeyError) as e:
                notes[source] = str(e) or type(e).__name__
        if font.is_tt:
            for source in (4, 5):
                notes.setdefault(source, "A TrueType font has no CFF names: Family-Style instead")
        dirs = {
            layout: organized_dir(font, folder, *layout).relative_to(folder).as_posix()
            for layout in LAYOUTS
        }
        return FontNames(names, dirs, head_timestamps(font), file_timestamps(path), notes)
    finally:
        font.close()


def target_of(path: Path, folder: Path, info: FontNames, options: Options) -> Path:
    """Where a font goes with the options: its new name in its new folder."""
    name = info.names.get(options.source, path.name) if options.rename else path.name
    where = folder / info.dirs[options.layout] if options.folders else path.parent
    return where / name


def plan(
    fonts: list[tuple[int, Path]], folder: Path, info: dict[int, FontNames], options: Options
) -> dict[int, Json]:
    """
    Where each font goes, in the order of ``fonts``: ``status`` "move", "same" (already there)
    or "exists" (another file has the name, now or after an earlier move: not moved), with the
    ``reason``. Paths are relative to the open folder, with forward slashes.
    """
    targets = [(fid, path, target_of(path, folder, info[fid], options)) for fid, path in fonts]
    moves = plan_moves((path, target) for _, path, target in targets)
    taken_by: dict[Path, Path] = {}
    out: dict[int, Json] = {}
    for (fid, path, target), m in zip(targets, moves, strict=True):
        entry: Json = {"to": _rel(target, folder), "status": m.status.value}
        if m.status is MoveStatus.EXISTS:
            other = taken_by.get(target)
            entry["reason"] = (
                f"{_rel(other, folder)} gets this name too"
                if other is not None
                else "A file with this name is there already"
            )
        elif m.status is MoveStatus.MOVE:
            taken_by[target] = path
        note = info[fid].notes.get(options.source) if options.rename else None
        if note:
            entry["note"] = note
        out[fid] = entry
    return out


def dates(path: Path, info: FontNames, windows: bool) -> Json:
    """The dates of a file now and the ones the head table gives it."""
    created_now, modified_now = info.file
    created, modified = info.head
    change = modified_now != modified or (windows and created_now != created)
    return {
        "modified_now": _date(modified_now),
        "created_now": _date(created_now) if created_now is not None else None,
        "modified": _date(modified),
        "created": _date(created),
        "status": "move" if change else "same",
    }


def _date(timestamp: int) -> str:
    """A timestamp of the head table's epoch as a local date and time: 2026-12-20 10:38:15."""
    try:
        return datetime.fromtimestamp(timestamp + epoch_diff).strftime("%Y-%m-%d %H:%M:%S")
    except (OverflowError, OSError, ValueError):
        return f"{timestamp} (out of range)"


def _rel(path: Path, folder: Path) -> str:
    try:
        return path.relative_to(folder).as_posix()
    except ValueError:
        return path.as_posix()


@dataclass
class Moved:
    """What a batch of moves did: the files moved (from, to) and the folders it removed."""

    moves: list[tuple[Path, Path]] = field(default_factory=list)
    removed: list[Path] = field(default_factory=list)
    failed: list[tuple[Path, str]] = field(default_factory=list)


def move(pairs: list[tuple[Path, Path]], folder: Path, delete_empty: bool) -> Moved:
    """
    Move the files, in their order (the ones :func:`plan` tells can be moved), and remove the
    folders left empty inside ``folder`` when asked.
    """
    done = Moved()
    for source, target in pairs:
        try:
            move_file(source, target)
            done.moves.append((source, target))
        except OSError as e:
            done.failed.append((source, str(e)))
    if delete_empty:
        for parent in sorted({s.parent for s, _ in done.moves}, key=lambda p: -len(p.parts)):
            done.removed.extend(remove_empty_dirs(parent, stop_at=folder))
    return done


def move_back(moved: Moved, folder: Path) -> Moved:
    """Undo of :func:`move`: each file back where it was, the folders the move made removed."""
    back = move([(t, s) for s, t in reversed(moved.moves)], folder, delete_empty=True)
    return back


def follow_naming(folder: Path, moves: list[tuple[Path, Path]]) -> bool:
    """
    The project of Naming (``ftCLI_files/fonts_data.json``) follows the files moved: each row
    gets the new path of its font. Whether the project was changed.
    """
    data = get_fonts_data_path(folder)
    if not data.is_file() or not moves:
        return False
    new_of = {s.resolve(): t for s, t in moves}
    rows = read_fonts_data(data)
    changed = False
    for row in rows:
        target = new_of.get(resolve_file_name(row.file_name, folder).resolve())
        if target is not None:
            row.file_name = relative_file_name(target, folder.resolve())
            changed = True
    if changed:
        write_fonts_data(data, rows)
    return changed


#: The dates of files and folders before :func:`set_dates`: (created, modified) of the head
#: table's epoch, created ``None`` where it can't be set.
Dates = dict[Path, tuple[int | None, int]]


def set_dates(targets: Dates, windows: bool) -> tuple[Dates, list[tuple[Path, str]]]:
    """
    Give each file or folder its dates (created on Windows only). Returns the dates they had,
    for Undo, and the ones that failed with the reason.
    """
    before: Dates = {}
    failed = []
    for path, (created, modified) in targets.items():
        try:
            before[path] = file_timestamps(path)
            if windows and created is not None:
                set_created_timestamp(path, created)
            set_modified_timestamp(path, modified)
        except (OSError, ImportError) as e:
            failed.append((path, str(e)))
    return before, failed
