"""
What looks wrong in a font, told from the values Fonts already shows: flags of the style that
contradict each other, the style name or the italic angle that say another thing, a caret that
leans another way than the angle, a PostScript name a font can't have,
names with spaces at their ends.

The checks only compare values, so they cost nothing and follow the edits that wait. The Fix
tool stays the full check: it runs every fix on the font.
"""

import math
from dataclasses import dataclass
from typing import Any

from font_things import cff_names, name_records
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

    def json(self) -> Json:
        return {
            "id": self.id,
            "title": TITLES[self.id],
            "text": self.text,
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
            )
        )
    differ = [
        name
        for name, key, flag in (("Bold", "head.bold", bold), ("Italic", "head.italic", italic))
        if values.get(key) is not None and bool(values[key]) != bool(flag)
    ]
    if differ:
        found.append(
            Problem(
                "mac-style",
                f"{' and '.join(differ)}: OS/2 (fsSelection) and head (macStyle) say different "
                "things. OS/2 is the one that counts.",
                tuple(f"head.{name.lower()}" for name in differ),
                ("style-flags",),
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
            )
        ]
    if italic and not angle:
        return [
            Problem(
                "italic-not-slanted",
                f"Italic is on, but the italic angle is 0. {measure}",
                keys,
                ("slope",),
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
        caret = "The caret has no slope (rise and run are both 0)"
    else:
        leans = math.degrees(math.atan2(-run, rise))
        if abs(leans - angle) <= ANGLE_TOLERANCE:
            return []
        caret = f"The caret leans by {round(leans, 1):g}°" if run else "The caret is upright"
        if not run and rise < 0:
            caret = "The caret is upside down (the rise is negative)"
    return [
        Problem(
            "caret-and-angle",
            f"{caret}, but the italic angle is {angle:g}. Recalculate the slope to measure it on "
            "the glyphs.",
            ("hhea.rise", "hhea.run", ITALIC_ANGLE),
            ("slope",),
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
        return [Problem("postscript-name", f"PostScript name “{name}”: {reason}.", ("name.6",))]
    cff_name = values.get("cff.font-name")
    if cff_name is not None and cff_name != name:
        return [
            Problem(
                "cff-name",
                f"The PostScript name ({name}) and the CFF font name ({cff_name}) differ.",
                ("name.6", "cff.font-name"),
                ("cff-name",),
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
    labels = {
        i: name_records.MAIN_NAMES.get(i) or name_records.NAME_IDS.get(i) or f"Name ID {i}"
        for i in sorted(found)
    }
    if len(found) == 1:
        ((name_id, string),) = found.items()
        text = f"{labels[name_id]} “{string}” starts or ends with a space."
    else:
        text = f"{len(found)} names start or end with a space: {', '.join(labels.values())}."
    keys = tuple(f"name.{i}" for i in labels if i in name_records.MAIN_NAMES)
    return [Problem("name-spaces", text, keys, ("strip-names",))]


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
    ]
