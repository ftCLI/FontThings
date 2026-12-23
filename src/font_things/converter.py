"""
The Converter tool: the conversions of ``ftcli converter`` on the fonts of the open folder, with
:mod:`foundrytools_cli.lib.convert`. A conversion reads a font and writes a new file; the original
is never changed.

Each target has its options, with the defaults of ftcli (:data:`TARGETS`). Which fonts a target
applies to, and the file each one becomes, are told before anything is written
(:func:`plan_font`); :func:`convert_font` does one font.
"""

import os
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from fontTools.ttLib import TTCollection
from foundrytools_cli.lib import convert
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.utils.css_builder import CSS_FILE_NAME, WebFontEntry, write_css_kits
from foundrytools_cli.lib.utils.output_files import output_file as lib_output_file
from pathvalidate import sanitize_filename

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
    #: The extension of the converted outlines ("" when the conversion keeps them).
    extension: str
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


TARGETS: dict[str, Target] = {
    t.id: t
    for t in (
        Target(
            id="otf",
            title="OTF",
            command="ftcli converter ttf2otf",
            extension=".otf",
            summary="TrueType outlines to PostScript (CFF) outlines.",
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
            extension=".ttf",
            summary="PostScript (CFF) outlines to TrueType outlines.",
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
            extension="",
            summary="TTF and OTF to WOFF2 and WOFF web fonts.",
            options=(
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
            extension="",
            summary="WOFF2 or WOFF web fonts, or the fonts of TTC collections, to TTF or OTF, as "
            "their outlines are.",
            options=(
                Option(
                    "prefer",
                    "Prefer",
                    "choice",
                    "woff2",
                    "-f",
                    "For a font that is there as WOFF2 and as WOFF with the same name: both would "
                    "become the same file, so only this one is converted. The other fonts are "
                    "converted whatever they are.",
                    choices={"woff2": "WOFF2", "woff": "WOFF"},
                    segmented=True,
                ),
            ),
        ),
    )
}

#: The web formats, in the order their files are written.
WEB_FORMATS = ("woff2", "woff")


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


def problem(target_id: str, options: Options) -> str | None:
    """Why the options, together, can't convert anything; ``None`` when they can."""
    if target_id == "web" and not any(options.get(f) for f in WEB_FORMATS):
        return "Choose WOFF2, WOFF or both"
    return None


def commands(target_id: str, entries: Mapping[int, Entry], options: Options) -> list[str]:
    """
    The ftcli commands of the target on these fonts. Desktop is two of them: wf2ft for the web
    fonts and ttc2sfnt for the collections. wf2ft has no preference between the two kinds: with
    both, it is run on one kind at a time, the preferred one last, over the files of the other.
    """
    t = target(target_id)
    if target_id != "desktop":
        return [t.command]
    reasons = why_not(entries, target_id, options)
    chosen = [e for i, e in entries.items() if reasons[i] is None]
    flavors = {e.flavor for e in chosen if isinstance(e, FontFile)}
    first, *others = _web_order(options)
    found = [f"{t.command} -f {flavor}" for flavor in (*others, first) if flavor in flavors]
    if any(isinstance(e, CollectionFile) for e in chosen):
        found.append("ftcli converter ttc2sfnt")
    return found or [t.command]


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
        if target_id == "web" and o.name in WEB_FORMATS:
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


def not_applicable(entry: Entry, target_id: str) -> str | None:
    """
    Why a font can't be converted to the target; ``None`` when it can. What depends on the other
    fonts of the folder is in :func:`why_not`.
    """
    if isinstance(entry, CollectionFile):
        target(target_id)
        return None if target_id == "desktop" else "A collection: choose Desktop"
    if target_id == "otf":
        if entry.outlines == "PostScript":
            return "Already PostScript"
        if entry.variable:
            return "A variable font"
    elif target_id == "ttf":
        if entry.outlines == "TrueType":
            return "Already TrueType"
        if entry.variable:
            return "A variable font"
    elif target_id == "web":
        if entry.flavor:
            return "Already a web font"
    elif target_id == "desktop":
        if not entry.flavor:
            return "Already a desktop font"
    else:
        raise ValueError(f"Unknown conversion: {target_id}")
    return None


def _web_order(options: Options) -> list[str]:
    """The web formats, the preferred one first."""
    return sorted(WEB_FORMATS, key=lambda flavor: flavor != options.get("prefer", "woff2"))


def why_not(
    entries: Mapping[int, Entry], target_id: str, options: Options
) -> dict[int, str | None]:
    """
    For each font, by id, why it can't be converted to the target, or ``None``. To Desktop, two
    files can become the same one (``font.woff2`` and ``font.woff``, both ``font.ttf``): only the
    first is converted, a font of a collection before the web fonts and, of these, the kind of
    ``prefer`` before the other; the others say which one it is.
    """
    reasons = {i: not_applicable(entry, target_id) for i, entry in entries.items()}
    if target_id != "desktop":
        return reasons
    #: The files written, each with why another font that becomes it is not converted.
    written: dict[str, str] = {}
    web: list[tuple[int, FontFile]] = []
    for i, entry in entries.items():
        if reasons[i] is not None:
            continue
        if isinstance(entry, FontFile):
            web.append((i, entry))
            continue
        for file in collection_files(entry, None, True):
            written.setdefault(os.path.normcase(file), f"Also in {entry.path.name}")
    order = _web_order(options)
    # The sort is stable: two files of the same kind stay in the order of the folder.
    for i, entry in sorted(web, key=lambda item: order.index(item[1].flavor)):
        key = os.path.normcase(desktop_file(entry, None, True))
        if key in written:
            reasons[i] = written[key]
        else:
            written[key] = f"Same as {entry.path.name}"
    return reasons


def output_folder(entry: FontFile | CollectionFile, output_dir: Path | None) -> Path:
    """Where a converted font goes: next to the font, or in ``output_dir`` keeping its subfolder."""
    if output_dir is None:
        return entry.path.parent
    return output_dir / Path(entry.file).parent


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


def output_file(entry: FontFile, target_id: str, output_dir: Path | None, overwrite: bool) -> Path:
    """
    The file a font becomes, without reading it: what
    :func:`foundrytools_cli.lib.convert.converted_file_path` gives. A desktop font takes the new
    extension (``font.ttf`` → ``font.otf``); a web font keeps its own and gets the new one before
    it (``font.woff2`` → ``font.otf.woff2``). Without ``overwrite``, a number is added to a name
    that is taken.
    """
    new = target(target_id).extension
    folder = output_folder(entry, output_dir)
    if entry.flavor:
        return _named_file(entry.path, folder, f".{entry.flavor}", new, overwrite)
    return _named_file(entry.path, folder, new, "", overwrite)


def _sfnt_extension(entry: FontFile) -> str:
    return ".otf" if entry.outlines == "PostScript" else ".ttf"


def web_files(
    entry: FontFile, options: Options, output_dir: Path | None, overwrite: bool
) -> list[Path]:
    """
    The files a desktop font becomes as web fonts, as
    :func:`foundrytools_cli.lib.convert.sfnt_to_web` names them: the extension of the outlines
    stays before the new one (``font.ttf`` → ``font.ttf.woff2``); with ``obfuscate_names`` the
    name is a hash. Without ``overwrite``, a number is added to a name that is taken.
    """
    folder = output_folder(entry, output_dir)
    stem = entry.obfuscated if options.get("obfuscate_names") else entry.path.stem
    files = []
    source = entry.path.with_name(stem + entry.path.suffix)
    for flavor in WEB_FORMATS:
        if options.get(flavor):
            files.append(
                _named_file(source, folder, f".{flavor}", _sfnt_extension(entry), overwrite)
            )
    return files


def desktop_file(entry: FontFile, output_dir: Path | None, overwrite: bool) -> Path:
    """
    The file a web font becomes as a desktop font: its name without the web extension, and without
    the extension of the outlines that a conversion to web put before it (``font.ttf.woff2`` →
    ``font.ttf``, not ``font.ttf.ttf`` as ``ftcli converter wf2ft`` gives).
    """
    folder = output_folder(entry, output_dir)
    return _named_file(entry.path, folder, _sfnt_extension(entry), "", overwrite)


def collection_files(entry: CollectionFile, output_dir: Path | None, overwrite: bool) -> list[Path]:
    """
    The files the fonts of a collection become, as
    :func:`foundrytools_cli.lib.convert.extract_collection` names them: the PostScript name, with
    ``#1`` for a name that another font of the collection has (or, without ``overwrite``, a file
    of the folder).
    """
    folder = output_folder(entry, output_dir)
    files: list[Path] = []
    for ps_name, outlines in zip(entry.ps_names, entry.outlines, strict=True):
        stem = sanitize_filename(ps_name)
        extension = ".otf" if outlines == "PostScript" else ".ttf"
        out = lib_output_file(stem, folder, extension, overwrite=overwrite)
        if out in files:
            # The lib saves a font before it names the next, so the name of one before is taken:
            # the first number free, as output_file gives it.
            number = 1
            while (out := folder / f"{stem}#{number}{extension}") in files or out.exists():
                number += 1
        files.append(out)
    return files


def output_files(
    entry: FontFile | CollectionFile,
    target_id: str,
    options: Options,
    output_dir: Path | None,
    overwrite: bool,
) -> list[Path]:
    """The files a font becomes (two for the web in both formats), without reading it."""
    if isinstance(entry, CollectionFile):
        return collection_files(entry, output_dir, overwrite)
    if target_id == "web":
        return web_files(entry, options, output_dir, overwrite)
    if target_id == "desktop":
        return [desktop_file(entry, output_dir, overwrite)]
    return [output_file(entry, target_id, output_dir, overwrite)]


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
    reason = not_applicable(entry, target_id)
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
    Convert one font and write the new files, as the ftcli command does: their paths are
    ``out_files`` (the first one also ``out_file``). The web fonts written are added to
    ``web_entries``, for the CSS file (:func:`write_css`). The steps of the
    conversion come back as ``messages``; a font that can't be converted is ``failed`` with the
    reason, and nothing is written for it. With ``stamp``, the new font gets the current time as
    ``head.modified`` (``ftcli -rts``).
    """
    messages: list[str] = []
    reason = not_applicable(entry, target_id)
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
    """:func:`convert_font` without what it catches: its messages are only those of a failure."""
    messages: list[str] = []
    if isinstance(entry, CollectionFile):
        return _extract(entry, output_dir, overwrite, reorder_tables, stamp, on_log)
    try:
        font = Font(entry.path, recalc_timestamp=stamp)
    except Exception as e:  # noqa: BLE001
        return {"status": "failed", "messages": [f"The font can't be read: {e}"], "out_file": ""}
    try:
        if target_id == "web":
            jobs.step("Converting…")
            entries = convert.sfnt_to_web(
                font,
                formats=[f for f in WEB_FORMATS if options[f]],
                output_dir=output_folder(entry, output_dir),
                overwrite=overwrite,
                reorder_tables=reorder_tables,
                remove_unused_glyphs=options["remove_unused_glyphs"],
                obfuscate_names=options["obfuscate_names"],
                remove_non_windows_names=options["remove_non_windows_names"],
                remove_dsig=options["remove_dsig"],
                on_log=on_log,
            )
            files = [str(e.file) for e in entries]
            return {
                "status": "converted",
                "messages": messages,
                "out_file": files[0] if files else "",
                "out_files": files,
                "entries": entries,
            }
        if target_id == "desktop":
            jobs.step("Converting…")
            out_file = desktop_file(entry, output_dir, overwrite)
            font.to_sfnt()
            jobs.step("Saving…")
            out_file.parent.mkdir(parents=True, exist_ok=True)
            font.save(out_file, reorder_tables=reorder_tables)
            return {"status": "converted", "messages": messages, "out_file": str(out_file)}
        t = target(target_id)
        out_file = convert.converted_file_path(
            font, t.extension, output_dir=output_folder(entry, output_dir), overwrite=overwrite
        )
        order: bool | None = reorder_tables
        if target_id == "otf" and options["mode"] == "tx":
            convert.ttf_to_otf_tx(
                font,
                target_upm=options["target_upm"],
                correct_contours=options["correct_contours"],
                check_outlines=options["check_outlines"],
                recalc_hinting_data=options["recalc_hinting_data"],
                subroutinize=options["subroutinize"],
                on_log=on_log,
            )
            # As ftcli: the tables of a font made by tx are saved in the order they depend on.
            order = None
        elif target_id == "otf":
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
        else:
            convert.otf_to_ttf(
                font,
                tolerance=options["tolerance"],
                target_upm=options["target_upm"],
                autohint=options["autohint"],
                correct_contours=options["correct_contours"],
                on_log=on_log,
            )
        jobs.step("Saving…")
        out_file.parent.mkdir(parents=True, exist_ok=True)
        font.save(out_file, reorder_tables=order)
        return {"status": "converted", "messages": messages, "out_file": str(out_file)}
    except Exception as e:  # noqa: BLE001 - a font the conversion fails on
        messages.append(f"{type(e).__name__}: {e}")
        return {"status": "failed", "messages": messages, "out_file": ""}
    finally:
        font.close()


def _extract(
    entry: CollectionFile,
    output_dir: Path | None,
    overwrite: bool,
    reorder_tables: bool,
    stamp: bool,
    on_log: Callable[[str, str], None],
) -> Json:
    """The fonts of a collection, each one saved as a single font."""
    errors: list[str] = []
    try:
        collection = TTCollection(entry.path)
    except Exception as e:  # noqa: BLE001
        return {
            "status": "failed",
            "messages": [f"The collection can't be read: {e}"],
            "out_file": "",
        }
    try:
        jobs.step("Extracting the fonts…")
        files = convert.extract_collection(
            collection,
            output_dir=output_folder(entry, output_dir),
            overwrite=overwrite,
            reorder_tables=reorder_tables,
            recalc_timestamp=stamp,
            on_log=on_log,
            on_error=lambda e: errors.append(f"{type(e).__name__}: {e}"),
        )
    except Exception as e:  # noqa: BLE001 - a collection the extraction fails on
        return {"status": "failed", "messages": [f"{type(e).__name__}: {e}"], "out_file": ""}
    finally:
        collection.close()
    out = [str(f) for f in files]
    if not files:
        return {"status": "failed", "messages": errors or ["No font extracted"], "out_file": ""}
    messages = [f"Warning: {len(errors)} of {len(entry.ps_names)} fonts not extracted", *errors]
    return {
        "status": "converted",
        "messages": messages if errors else [],
        "out_file": out[0],
        "out_files": out,
    }
