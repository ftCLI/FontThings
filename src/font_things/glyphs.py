"""
The glyph view of the Fonts tool: the glyphs of a font, to look at and not to change.

The unit is the glyph (its index), not the character. Opening a font reads only the list (names,
code points, widths); HarfBuzz draws the glyphs in sight, and the large glyph is read from the file
with fontTools: its points, its components and its hints as they are stored.
"""

import unicodedata
from collections import OrderedDict
from functools import cached_property
from io import BytesIO
from pathlib import Path
from typing import Any

import pathops
import uharfbuzz as hb
from fontTools import unicodedata as ft_unicode
from fontTools.misc.psCharStrings import SimpleT2Decompiler
from fontTools.misc.transform import Transform
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.core.font import Font

Json = dict[str, Any]
Location = dict[str, float]

_CATEGORIES = {
    "L": "Letters",
    "M": "Marks",
    "N": "Numbers",
    "P": "Punctuation",
    "S": "Symbols",
    "Z": "Spaces and controls",
    "C": "Spaces and controls",
}
NO_CODE = "Without a code"


class _Stems(SimpleT2Decompiler):
    """The stem hints of a CFF glyph: (position, width) from the pairs of its operators."""

    def __init__(self, local: Any, glob: Any, private: Any) -> None:
        super().__init__(local, glob, private)
        self.stems: dict[str, list[list[float]]] = {"h": [], "v": []}

    def _take(self, way: str) -> None:
        args = self.popall()
        self.hintCount += len(args) // 2
        if len(args) % 2:  # the width of the glyph comes first
            args = args[1:]
        at = 0.0
        for start, size in zip(args[::2], args[1::2], strict=True):
            at += start
            # A ghost hint (-20, -21) marks one edge only.
            self.stems[way].append([at + min(size, 0), abs(size)])
            at += size

    def op_hstem(self, index: Any) -> None:
        self._take("h")

    def op_vstem(self, index: Any) -> None:
        self._take("v")

    op_hstemhm, op_vstemhm = op_hstem, op_vstem

    def countHints(self) -> None:  # noqa: N802 - the stems left before a hintmask
        self._take("v")


class _Points:
    """A point pen that keeps the contours and the components as the file has them."""

    def __init__(self) -> None:
        self.contours: list[list[list[float]]] = []
        self.components: list[tuple[str, list[float]]] = []

    def beginPath(self, **kwargs: Any) -> None:  # noqa: N802
        self.contours.append([])

    def endPath(self) -> None:  # noqa: N802
        pass

    def addPoint(  # noqa: N802
        self, pt: tuple[float, float], segmentType: str | None = None, *args: Any, **kw: Any
    ) -> None:
        self.contours[-1].append([round(pt[0], 2), round(pt[1], 2), 1 if segmentType else 0])

    def addComponent(self, name: str, transformation: Any, **kwargs: Any) -> None:  # noqa: N802
        self.components.append((name, [round(v, 4) for v in transformation]))


def _placed_contours(glyph_set: Any, name: str, at: Transform) -> list[list[list[float]]]:
    """The contours a component draws, where it draws them, with those of its own components."""
    pen = _Points()
    glyph_set[name].drawPoints(pen)
    found = []
    for contour in pen.contours:
        placed = []
        for x, y, on in contour:
            px, py = at.transformPoint((x, y))
            placed.append([round(px, 2), round(py, 2), on])
        found.append(placed)
    for base, transform in pen.components:
        found += _placed_contours(glyph_set, base, at.transform(transform))
    return found


def subtables(lookup: Any) -> list[Any]:
    return [getattr(st, "ExtSubTable", st) for st in lookup.SubTable]


class GlyphFont:
    """
    A font open in the view: what was read stays until another few fonts are opened.

    It is read in memory at once. A file left open, or mapped in memory by HarfBuzz, can't be
    written over nor renamed on Windows while the view keeps the font.
    """

    def __init__(self, path: Path) -> None:
        self.data = path.read_bytes()
        self.font = TTFont(BytesIO(self.data), lazy=True)
        self.order = self.font.getGlyphOrder()
        self.gid = {name: i for i, name in enumerate(self.order)}
        self.upm = self.font["head"].unitsPerEm
        #: What Fonts › Features found that each feature changes.
        self.kept: dict[str, Any] = {}

    def has(self, character: str) -> bool:
        return ord(character) in self.characters

    @cached_property
    def characters(self) -> set[int]:
        return {code for codes in self.codes.values() for code in codes}

    @cached_property
    def hb_face(self) -> Any:
        if not self.font.flavor:
            return hb.Face(self.data)
        plain, out = TTFont(BytesIO(self.data)), BytesIO()
        plain.flavor = None
        plain.save(out, reorderTables=False)
        return hb.Face(out.getvalue())

    @cached_property
    def codes(self) -> dict[str, list[int]]:
        found: dict[str, list[int]] = {}
        cmap = self.font.getBestCmap()
        if cmap is None and "cmap" in self.font:
            # A symbol font: its codes are in the private area (U+F0xx).
            symbol = self.font["cmap"].getcmap(3, 0)
            cmap = symbol.cmap if symbol else None
        for code, name in (cmap or {}).items():
            found.setdefault(name, []).append(code)
        return found

    def listing(self) -> Json:
        """Every glyph: name, code points, width, and the block and the kind of its first code."""
        metrics = self.font["hmtx"].metrics
        glyphs = []
        for name in self.order:
            codes = sorted(self.codes.get(name, []))
            if codes:
                block = ft_unicode.block(chr(codes[0]))
                block = "No block" if block == "No_Block" else block
                kind = _CATEGORIES[unicodedata.category(chr(codes[0]))[0]]
            else:
                block = kind = NO_CODE
            glyphs.append([name, codes, metrics.get(name, (0, 0))[0], block, kind])
        os2: Any = self.font.get("OS/2")
        hhea = self.font["hhea"]
        lines = [["Ascender", hhea.ascent], ["Baseline", 0], ["Descender", hhea.descent]]
        if os2 is not None and os2.version >= 2 and os2.sxHeight:
            lines += [["x-height", os2.sxHeight], ["Cap height", os2.sCapHeight]]
        axes, instances = [], []
        if "fvar" in self.font:
            name_of = self.font["name"].getDebugName
            axes = [
                {
                    "tag": a.axisTag,
                    "name": name_of(a.axisNameID) or a.axisTag,
                    "min": a.minValue,
                    "default": a.defaultValue,
                    "max": a.maxValue,
                }
                for a in self.font["fvar"].axes
                if not a.flags & 1
            ]
            instances = [
                {"name": name_of(i.subfamilyNameID) or "", "at": i.coordinates}
                for i in self.font["fvar"].instances
            ]
        return {
            "glyphs": glyphs,
            "upm": self.upm,
            "ascent": hhea.ascent,
            "descent": hhea.descent,
            "lines": lines,
            "axes": axes,
            "instances": instances,
            "truetype": "glyf" in self.font,
        }

    def paths(self, gids: list[int], location: Location) -> dict[str, Any]:
        """The outlines of some glyphs, and their width at the location."""
        font = hb.Font(self.hb_face)
        if location:
            font.set_variations(location)
        found = {}
        for gid in gids:
            pen = SVGPathPen(None, ntos=lambda v: f"{v:.4g}" if abs(v) < 1 else f"{v:.0f}")
            font.draw_glyph_with_pen(gid, pen)
            found[str(gid)] = [pen.getCommands(), font.get_glyph_h_advance(gid)]
        return found

    def line(self, text: str, location: Location) -> dict[str, Any]:
        """A line of text shaped at a location of the axes: the outline and place of each glyph."""
        font = hb.Font(self.hb_face)
        if location:
            font.set_variations(location)
        buffer = hb.Buffer()
        buffer.add_str(text[:200])
        buffer.guess_segment_properties()
        hb.shape(font, buffer)
        drawn, x = [], 0
        for info, position in zip(buffer.glyph_infos, buffer.glyph_positions, strict=True):
            pen = SVGPathPen(None, ntos=lambda v: f"{v:.4g}" if abs(v) < 1 else f"{v:.0f}")
            font.draw_glyph_with_pen(info.codepoint, pen)
            drawn.append([pen.getCommands(), x + position.x_offset, position.y_offset])
            x += position.x_advance
        return {"glyphs": drawn, "width": x, "upm": self.upm}

    # The large glyph ---------------------------------------------------------------------------

    def glyph(self, gid: int, location: Location) -> Json:
        """A glyph as the file has it, for the large drawing and the lines under it."""
        name = self.order[gid]
        glyph_set = self.font.getGlyphSet(location=location or None)
        glyph = glyph_set[name]
        points = _Points()
        glyph.drawPoints(points)
        path, bounds = SVGPathPen(glyph_set), BoundsPen(glyph_set)
        glyph.draw(path)
        glyph.draw(bounds)
        components = []
        for base, transform in points.components:
            pen = SVGPathPen(glyph_set)
            glyph_set[base].draw(pen)
            components.append(
                {
                    "name": base,
                    "gid": self.gid[base],
                    "at": transform,
                    "d": pen.getCommands(),
                    "contours": _placed_contours(glyph_set, base, Transform(*transform)),
                }
            )
        return {
            "gid": gid,
            "names": [[c, unicodedata.name(chr(c), "")] for c in sorted(self.codes.get(name, []))],
            "d": path.getCommands(),
            "contours": points.contours,
            "components": components,
            "width": round(glyph.width, 2),
            "bounds": [round(v, 2) for v in bounds.bounds] if bounds.bounds else None,
            "anchors": self.anchors.get(name, []),
            "features": self.features.get(name, []),
            "used_by": [[self.gid[n], n] for n in self.used_by.get(name, [])],
            **self._hints(name),
        }

    def _hints(self, name: str) -> Json:
        if "CFF " not in self.font:
            return {"stems": None, "zones": []}
        top = self.font["CFF "].cff.topDictIndex[0]
        string, _ = top.CharStrings.getItemAndSelector(name)
        private = string.private
        try:
            reader = _Stems(getattr(private, "Subrs", []), string.globalSubrs, private)
            reader.execute(string)
            stems = reader.stems
        except Exception:  # noqa: BLE001 - a glyph whose hints can't be read is still drawn
            stems = {"h": [], "v": []}
        zones = [*getattr(private, "BlueValues", []), *getattr(private, "OtherBlues", [])]
        return {
            "stems": stems,
            "zones": [list(z) for z in zip(zones[::2], zones[1::2], strict=False)],
        }

    @cached_property
    def anchors(self) -> dict[str, list[Json]]:
        """The anchors of the mark lookups of GPOS (at the default of the axes), by glyph."""
        found: dict[str, list[Json]] = {}
        table = self.font["GPOS"].table if "GPOS" in self.font else None
        if table is None or table.LookupList is None:
            return found

        def add(name: str, anchor: Any, label: str) -> None:
            at = {"x": anchor.XCoordinate, "y": anchor.YCoordinate, "name": label}
            if at not in found.setdefault(name, []):
                found[name].append(at)

        for n, lookup in enumerate(table.LookupList.Lookup):
            for st in subtables(lookup):
                kind = type(st).__name__
                if kind not in ("MarkBasePos", "MarkMarkPos"):
                    continue
                base = "Base" if kind == "MarkBasePos" else "Mark2"
                mark = "Mark" if kind == "MarkBasePos" else "Mark1"
                marks = getattr(st, f"{mark}Array").MarkRecord
                for name, record in zip(getattr(st, f"{mark}Coverage").glyphs, marks, strict=False):
                    add(name, record.MarkAnchor, f"mark, class {n}.{record.Class}")
                rows = getattr(getattr(st, f"{base}Array"), f"{base}Record")
                for name, row in zip(getattr(st, f"{base}Coverage").glyphs, rows, strict=False):
                    for cls, anchor in enumerate(getattr(row, f"{base}Anchor")):
                        if anchor is not None:
                            add(name, anchor, f"base, class {n}.{cls}")
        return found

    @cached_property
    def features(self) -> dict[str, list[list[str]]]:
        """The features that give each glyph, with the glyphs they take: ("smcp", "a")."""
        found: dict[str, list[list[str]]] = {}
        table = self.font["GSUB"].table if "GSUB" in self.font else None
        if table is None or table.LookupList is None or table.FeatureList is None:
            return found
        lookups = table.LookupList.Lookup
        seen: set[tuple[str, int]] = set()

        def add(out: str, tag: str, source: str) -> None:
            if [tag, source] not in found.setdefault(out, []):
                found[out].append([tag, source])

        for record in table.FeatureList.FeatureRecord:
            tag = record.FeatureTag
            for index in record.Feature.LookupListIndex:
                if (tag, index) in seen:
                    continue
                seen.add((tag, index))
                for st in subtables(lookups[index]):
                    kind = type(st).__name__
                    if kind == "SingleSubst":
                        for a, b in st.mapping.items():
                            add(b, tag, a)
                    elif kind == "AlternateSubst":
                        for a, outs in st.alternates.items():
                            for b in outs:
                                add(b, tag, a)
                    elif kind == "LigatureSubst":
                        for first, ligatures in st.ligatures.items():
                            for lig in ligatures:
                                add(lig.LigGlyph, tag, " ".join([first, *lig.Component]))
        return found

    # What takes the whole font: read only when a filter or a line asks for it ---------------------

    @cached_property
    def used_by(self) -> dict[str, list[str]]:
        found: dict[str, list[str]] = {}
        for name in self.composites:
            for part in dict.fromkeys(c.glyphName for c in self.font["glyf"][name].components):
                found.setdefault(part, []).append(name)
        return found

    @cached_property
    def composites(self) -> list[str]:
        if "glyf" not in self.font:
            return []
        glyf = self.font["glyf"]
        return [n for n in self.order if glyf[n].isComposite()]

    @cached_property
    def empty(self) -> list[str]:
        paths = self.paths(list(range(len(self.order))), {})
        return [n for i, n in enumerate(self.order) if not paths[str(i)][0]]

    @cached_property
    def unreachable(self) -> list[str]:
        font = Font(TTFont(BytesIO(self.data)))
        try:
            missing = font.find_unreachable_glyphs()
        finally:
            font.close()
        return [n for n in self.order if n in missing]

    @cached_property
    def overlaps(self) -> list[str]:
        """The glyphs whose contours cross or lie on one another: a union gives another area."""
        glyph_set, found = self.font.getGlyphSet(), []
        for name in self.order:
            pen = DecomposingRecordingPen(glyph_set)
            glyph_set[name].draw(pen)
            if sum(op == "moveTo" for op, _ in pen.value) == 0:
                continue
            path = pathops.Path()
            pen.replay(path.getPen())
            before = sum(
                abs(c.area) if c.clockwise == path.clockwise else -abs(c.area)
                for c in path.contours
            )
            try:
                path.simplify(fix_winding=True, keep_starting_points=False)
            except pathops.PathOpsError:
                continue
            after = sum(
                abs(c.area) if c.clockwise == path.clockwise else -abs(c.area)
                for c in path.contours
            )
            if abs(abs(before) - abs(after)) > max(20.0, abs(before) * 0.001):
                found.append(name)
        return found

    def filter(self, kind: str) -> list[int]:
        if kind not in ("composites", "empty", "unreachable", "overlaps"):
            raise ValueError(f"Unknown filter: {kind}")
        return [self.gid[n] for n in getattr(self, kind)]


class GlyphFonts:
    """The last few fonts opened in the view, by path and date."""

    KEPT = 4

    def __init__(self) -> None:
        self._open: OrderedDict[tuple[str, Any], GlyphFont] = OrderedDict()

    def get(self, path: Path, stamp: Any) -> GlyphFont:
        key = (str(path), stamp)
        font = self._open.get(key) or GlyphFont(path)
        self._open[key] = font
        self._open.move_to_end(key)
        while len(self._open) > self.KEPT:
            _, old = self._open.popitem(last=False)
            old.font.close()
        return font
