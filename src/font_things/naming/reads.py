"""
What Naming needs of the fonts, read when the folder is opened, while each file is open: opening
the project then doesn't open every font again (three times each, a wait of seconds where an
antivirus looks at each file opened).
"""

import copy
from collections.abc import Callable
from pathlib import Path

from foundrytools_cli.lib.app import assistant_commit
from foundrytools_cli.lib.assistant.fonts_data import FontRow, row_from_font
from foundrytools_cli.lib.assistant.naming import FontInfo
from foundrytools_cli.lib.assistant.session import AssistantProject
from foundrytools_cli.lib.assistant.styles_mapping import StylesMapping
from foundrytools_cli.lib.core.font import Font

from font_things.naming.values import FontValues, values_of

Stamp = tuple[int, int]


class FontReads:
    """By file, with its stamp: a file that changed since is not known any more."""

    def __init__(self, folder: Path, stamp: Callable[[Path], Stamp]) -> None:
        self._project = AssistantProject(folder)
        self._stamp = stamp
        #: The words the rows are built with: the ones of the project, as it is now.
        self._mapping = StylesMapping()
        if self._project.styles_mapping_file.exists():
            try:
                self._mapping = self._project.load_styles_mapping()
            except Exception:  # noqa: BLE001 - open_project reports it, and uses the default too
                self._mapping = StylesMapping()
        self._rows: dict[Path, tuple[Stamp, FontRow | None]] = {}
        self._values: dict[Path, tuple[Stamp, tuple[FontInfo, FontValues]]] = {}

    def read(self, path: Path, font: Font) -> None:
        """Read a font that is open. What can't be read stays unknown: Naming reports it."""
        stamp = self._stamp(path)
        try:
            variable = font.is_variable
            row = None if variable else row_from_font(font, self._mapping, self._project.root)
            self._rows[path] = (stamp, row)
            if not variable:
                info = assistant_commit.get_font_info(font)
                self._values[path] = (stamp, (info, values_of(font.ttfont)))
        except Exception:  # noqa: BLE001 - read again, and reported, when Naming is opened
            return

    def row(self, path: Path, mapping: StylesMapping) -> tuple[bool, FontRow | None]:
        """Whether the font is known, and its row (``None`` for a variable font: it has none)."""
        known = self._rows.get(path)
        if known is None or known[0] != self._stamp(path):
            return False, None
        if known[1] is not None and mapping != self._mapping:
            return False, None
        return True, copy.deepcopy(known[1])

    def values(self, path: Path) -> tuple[FontInfo, FontValues] | None:
        """What the names depend on and the values now, if they are known."""
        known = self._values.get(path)
        return known[1] if known is not None and known[0] == self._stamp(path) else None
