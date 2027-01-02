"""
What the screen of the variable fonts remembers from one time to the next: what no table of a font
can say (which axis is a weight, the class of its values, the instances only to export).
"""

import contextlib
import json
import os
import sys
import threading
from pathlib import Path
from typing import Any

Json = dict[str, Any]


def default_path() -> Path:
    """The file, where each system keeps those of the apps."""
    home = Path.home()
    if sys.platform == "win32":
        base = Path(os.environ.get("APPDATA") or home / "AppData" / "Roaming")
    elif sys.platform == "darwin":
        base = home / "Library" / "Application Support"
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config")
    return base / "FontThings" / "variable-fonts.json"


class Kept:
    """A few values by name. A file that can't be read or written is no reason to stop working."""

    def __init__(self, path: Path | None) -> None:
        self._path = path
        self._lock = threading.Lock()
        self._data: Json = {}
        if path is not None:
            with contextlib.suppress(OSError, ValueError):
                found = json.loads(path.read_text(encoding="utf-8"))
                self._data = found if isinstance(found, dict) else {}

    def all(self) -> Json:
        with self._lock:
            return {**self._data}

    def put(self, name: str, value: Any) -> None:
        """Remember a value; None forgets it."""
        with self._lock:
            if value is None:
                self._data.pop(name, None)
            else:
                self._data[name] = value
            if self._path is None:
                return
            new = self._path.with_suffix(".new")
            with contextlib.suppress(OSError):
                self._path.parent.mkdir(parents=True, exist_ok=True)
                new.write_text(json.dumps(self._data, ensure_ascii=False), encoding="utf-8")
                new.replace(self._path)
