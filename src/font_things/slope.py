"""
The slope as one fix (Check): the italic angle measured on the glyphs, the caret from it, and the
Italic flags with the style name. It takes the place of ``ftcli fix italic-angle``, with the rules
of the fixes of the values (``Api._info_slope``): an angle that is right within half a degree
stays, a new one is rounded to a tenth, Italic is never turned off (an italic can be upright), and
the caret offset changes only when asked.
"""

from dataclasses import replace

from fontTools.misc.roundTools import otRound
from foundrytools_cli.lib.core.errors import FontError
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import Operation, OperationResult, Param, all_operations

from font_things.info import ANGLE_TOLERANCE, LINKED_STYLES

ID = "fix.italic-angle"


def _same(a: float, b: float) -> bool:
    return abs(a - b) <= ANGLE_TOLERANCE


def _slope(font: Font, min_slant: float, mode: int, caret_offset: bool) -> OperationResult:
    """
    Measures the slope on the glyphs and puts right the italic angle, the caret and the Italic
    flags that say another thing.

    * An angle that is right within half a degree stays as it is declared.

    * Italic is never turned off: the glyphs of an italic can be upright.

    * The caret offset stays, unless its option is on.
    """
    result = OperationResult()
    try:
        measured = float(font.calc_italic_angle(min_slant=min_slant))
    except FontError as e:
        result.warning(f"{e} The font was not changed.")
        return result

    def note(name: str, old: object, new: object) -> None:
        result.modified = True
        result.info(name, old=str(old), new=str(new))

    declared = float(font.t_post.italic_angle)
    angle = declared if _same(declared, measured) else round(measured, 1) + 0.0
    if angle != declared:
        font.t_post.italic_angle = angle
        note("italic_angle", f"{declared:g}", f"{angle:g}")
    if font.is_cff and not _same(font.t_cff_.top_dict.ItalicAngle, angle):
        note("cff_italic_angle", font.t_cff_.top_dict.ItalicAngle, otRound(angle))
        font.t_cff_.top_dict.ItalicAngle = otRound(angle)
    hhea = font.t_hhea
    if not hhea.caret_slope_rise or not _same(hhea.run_rise_angle, angle):
        old = (hhea.caret_slope_rise, hhea.caret_slope_run)
        hhea.caret_slope_rise = hhea.calc_caret_slope_rise(italic_angle=angle)
        hhea.caret_slope_run = hhea.calc_caret_slope_run(italic_angle=angle)
        note("caret_slope", old, (hhea.caret_slope_rise, hhea.caret_slope_run))
    if caret_offset and hhea.caret_offset != (offset := hhea.calc_caret_offset()):
        note("caret_offset", hhea.caret_offset, offset)
        hhea.caret_offset = offset
    if angle and not (font.flags.is_italic or font.flags.is_oblique):
        if mode in (2, 3) and font.t_os_2.version >= 4:
            font.flags.is_oblique = True
            note("is_oblique", False, True)
        if mode in (1, 3):
            font.flags.is_italic = True
            note("is_italic", False, True)
            # The style name says the same as the flags, when it is one of the four.
            name = font.t_name.table.getDebugName(2)
            style = next(k for k, v in LINKED_STYLES.items() if v == (font.flags.is_bold, True))
            if name in LINKED_STYLES and name != style:
                for record in font.t_name.table.names:
                    if record.nameID == 2 and record.toUnicode() == name:
                        record.string = style
                note("style_name", name, style)
    return result


def operation() -> Operation:
    """The fix, with the parameters of the one of ftcli and the one of the offset."""
    ftcli = next(op for op in all_operations("fix") if op.id == ID)
    offset = Param(
        "caret_offset",
        bool,
        default=False,
        help="Also recalculate the caret offset: many italics leave it 0 on purpose.",
    )
    return replace(
        ftcli, run=_slope, description=_slope.__doc__ or "", params=(*ftcli.params, offset)
    )
