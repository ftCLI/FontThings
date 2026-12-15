"""
The Python side of the interface: every public method of :class:`Api` can be called from the
page (``window.pywebview.api.<name>(...)`` in the app window, ``POST /api/<name>`` in browser
mode) and returns plain JSON data.

The page keeps no state of the folder: after each change it gets a new :meth:`Api.snapshot`.
"""

import threading
from collections.abc import Callable
from datetime import datetime
from typing import Any, Literal

from font_things import __version__
from font_things.details import font_details
from font_things.workspace import Workspace, open_workspace

Json = dict[str, Any]
Level = Literal["info", "warning", "error"]

#: The entries the log keeps; the oldest go first.
LOG_LIMIT = 500


class Api:
    """The folder open in the window, the log, and the actions on them."""

    def __init__(
        self,
        folder: str | None = None,
        recursive: bool = False,
        folder_dialog: Callable[[], str | None] | None = None,
    ) -> None:
        self._initial = folder
        self._recursive = recursive
        self._folder_dialog = folder_dialog
        self._workspace: Workspace | None = None
        self._log: list[Json] = []
        self._lock = threading.Lock()

    # Folder ----------------------------------------------------------------------------------

    def initial(self) -> Json:
        """The folder given on the command line, if any, opened; else the start screen."""
        if self._initial:
            folder, self._initial = self._initial, None
            return self.open(folder, self._recursive)
        return self.snapshot()

    def pick_folder(self, recursive: bool = False) -> Json | None:
        """Ask for a fonts folder and open it; ``None`` when the dialog is cancelled."""
        folder = self._folder_dialog() if self._folder_dialog is not None else None
        return self.open(folder, recursive) if folder else None

    def open(self, folder: str, recursive: bool = False) -> Json:
        """Open a fonts folder: every tool works on its fonts. Nothing is written."""
        workspace = open_workspace(folder, recursive)
        with self._lock:
            self._workspace = workspace
            where = " and subfolders" if recursive else ""
            self._add_log("info", f"Opened {workspace.folder}{where}: {_fonts(workspace)}")
            for error in workspace.errors:
                self._add_log("warning", f"Not read: {error}")
            return self._snapshot()

    def reload(self) -> Json:
        """Read the open folder again: fonts changed, added or removed outside the app."""
        with self._lock:
            ws = self._require()
            folder, recursive = ws.folder, ws.recursive
        return self.open(str(folder), recursive)

    def close(self) -> Json:
        """Close the folder, back to the start screen."""
        with self._lock:
            if self._workspace is not None:
                self._add_log("info", f"Closed {self._workspace.folder}")
            self._workspace = None
            return self._snapshot()

    # Fonts -----------------------------------------------------------------------------------

    def details(self, font_id: int) -> Json:
        """The details of a font of the open folder, read from its file."""
        with self._lock:
            fonts = self._require().fonts
            if not 0 <= font_id < len(fonts):
                raise ValueError(f"No font {font_id} in the folder.")
            entry = fonts[font_id]
        return font_details(entry)

    # Log -------------------------------------------------------------------------------------

    def clear_log(self) -> Json:
        with self._lock:
            self._log.clear()
            return self._snapshot()

    # Snapshot --------------------------------------------------------------------------------

    def snapshot(self) -> Json:
        with self._lock:
            return self._snapshot()

    def _snapshot(self) -> Json:
        ws = self._workspace
        return {
            "version": __version__,
            "folder": None
            if ws is None
            else {
                "path": str(ws.folder),
                "name": ws.folder.name or str(ws.folder),
                "recursive": ws.recursive,
                "fonts": [
                    {
                        "id": i,
                        "file": f.file,
                        "outlines": f.outlines,
                        "flavor": f.flavor,
                        "variable": f.variable,
                        "format": f.format,
                        "family": f.family,
                        "style": f.style,
                        "weight": f.weight,
                        "width": f.width,
                        "version": f.version,
                        "glyphs": f.glyphs,
                        "upm": f.upm,
                        "hinting": f.hinting,
                    }
                    for i, f in enumerate(ws.fonts)
                ],
                "families": len({f.family for f in ws.fonts}),
                "errors": list(ws.errors),
            },
            "log": list(self._log),
        }

    def _require(self) -> Workspace:
        if self._workspace is None:
            raise RuntimeError("No folder is open.")
        return self._workspace

    def _add_log(self, level: Level, text: str) -> None:
        self._log.append(
            {"time": datetime.now().strftime("%H:%M:%S"), "level": level, "text": text}
        )
        del self._log[:-LOG_LIMIT]


def _fonts(workspace: Workspace) -> str:
    n = len(workspace.fonts)
    return f"{n} font{'' if n == 1 else 's'}"
