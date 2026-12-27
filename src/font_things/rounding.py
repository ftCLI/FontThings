"""
Round coordinates, for both kinds of outlines.

PostScript outlines can hold fractions: ``ftcli otf round-coordinates`` rounds them. The points of
a TrueType glyph are whole numbers already; only a component that is scaled or rotated puts them
between two units. The glyphs where that happens are rounded here.
"""

from dataclasses import replace

from fontTools.misc.roundTools import otRound
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import (
    OVERLAP_COMPOUND,
    Glyph,
    GlyphCoordinates,
    flagOverlapSimple,
    table__g_l_y_f,
)
from fontTools.ttLib.tables.ttProgram import Program
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import Operation, OperationResult, get_operation

ROUND = "otf.round-coordinates"


def _is_whole(coordinates: GlyphCoordinates) -> bool:
    return all(x == otRound(x) and y == otRound(y) for x, y in coordinates)


def _depth_first(glyf: table__g_l_y_f, order: list[str]) -> list[str]:
    """The composite glyphs, each after those it is made of."""
    done: dict[str, None] = {}
    seen: set[str] = set()

    def visit(name: str) -> None:
        if name in seen or not glyf[name].isComposite():
            return
        seen.add(name)
        for component in glyf[name].components:
            visit(component.glyphName)
        done[name] = None

    for name in order:
        visit(name)
    return list(done)


def round_components(ttfont: TTFont) -> list[str]:
    """
    Turn each composite glyph with points between two units into a simple glyph, with its points
    rounded. The other composite glyphs stay as they are: also those that only place, unscaled,
    a glyph rounded here, as their points are then whole too.

    :return: The names of the glyphs rounded, in glyph order.
    """
    glyf = ttfont["glyf"]
    order = ttfont.getGlyphOrder()
    composites = _depth_first(glyf, order)
    # Read before anything changes: a glyph made of a rounded one is not rounded twice.
    outlines = {}
    for name in composites:
        found = glyf[name].getCoordinates(glyf)
        if not _is_whole(found[0]):
            outlines[name] = found
    rounded = set()
    for name, (coordinates, end_points, flags) in outlines.items():
        if _is_whole(glyf[name].getCoordinates(glyf)[0]):
            continue
        _replace(ttfont, name, coordinates, list(end_points), bytearray(flags))
        rounded.add(name)
    return [name for name in order if name in rounded]


def _replace(
    ttfont: TTFont,
    name: str,
    coordinates: GlyphCoordinates,
    end_points: list[int],
    flags: bytearray,
) -> None:
    glyf = ttfont["glyf"]
    old = glyf[name]
    old.recalcBounds(glyf)
    glyph = Glyph()
    glyph.numberOfContours = len(end_points)
    glyph.coordinates = GlyphCoordinates([(otRound(x), otRound(y)) for x, y in coordinates])
    glyph.endPtsOfContours = end_points
    glyph.flags = flags
    if old.components[0].flags & OVERLAP_COMPOUND:
        glyph.flags[0] |= flagOverlapSimple
    # The instructions of a composite glyph are for its components.
    glyph.program = Program()
    glyph.program.fromBytecode(b"")
    glyph.recalcBounds(glyf)
    glyf[name] = glyph
    # The side bearings follow the box: a rasterizer moves a glyph where they do not match.
    if "hmtx" in ttfont:
        advance, left = ttfont["hmtx"][name]
        ttfont["hmtx"][name] = (advance, left + glyph.xMin - old.xMin)
    if "vmtx" in ttfont:
        advance, top = ttfont["vmtx"][name]
        ttfont["vmtx"][name] = (advance, top - glyph.yMax + old.yMax)


def _round_coordinates(font: Font, drop_hinting_data: bool, subroutinize: bool) -> OperationResult:
    """
    Round the coordinates of the points to whole units.

    In PostScript fonts, every point between two units is rounded.

    In TrueType fonts the points are whole numbers already, except where a glyph uses a component
    that is scaled or rotated: a glyph with points between two units becomes a simple glyph, with
    its points rounded. The other composite glyphs stay as they are.

    The modified glyphs lose their hinting. The command line has only the part for PostScript
    fonts.
    """
    if font.is_ps:
        return get_operation(ROUND).run(
            font, drop_hinting_data=drop_hinting_data, subroutinize=subroutinize
        )
    result = OperationResult()
    if rounded := round_components(font.ttfont):
        result.info(f"{len(rounded)} glyphs were modified")
        result.modified = True
    return result


def operation() -> Operation:
    """The command for both kinds of fonts, in the place of the one of the catalog."""
    catalog = get_operation(ROUND)
    return Operation(
        id=ROUND,
        run=_round_coordinates,
        params=tuple(replace(p, help=f"PostScript fonts only. {p.help}") for p in catalog.params),
        static_only=True,
    )
