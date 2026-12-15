"""
The open folder, shared by every tool: the fonts found in it, read once when it is opened.

A tool reads the fonts it needs again from their files; the workspace keeps only what the
window shows about each font, never an open :class:`~foundrytools_cli.lib.core.font.Font`.
"""

from dataclasses import dataclass, field
from pathlib import Path

from fontTools.ttLib import TTLibError
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.utils.font_finder import iter_files

#: The extensions of the files that are reported when they can't be read as fonts.
FONT_SUFFIXES = {".ttf", ".otf", ".woff", ".woff2"}


@dataclass(frozen=True)
class FontFile:
    path: Path
    #: The path relative to the folder, with forward slashes.
    file: str
    #: "TrueType" or "PostScript".
    outlines: str
    #: "woff", "woff2" or "" for a desktop font.
    flavor: str
    variable: bool


@dataclass
class Workspace:
    folder: Path
    recursive: bool
    fonts: list[FontFile] = field(default_factory=list)
    #: Files with a font extension that could not be read, with the reason.
    errors: list[str] = field(default_factory=list)


def read_font_file(path: Path, folder: Path) -> FontFile:
    """What the window shows about one font. Raises ``TTLibError`` or ``OSError``."""
    font = Font(path, lazy=True)
    try:
        return FontFile(
            path=path,
            file=path.relative_to(folder).as_posix(),
            outlines="PostScript" if font.is_ps else "TrueType",
            flavor="woff2" if font.is_woff2 else "woff" if font.is_woff else "",
            variable=font.is_variable,
        )
    finally:
        font.close()


def open_workspace(folder: str | Path, recursive: bool = False) -> Workspace:
    """Find the fonts of a folder, and of its subfolders with ``recursive``. Nothing is written."""
    root = Path(folder).expanduser().resolve()
    if not root.is_dir():
        raise NotADirectoryError(f"Not a folder: {folder}")
    workspace = Workspace(root, recursive)
    for path in sorted(iter_files((root,), recursive), key=lambda p: p.as_posix().lower()):
        try:
            workspace.fonts.append(read_font_file(path, root))
        except (TTLibError, OSError, AssertionError) as e:
            if path.suffix.lower() in FONT_SUFFIXES:
                workspace.errors.append(f"{path.relative_to(root).as_posix()}: {e}")
    return workspace
