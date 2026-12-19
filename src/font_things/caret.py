"""
The caret of italic fonts as one value: slope rise and run from the italic angle, then the offset.

The foundrytools-cli catalog recalculates the offset alone (``hhea recalc-caret-offset``); the
slope is set by hand with ``hhea set-attrs --rise --run``. This operation computes the three with
the methods of its ``hhea`` table, from ``post.italicAngle``: rise = UPM and run = tan(-angle) x
UPM (1 and 0 when upright), then the offset as makeotf does. It is not added to the catalog: only
Fonts knows it.
"""

from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import Operation, OperationResult


def _recalc_caret(font: Font) -> OperationResult:
    """Recalculates the caret slope (rise and run) and offset from the italic angle."""
    result = OperationResult()
    hhea = font.t_hhea
    values = {
        "caret_slope_rise": hhea.calc_caret_slope_rise(),
        "caret_slope_run": hhea.calc_caret_slope_run(),
    }
    for attr, value in values.items():
        if getattr(hhea, attr) != value:
            result.info(attr, old=str(getattr(hhea, attr)), new=str(value))
            setattr(hhea, attr, value)
    # The offset is measured on the glyph sheared by the italic angle: after the slope.
    offset = hhea.calc_caret_offset()
    if hhea.caret_offset != offset:
        result.info("caret_offset", old=str(hhea.caret_offset), new=str(offset))
        hhea.caret_offset = offset
    result.modified = hhea.is_modified
    return result


RECALC_CARET = Operation(id="hhea.recalc-caret", run=_recalc_caret)
OPERATIONS = {RECALC_CARET.id: RECALC_CARET}
