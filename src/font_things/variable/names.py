"""The names of a font made at a place of the design space, and how they go in its tables."""

import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from fontTools.ttLib import TTFont

#: The four styles of a family linked by name ID 1 and 2.
RIBBI = ("Regular", "Italic", "Bold", "Bold Italic")
#: The words that say a style leans, at the end of its name.
SLOPE_WORDS = ("Italic", "Oblique", "Slanted", "Slant")
LONGEST = 63
#: The letters that Unicode doesn't take apart into a plain one.
_PLAIN = {
    "ß": "ss",
    "æ": "ae",
    "Æ": "AE",
    "œ": "oe",
    "Œ": "OE",
    "ø": "o",
    "Ø": "O",
    "ł": "l",
    "Ł": "L",
    "đ": "d",
    "Đ": "D",
    "ð": "d",
    "Ð": "D",
    "þ": "th",
    "Þ": "Th",
    "ħ": "h",
    "Ħ": "H",
    "ŧ": "t",
    "Ŧ": "T",
    "ŋ": "n",
    "Ŋ": "N",
    "ı": "i",
}
#: The names an instance has its own, in every language: those of the variable font are not its.
_OWN = (1, 2, 3, 4, 6, 16, 17, 18, 21, 22, 25)


def same(a: float, b: float) -> bool:
    """Two values closer than this are one value: the page rounds them to three decimals."""
    return abs(a - b) < 0.002


def same_place(a: Mapping[str, float], b: Mapping[str, float]) -> bool:
    return a.keys() == b.keys() and all(same(a[t], b[t]) for t in a)


def plain(text: str) -> str:
    """With plain letters: "é" is "e", "ß" is "ss". A letter without a plain one stays."""
    out = ""
    for c in unicodedata.normalize("NFC", text):
        found = _PLAIN.get(c) or "".join(
            _PLAIN.get(d, d)
            for d in unicodedata.normalize("NFKD", c)
            if not unicodedata.combining(d)
        )
        out += found if found.isascii() else c
    return out


def postscript_part(text: str) -> str:
    """A family or a style as a PostScript name has it: without what it can't have."""
    return "".join(c for c in plain(text) if "!" <= c <= "~" and c not in "[](){}<>/%")


def postscript_name(family: str, style: str) -> str:
    """The PostScript name of a family and a style; ``ValueError`` says why there is none."""
    parts = postscript_part(family), postscript_part(style)
    for part, text in zip(parts, (family, style), strict=True):
        if not any(c.isalnum() for c in part):
            raise ValueError(f"“{text}” has no letter or number that a PostScript name can have")
    name = "-".join(parts)
    if len(name) > LONGEST:
        raise ValueError(
            f"The PostScript name {name} has {len(name)} characters, over {LONGEST}: "
            "shorten the family or the style"
        )
    return name


@dataclass(frozen=True)
class Names:
    family: str
    style: str
    italic: bool
    bold: bool
    #: Name ID 1: the family with the words that are none of the four linked styles.
    family_id1: str
    postscript: str
    #: usWeightClass and usWidthClass; None leaves what the axes wght and wdth gave.
    weight: int | None = None
    width: int | None = None

    @property
    def style_id2(self) -> str:
        return RIBBI[2 * self.bold + self.italic]

    @property
    def full(self) -> str:
        return f"{self.family} {self.style}"


def names_of(
    family: str,
    style: str,
    italic: bool,
    bold: bool | None = None,
    weight: int | None = None,
    width: int | None = None,
) -> Names:
    """
    The names of a style: linked to its family when it is one of the four, alone if not. ``bold``
    says whether it is the one STAT links to the regular one; None: its word says it.
    """
    family, style = " ".join(family.split()), " ".join(style.split())
    words = style.split(" ")
    slope = words[-1] in SLOPE_WORDS
    rest = " ".join(words[:-1] if slope else words)
    if bold is None:
        bold = rest == "Bold"
    linked = bold or rest in ("", "Regular")
    return Names(
        family=family,
        style=style,
        italic=italic or slope,
        bold=bold,
        family_id1=family if linked else f"{family} {rest}",
        postscript=postscript_name(family, style),
        weight=weight,
        width=width,
    )


def leans(font: TTFont) -> bool:
    """Whether a font is italic, by its flags or its angle."""
    return bool(
        ("OS/2" in font and font["OS/2"].fsSelection & 1)
        or font["head"].macStyle & 2
        or ("post" in font and font["post"].italicAngle)
    )


def leans_at(font: TTFont, at: Mapping[str, float]) -> bool:
    """Whether a variable font is italic at a place: by its axes of slope, if it has one."""
    slopes = [at[a.axisTag] for a in font["fvar"].axes if a.axisTag in ("ital", "slnt")]
    return any(not same(v, 0) for v in slopes) if slopes else leans(font)


def has_mac(font: TTFont) -> bool:
    return any(r.platformID == 1 for r in font["name"].names)


def name_id(font: TTFont, text: str) -> int:
    """The name ID (256 and over) of a text: one the font has, or a new one."""
    return int(
        font["name"].addMultilingualName(
            {"en": text}, ttFont=font, mac=has_mac(font), minNameID=255
        )
    )


def unique_id(font: TTFont) -> str:
    vendor = font["OS/2"].achVendID if "OS/2" in font else ""
    return f"{round(font['head'].fontRevision, 3)};{vendor};{font['name'].getDebugName(6)}"


def set_names(font: TTFont, n: Names) -> None:
    """The names of a font, the flags of its style and the classes the axes can't tell."""
    table = font["name"]
    table.names = [r for r in table.names if r.platformID != 1 and r.nameID not in _OWN]

    def put(name_id: int, text: str) -> None:
        table.setName(text, name_id, 3, 1, 0x409)

    put(1, n.family_id1)
    put(2, n.style_id2)
    put(4, n.full)
    put(6, n.postscript)
    if (n.family_id1, n.style_id2) != (n.family, n.style):
        put(16, n.family)
        put(17, n.style)
    put(3, unique_id(font))
    if "OS/2" in font:
        os2 = font["OS/2"]
        # Bits 0 (Italic), 5 (Bold) and 6 (Regular); the others stay as they are.
        os2.fsSelection &= ~0b1100001
        if n.weight is not None:
            os2.usWeightClass = n.weight
        if n.width is not None:
            os2.usWidthClass = n.width
        os2.fsSelection |= n.italic | n.bold << 5 | (not n.italic and not n.bold) << 6
    head = font["head"]
    head.macStyle = (head.macStyle & ~0b11) | n.bold | n.italic << 1
    if "CFF " in font:
        cff = font["CFF "].cff
        cff.fontNames[0] = n.postscript
        # The strings of CFF are ASCII: a name without plain letters is the PostScript one.
        full, family = plain(n.full), plain(n.family)
        cff.topDictIndex[0].FullName = full if full.isascii() else n.postscript
        cff.topDictIndex[0].FamilyName = family if family.isascii() else n.postscript.split("-")[0]


def references(font: TTFont) -> list[tuple[Any, str]]:
    """What points to the name table in fvar and in STAT: the object and its attribute."""
    found: list[tuple[Any, str]] = []
    if "fvar" in font:
        found += [(a, "axisNameID") for a in font["fvar"].axes]
        for i in font["fvar"].instances:
            found += [(i, "subfamilyNameID"), (i, "postscriptNameID")]
    if "STAT" in font:
        stat = font["STAT"].table
        if getattr(stat, "ElidedFallbackNameID", None) is not None:
            found.append((stat, "ElidedFallbackNameID"))
        if stat.DesignAxisRecord:
            found += [(a, "AxisNameID") for a in stat.DesignAxisRecord.Axis]
        if stat.AxisValueArray:
            found += [(v, "ValueNameID") for v in stat.AxisValueArray.AxisValue]
    return found
