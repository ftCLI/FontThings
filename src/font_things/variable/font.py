"""What the page needs to know of a variable font, read with fontTools."""

import unicodedata
from pathlib import Path
from typing import Any

from fontTools.ttLib import TTFont, TTLibError

from font_things.variable.export import extension
from font_things.variable.names import leans, same

SUFFIXES = (".ttf", ".otf", ".woff", ".woff2")
SAMPLE = "Typography in motion"
#: The axes of the specification, for a font that gives them no name.
REGISTERED = {
    "wght": "Weight",
    "wdth": "Width",
    "opsz": "Optical size",
    "slnt": "Slant",
    "ital": "Italic",
}


class NotReadable(Exception):
    """A file that can't be explored: the message is for the user."""


def _sample(cmap: dict[int, str]) -> str:
    """The sample text, or the first letters of a font that can't write it."""
    if all(ord(c) in cmap for c in SAMPLE if c != " "):
        return SAMPLE
    letters = [c for c in map(chr, sorted(cmap)) if unicodedata.category(c).startswith("L")]
    drawn = letters or [c for c in map(chr, sorted(cmap)) if c.isprintable() and not c.isspace()]
    return "".join(drawn[:12])


def _values(font: TTFont) -> tuple[dict[str, list[dict[str, Any]]], list[str]]:
    """The named values of each axis (STAT, formats 1 to 3) and the order of their words."""
    stat = font["STAT"].table if "STAT" in font else None
    if stat is None or not stat.DesignAxisRecord:
        return {}, []
    axes = stat.DesignAxisRecord.Axis
    found: dict[str, list[dict[str, Any]]] = {a.AxisTag: [] for a in axes}
    for v in stat.AxisValueArray.AxisValue if stat.AxisValueArray else []:
        if v.Format == 4 or v.AxisIndex >= len(axes):
            continue
        value = round(v.NominalValue if v.Format == 2 else v.Value, 3)
        name = font["name"].getDebugName(v.ValueNameID)
        listed = found[axes[v.AxisIndex].AxisTag]
        if name and not any(same(x["value"], value) for x in listed):
            listed.append(
                {
                    "value": value,
                    "name": name,
                    "elidable": bool(v.Flags & 2),
                    "linked": round(v.LinkedValue, 3) if v.Format == 3 else None,
                }
            )
    for listed in found.values():
        listed.sort(key=lambda x: x["value"])
    return found, [a.AxisTag for a in sorted(axes, key=lambda a: a.AxisOrdering)]


def variable_in(folder: Path) -> list[Path]:
    """The variable fonts of a folder and of those in it."""
    found = []
    for path in sorted(folder.rglob("*")):
        if path.suffix.lower() not in SUFFIXES or path.name.startswith(".") or not path.is_file():
            continue
        try:
            with TTFont(path, lazy=True) as font:
                if "fvar" in font:
                    found.append(path)
        except (TTLibError, OSError, AssertionError):
            continue
    return found


def read(path: Path) -> dict[str, Any]:
    """Family, axes and named instances of a variable font."""
    if path.suffix.lower() in (".ttc", ".otc"):
        raise NotReadable(f"{path.name} is a collection: take its fonts out with the Converter.")
    if path.suffix.lower() not in SUFFIXES:
        raise NotReadable(f"{path.name} is not a font: open a TTF, OTF, WOFF or WOFF2 file.")
    if not path.is_file():
        raise NotReadable(f"{path.name} is not in {path.parent}.")
    try:
        font = TTFont(path, lazy=True)
    except (TTLibError, OSError, AssertionError) as e:
        raise NotReadable(f"{path.name} can't be read: {e}") from e
    with font:
        if "fvar" not in font:
            raise NotReadable(f"{path.name} is a static font: it has no axes to move.")
        name = font["name"]
        axes = [
            {
                "tag": a.axisTag,
                "name": name.getDebugName(a.axisNameID) or REGISTERED.get(a.axisTag) or a.axisTag,
                "min": a.minValue,
                "default": a.defaultValue,
                "max": a.maxValue,
                "hidden": bool(a.flags & 1),
            }
            for a in font["fvar"].axes
        ]
        instances = [
            {
                "name": name.getDebugName(i.subfamilyNameID) or "No name",
                "at": {tag: round(v, 3) for tag, v in i.coordinates.items()},
            }
            for i in font["fvar"].instances
        ]
        values, order = _values(font)
        return {
            "values": values,
            "order": order,
            "italic": leans(font),
            "file": path.name,
            "folder": str(path.parent),
            "desktop": extension(font)[1:].upper(),
            "family": name.getBestFamilyName() or path.stem,
            "axes": axes,
            "instances": instances,
            "sample": _sample(font.getBestCmap() or {}),
        }
