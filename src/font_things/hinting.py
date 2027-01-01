"""
The Hinting tool: the commands of foundrytools-cli that hint a font or take its hints away
(``ttf autohint``, ``otf autohint``, ``ttf dehint``, ``otf dehint``, ``otf fix-hintmasks``,
``otf recalc-zones``, ``otf recalc-stems``), each one for the fonts it is made for.

Only for static fonts: ttfautohint hints the default style alone of a variable font, and a ``CFF2``
font hinted by otfautohint breaks when it is subroutinized.

What a command does to a font is told from what was read of it with the folder (``read``), without
running it. A preview runs it on a copy in memory: the pixels of a text before and after, or the
zones and the stems.
"""

import threading
from collections.abc import Iterable
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import Any

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.app import otf_recalc_stems, otf_recalc_zones
from foundrytools_cli.lib.app.otf_autohint import run as otf_autohint
from foundrytools_cli.lib.app.otf_dehint import run as otf_dehint
from foundrytools_cli.lib.app.otf_fix_hintmasks import DEFAULT_TOLERANCE
from foundrytools_cli.lib.app.otf_fix_hintmasks import run as otf_fix_hintmasks
from foundrytools_cli.lib.app.ttf_autohint import run as ttf_autohint
from foundrytools_cli.lib.app.ttf_dehint import run as ttf_dehint
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import Operation, OperationError, OperationResult, Param
from foundrytools_cli.lib.utils.path_tools import get_temp_file_path

from font_things import jobs, pixels
from font_things.fix import _paragraphs, _param_json, _scope, _summary
from font_things.outlines import _sfnt
from font_things.saving import change_font

Json = dict[str, Any]
#: Parameter values of the commands, by command id.
Params = dict[str, dict[str, Any]]

#: OS/2.fsType of a font that must not be modified without the permission of its owner.
RESTRICTED = 2
#: The letters the zones are drawn over.
ZONE_LETTERS = "Hxpd8"
#: What is told of a font that can't be read.
EMPTY: Json = {"zones": False, "restricted": False}
#: otfautohint keeps the font it works on in its classes: one at a time, preview or Apply.
_AUTOHINT = threading.Lock()


def read(ttfont: TTFont) -> Json:
    """What tells the effect of the commands on a font, next to how it is hinted (``FontFile``)."""
    zones = False
    if "CFF " in ttfont:
        top = ttfont["CFF "].cff.topDictIndex[0]
        dicts = getattr(top, "FDArray", None) or [top]
        zones = any(getattr(d.Private, "BlueValues", None) for d in dicts)
    os2 = ttfont.get("OS/2")
    return {
        "zones": zones,
        "restricted": os2 is not None and os2.fsType & 0xF == RESTRICTED,
    }


def read_file(path: Path) -> Json:
    try:
        font = TTFont(path, lazy=True)
        try:
            return read(font)
        finally:
            font.close()
    except Exception:  # noqa: BLE001 - as above
        return EMPTY


# The zones and the stems -----------------------------------------------------------------------


def _measured(font: Font, keep: bool, curves: bool = False) -> tuple[Any, Json, Json]:
    """
    The zones and the stems measured on a PostScript font, which gets them: how the zones were
    found, the values it had, those it has. With ``curves`` the stems of round strokes count too.
    """
    found = otf_recalc_zones.run(font, keep_existing=keep)
    now = dict(font.t_cff_.get_hinting_data(found.fd_index))
    values: Json = {"BlueValues": found.blue_values, "OtherBlues": found.other_blues or None}
    if found.blue_scale is not None:
        values["BlueScale"] = found.blue_scale
    if found.blue_shift is not None:
        values["BlueShift"] = found.blue_shift
    font.t_cff_.set_hinting_data(fd_index=found.fd_index, **values)
    # The stems are measured on a file, with the new zones in it.
    file = get_temp_file_path()
    flavor = font.ttfont.flavor
    try:
        font.ttfont.flavor = None
        font.ttfont.save(file, reorderTables=None)
        with _AUTOHINT:
            stems = otf_recalc_stems.run(file, report_all_stems=curves)
    finally:
        font.ttfont.flavor = flavor
        file.unlink(missing_ok=True)
    values |= {
        "StdHW": stems.std_hw,
        "StdVW": stems.std_vw,
        "StemSnapH": stems.stem_snap_h,
        "StemSnapV": stems.stem_snap_v,
    }
    font.t_cff_.set_hinting_data(fd_index=found.fd_index, **values)
    return found, now, values


def _same(now: Json, values: Json) -> bool:
    """Whether a font had these values. A snap list with the standard stem alone is as none."""
    was = {
        **now,
        "StemSnapH": now.get("StemSnapH") or [now.get("StdHW")],
        "StemSnapV": now.get("StemSnapV") or [now.get("StdVW")],
    }
    return all((was.get(key) or None) == (value or None) for key, value in values.items())


def _has_zones(font: Font) -> bool:
    return any(getattr(private, "BlueValues", None) for private in font.t_cff_.private_dicts)


# The commands ----------------------------------------------------------------------------------


def _hint_postscript(
    font: Font, result: OperationResult, fix_stems: bool, glyphs: Iterable[str] | None = None
) -> None:
    """Hint a PostScript font, or only some ``glyphs`` of it (for a preview)."""
    options: Json = {"allowNoBlues": not _has_zones(font)}
    if glyphs is not None:
        options["glyphList"] = list(glyphs)
    with _AUTOHINT:
        # In this process: with more of them, a window app on Windows and macOS would open
        # itself again for each.
        otf_autohint(font, process_count=1, **options)
    if fix_stems:
        fixed = otf_fix_hintmasks(font)
        if glyphs is None:
            _tell_stems(result, fixed)


def _tell_stems(result: OperationResult, fixed: Any) -> None:
    if fixed.merged:
        result.info(f"Overlapping stems merged in {_count(len(fixed.merged), 'glyph')}")
    if fixed.closed:
        result.info(
            f"{_count(len(fixed.closed), 'glyph')} closed with the hints "
            f"{'it starts' if len(fixed.closed) == 1 else 'they start'} with"
        )


def _count(n: int, one: str) -> str:
    return f"{n} {one}{'' if n == 1 else 's'}"


def _subroutinize(font: Font) -> None:
    jobs.step("Subroutinizing…")
    font.reload()
    font.subroutinize()


def _hint(
    font: Font,
    measure: bool,
    fix_stems: bool,
    ignore_restrictions: bool = False,
    glyphs: Iterable[str] | None = None,
) -> OperationResult:
    """
    New hints for every glyph, in the place of those the font has. The outlines stay as they are.

    TrueType fonts are hinted with ttfautohint, PostScript fonts with otfautohint of AFDKO.

    The hints of a PostScript font line up with its zones (the heights of the letters) and its
    stems: where they are missing they are measured first.
    """
    result = OperationResult()
    if font.is_tt:
        ttf_autohint(font, ignore_restrictions=ignore_restrictions)
        result.info("Hinted with ttfautohint")
        result.modified = True
        return result
    if measure or not _has_zones(font):
        jobs.step("Measuring zones and stems…")
        try:
            _measured(font, keep=False)
            result.info("Zones and stems measured")
        except ValueError as e:
            # A font without Latin letters: its zones, or none.
            result.warning(f"Zones and stems not measured: {e}")
    jobs.step("Hinting the glyphs…")
    _hint_postscript(font, result, fix_stems, glyphs)
    if glyphs is None:
        _subroutinize(font)
    result.info("Hinted with otfautohint")
    result.modified = True
    return result


def _zones(font: Font, keep_zones: bool, hint_again: bool) -> OperationResult:
    """
    The heights and the stem widths that the hints of a PostScript font line up with.

    Without new hints the glyphs keep those they have, made for the old values.
    """
    result = OperationResult()
    _, now, values = _measured(font, keep_zones)
    if _same(now, values):
        return result
    result.info("Zones and stems measured")
    if hint_again:
        jobs.step("Hinting the glyphs…")
        _hint_postscript(font, result, fix_stems=True)
        _subroutinize(font)
        result.info("Hinted with otfautohint")
    result.modified = True
    return result


def _stems(font: Font, tolerance: int) -> OperationResult:
    """
    For fonts hinted with other tools: stems nearly alike become one.

    Two stems almost in the same place make kinks and steps in the letters on Windows. Hint
    automatically does it already. The outlines stay as they are.
    """
    result = OperationResult()
    fixed = otf_fix_hintmasks(font, tolerance=tolerance)
    if not fixed.modified:
        return result
    _tell_stems(result, fixed)
    _subroutinize(font)
    result.modified = True
    return result


def _remove(font: Font, drop_zones: bool) -> OperationResult:
    """
    Smaller files, for screens that don't use the hints.

    In TrueType fonts the gasp table then asks for smooth letters at every size.
    """
    result = OperationResult()
    if font.is_tt:
        result.modified = ttf_dehint(font)
    elif otf_dehint(font, drop_hinting_data=drop_zones):
        _subroutinize(font)
        result.modified = True
    if result.modified:
        result.info("Hints removed")
    return result


@dataclass(frozen=True)
class Command:
    """A command of the tool: its operation, its name in the page and the commands of ftcli."""

    operation: Operation
    group: str
    title: str
    cli: str
    labels: dict[str, str]

    @property
    def id(self) -> str:
        return self.operation.id


def _option(name: str, help_: str, default: bool) -> Param:
    return Param(name, bool, default=default, flags=(f"--{name.replace('_', '-')}",), help=help_)


ALL, POSTSCRIPT = "All the fonts", "PostScript fonts"
#: The commands, in the order of the list.
COMMANDS: tuple[Command, ...] = (
    Command(
        Operation(
            id="hinting.hint",
            run=_hint,
            params=(
                _option(
                    "measure",
                    "PostScript fonts: also where the font has them. Where they are missing they "
                    "are always measured.",
                    False,
                ),
                _option(
                    "fix_stems",
                    "PostScript fonts: fewer kinks and steps in the letters on Windows.",
                    True,
                ),
            ),
            static_only=True,
        ),
        ALL,
        "Hint automatically",
        "ttf autohint / otf autohint",
        {"measure": "Measure zones and stems again", "fix_stems": "Fix overlapping stems"},
    ),
    Command(
        Operation(
            id="hinting.remove",
            run=_remove,
            params=(
                _option(
                    "drop_zones",
                    "PostScript fonts: without them, the next hinting measures them again.",
                    False,
                ),
            ),
            static_only=True,
        ),
        ALL,
        "Remove hinting",
        "ttf dehint / otf dehint",
        {"drop_zones": "Remove the zones and stems too"},
    ),
    Command(
        Operation(
            id="hinting.zones",
            run=_zones,
            params=(
                _option(
                    "keep_zones", "Those not measured, such as the one of the small caps.", True
                ),
                _option("hint_again", "Their hints were made for the old values.", True),
            ),
            cff_only=True,
            static_only=True,
        ),
        POSTSCRIPT,
        "Measure zones and stems",
        "otf recalc-zones / otf recalc-stems",
        {"keep_zones": "Keep the other zones", "hint_again": "Then hint the glyphs again"},
    ),
    Command(
        Operation(
            id="hinting.stems",
            run=_stems,
            params=(
                Param(
                    "tolerance",
                    int,
                    default=DEFAULT_TOLERANCE,
                    min=0,
                    max=100,
                    flags=("--tolerance",),
                    help="How far apart two stems can be to become one, in thousandths of the em.",
                ),
            ),
            cff_only=True,
            static_only=True,
        ),
        POSTSCRIPT,
        "Fix overlapping stems",
        "otf fix-hintmasks",
        {"tolerance": "Tolerance"},
    ),
)
_BY_ID = {c.id: c for c in COMMANDS}


def command(command_id: str) -> Command:
    try:
        return _BY_ID[command_id]
    except KeyError:
        raise OperationError(f"Unknown command {command_id}") from None


def catalog() -> list[Json]:
    """What the page shows about each command."""
    return [
        {
            "id": c.id,
            "group": c.group,
            "title": c.title,
            "cli": c.cli,
            "summary": _summary(c.operation),
            "description": _paragraphs(c.operation.description),
            "scope": _scope(c.operation),
            "params": [{**_param_json(p), "label": c.labels[p.name]} for p in c.operation.params],
        }
        for c in COMMANDS
    ]


def bind_params(params: Params) -> Params:
    """
    Every command with all its parameters: the given values, then the defaults.

    :raises OperationError: For an unknown command or parameter, or an invalid value.
    """
    for command_id in params:
        command(command_id)
    return {c.id: c.operation.bind(**params.get(c.id, {})) for c in COMMANDS}


def apply_command(
    path: Path,
    command_id: str,
    values: Json,
    options: SaveOptions,
    stamp: bool = False,
    ignore_restrictions: bool = False,
) -> Json:
    """
    Run a command on a font and save it. A font it is not for, or that its license keeps from being
    modified (``ignore_restrictions``: the user has the permission), stays as it is.
    """
    c = command(command_id)

    def change(font: Font) -> list[str]:
        if c.operation.not_applicable_reason(font) is not None:
            return []
        if font.is_tt and c.id == "hinting.hint":
            if read(font.ttfont)["restricted"] and not ignore_restrictions:
                return []
            result = _hint(font, **values, ignore_restrictions=ignore_restrictions)
        else:
            result = c.operation.run(font, **values)
        return [str(m) for m in result.messages] if result.modified else []

    return change_font(path, change, options, stamp)


# The previews ----------------------------------------------------------------------------------


def _data(font: Font) -> bytes:
    font.ttfont.flavor = None
    buffer = BytesIO()
    font.save(buffer, reorder_tables=None)
    return buffer.getvalue()


@dataclass(frozen=True)
class Tried:
    """A command tried on a copy of a font: the font before and after, and what it said."""

    before: bytes
    after: bytes
    glyphs: list[int]
    #: Whether the glyphs are those of the text asked for (see :func:`pixels.glyphs_of`).
    own: bool
    messages: list[str]


def try_command(path: Path, command_id: str, values: Json, text: str) -> Tried:
    """
    What a command makes of a font, enough of it to draw a text: only its glyphs are hinted with
    otfautohint, which takes seconds for a whole font.
    """
    before = _sfnt(path)[0]
    font = Font(TTFont(BytesIO(before), lazy=False))
    try:
        ids, own = pixels.glyphs_of(font.ttfont, text)
        if command_id == "hinting.hint":
            names = dict.fromkeys(font.ttfont.getGlyphName(i) for i in ids)
            # Only a drawing: what the license asks for is asked before writing.
            result = _hint(font, **values, ignore_restrictions=True, glyphs=names)
        else:
            result = command(command_id).operation.run(font, **values)
        return Tried(before, _data(font), ids, own, [str(m) for m in result.messages])
    finally:
        font.close()


def zones(path: Path, keep: bool) -> Json:
    """The zones and the stems of a PostScript font, now and measured, over some of its letters."""
    font = Font(TTFont(BytesIO(_sfnt(path)[0]), lazy=False))
    try:
        found, now, values = _measured(font, keep)
        letters, width = _letters(font.ttfont)
        upm = font.t_head.units_per_em
    finally:
        font.close()
    old = sorted(_pairs(now.get("BlueValues")) + _pairs(now.get("OtherBlues")))
    new = sorted(_pairs(values["BlueValues"]) + _pairs(values["OtherBlues"]))
    names: dict[tuple[int, int], str] = {}
    for zone in found.zones:
        low, high = sorted((zone.flat, zone.overshoot))
        names.setdefault((low, high), zone.name)
    rows: list[Json] = []
    left = list(old)
    for low, high in new:
        was = next((z for z in left if min(z[1], high) >= max(z[0], low)), None)
        if was is not None:
            left.remove(was)
        # Zones too near become one, with the name of the first.
        name = names.get((low, high)) or next(
            (n for (a, b), n in names.items() if a >= low and b <= high), ""
        )
        rows.append({"name": name, "now": was, "after": [low, high]})
    rows += [{"name": "", "now": zone, "after": None} for zone in left]
    rows.sort(key=lambda r: (r["after"] or r["now"])[0], reverse=True)
    stems = [
        {"name": name, "field": field, "now": now.get(field), "after": values[field]}
        for name, field in (("Horizontal stem", "StdHW"), ("Vertical stem", "StdVW"))
    ]
    return {
        "letters": letters,
        "width": width,
        "upm": upm,
        "rows": rows,
        "stems": stems,
        "same": _same(now, values),
    }


def _pairs(values: list[int] | None) -> list[list[int]]:
    values = values or []
    return [[values[i], values[i + 1]] for i in range(0, len(values) - 1, 2)]


def _letters(ttfont: TTFont) -> tuple[list[Json], int]:
    """Some letters in a line, as SVG paths, and how wide it is."""
    cmap = ttfont.getBestCmap() or {}
    glyphs = ttfont.getGlyphSet()
    letters: list[Json] = []
    x = 0
    for name in (cmap[ord(c)] for c in ZONE_LETTERS if ord(c) in cmap):
        pen = SVGPathPen(glyphs)
        glyphs[name].draw(pen)
        letters.append({"d": pen.getCommands(), "x": x})
        x += glyphs[name].width
    return letters, x
