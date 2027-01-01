"""
Variable Font Explorer, the app for variable fonts: a program of its own, that FontThings only
starts, by its command.
"""

import shutil
import subprocess  # nosec B404
import sys
from collections.abc import Sequence
from pathlib import Path

COMMAND = "variable-font-explorer"
#: The app, started.
Program = subprocess.Popen[bytes]
#: Windows refuses a command line of over 32,767 characters.
LONGEST = 30_000


def command() -> str | None:
    """Its command: next to the one of FontThings, or in the PATH."""
    beside = shutil.which(COMMAND, path=str(Path(sys.executable).parent))
    return beside or shutil.which(COMMAND)


def arguments(fonts: Sequence[Path]) -> list[str]:
    """The fonts or, when there are too many, their folders."""
    paths = [str(p) for p in fonts]
    if sum(len(p) + 3 for p in paths) > LONGEST:
        paths = list(dict.fromkeys(str(p.parent) for p in fonts))
    return paths


def start(program: str, fonts: Sequence[Path]) -> Program:
    """Start it on these fonts; it goes on when FontThings is closed."""
    # Its own command, found here, and paths of fonts: no shell reads them.
    return subprocess.Popen(  # nosec B603
        [program, *arguments(fonts)],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
