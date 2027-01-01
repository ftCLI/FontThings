"""The files the app writes: whole or not at all, and a write over the fonts can be taken back."""

from dataclasses import dataclass
from pathlib import Path


class NotWritten(Exception):
    """A file that can't be written: the message is for the user."""


def write(path: Path, data: bytes) -> None:
    """The bytes go in a file next to it, that then takes its place: never half a font."""
    new = path.with_name(f".{path.name}.new")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        new.write_bytes(data)
        new.replace(path)
    except OSError as e:
        new.unlink(missing_ok=True)
        raise NotWritten(
            f"{path.name} can't be written in {path.parent}: {e.strerror or e}. "
            "Is it open in another program, or the folder read-only?"
        ) from e


@dataclass(frozen=True)
class Written:
    path: Path
    before: bytes
    after: bytes


def put(fonts: list[Written], back: bool = False) -> None:
    """
    Write these fonts, or put them ``back``: all of them or none. One that is no longer as the app
    left it (another program changed it) is not touched.
    """
    for f in fonts:
        now = f.after if back else f.before
        if not f.path.is_file() or f.path.read_bytes() != now:
            raise NotWritten(f"{f.path.name} was changed by another program: nothing was written")
    done: list[Written] = []
    try:
        for f in fonts:
            write(f.path, f.before if back else f.after)
            done.append(f)
    except NotWritten:
        for f in done:
            write(f.path, f.after if back else f.before)
        raise
