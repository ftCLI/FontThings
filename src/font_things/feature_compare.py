"""
Features › Compare: how the fonts of a family differ in their features. A feature some styles are
without, one that changes fewer characters in some of them, a stylistic set with another name: a
text loses its small caps when it is set in the Bold.

Nothing is changed here. The fonts are read when the page is opened, not with the folder.
"""

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import Any

from fontTools.ttLib import TTFont

from font_things import features

Json = dict[str, Any]

#: Not compared: ``aalt`` comes from the others, ``rvrn`` and ``rclt`` are of the variable fonts,
#: ``size`` says the size a font is made for.
_LEFT_OUT = {"aalt", "rvrn", "rclt", "size"}
#: Compared only as a whole: they work by themselves, and which glyphs they take depends on how
#: the font was made.
_BY_THEMSELVES = {"ccmp", "calt", "locl", "rlig", "init", "medi", "fina", "isol"}


@dataclass(frozen=True)
class Read:
    """What is compared of a font."""

    #: Its angle or its flag say that it leans.
    italic: bool
    #: The features of GSUB and GPOS, each with the name the font gives it.
    names: dict[str, str]
    #: The glyphs each substitution feature takes, one or several (a ligature).
    takes: dict[str, set[tuple[str, ...]]]
    cmap: dict[int, str]

    def texts(self, tag: str) -> set[str]:
        """The characters and the ligatures a feature changes, as text."""
        codes: dict[str, list[int]] = {}
        for code, glyph in self.cmap.items():
            codes.setdefault(glyph, []).append(code)
        found: set[str] = set()
        for glyphs in self.takes.get(tag, ()):
            if len(glyphs) == 1:
                found |= {chr(code) for code in codes.get(glyphs[0], ())}
            elif all(glyph in codes for glyph in glyphs):
                found.add("".join(chr(min(codes[glyph])) for glyph in glyphs))
        return found

    def leaves(self, tag: str, text: str) -> bool:
        """Whether the font has the characters of a text and a feature doesn't change them."""
        glyphs = tuple(self.cmap.get(ord(char), "") for char in text)
        return all(glyphs) and glyphs not in self.takes.get(tag, ())


def read(ttfont: TTFont) -> Read:
    records = [r for table in ("GSUB", "GPOS") for r in features.records(ttfont, table)]
    tags = {str(r.FeatureTag).strip() for r in records} - _LEFT_OUT
    names = {f["tag"].strip(): f["name"] for f in features.read(ttfont)["features"]}
    return Read(
        italic=bool(ttfont["OS/2"].fsSelection & 0x201 or ttfont["post"].italicAngle),
        names={tag: names.get(tag, "") for tag in tags},
        takes={
            tag: {tuple(g) for g in features.inputs(ttfont, tag.ljust(4), contexts=False)}
            for tag in tags - _BY_THEMSELVES
        },
        cmap=ttfont.getBestCmap() or {},
    )


def read_file(path: Path) -> Read | None:
    """None when the font can't be read: the other pages say why."""
    try:
        # From its bytes: a file left open can't be written over on Windows.
        with TTFont(BytesIO(path.read_bytes()), lazy=True) as ttfont:
            return read(ttfont)
    except Exception:  # noqa: BLE001 - as above
        return None


def _difference(kind: str, tag: str, fonts: Iterable[Json], **more: Any) -> Json:
    fonts = list(fonts)
    slope = more.get("slope", False)
    return {
        "id": f"{kind}:{tag}{':slope' if slope else ''}",
        "kind": kind,
        "tag": tag,
        "slope": slope,
        "only": False,
        "usual": "",
        "fonts": fonts,
        **more,
    }


def _slope(without: set[int], fonts: dict[int, Read]) -> bool:
    """Whether what some fonts are without is what tells the upright ones from the italic ones."""
    italic = {i for i, font in fonts.items() if font.italic}
    return without in (italic, fonts.keys() - italic)


def _presence(tag: str, fonts: dict[int, Read]) -> list[Json]:
    has = {i for i, font in fonts.items() if tag in font.names}
    without = fonts.keys() - has
    if not without:
        return []
    # One style of eight has it: that is the one that differs.
    only = len(has) * 2 < len(fonts)
    marked = [{"id": i, "texts": [], "name": ""} for i in sorted(has if only else without)]
    return [_difference("feature", tag, marked, slope=_slope(without, fonts), only=only)]


def _characters(tag: str, fonts: dict[int, Read]) -> list[Json]:
    """What a feature changes in some of the fonts that have it, and not in the others."""
    having = {i: font for i, font in fonts.items() if tag in font.takes}
    if len({frozenset(font.takes[tag]) for font in having.values()}) < 2:  # noqa: PLR2004
        return []
    # By whether they tell the upright fonts from the italic ones: font, texts.
    found: dict[bool, dict[int, list[str]]] = {False: {}, True: {}}
    for text in sorted(set().union(*(font.texts(tag) for font in having.values()))):
        without = {i for i, font in having.items() if font.leaves(tag, text)}
        if not without:
            continue
        slope = _slope(without, having)
        for i in without:
            found[slope].setdefault(i, []).append(text)
    return [
        _difference(
            "characters",
            tag,
            ({"id": i, "texts": t, "name": ""} for i, t in sorted(texts.items())),
            slope=slope,
        )
        for slope, texts in found.items()
        if texts
    ]


def _names(tag: str, fonts: dict[int, Read]) -> list[Json]:
    names = {i: font.names[tag] for i, font in fonts.items() if tag in font.names}
    counted = Counter(names.values()).most_common(2)
    if len(counted) < 2:  # noqa: PLR2004
        return []
    # As many of one as of the other: neither is the usual one, and all are shown.
    usual = counted[0][0] if counted[0][1] > counted[1][1] else None
    marked = [
        {"id": i, "texts": [], "name": name} for i, name in sorted(names.items()) if name != usual
    ]
    return [_difference("name", tag, marked, usual=usual or "")]


def compare(fonts: dict[int, Read]) -> list[Json]:
    """
    How the fonts of a family (by id) differ, by feature. Each difference has its ``fonts``: those
    without the feature (those with it when they are few: ``only``), those where it leaves some
    ``texts`` as they are, those with another ``name`` than the ``usual`` one. ``slope``: it tells
    the upright fonts from the italic ones, often on purpose.
    """
    if len(fonts) < 2:  # noqa: PLR2004
        return []
    return [
        difference
        for tag in sorted(set().union(*(font.names for font in fonts.values())))
        for find in (_presence, _characters, _names)
        for difference in find(tag, fonts)
    ]
