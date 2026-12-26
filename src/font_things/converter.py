"""
The Converter tool: the conversions of ``ftcli converter`` on the fonts of the open folder, with
:mod:`foundrytools_cli.lib.convert`. A conversion reads a font and writes a new file; the original
is never changed.

A target says what the new files are, whatever the font is now: OTF and TTF have those outlines,
Web is WOFF2 and WOFF, Desktop is the OTF or the TTF of the outlines the font has. A font that
needs several commands (a WOFF to OTF is ``wf2ft`` and ``ttf2otf``) is converted in one go.

Each target has its options, with the defaults of ftcli (:data:`TARGETS`); :func:`resolve` adds
those it takes from the others. Which fonts a target applies to, and the files each one becomes,
are told before anything is written (:func:`why_not`, :func:`plan_font`); :func:`convert_font`
does one font.
"""

import os
import shutil
import tempfile
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field, replace
from io import BytesIO
from pathlib import Path
from typing import Any

from fontTools.ttLib import TTCollection, TTFont
from foundrytools_cli.lib import convert
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.utils.css_builder import CSS_FILE_NAME, WebFontEntry, write_css_kits
from foundrytools_cli.lib.utils.output_files import output_file as lib_output_file

from font_things import jobs
from font_things.workspace import CollectionFile, FontFile

Json = dict[str, Any]
Options = dict[str, Any]
Entry = FontFile | CollectionFile

#: The extensions the lib takes away from a name before it adds a new one as a suffix.
_OUTLINES_EXTENSIONS = (".otf", ".ttf")
_WEB_EXTENSIONS = (".woff2", ".woff")


@dataclass(frozen=True)
class Option:
    name: str
    label: str
    #: "bool", "float", "int" or "choice".
    type: str
    default: Any
    #: The ftcli option, for "Same as".
    flag: str
    help: str
    min: float | None = None
    max: float | None = None
    #: An int that can be left empty (``None``): "as the font".
    optional: bool = False
    #: For "choice": the values and their labels.
    choices: dict[str, str] = field(default_factory=dict)
    #: The option counts only when another option has one of these values.
    only: dict[str, tuple[Any, ...]] = field(default_factory=dict)
    #: The usual values of a number: the arrow keys go from one to the next, and another value
    #: is shown as out of the standard (but taken).
    steps: tuple[int, ...] = ()
    #: How much the arrow keys add or take away, for a number without usual values.
    increment: float | None = None
    #: The number is in thousandths of the em: the panel says how many units it is in a font.
    per_em: bool = False
    #: The number is a multiple of this other option (the panel says how much it is).
    multiple_of: str = ""
    #: A few whole numbers, chosen from a segmented control; ``labels`` names some of them.
    segmented: bool = False
    labels: dict[int, str] = field(default_factory=dict)
    #: Marked as experimental, as ftcli calls it.
    experimental: bool = False
    #: What to know when the option is on, said as a warning (bool options).
    attention: str = ""

    def json(self) -> Json:
        return {
            "name": self.name,
            "label": self.label,
            "type": self.type,
            "default": self.default,
            "flag": self.flag,
            "help": self.help,
            "min": self.min,
            "max": self.max,
            "optional": self.optional,
            "choices": self.choices,
            "only": {k: list(v) for k, v in self.only.items()},
            "steps": list(self.steps),
            "increment": self.increment,
            "per_em": self.per_em,
            "multiple_of": self.multiple_of,
            "segmented": self.segmented,
            "labels": {str(k): v for k, v in self.labels.items()},
            "experimental": self.experimental,
            "attention": self.attention,
        }

    def check(self, value: Any) -> Any:
        """The value, as the option takes it; ``ValueError`` with the reason when it can't be."""
        if self.type == "bool":
            if not isinstance(value, bool):
                raise ValueError(f"{self.label}: on or off")
            return value
        if self.type == "choice":
            if value not in self.choices:
                raise ValueError(f"{self.label}: one of {', '.join(self.choices)}")
            return value
        if value is None or value == "":
            if self.optional:
                return None
            raise ValueError(f"{self.label}: a value is needed")
        if isinstance(value, bool) or not isinstance(value, int | float):
            raise ValueError(f"{self.label}: a number")
        number = round(float(value), 2) if self.type == "float" else int(value)
        if self.type == "int" and number != value:
            raise ValueError(f"{self.label}: a whole number")
        if (self.min is not None and number < self.min) or (
            self.max is not None and number > self.max
        ):
            raise ValueError(f"{self.label}: from {_num(self.min)} to {_num(self.max)}")
        return number


def _num(n: float | None) -> str:
    return "" if n is None else f"{n:g}"


_TOLERANCE_HELP = (
    "In thousandths of the em. A low tolerance adds more points but keeps the shapes; a high "
    "tolerance adds few points but may change them."
)
#: A tolerance of 0 makes both conversions fail (qu2cu: "max_err must be greater than zero";
#: cu2qu finds no approximation), so the field starts from 0.1, as in Fontvertx.
MIN_TOLERANCE = 0.1
_UPM_HELP = "Units per em of the converted font; empty keeps the font's own."
#: The usual units per em (powers of 2 and round thousands), as in Fontvertx.
UPM_STEPS = (
    16,
    32,
    64,
    128,
    256,
    512,
    1000,
    1024,
    2000,
    2048,
    4000,
    4096,
    8000,
    8192,
    16000,
    16384,
)


@dataclass(frozen=True)
class Target:
    id: str
    title: str
    #: The ftcli command.
    command: str
    options: tuple[Option, ...]
    summary: str

    def json(self) -> Json:
        return {
            "id": self.id,
            "title": self.title,
            "command": self.command,
            "summary": self.summary,
            "options": [o.json() for o in self.options],
        }

    def defaults(self) -> Options:
        return {o.name: o.default for o in self.options}


#: The value of "Outlines" that doesn't convert them.
KEEP = "keep"

TARGETS: dict[str, Target] = {
    t.id: t
    for t in (
        Target(
            id="otf",
            title="OTF",
            command="ftcli converter ttf2otf",
            summary="Any font to an OTF, with PostScript (CFF) outlines.",
            options=(
                Option(
                    "mode",
                    "Conversion",
                    "choice",
                    "qu2cu",
                    "--mode",
                    "qu2cu turns the quadratic curves into cubic ones with fontTools; tx builds "
                    "the CFF table with the tx tool of AFDKO.",
                    choices={"qu2cu": "qu2cu (fontTools)", "tx": "tx (AFDKO)"},
                ),
                Option(
                    "tolerance",
                    "Tolerance",
                    "float",
                    1.0,
                    "--tolerance",
                    _TOLERANCE_HELP,
                    min=MIN_TOLERANCE,
                    max=3.0,
                    increment=0.1,
                    per_em=True,
                    only={"mode": ("qu2cu",)},
                ),
                Option(
                    "simplify",
                    "Simplify",
                    "int",
                    0,
                    "--simplify",
                    "Merge adjacent smooth cubic segments to have fewer points: the largest "
                    "deviation of a merge, as a multiple of the tolerance. Extremes and corners "
                    "are always kept.",
                    min=0,
                    max=3,
                    multiple_of="tolerance",
                    segmented=True,
                    labels={0: "Off"},
                    only={"mode": ("qu2cu",), "correct_contours": (True,)},
                ),
                Option(
                    "target_upm",
                    "Units per em",
                    "int",
                    None,
                    "--target-upm",
                    _UPM_HELP + " The TrueType font is scaled before the conversion.",
                    min=16,
                    max=16384,
                    optional=True,
                    steps=UPM_STEPS,
                ),
                Option(
                    "correct_contours",
                    "Correct contours",
                    "bool",
                    True,
                    "--no-correct-contours",
                    "Remove overlaps and tiny contours and correct the direction, with pathops.",
                ),
                Option(
                    "check_outlines",
                    "Check outlines",
                    "bool",
                    False,
                    "--check-outlines",
                    "Check the outlines again with checkoutlinesufo of AFDKO after the conversion.",
                ),
                Option(
                    "subroutinize",
                    "Subroutinize",
                    "bool",
                    True,
                    "--no-subroutinize",
                    "Make the CFF table smaller with subroutines (cffsubr).",
                ),
                Option(
                    "recalc_hinting_data",
                    "Recalculate zones and stems",
                    "bool",
                    False,
                    "--recalc-hinting-data",
                    "The hinting zones and stems of the CFF table, as otf recalc-zones and otf "
                    "recalc-stems do: without them, otf autohint can't hint the converted font.",
                ),
            ),
        ),
        Target(
            id="ttf",
            title="TTF",
            command="ftcli converter otf2ttf",
            summary="Any font to a TTF, with TrueType outlines.",
            options=(
                Option(
                    "tolerance",
                    "Tolerance",
                    "float",
                    1.0,
                    "--tolerance",
                    _TOLERANCE_HELP,
                    min=MIN_TOLERANCE,
                    max=3.0,
                    increment=0.1,
                    per_em=True,
                ),
                Option(
                    "target_upm",
                    "Units per em",
                    "int",
                    None,
                    "--target-upm",
                    _UPM_HELP + " The font is scaled after the conversion.",
                    min=16,
                    max=16384,
                    optional=True,
                    steps=UPM_STEPS,
                ),
                Option(
                    "correct_contours",
                    "Correct contours",
                    "bool",
                    True,
                    "--no-correct-contours",
                    "Remove overlaps and tiny contours and correct the direction, with pathops.",
                ),
                Option(
                    "autohint",
                    "Autohint",
                    "bool",
                    False,
                    "--autohint",
                    "Hint the converted font with ttfautohint.",
                ),
            ),
        ),
        Target(
            id="web",
            title="Web",
            command="ftcli converter ft2wf",
            summary="Any font to WOFF2 and WOFF web fonts, also from one to the other.",
            options=(
                Option(
                    "outlines",
                    "Outlines",
                    "choice",
                    KEEP,
                    "",
                    "As they are keeps the curves each font has; the others convert them first, "
                    "with the options below.",
                    choices={
                        KEEP: "As they are",
                        "TrueType": "TrueType",
                        "PostScript": "PostScript",
                    },
                    segmented=True,
                ),
                Option(
                    "woff2",
                    "WOFF2",
                    "bool",
                    True,
                    "-f woff2",
                    "Compressed with Brotli: the format every browser of today reads.",
                ),
                Option(
                    "woff",
                    "WOFF",
                    "bool",
                    True,
                    "-f woff",
                    "For older browsers; larger files.",
                ),
                Option(
                    "css_kit",
                    "CSS file",
                    "bool",
                    False,
                    "--css-kit",
                    f"A {CSS_FILE_NAME} file in each output folder, with an @font-face rule for "
                    "each font and a class for each family and OpenType feature.",
                ),
                Option(
                    "remove_unused_glyphs",
                    "Remove unused glyphs",
                    "bool",
                    False,
                    "--remove-unused-glyphs",
                    "Remove the glyphs that are not reachable from the cmap or from OpenType "
                    "features.",
                ),
                Option(
                    "remove_non_windows_names",
                    "Remove non-Windows names",
                    "bool",
                    False,
                    "--remove-non-windows-names",
                    "Remove the name records whose platform is not Windows (platform ID 3).",
                ),
                Option(
                    "remove_dsig",
                    "Remove DSIG",
                    "bool",
                    False,
                    "--remove-dsig",
                    "Remove the DSIG table, which web fonts don't need.",
                ),
                Option(
                    "obfuscate_names",
                    "Obfuscate names",
                    "bool",
                    False,
                    "--obfuscate-names",
                    "Remove the names that identify the font (name IDs 1-6 and 16-25); the "
                    "copyright, license and other legal records are kept. Browsers don't need "
                    "these names.",
                    attention="The web fonts can't be installed, also once converted back to "
                    "TTF or OTF, and their files are named after a hash.",
                ),
            ),
        ),
        Target(
            id="desktop",
            title="Desktop",
            command="ftcli converter wf2ft",
            summary="Web fonts and the fonts of collections to TTF or OTF, by the outlines each "
            "one has.",
            options=(
                Option(
                    "prefer",
                    "Prefer",
                    "choice",
                    "woff",
                    "-f",
                    "When a font is there in both formats, only this one is converted.",
                    choices={"woff": "WOFF", "woff2": "WOFF2"},
                    segmented=True,
                ),
            ),
        ),
    )
}

#: The web formats, in the order their files are written.
WEB_FORMATS = ("woff2", "woff")

#: The target whose options convert a font to these outlines.
OUTLINES = {"PostScript": "otf", "TrueType": "ttf"}


def target(target_id: str) -> Target:
    try:
        return TARGETS[target_id]
    except KeyError:
        raise ValueError(f"Unknown conversion: {target_id}") from None


def bind_options(target_id: str, options: Options) -> Options:
    """The options of a target: the defaults, with ``options`` on top, each one checked."""
    t = target(target_id)
    known = {o.name: o for o in t.options}
    unknown = set(options) - set(known)
    if unknown:
        raise ValueError(f"Unknown options of {t.title}: {', '.join(sorted(unknown))}")
    return t.defaults() | {k: known[k].check(v) for k, v in options.items()}


def resolve(target_id: str, options: Mapping[str, Options]) -> Options:
    """
    The options a target works with, from those of every target: its own; ``prefer``, which is
    of all; and for Web, when it converts the outlines, those of OTF or TTF as ``convert``.
    """
    own = {**options[target(target_id).id], "prefer": options["desktop"]["prefer"]}
    if target_id == "web" and own["outlines"] != KEEP:
        own["convert"] = options[OUTLINES[own["outlines"]]]
    return own


def _wanted_outlines(target_id: str, options: Options) -> str | None:
    """The outlines the new files have; ``None`` when each font keeps its own."""
    if target_id == "web":
        outlines = options.get("outlines", KEEP)
        return None if outlines == KEEP else outlines
    return {to: outlines for outlines, to in OUTLINES.items()}.get(target(target_id).id)


def _changes(entry: FontFile, target_id: str, options: Options) -> bool:
    """Whether the outlines of the font are converted."""
    return _wanted_outlines(target_id, options) not in (None, entry.outlines)


def problem(target_id: str, options: Options) -> str | None:
    """Why the options, together, can't convert anything; ``None`` when they can."""
    if target_id == "web" and not any(options.get(f) for f in WEB_FORMATS):
        return "Choose WOFF2, WOFF or both"
    return None


def commands(
    target_id: str, entries: Mapping[int, Entry], options: Options, flags: Mapping[str, list[str]]
) -> list[str]:
    """
    The ftcli commands that convert these fonts, each on the files of the one before: ttc2sfnt for
    the collections, wf2ft for the web fonts, ttf2otf or otf2ttf for the outlines, ft2wf for the
    web. Only those the fonts need. wf2ft has no preference between the two kinds of web font:
    with both, it is run on one kind at a time, the preferred one last, over the files of the
    other. ``flags`` are the ftcli options of each target (:func:`changed_flags`).
    """
    reasons = why_not(entries, target_id, options)
    chosen = [e for i, e in entries.items() if reasons[i] is None]
    fonts = [f for e in chosen for f in _fonts_of(e)]
    found: list[str] = []
    if any(isinstance(e, CollectionFile) for e in chosen):
        found.append("ftcli converter ttc2sfnt")
    flavors = {f.flavor for f in fonts}
    first, *others = _web_order(options)
    kinds = [flavor for flavor in (*others, first) if flavor in flavors]
    found += [f"{TARGETS['desktop'].command} -f {flavor}" for flavor in kinds]
    steps = []
    if any(_changes(f, target_id, options) for f in fonts):
        steps.append(OUTLINES[str(_wanted_outlines(target_id, options))])
    if target_id == "web":
        steps.append("web")
    found += [" ".join([TARGETS[step].command, *flags.get(step, [])]) for step in steps]
    return found or [" ".join([target(target_id).command, *flags.get(target_id, [])])]


def changed_flags(target_id: str, options: Options) -> list[str]:
    """The ftcli options that give these options: those that differ from the defaults and count."""
    t = target(target_id)
    flags: list[str] = []
    if target_id == "desktop":
        # The preferred kind is in the commands (see commands).
        return flags
    if target_id == "web":
        # ft2wf writes both formats, or the one of --format.
        formats = [f for f in WEB_FORMATS if options.get(f, True)]
        if len(formats) == 1:
            flags.append(f"-f {formats[0]}")
    for o in t.options:
        if target_id == "web" and o.name in (*WEB_FORMATS, "outlines"):
            continue
        value = options.get(o.name, o.default)
        if value == o.default or not _counts(o, options):
            continue
        flags.append(
            o.flag
            if o.type == "bool"
            else f"{o.flag} {_num(value) if o.type != 'choice' else value}"
        )
    return flags


def _counts(option: Option, options: Options) -> bool:
    return all(options.get(k) in values for k, values in option.only.items())


def _fonts_of(entry: Entry) -> tuple[FontFile, ...]:
    return entry.fonts if isinstance(entry, CollectionFile) else (entry,)


def not_applicable(entry: Entry, target_id: str, options: Options | None = None) -> str | None:
    """
    Why a font can't be converted to the target; ``None`` when it can. What depends on the other
    fonts of the folder is in :func:`why_not`. A collection can when one of its fonts can: they
    are single files at last.
    """
    options = bind_options(target_id, {}) if options is None else options
    if isinstance(entry, CollectionFile):
        fixed = [f for f in entry.fonts if f.variable and _changes(f, target_id, options)]
        return "Variable fonts" if fixed and len(fixed) == len(entry.fonts) else None
    if _changes(entry, target_id, options):
        return "A variable font" if entry.variable else None
    if target_id == "web":
        wanted = _web_formats(options)
        if wanted and not _formats_left(entry, options):
            return f"Already {' and '.join(f.upper() for f in wanted)}"
        return None
    if entry.flavor:
        return None
    return "Already a desktop font" if target_id == "desktop" else f"Already {target_id.upper()}"


def _web_formats(options: Options) -> list[str]:
    return [f for f in WEB_FORMATS if options.get(f)]


def _formats_left(entry: FontFile, options: Options) -> list[str]:
    """
    The web formats to write of a font. A web font that stays as it is isn't written again in its
    own format, nor in one that is next to it already (``Font.woff2`` next to ``Font.woff``).
    """
    wanted = _web_formats(options)
    if not entry.flavor or _changes(entry, "web", options) or options.get("obfuscate_names"):
        return wanted
    stem = entry.path.stem
    if stem.lower().endswith(_OUTLINES_EXTENSIONS):
        stem = stem[:-4]
    # Named as ft2wf does (Font.ttf.woff2) or without the outlines (Font.woff2).
    names = (stem, stem + _sfnt_extension(entry))
    return [
        f
        for f in wanted
        if f != entry.flavor and not any(entry.path.with_name(f"{n}.{f}").exists() for n in names)
    ]


def _web_order(options: Options) -> list[str]:
    """The web formats, the preferred one first."""
    return sorted(WEB_FORMATS, key=lambda flavor: flavor != options.get("prefer", "woff"))


def why_not(
    entries: Mapping[int, Entry], target_id: str, options: Options
) -> dict[int, str | None]:
    """
    For each font, by id, why it can't be converted to the target, or ``None``. Two files can
    become the same one (``font.woff2`` and ``font.woff``, both ``font.ttf``): only the first is
    converted, a font of a collection before the desktop fonts, these before the web fonts and, of
    these, the kind of ``prefer`` before the other; the others say which one it is.
    """
    reasons = {i: not_applicable(entry, target_id, options) for i, entry in entries.items()}
    order = ["", *_web_order(options)]

    def rank(item: tuple[int, Entry]) -> int:
        entry = item[1]
        return -1 if isinstance(entry, CollectionFile) else order.index(entry.flavor)

    #: The files written, each with why another font that becomes it is not converted.
    written: dict[str, str] = {}
    # The sort is stable: two files of the same kind stay in the order of the folder.
    for i, entry in sorted(entries.items(), key=rank):
        if reasons[i] is not None:
            continue
        files = output_files(entry, target_id, options, None, True)
        keys = [os.path.normcase(f) for f in files]
        collection = isinstance(entry, CollectionFile)
        double = next((written[k] for k in keys if k in written), None)
        if double is not None and not collection:
            reasons[i] = double
            continue
        for key in keys:
            written.setdefault(key, f"{'Also in' if collection else 'Same as'} {entry.path.name}")
    return reasons


def output_folder(entry: FontFile | CollectionFile, output_dir: Path | None) -> Path:
    """Where a converted font goes: next to the font, or in ``output_dir`` keeping its subfolder."""
    if output_dir is None:
        return entry.path.parent
    return output_dir / Path(entry.file).parent


def copy_file(entry: FontFile, output_dir: Path) -> Path:
    """The file of the copy of a font that a tool saves in ``output_dir``."""
    extension = f".{entry.flavor}" if entry.flavor else _sfnt_extension(entry)
    return _named_file(entry.path, output_folder(entry, output_dir), extension, "", True)


def _named_file(file: Path, folder: Path, extension: str, suffix: str, overwrite: bool) -> Path:
    """
    The file :meth:`foundrytools_cli.lib.core.font.Font.get_file_path` gives, without reading the
    font: the extensions that earlier conversions put at the end of the name are removed (all of
    them with a suffix, one of the outlines when the new extension is one too), a dot elsewhere is
    part of the name, and a file saved in place keeps its name when only the case differs.
    """
    stem = file.stem
    removable: tuple[str, ...] = ()
    if suffix:
        removable = _OUTLINES_EXTENSIONS + _WEB_EXTENSIONS
    elif extension in _OUTLINES_EXTENSIONS:
        removable = _OUTLINES_EXTENSIONS
    while ext := next((e for e in removable if stem.lower().endswith(e)), None):
        stem = stem[: -len(ext)]
        if not suffix:
            break
    out = lib_output_file(stem, folder, extension, suffix=suffix, overwrite=overwrite)
    if overwrite and out.parent == file.parent and out.name.lower() == file.name.lower():
        return file
    return out


def _sfnt_extension(entry: FontFile) -> str:
    return ".otf" if entry.outlines == "PostScript" else ".ttf"


def _files_named(
    entry: FontFile, stem: str, target_id: str, options: Options, folder: Path, overwrite: bool
) -> list[Path]:
    """The files of one font of this name (``stem``, without the extension)."""
    source = entry.path.with_name(stem + entry.path.suffix)
    outlines = _wanted_outlines(target_id, options) or entry.outlines
    sfnt = f".{OUTLINES[outlines]}"
    if target_id != "web":
        return [_named_file(source, folder, sfnt, "", overwrite)]
    # A web font that only changes its format keeps its name; the others get their outlines in it.
    keeps = entry.flavor and not _changes(entry, "web", options) and stem == entry.path.stem
    return [
        _named_file(source, folder, f".{flavor}", "" if keeps else sfnt, overwrite)
        for flavor in _formats_left(entry, options)
    ]


def _outputs(
    entry: Entry, target_id: str, options: Options, output_dir: Path | None, overwrite: bool
) -> list[tuple[int, FontFile, list[Path]]]:
    """The fonts to convert (their place in the collection, 0 for a single font) and their files."""
    folder = output_folder(entry, output_dir)
    found: list[tuple[int, FontFile, list[Path]]] = []
    used: set[Path] = set()
    for i, font in enumerate(_fonts_of(entry)):
        if font.variable and _changes(font, target_id, options):
            continue
        hidden = target_id == "web" and options.get("obfuscate_names")
        stem = font.obfuscated if hidden else font.path.stem
        files = _files_named(font, stem, target_id, options, folder, overwrite)
        number = 0
        # Two fonts of a collection with one name: the second gets a number, as the lib does.
        while used.intersection(files):
            number += 1
            files = _files_named(font, f"{stem}#{number}", target_id, options, folder, overwrite)
        used.update(files)
        found.append((i, font, files))
    return found


def output_files(
    entry: Entry, target_id: str, options: Options, output_dir: Path | None, overwrite: bool
) -> list[Path]:
    """
    The files a font becomes, without reading it. A desktop font takes the extension of its
    outlines (``font.ttf`` or ``font.ttf.woff2`` → ``font.otf``); a web font has it before its own
    (``font.ttf`` → ``font.ttf.woff2``), unless it only changes format (``font.woff`` →
    ``font.woff2``); with ``obfuscate_names`` the name is a hash. The fonts of a collection have
    their PostScript names. Without ``overwrite``, a number is added to a name that is taken.
    """
    outputs = _outputs(entry, target_id, options, output_dir, overwrite)
    return [file for _, _, files in outputs for file in files]


def css_file(entry: FontFile | CollectionFile, output_dir: Path | None) -> Path:
    """The CSS file of the web fonts of a font, with ``css_kit``: one in each output folder."""
    return output_folder(entry, output_dir) / CSS_FILE_NAME


def plan_font(
    entry: FontFile | CollectionFile,
    target_id: str,
    output_dir: Path | None,
    overwrite: bool,
    options: Options | None = None,
) -> Json:
    """
    What converting one font does: the reason it can't, or the files it becomes (``out_files``,
    the first one as ``out_file``), those that are there already (``taken``) and, for the web with
    ``css_kit``, the CSS file written next to them.
    """
    options = bind_options(target_id, {}) if options is None else options
    reason = not_applicable(entry, target_id, options)
    if reason is not None:
        return {"status": "n/a", "reason": reason}
    files = output_files(entry, target_id, options, output_dir, overwrite)
    taken = [str(f) for f in files if f.exists()]
    plan: Json = {
        "status": "ok",
        "out_file": str(files[0]) if files else "",
        "out_files": [str(f) for f in files],
        "exists": bool(taken),
        "taken": taken,
        "css_file": "",
    }
    if target_id == "web" and options.get("css_kit"):
        css = css_file(entry, output_dir)
        plan["css_file"] = str(css)
        if overwrite and css.exists():
            plan["taken"].append(str(css))
    return plan


def convert_font(
    entry: FontFile | CollectionFile,
    target_id: str,
    options: Options,
    output_dir: Path | None,
    overwrite: bool = True,
    reorder_tables: bool = True,
    stamp: bool = False,
    web_entries: list[WebFontEntry] | None = None,
) -> Json:
    """
    Convert one font and write the new files, as the ftcli commands do: their paths are
    ``out_files`` (the first one also ``out_file``). The web fonts written are added to
    ``web_entries``, for the CSS file (:func:`write_css`). The steps of the
    conversion come back as ``messages``; a font that can't be converted is ``failed`` with the
    reason, and nothing is written for it. With ``stamp``, the new font gets the current time as
    ``head.modified`` (``ftcli -rts``).
    """
    messages: list[str] = []
    reason = not_applicable(entry, target_id, options)
    if reason is not None:
        return {"status": "skipped", "messages": [reason], "out_file": ""}

    def on_log(level: str, message: str) -> None:
        # The steps the lib announces ("Subroutinizing...", "Converting to WOFF2") show in the
        # progress of the job.
        if level == "INFO" and (message.endswith("...") or message.startswith("Converting to ")):
            jobs.step(message.removesuffix("...") + "…")
        # The lib says where it saved nothing: the file is saved here, and said once.
        if level == "WARNING":
            messages.append(f"Warning: {message}")
        elif level != "SUCCESS":
            messages.append(message)

    result = _convert(
        entry, target_id, options, output_dir, overwrite, reorder_tables, stamp, on_log
    )
    entries = result.pop("entries", [])
    if web_entries is not None:
        web_entries.extend(entries)
    if "out_files" not in result:
        result["out_files"] = [result["out_file"]] if result["out_file"] else []
    return {**result, "messages": messages + result["messages"]}


def write_css(entries: list[WebFontEntry], overwrite: bool) -> list[Path]:
    """The CSS files of the web fonts written: one in each of their folders."""
    return write_css_kits(entries, overwrite=overwrite)


def _convert(
    entry: FontFile | CollectionFile,
    target_id: str,
    options: Options,
    output_dir: Path | None,
    overwrite: bool,
    reorder_tables: bool,
    stamp: bool,
    on_log: Callable[[str, str], None],
) -> Json:
    """
    :func:`convert_font` without what it catches: its messages are only those of a failure. Of a
    collection, a font that fails is said and the others are converted.
    """
    collection: TTCollection | None = None
    try:
        if isinstance(entry, CollectionFile):
            collection = TTCollection(entry.path)
    except Exception as e:  # noqa: BLE001
        return _failed(f"The collection can't be read: {e}")
    outputs = _outputs(entry, target_id, options, output_dir, overwrite)
    errors: list[str] = []
    files: list[Path] = []
    entries: list[WebFontEntry] = []
    try:
        for i, source, planned in outputs:
            prefix = f"{source.path.stem}: " if collection is not None else ""
            try:
                if collection is None:
                    font = Font(entry.path, recalc_timestamp=stamp)
                else:
                    font = _font_of(collection.fonts[i], source, stamp)
            except Exception as e:  # noqa: BLE001
                errors.append(f"{prefix}The font can't be read: {e}")
                continue
            try:
                entries += _convert_one(
                    font, source, target_id, options, planned, reorder_tables, on_log
                )
                files += planned
            except Exception as e:  # noqa: BLE001 - a font the conversion fails on
                errors.append(f"{prefix}{type(e).__name__}: {e}")
            finally:
                font.close()
    finally:
        if collection is not None:
            collection.close()
    if not files:
        return _failed(*(errors or ["No font converted"]))
    messages = errors
    if isinstance(entry, CollectionFile):
        variable = len(entry.fonts) - len(outputs)
        if variable:
            messages = [f"Warning: {variable} variable font(s) not converted", *messages]
        if errors:
            text = f"Warning: {len(errors)} of {len(entry.fonts)} fonts not converted"
            messages = [text, *messages]
    return {
        "status": "converted",
        "messages": messages,
        "out_file": str(files[0]),
        "out_files": [str(f) for f in files],
        "entries": entries,
    }


def _failed(*messages: str) -> Json:
    return {"status": "failed", "messages": list(messages), "out_file": ""}


def _font_of(ttfont: TTFont, source: FontFile, stamp: bool) -> Font:
    """A font of a collection, as if it were read from a file of its own."""
    ttfont.recalcTimestamp = False
    data = BytesIO()
    ttfont.save(data)
    data.seek(0)
    font = Font(data, recalc_timestamp=stamp)
    font.ensure_postscript_name()
    font.file = source.path
    return font


def _convert_one(
    font: Font,
    source: FontFile,
    target_id: str,
    options: Options,
    files: list[Path],
    reorder_tables: bool,
    on_log: Callable[[str, str], None],
) -> list[WebFontEntry]:
    """Convert an open font and save it as these files; the web fonts written, for the CSS."""
    if source.flavor:
        jobs.step("Converting…")
        font.to_sfnt()
    order: bool | None = reorder_tables
    outlines = _wanted_outlines(target_id, options)
    if outlines is not None and _changes(source, target_id, options):
        to = OUTLINES[outlines]
        own = options if target_id == to else options.get("convert", bind_options(to, {}))
        # As ftcli: the tables of a font made by tx are saved in the order they depend on.
        if _convert_outlines(font, to, own, on_log):
            order = None
    if target_id == "web":
        return _save_web(font, options, files, order, on_log)
    jobs.step("Saving…")
    files[0].parent.mkdir(parents=True, exist_ok=True)
    font.save(files[0], reorder_tables=order)
    return []


def _convert_outlines(
    font: Font, to: str, options: Options, on_log: Callable[[str, str], None]
) -> bool:
    """The outlines of an open font to those of ``otf`` or ``ttf``; whether tx made them."""
    if to == "otf" and options["mode"] == "tx":
        convert.ttf_to_otf_tx(
            font,
            target_upm=options["target_upm"],
            correct_contours=options["correct_contours"],
            check_outlines=options["check_outlines"],
            recalc_hinting_data=options["recalc_hinting_data"],
            subroutinize=options["subroutinize"],
            on_log=on_log,
        )
        return True
    if to == "otf":
        convert.ttf_to_otf(
            font,
            tolerance=options["tolerance"],
            simplify=options["simplify"] if options["correct_contours"] else 0,
            target_upm=options["target_upm"],
            correct_contours=options["correct_contours"],
            check_outlines=options["check_outlines"],
            recalc_hinting_data=options["recalc_hinting_data"],
            subroutinize=options["subroutinize"],
            on_log=on_log,
        )
        return False
    convert.otf_to_ttf(
        font,
        tolerance=options["tolerance"],
        target_upm=options["target_upm"],
        autohint=options["autohint"],
        correct_contours=options["correct_contours"],
        on_log=on_log,
    )
    return False


def _save_web(
    font: Font,
    options: Options,
    files: list[Path],
    order: bool | None,
    on_log: Callable[[str, str], None],
) -> list[WebFontEntry]:
    """
    Save an open font as these web fonts. The lib names the files its own way: they are written
    in a temporary folder and then get the names of the plan.
    """
    with tempfile.TemporaryDirectory() as folder:
        entries = convert.sfnt_to_web(
            font,
            formats=[f.suffix[1:] for f in files],
            output_dir=Path(folder),
            reorder_tables=order,
            remove_unused_glyphs=options["remove_unused_glyphs"],
            obfuscate_names=options["obfuscate_names"],
            remove_non_windows_names=options["remove_non_windows_names"],
            remove_dsig=options["remove_dsig"],
            on_log=on_log,
        )
        jobs.step("Saving…")
        for entry, file in zip(entries, files, strict=True):
            file.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(entry.file, file)
    return [replace(entry, file=file) for entry, file in zip(entries, files, strict=True)]
