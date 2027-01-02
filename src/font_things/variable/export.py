"""New fonts from a variable font: static ones, and variable ones with less of their axes."""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import OverlapMode, instantiateVariableFont

from font_things.variable import edit
from font_things.variable.names import (
    SLOPE_WORDS,
    Names,
    leans,
    leans_at,
    name_id,
    names_of,
    postscript_part,
    references,
    set_names,
    unique_id,
)

#: What to do with the contours that overlap, as the page says it.
OVERLAPS = {"keep": OverlapMode.KEEP_AND_SET_FLAGS, "remove": OverlapMode.REMOVE}
#: The formats, by the name the page gives them; "desktop" is TTF or OTF by the outlines.
FLAVORS = {"desktop": None, "woff2": "woff2", "woff": "woff"}


@dataclass(frozen=True)
class Style:
    """What the page knows of a style and the font can't tell: None leaves it to the font."""

    #: Whether STAT links it to the regular one.
    bold: bool | None = None
    #: Whether an axis of its own that is a slope leans it.
    italic: bool | None = None
    weight: int | None = None
    width: int | None = None

    def names(self, family: str, style: str, italic: bool) -> Names:
        slope = italic if self.italic is None else self.italic or italic
        return names_of(family, style, slope, self.bold, self.weight, self.width)


@dataclass(frozen=True)
class Static:
    """A static font to make: a variable font at a place, with its family and its style."""

    font_id: int
    at: dict[str, float]
    family: str
    style: str
    more: Style = Style()

    @property
    def stem(self) -> str:
        return names_of(self.family, self.style, False).postscript


@dataclass(frozen=True)
class Smaller:
    """A variable font to make with a part of its axes; an axis with one value goes."""

    font_id: int
    #: The first value, the default and the last one that each axis keeps.
    limits: dict[str, tuple[float, float, float]]
    was: str
    family: str
    #: The style of its new default; None when the default stays where it is.
    style: str | None
    more: Style = Style()


#: The name of the files of a font, and each one: its format, its extension and its bytes.
type Made = tuple[str, list[tuple[str, str, bytes]]]


def extension(font: TTFont) -> str:
    return ".otf" if "CFF " in font or "CFF2" in font else ".ttf"


def file_of(folder: Path, stem: str, suffix: str, taken: Iterable[Path], replace: bool) -> Path:
    """
    The file of a new font. One that is there already is replaced only if asked, and never one of
    ``taken`` (the fonts open, those just made): the new one gets a number.
    """
    kept = set(taken)
    path, n = folder / f"{stem}{suffix}", 2
    while path in kept or (path.exists() and not replace):
        path, n = folder / f"{stem} ({n}){suffix}", n + 1
    return path


def make_static(data: bytes, what: Static, overlaps: str = "keep") -> TTFont:
    font = TTFont(BytesIO(data), recalcTimestamp=False)
    font.flavor = None
    italic = leans_at(font, what.at)
    made = instantiateVariableFont(
        font,
        axisLimits=dict(what.at),
        inplace=True,
        overlap=OVERLAPS[overlaps],
        updateFontNames=False,
        downgradeCFF2="CFF2" in font,
    )
    # What only a variable font needs, and the signature of another font.
    for tag in ("STAT", "avar", "cvar", "DSIG"):
        if tag in made:
            del made[tag]
    set_names(made, what.more.names(what.family, what.style, italic))
    made["name"].removeUnusedNames(made)
    return made


def limits_of(
    font: TTFont, kept: Mapping[str, tuple[float, float, float]]
) -> dict[str, float | tuple[float, float, float]]:
    """What the instancer needs of the axes that change."""
    found: dict[str, float | tuple[float, float, float]] = {}
    for a in font["fvar"].axes:
        whole = (a.minValue, a.defaultValue, a.maxValue)
        low, default, high = kept.get(a.axisTag, whole)
        if low == high:
            found[a.axisTag] = low
        elif (low, default, high) != whole:
            found[a.axisTag] = (low, min(high, max(low, default)), high)
    return found


def make_smaller(data: bytes, what: Smaller, changes: edit.Changes) -> tuple[TTFont, str]:
    """The font and the name of its file, "Inter-Italic[wght]". What waits for Save is in it."""
    font = TTFont(BytesIO(data), recalcTimestamp=False)
    font.flavor = None
    edit.apply(font, changes, what.font_id, what.was)
    limits = limits_of(font, what.limits)
    if not limits:
        raise ValueError("The font keeps all its axes: take something away from one")
    if all(isinstance(limits.get(a.axisTag), float | int) for a in font["fvar"].axes):
        raise ValueError("With one value for every axis it is a static font")
    instantiateVariableFont(
        font,
        axisLimits=limits,
        inplace=True,
        overlap=OverlapMode.KEEP_AND_DONT_SET_FLAGS,
        updateFontNames=False,
    )
    if "DSIG" in font:
        del font["DSIG"]
    _call(font, what)
    slope = leans(font) and what.family.split(" ")[-1] not in SLOPE_WORDS
    tags = ",".join(sorted(a.axisTag for a in font["fvar"].axes))
    return font, f"{postscript_part(what.family)}{'-Italic' if slope else ''}[{tags}]"


def _files(font: TTFont, formats: list[str]) -> list[tuple[str, str, bytes]]:
    made = []
    for name in formats:
        font.flavor = FLAVORS[name]
        out = BytesIO()
        font.save(out)
        made.append((name, f".{name}" if FLAVORS[name] else extension(font), out.getvalue()))
    return made


def static_files(data: bytes, what: Static, overlaps: str, formats: list[str]) -> Made:
    """A static font in each format, made in another process (:mod:`font_things.apart`)."""
    return what.stem, _files(make_static(data, what, overlaps), formats)


def smaller_files(data: bytes, what: Smaller, changes: edit.Changes, formats: list[str]) -> Made:
    """As :func:`static_files`, of a variable font with less of its axes."""
    font, stem = make_smaller(data, what, changes)
    return stem, _files(font, formats)


def _call(font: TTFont, what: Smaller) -> None:
    """
    Its names: those it has with the new family, or those of the new default. What points to a
    name of the font (an instance to its style, ID 2 or 17) keeps the text it had.
    """
    if what.style is None and what.family == what.was:
        return
    table = font["name"]
    texts = [
        (owner, key, table.getDebugName(getattr(owner, key)))
        for owner, key in references(font)
        if getattr(owner, key) < 256
    ]
    old, new = postscript_part(what.was), postscript_part(what.family)
    prefix = table.getDebugName(25)
    if what.style is not None:
        at = {a.axisTag: a.defaultValue for a in font["fvar"].axes}
        italic = leans_at(font, at) or leans(font)
        set_names(font, what.more.names(what.family, what.style, italic))
    else:
        names_of(what.family, "Regular", False)  # A family that can't be one says why.
        for r in table.names:
            before, after = (old, new) if r.nameID in (6, 25) else (what.was, what.family)
            text = r.toUnicode()
            if r.nameID in (1, 4, 6, 16, 21, 25) and text.startswith(before):
                r.string = after + text[len(before) :]
        table.setName(unique_id(font), 3, 3, 1, 0x409)
    if prefix and prefix.startswith(old):
        table.setName(new + prefix[len(old) :], 25, 3, 1, 0x409)
    for owner, key, text in texts:
        if text and table.getDebugName(getattr(owner, key)) != text:
            setattr(owner, key, name_id(font, text))
    for i in font["fvar"].instances:
        postscript = table.getDebugName(i.postscriptNameID) or ""
        if old != new and postscript.startswith(f"{old}-"):
            i.postscriptNameID = name_id(font, new + postscript[len(old) :])
    table.removeUnusedNames(font)
