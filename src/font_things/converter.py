"""
The Converter tool: the conversions of ``ftcli converter`` on the fonts of the open folder, with
:mod:`foundrytools_cli.lib.convert`. A conversion reads a font and writes a new file; the original
is never changed.

Each target has its options, with the defaults of ftcli (:data:`TARGETS`). Which fonts a target
applies to, and the file each one becomes, are told before anything is written
(:func:`plan_font`); :func:`convert_font` does one font.
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from fontTools.misc.cliTools import makeOutputFileName
from foundrytools_cli.lib import convert
from foundrytools_cli.lib.core.font import Font

from font_things import jobs
from font_things.workspace import FontFile

Json = dict[str, Any]
Options = dict[str, Any]

#: The extensions the lib takes away from a name before it adds a new one as a suffix.
_EXTENSIONS = (".otf", ".ttf", ".woff2", ".woff")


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
    #: The extension of the converted outlines.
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
                    "autohint",
                    "Autohint",
                    "bool",
                    False,
                    "--autohint",
                    "Hint the converted font with ttfautohint.",
                ),
            ),
        ),
    )
}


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


def changed_flags(target_id: str, options: Options) -> list[str]:
    """The ftcli options that give these options: those that differ from the defaults and count."""
    t = target(target_id)
    flags = []
    for o in t.options:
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


def not_applicable(entry: FontFile, target_id: str) -> str | None:
    """Why a font can't be converted to the target; ``None`` when it can."""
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
    else:
        raise ValueError(f"Unknown conversion: {target_id}")
    return None


def output_folder(entry: FontFile, output_dir: Path | None) -> Path:
    """Where a converted font goes: next to the font, or in ``output_dir`` keeping its subfolder."""
    if output_dir is None:
        return entry.path.parent
    return output_dir / Path(entry.file).parent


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
        extension, suffix = f".{entry.flavor}", new
        name = entry.path.stem + extension
        for ext in _EXTENSIONS:
            name = name.replace(ext, "")
    else:
        extension, suffix = new, ""
        name = entry.path.stem + new
    return Path(
        makeOutputFileName(
            name, outputDir=str(folder), extension=extension, overWrite=overwrite, suffix=suffix
        )
    )


def plan_font(entry: FontFile, target_id: str, output_dir: Path | None, overwrite: bool) -> Json:
    """What converting one font does: the reason it can't, or the file it becomes."""
    reason = not_applicable(entry, target_id)
    if reason is not None:
        return {"status": "n/a", "reason": reason}
    out = output_file(entry, target_id, output_dir, overwrite)
    return {"status": "ok", "out_file": str(out), "exists": out.exists()}


def convert_font(
    entry: FontFile,
    target_id: str,
    options: Options,
    output_dir: Path | None,
    overwrite: bool = True,
    reorder_tables: bool = True,
    stamp: bool = False,
) -> Json:
    """
    Convert one font and write the new file, as the ftcli command does. The steps of the
    conversion come back as ``messages``; a font that can't be converted is ``failed`` with the
    reason, and nothing is written for it. With ``stamp``, the new font gets the current time as
    ``head.modified`` (``ftcli -rts``).
    """
    messages: list[str] = []
    reason = not_applicable(entry, target_id)
    if reason is not None:
        return {"status": "skipped", "messages": [reason], "out_file": ""}

    def on_log(level: str, message: str) -> None:
        # The steps the lib announces ("Subroutinizing...") show in the progress of the job.
        if level == "INFO" and message.endswith("..."):
            jobs.step(message.removesuffix("...") + "…")
        # The lib says where it saved nothing: the file is saved here, and said once.
        if level == "WARNING":
            messages.append(f"Warning: {message}")
        elif level != "SUCCESS":
            messages.append(message)

    result = _convert(
        entry, target_id, options, output_dir, overwrite, reorder_tables, stamp, on_log
    )
    return {**result, "messages": messages + result["messages"]}


def _convert(
    entry: FontFile,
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
    try:
        font = Font(entry.path, recalc_timestamp=stamp)
    except Exception as e:  # noqa: BLE001
        return {"status": "failed", "messages": [f"The font can't be read: {e}"], "out_file": ""}
    try:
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
