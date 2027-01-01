"""
The open folder, shared by every tool: the fonts found in it, read once when it is opened.

A tool reads the fonts it needs again from their files; the workspace keeps only what the
window shows about each font, never an open :class:`~foundrytools_cli.lib.core.font.Font`.
"""

import hashlib
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from fontTools.misc.psCharStrings import SimpleT2Decompiler
from fontTools.ttLib import TTCollection, TTFont, TTLibError
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.utils.font_finder import iter_files
from pathvalidate import sanitize_filename

#: The extensions of the files that are reported when they can't be read as fonts.
FONT_SUFFIXES = {".ttf", ".otf", ".woff", ".woff2"}
#: The extensions of font collections, listed apart: only the Converter takes them.
COLLECTION_SUFFIXES = {".ttc", ".otc"}
#: The tables that only a hinted TrueType font has.
TT_HINTING_TABLES = ("fpgm", "prep", "cvt ")
#: How the program of the fonts hinted by ttfautohint starts: the same in all of them, also where
#: its name was left out of the font (``ftcli ttf autohint``).
TTFAUTOHINT_FPGM = bytes.fromhex("b0002c20b000555845592020")
#: The ``prep`` that only turns on the smoothing at every size: of fonts with no hints (``gftools
#: fix-nonhinting``, Google Fonts).
SMOOTH_PREP = bytes.fromhex("b801ff85b0048d")

#: What a tool with a screen of its own says when the folder has other fonts than those open there.
OTHERS = (
    "Fonts were added to the folder, or taken away. They are shown here when the changes that wait "
    "are written or taken back, and {} is opened again."
)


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
    family: str = ""
    style: str = ""
    weight: int = 0
    width: int = 0
    #: head.fontRevision, as the CLI prints it (3 decimals).
    version: str = ""
    glyphs: int = 0
    upm: int = 0
    #: "ttfautohint", "TrueType", "PostScript" or "" for an unhinted font.
    hinting: str = ""
    #: The name the files of a web font get when its names are obfuscated (see
    #: :func:`obfuscated_name`).
    obfuscated: str = ""

    @property
    def format(self) -> str:
        """TTF, OTF, WOFF2…, and "VF" for a variable font: as the table shows it."""
        kind = (
            self.flavor.upper()
            if self.flavor
            else "OTF"
            if self.outlines == "PostScript"
            else "TTF"
        )
        return f"{kind} VF" if self.variable else kind


@dataclass(frozen=True)
class CollectionFile:
    """A font collection (TTC, OTC) of the folder, and what the window shows about its fonts."""

    path: Path
    #: The path relative to the folder, with forward slashes.
    file: str
    #: Of each font of the collection, in its order: "TrueType" or "PostScript".
    outlines: tuple[str, ...]
    #: The PostScript name of each font (built when missing, as the extraction does), which
    #: names its file once extracted.
    ps_names: tuple[str, ...]
    family: str = ""
    #: The style of each font.
    styles: tuple[str, ...] = ()
    glyphs: int = 0
    upm: int = 0
    #: Each font as the file it is once extracted: its PostScript name next to the collection.
    fonts: tuple[FontFile, ...] = ()

    @property
    def format(self) -> str:
        """TTC, or OTC when all its fonts are PostScript."""
        return "OTC" if self.outlines and all(o == "PostScript" for o in self.outlines) else "TTC"


@dataclass
class Workspace:
    folder: Path
    recursive: bool
    fonts: list[FontFile] = field(default_factory=list)
    #: The font collections, which the other tools don't take.
    collections: list[CollectionFile] = field(default_factory=list)
    #: Files with a font extension that could not be read, with the reason.
    errors: list[str] = field(default_factory=list)


def ps_hinted(ttfont: TTFont) -> bool:
    """
    Whether a charstring has hints, subroutines included: ``CFFTable.has_hints`` of
    foundrytools-cli, which reads only a ``CFF`` table, extended to ``CFF2``.
    """
    cff = ttfont["CFF " if "CFF " in ttfont else "CFF2"].cff
    for charstring in cff.topDictIndex[0].CharStrings.values():
        private = charstring.private
        decompiler = SimpleT2Decompiler(getattr(private, "Subrs", []), cff.GlobalSubrs, private)
        decompiler.execute(charstring)
        if decompiler.hintCount:
            return True
    return False


def hinting_of(font: Font) -> str:
    """How the font is hinted, without reading every glyph of a TrueType font."""
    if font.is_ps:
        return "PostScript" if ps_hinted(font.ttfont) else ""
    found = [tag for tag in TT_HINTING_TABLES if tag in font.ttfont]
    if not found or (found == ["prep"] and _program(font.ttfont, "prep") == SMOOTH_PREP):
        return ""
    if "ttfautohint" in font.t_name.get_debug_name(5):
        return "ttfautohint"
    ours = "fpgm" in found and _program(font.ttfont, "fpgm").startswith(TTFAUTOHINT_FPGM)
    return "ttfautohint" if ours else "TrueType"


def _program(ttfont: TTFont, tag: str) -> bytes:
    return bytes(ttfont[tag].program.getBytecode())


def obfuscated_name(font: Font) -> str:
    """
    The PostScript name that :meth:`Font.obfuscate_names` gives the font, which names the files of
    ``ftcli converter ft2wf --obfuscate-names``: hashes of the family and PostScript names.
    """
    table = font.ttfont["name"]
    family = str(table.getBestFamilyName() or "")
    original_ps = str(table.getDebugName(6) or family)

    def digest(value: str, length: int) -> str:
        return hashlib.sha256(value.encode("utf-8")).hexdigest()[:length]

    return f"f{digest(family, 10)}-{digest(original_ps, 8)}"


def _font_file(font: Font, path: Path, folder: Path) -> FontFile:
    return FontFile(
        path=path,
        file=path.relative_to(folder).as_posix(),
        outlines="PostScript" if font.is_ps else "TrueType",
        flavor="woff2" if font.is_woff2 else "woff" if font.is_woff else "",
        variable=font.is_variable,
        family=font.t_name.get_best_family_name(),
        style=font.t_name.get_best_subfamily_name(),
        weight=font.t_os_2.weight_class,
        width=font.t_os_2.width_class,
        version=f"{font.t_head.font_revision:.3f}",
        glyphs=font.ttfont["maxp"].numGlyphs,
        upm=font.t_head.units_per_em,
        hinting=hinting_of(font),
        obfuscated=obfuscated_name(font),
    )


def read_font_file(path: Path, folder: Path) -> FontFile:
    """What the window shows about one font. Raises ``TTLibError`` or ``OSError``."""
    font = Font(path, lazy=True)
    try:
        return _font_file(font, path, folder)
    finally:
        font.close()


def _extracted(font: Font, collection: Path) -> Path:
    """The file of a font of a collection once extracted, as the lib names it."""
    stem = sanitize_filename(font.t_name.get_debug_name(6))
    return collection.with_name(f"{stem}{'.otf' if font.is_ps else '.ttf'}")


def read_collection_file(path: Path, folder: Path) -> CollectionFile:
    """What the window shows about a collection. Raises ``TTLibError`` or ``OSError``."""
    collection = TTCollection(path, lazy=True)
    try:
        fonts = [Font(ttfont) for ttfont in collection.fonts]
        for font in fonts:
            # As the extraction does, before the PostScript name names the file.
            font.ensure_postscript_name()
        families = list(dict.fromkeys(f.t_name.get_best_family_name() for f in fonts))
        return CollectionFile(
            path=path,
            file=path.relative_to(folder).as_posix(),
            outlines=tuple("PostScript" if f.is_ps else "TrueType" for f in fonts),
            ps_names=tuple(f.t_name.get_debug_name(6) for f in fonts),
            family=", ".join(families),
            styles=tuple(f.t_name.get_best_subfamily_name() for f in fonts),
            glyphs=fonts[0].ttfont["maxp"].numGlyphs if fonts else 0,
            upm=fonts[0].t_head.units_per_em if fonts else 0,
            fonts=tuple(_font_file(f, _extracted(f, path), folder) for f in fonts),
        )
    finally:
        collection.close()


def in_specimen(path: Path, root: Path) -> bool:
    """
    Whether a file is a web font of a specimen in a subfolder (``<family>/fonts/`` next to its
    ``index.html``, as Specimen and ``ftcli utils build-specimen`` save them): not a font to edit.
    """
    fonts = path.parent
    return fonts != root and fonts.name == "fonts" and (fonts.parent / "index.html").is_file()


class ScanStoppedError(Exception):
    """The scan of a folder was stopped before its end: there is no workspace."""


@dataclass
class Scan:
    """How far the scan of a folder is, read and stopped from another thread."""

    folder: Path
    done: int = 0
    #: The files to read; 0 while the folder is being listed.
    total: int = 0
    #: The file being read, relative to the folder.
    current: str = ""
    stopped: bool = False


def open_workspace(
    folder: str | Path,
    recursive: bool = False,
    scan: Scan | None = None,
    also: Callable[[int, Path, Font], None] | None = None,
) -> Workspace:
    """
    Find the fonts of a folder, and of its subfolders with ``recursive``. Nothing is written.

    :param scan: Told how far the scan is; it can stop it.
    :param also: Called with the index, the path and the font of each font found, while its file
        is open: what else is read of it, without opening the file again.
    :raises ScanStoppedError: If ``scan`` was stopped.
    """
    root = Path(folder).expanduser().resolve()
    if not root.is_dir():
        raise NotADirectoryError(f"Not a folder: {folder}")
    workspace = Workspace(root, recursive)
    scan = scan or Scan(root)
    paths: list[Path] = []
    for path in iter_files((root,), recursive):
        if scan.stopped:
            raise ScanStoppedError
        if not in_specimen(path, root):
            paths.append(path)
    paths.sort(key=lambda p: p.as_posix().lower())
    scan.total = len(paths)
    for done, path in enumerate(paths):
        if scan.stopped:
            raise ScanStoppedError
        scan.done, scan.current = done, path.relative_to(root).as_posix()
        if path.suffix.lower() in COLLECTION_SUFFIXES:
            try:
                workspace.collections.append(read_collection_file(path, root))
            except (TTLibError, OSError, AssertionError, KeyError) as e:
                workspace.errors.append(f"{path.relative_to(root).as_posix()}: {e}")
            continue
        try:
            font = Font(path, lazy=True)
            try:
                entry = _font_file(font, path, root)
                if also is not None:
                    also(len(workspace.fonts), path, font)
            finally:
                font.close()
            workspace.fonts.append(entry)
        except (TTLibError, OSError, AssertionError, KeyError) as e:
            if path.suffix.lower() in FONT_SUFFIXES:
                workspace.errors.append(f"{path.relative_to(root).as_posix()}: {e}")
    scan.done, scan.current = scan.total, ""
    return workspace
