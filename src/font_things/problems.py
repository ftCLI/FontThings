"""
What looks wrong in a font, told from the values Fonts already shows: flags of the style that
contradict each other, the style name or the italic angle that say another thing, a caret that
leans another way than the angle, a PostScript name a font can't have,
names with spaces at their ends, or with an ID that the format doesn't allow.

The checks only compare values, so they cost nothing and follow the edits that wait. Check shows
them at once, before its fixes are run on copies of the fonts, which look at the glyphs too.
"""

import math
from dataclasses import dataclass
from typing import Any

from foundrytools_cli.lib.core.font import Font

from font_things import cff_names, info, name_records
from font_things.info import ANGLE_TOLERANCE, ITALIC_ANGLE, LINKED_STYLES, SLOPE, STYLE_FLAGS

Json = dict[str, Any]

#: The tabs the checks read.
TABS = ("OS/2", "head", "hhea", "post", "CFF", "name")

#: The fixes a problem can offer, by id: what the button says.
FIXES = {
    "style-flags": "Fix the style flags",
    "slope": "Recalculate the slope",
    "flags-from-style": "Set the flags as the style name",
    "style-from-flags": "Set the style name as the flags",
    "cff-name": "Set the CFF name as the PostScript name",
    "strip-names": "Strip the spaces",
    "delete-names": "Delete these names",
    "upgrade-os2": "Upgrade the OS/2 table",
}
#: A few words for each problem, by id: what a list of fonts with the same problem says.
TITLES = {
    "no-style-flag": "No style flag is on",
    "regular-with-style": "Regular is on with Bold or Italic",
    "mac-style": "OS/2 and head flags differ",
    "style-name": "Style name is not one of the four",
    "style-and-flags": "Style name and flags differ",
    "slanted-not-italic": "Italic angle without Italic",
    "italic-not-slanted": "Italic without italic angle",
    "caret-and-angle": "Caret and italic angle differ",
    "no-postscript-name": "No PostScript name",
    "postscript-name": "PostScript name not valid",
    "cff-name": "PostScript and CFF names differ",
    "name-spaces": "Names with spaces at the ends",
    "name-ids": "Name IDs not valid",
    "os2-version": "Old OS/2 table",
}
#: The key of the values that holds every record of the name table: its string by record key.
RECORDS = "name.records"
#: The fix that is a recalculation, by id; the others are edits made at once.
RECALC_FIXES = {"style-flags": STYLE_FLAGS, "slope": SLOPE}


@dataclass(frozen=True)
class Problem:
    """Something wrong in a font: what, the values it is about, and the fixes of a click."""

    id: str
    text: str
    #: The keys of the values (``os2.regular``, ``name.2``) that show the problem.
    keys: tuple[str, ...]
    #: The ids of :data:`FIXES`; none when the right value can't be told from the others.
    fixes: tuple[str, ...] = ()
    #: The values alone, for a list whose title says the problem; empty when they add nothing.
    values: str = ""

    def json(self) -> Json:
        return {
            "id": self.id,
            "title": TITLES[self.id],
            "text": self.text,
            "values": self.values,
            "keys": list(self.keys),
            "fixes": [
                {"id": f, "label": FIXES[f], "recalc": f in RECALC_FIXES} for f in self.fixes
            ],
        }


def style_of(bold: bool, italic: bool) -> str:
    """The RIBBI style the Bold and Italic flags stand for."""
    return next(name for name, flags in LINKED_STYLES.items() if flags == (bold, italic))


def _flags_text(bold: bool, italic: bool) -> str:
    on = [name for name, flag in (("Bold", bold), ("Italic", italic)) if flag]
    return " and ".join(on) + (" are on" if len(on) > 1 else " is on") if on else "Regular"


def _style_flags(values: Json) -> list[Problem]:
    bold, italic, regular = (values.get(f"os2.{k}") for k in ("bold", "italic", "regular"))
    if bold is None or italic is None or regular is None:
        return []
    found = []
    if not (bold or italic or regular):
        found.append(
            Problem(
                "no-style-flag",
                "No style flag is on: a font that is not bold or italic has Regular on.",
                ("os2.regular",),
                ("style-flags",),
            )
        )
    elif regular and (bold or italic):
        found.append(
            Problem(
                "regular-with-style",
                f"Regular is on, and {_flags_text(bold, italic)} too: Regular is for a font that "
                "is not bold or italic.",
                ("os2.regular",),
                ("style-flags",),
                f"Regular and {style_of(bool(bold), bool(italic))} on",
            )
        )
    differ = [
        (name, bool(flag))
        for name, key, flag in (("Bold", "head.bold", bold), ("Italic", "head.italic", italic))
        if values.get(key) is not None and bool(values[key]) != bool(flag)
    ]
    if differ:
        names = [name for name, _ in differ]
        found.append(
            Problem(
                "mac-style",
                f"{' and '.join(names)}: OS/2 (fsSelection) and head (macStyle) say different "
                "things. OS/2 is the one that counts.",
                tuple(f"head.{name.lower()}" for name in names),
                ("style-flags",),
                "; ".join(
                    f"{name} {'on' if on else 'off'} in OS/2, {'off' if on else 'on'} in head"
                    for name, on in differ
                ),
            )
        )
    return found


def _style_name(values: Json) -> list[Problem]:
    if "name.2" not in values:
        return []
    style = values["name.2"]
    if style not in LINKED_STYLES:
        what = f"Style name is “{style}”" if style else "The font has no style name"
        return [
            Problem(
                "style-name",
                f"{what}: it can only be {', '.join(LINKED_STYLES)}. Any other style goes in "
                "OT style name.",
                ("name.2",),
                values=f"“{style}”" if style else "No style name",
            )
        ]
    bold, italic = values.get("os2.bold"), values.get("os2.italic")
    if bold is None or italic is None or LINKED_STYLES[style] == (bool(bold), bool(italic)):
        return []
    flags = _flags_text(bool(bold), bool(italic))
    says = f"the flags say {flags}" if flags == "Regular" else f"{flags} in the flags"
    return [
        Problem(
            "style-and-flags",
            f"Style name is “{style}”, but {says}.",
            ("name.2", "os2.bold", "os2.italic"),
            ("flags-from-style", "style-from-flags"),
            f"Style name “{style}”, flags {style_of(bool(bold), bool(italic))}",
        )
    ]


def _italic_angle(values: Json) -> list[Problem]:
    angle, italic = values.get(ITALIC_ANGLE), values.get("os2.italic")
    if angle is None or italic is None:
        return []
    keys = (ITALIC_ANGLE, "os2.italic")
    measure = "Recalculate the slope to measure it on the glyphs."
    if angle and not (italic or values.get("os2.oblique")):
        return [
            Problem(
                "slanted-not-italic",
                f"The italic angle is {angle:g}, but neither Italic nor Oblique is on. {measure}",
                keys,
                ("slope",),
                f"Italic angle {angle:g}°, Italic off",
            )
        ]
    if italic and not angle:
        return [
            Problem(
                "italic-not-slanted",
                f"Italic is on, but the italic angle is 0. {measure}",
                keys,
                ("slope",),
                "Italic on, italic angle 0°",
            )
        ]
    return []


def _caret(values: Json) -> list[Problem]:
    """
    The caret slope against the italic angle the font declares. Not the offset: the right one
    can only be told from the glyphs, and a designer can choose another.
    """
    angle, rise, run = (values.get(k) for k in (ITALIC_ANGLE, "hhea.rise", "hhea.run"))
    # Italic and the angle disagree already: the same fix, said once.
    if angle is None or rise is None or run is None or _italic_angle(values):
        return []
    if rise == run == 0:
        caret, short = "The caret has no slope (rise and run are both 0)", "Caret with no slope"
    else:
        leans = math.degrees(math.atan2(-run, rise))
        if abs(leans - angle) <= ANGLE_TOLERANCE:
            return []
        caret = f"The caret leans by {round(leans, 1):g}°" if run else "The caret is upright"
        short = f"Caret {round(leans, 1) + 0.0:g}°"
        if not run and rise < 0:
            caret, short = "The caret is upside down (the rise is negative)", "Caret upside down"
    return [
        Problem(
            "caret-and-angle",
            f"{caret}, but the italic angle is {angle:g}. Recalculate the slope to measure it on "
            "the glyphs.",
            ("hhea.rise", "hhea.run", ITALIC_ANGLE),
            ("slope",),
            f"{short}, italic angle {angle:g}°",
        )
    ]


def _postscript_name(values: Json) -> list[Problem]:
    if "name.6" not in values:
        return []
    name = values["name.6"]
    if not name:
        return [Problem("no-postscript-name", "The font has no PostScript name.", ("name.6",))]
    reason = cff_names.postscript_name_error(name)
    if reason is not None:
        text = f"“{name}”: {reason}"
        return [Problem("postscript-name", f"PostScript name {text}.", ("name.6",), values=text)]
    cff_name = values.get("cff.font-name")
    if cff_name is not None and cff_name != name:
        return [
            Problem(
                "cff-name",
                f"The PostScript name ({name}) and the CFF font name ({cff_name}) differ.",
                ("name.6", "cff.font-name"),
                ("cff-name",),
                f"PostScript {name}, CFF {cff_name}",
            )
        ]
    return []


def _name_spaces(values: Json) -> list[Problem]:
    records = values.get(RECORDS) or {}
    found: dict[int, str] = {}
    for key in sorted(records):
        string = records[key]
        if isinstance(string, str) and string != string.strip():
            found.setdefault(name_records.name_id_of(key), string)
    if not found:
        return []
    labels = {i: name_records.NAME_IDS.get(i) or f"Name ID {i}" for i in sorted(found)}
    if len(found) == 1:
        ((name_id, string),) = found.items()
        short = f"{labels[name_id]} “{string}”"
        text = f"{short} starts or ends with a space."
    else:
        short = ", ".join(labels.values())
        text = f"{len(found)} names start or end with a space: {short}."
    keys = tuple(f"name.{i}" for i in labels if i in name_records.MAIN_IDS)
    return [Problem("name-spaces", text, keys, ("strip-names",), short)]


def invalid_name_ids(values: Json) -> dict[int, str]:
    """The names whose ID a font can't use, by ID, each with a string to tell it by."""
    names = name_records.font_name_ids(values.get(RECORDS) or {}, 0)
    return {i: text for i, text in names.items() if not name_records.valid_name_id(i)}


def _name_ids(values: Json) -> list[Problem]:
    found = invalid_name_ids(values)
    if not found:
        return []
    names = ", ".join(f"{i} “{text}”" for i, text in found.items())
    text = (
        f"{'A name has an ID' if len(found) == 1 else f'{len(found)} names have an ID'} "
        f"that a font can't use: {names}. The IDs from 26 to 255 are reserved, and the last "
        "one there can be is 32767."
    )
    short = ", ".join(str(i) for i in found)
    return [Problem("name-ids", text, (), ("delete-names",), short)]


def _os2_version(values: Json) -> list[Problem]:
    version = values.get("os2.version")
    if version is None or version >= info.OLDEST_OS2:
        return []
    return [
        Problem(
            "os2-version",
            f"The OS/2 table has version {version}, which has no x-height, no cap height and no "
            f"max context. Version {info.NEW_OS2} has them, measured on the glyphs.",
            ("os2.version",),
            ("upgrade-os2",),
            f"Version {version}",
        )
    ]


def merge(tabs: dict[str, Json]) -> Json:
    """The values :func:`find` reads, by key, from those of each tab of :data:`TABS`."""
    values: Json = {}
    for tab, read in tabs.items():
        if tab == "name":
            names = name_records.main_names(read, None)
            values.update({f"name.{i}": n["string"] for i, n in names.items()})
            values[RECORDS] = read
        else:
            values.update(read)
    return values


def values_of(font: Font) -> Json:
    """The values :func:`find` reads, of a font that is open."""
    return merge({tab: info.values_of(font, tab) for tab in TABS})


def find(values: Json) -> list[Problem]:
    """
    The problems of a font, from its values by key as they are after the edits that wait: the
    values of the tabs of :data:`TABS`, with the main names as ``name.<id>`` and every record
    of the name table under :data:`RECORDS`. A check whose
    values are missing (a table the font doesn't have, a tab not read) is skipped.
    """
    return [
        *_style_flags(values),
        *_style_name(values),
        *_italic_angle(values),
        *_caret(values),
        *_postscript_name(values),
        *_name_spaces(values),
        *_name_ids(values),
        *_os2_version(values),
    ]
