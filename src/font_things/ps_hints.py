"""
The hints of a PostScript font, for OTF hinting: made with otfautohint of AFDKO on the zones and the
stems of its CFF table, which are measured here too (``ftcli otf autohint``, ``otf recalc-zones``,
``otf recalc-stems`` and ``otf fix-hintmasks``).
"""

import threading
from collections.abc import Iterable
from typing import Any

from foundrytools_cli.lib.app import otf_recalc_stems, otf_recalc_zones
from foundrytools_cli.lib.app.otf_autohint import run as otf_autohint
from foundrytools_cli.lib.app.otf_fix_hintmasks import run as otf_fix_hintmasks
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import OperationResult
from foundrytools_cli.lib.utils.path_tools import get_temp_file_path

from font_things import jobs

Json = dict[str, Any]
#: otfautohint keeps the font it works on in its classes: one at a time, preview or Write.
AUTOHINT = threading.Lock()


def measured(font: Font, curves: bool = False) -> tuple[Any, Json]:
    """
    The zones and the stems measured on a PostScript font, which gets them: how the zones were
    found, and the values. With ``curves`` the stems of round strokes count too.
    """
    found = otf_recalc_zones.run(font, keep_existing=False)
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
        with AUTOHINT:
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
    return found, values


def _has_zones(font: Font) -> bool:
    return any(getattr(private, "BlueValues", None) for private in font.t_cff_.private_dicts)


def hint(
    font: Font, result: OperationResult, fix_stems: bool, glyphs: Iterable[str] | None = None
) -> None:
    """New hints for a font, or only for some ``glyphs`` of it (for a preview)."""
    options: Json = {"allowNoBlues": not _has_zones(font)}
    if glyphs is not None:
        options["glyphList"] = list(glyphs)
    with AUTOHINT:
        # In this process: with more of them, a window app on Windows and macOS would open
        # itself again for each.
        otf_autohint(font, process_count=1, **options)
    if fix_stems:
        fixed = otf_fix_hintmasks(font)
        if glyphs is None:
            tell_stems(result, fixed)


def tell_stems(result: OperationResult, fixed: Any) -> None:
    if fixed.merged:
        result.info(f"Overlapping stems merged in {_count(len(fixed.merged), 'glyph')}")
    if fixed.closed:
        result.info(
            f"{_count(len(fixed.closed), 'glyph')} closed with the hints "
            f"{'it starts' if len(fixed.closed) == 1 else 'they start'} with"
        )


def _count(n: int, one: str) -> str:
    return f"{n} {one}{'' if n == 1 else 's'}"


def subroutinize(font: Font) -> None:
    jobs.step("Subroutinizing…")
    font.reload()
    font.subroutinize()
