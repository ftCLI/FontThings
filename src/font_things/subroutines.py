"""
Add and remove the subroutines of a ``CFF`` table: ``ftcli otf subr`` and ``otf desubr``, which say
of every font that they changed it. Here a font counts only when it gets something from it: the
table gets smaller, or it has subroutines to remove. Never a variable font, as in the other
commands that run ``cffsubr``.
"""

from fontTools.ttLib import TTFont
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import Operation, OperationResult, get_operation

ADD = "otf.subr"
REMOVE = "otf.desubr"
#: Below this part of the table the font isn't worth writing again.
WORTH = 0.01


def has_subroutines(ttfont: TTFont) -> bool:
    cff = ttfont["CFF "].cff
    top = cff.topDictIndex[0]
    fonts = top.FDArray if hasattr(top, "FDArray") else [top]
    return bool(len(cff.GlobalSubrs)) or any(len(getattr(f.Private, "Subrs", [])) for f in fonts)


def _size(ttfont: TTFont) -> int:
    return len(ttfont.getTableData("CFF "))


def _sizes(before: int, after: int) -> str:
    """Both in one unit, so that they compare at a glance."""
    change = round(abs(after - before) / before * 100)
    how = f"{change}% {'smaller' if after < before else 'larger'}" if change else "the same size"
    return f"Outlines: {before / 1024:,.1f} KB → {after / 1024:,.1f} KB, {how}"


def _add(font: Font) -> OperationResult:
    """
    Make the font smaller: what several glyphs have in common is written once.

    The outlines and the hints stay as they are. A font that would not get smaller is left alone.
    The sizes are those of the outlines in the font (the CFF table).

    Not for WOFF2: its compression makes a smaller file without subroutines.
    """
    result = OperationResult()
    before = _size(font.ttfont)
    get_operation(ADD).run(font)
    after = _size(font.ttfont)
    if before - after < before * WORTH:
        result.info("Subroutines would not make it smaller")
        return result
    result.info(_sizes(before, after))
    result.modified = True
    return result


def _remove(font: Font) -> OperationResult:
    """
    Write every glyph whole, without the parts it shares with others.

    The outlines and the hints stay as they are, but most fonts get larger. It is of use before a
    WOFF2, which often gets smaller this way, or for a program that can't read subroutines.
    The sizes are those of the outlines in the font (the CFF table).
    """
    result = OperationResult()
    if not has_subroutines(font.ttfont):
        result.info("It has no subroutines")
        return result
    before = _size(font.ttfont)
    get_operation(REMOVE).run(font)
    result.info(_sizes(before, _size(font.ttfont)))
    result.modified = True
    return result


def not_for(op_id: str, flavor: str | None) -> str | None:
    """Why a command is not for a kind of file, or None."""
    return "a WOFF2 is smaller without subroutines" if (op_id, flavor) == (ADD, "woff2") else None


def operations() -> dict[str, Operation]:
    """The two commands, in the place of those of the catalog."""
    return {
        op_id: Operation(id=op_id, run=run, cff_only=True, static_only=True)
        for op_id, run in ((ADD, _add), (REMOVE, _remove))
    }
