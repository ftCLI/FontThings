"""
The names of a font in the Fonts tool: the records of the ``name`` table of a font, and the
``ftcli name`` commands of its menus.

The records of a font are read as a mapping from a key (platform, encoding, language and name
ID) to the string, so that they go through the same caches and previews as the values of the
other tabs; the page gets them as a list, with what each record becomes after the edits.
"""

import functools
from typing import Any

from fontTools.ttLib.tables._n_a_m_e import (
    _MAC_LANGUAGES,
    _WINDOWS_LANGUAGES,
    NameRecordVisitor,
)
from foundrytools_cli.lib.core.font import Font

Json = dict[str, Any]

#: The plain names of the name IDs (OpenType 1.9).
NAME_IDS = {
    0: "Copyright",
    1: "Family name",
    2: "Style name",
    3: "Unique ID",
    4: "Full name",
    5: "Version",
    6: "PostScript name",
    7: "Trademark",
    8: "Manufacturer",
    9: "Designer",
    10: "Description",
    11: "Vendor URL",
    12: "Designer URL",
    13: "License",
    14: "License URL",
    16: "OT family name",
    17: "OT style name",
    18: "Compatible full name",
    19: "Sample text",
    20: "PostScript CID name",
    21: "WWS family name",
    22: "WWS style name",
    23: "Light palette",
    24: "Dark palette",
    25: "Variations PostScript prefix",
}
PLATFORMS = {0: "Unicode", 1: "Macintosh", 2: "ISO", 3: "Windows", 4: "Custom"}

#: The commands of the toolbar: the menus, with their entries (operation id, title).
DELETE_MENU = (
    ("name.del-empty-names", "Empty names"),
    ("name.del-mac-names", "Macintosh names"),
    ("name.del-unused-names", "Unused names (ID 256 and above)"),
    ("name.del-names", "Names by ID"),
)
BUILD_MENU = (
    ("name.build-full-name", "Full name (ID 4)"),
    ("name.build-postscript-name", "PostScript name (ID 6)"),
    ("name.build-unique-id", "Unique ID (ID 3)"),
    ("name.build-version-string", "Version string (ID 5)"),
    ("name.build-mac-names", "Macintosh names"),
)
OTHERS = (
    ("name.set-name", "Add a name"),
    ("name.find-replace", "Find and replace"),
    ("name.strip-names", "Strip spaces"),
)
TITLES = dict(DELETE_MENU + BUILD_MENU + OTHERS)


#: The name IDs a font can use for names of its own, and the last standard one: those between
#: (26 to 255) are reserved.
FIRST_FONT_ID = 256
LAST_FONT_ID = 32767
LAST_STANDARD_ID = 25


def valid_name_id(name_id: int) -> bool:
    """Whether the OpenType format lets a font have a name with this ID."""
    return name_id <= LAST_STANDARD_ID or FIRST_FONT_ID <= name_id <= LAST_FONT_ID


def name_label(name_id: int) -> str:
    if name_id > LAST_FONT_ID:
        return "Not valid"
    if name_id >= FIRST_FONT_ID:
        return "Font-specific"
    return NAME_IDS.get(name_id, "Reserved")


def used_name_ids(font: Font) -> set[int]:
    """
    The name IDs the other tables of the font point to: the names of the axes, the instances
    and the palettes, those of the features. The lookups, which have none, are not read.
    """
    tt = font.ttfont
    visitor = NameRecordVisitor()
    visitor.font = tt
    for tag in ("fvar", "STAT", "CPAL"):
        if tag in tt:
            visitor.visit(tt[tag])
    for tag in ("GSUB", "GPOS"):
        features = tt[tag].table.FeatureList if tag in tt else None
        for record in features.FeatureRecord if features else ():
            if record.Feature.FeatureParams is not None:
                visitor.visit(record.Feature.FeatureParams)
    return set(visitor.seen)


def language_code(platform_id: int, lang_id: int) -> str | None:
    """The language of a record as ftcli takes it (``en``, ``it``, ``en-GB``), if it has one."""
    if platform_id == 3:
        return _WINDOWS_LANGUAGES.get(lang_id)
    if platform_id == 1:
        return _MAC_LANGUAGES.get(lang_id)
    return None


def record_key(platform_id: int, enc_id: int, lang_id: int, name_id: int) -> str:
    return f"{platform_id}/{enc_id}/{lang_id}/{name_id}"


@functools.lru_cache(maxsize=4096)  # The fonts of a folder have nearly the same records.
def _parse(key: str) -> tuple[int, int, int, int]:
    platform_id, enc_id, lang_id, name_id = (int(x) for x in key.split("/"))
    return platform_id, enc_id, lang_id, name_id


def name_id_of(key: str) -> int:
    """The name ID of a record, from its key."""
    return _parse(key)[3]


def read_records(font: Font) -> dict[str, Any]:
    """The records of the ``name`` table, by key; an empty mapping if the font has none."""
    if "name" not in font.ttfont:
        return {}
    return {
        record_key(r.platformID, r.platEncID, r.langID, r.nameID): r.toUnicode()
        for r in font.ttfont["name"].names
    }


def font_name_ids(records: dict[str, Any], first: int = 256) -> dict[int, str]:
    """
    The name IDs from ``first`` on that the records have (the font's own: 256 and up), each with
    a string to tell it by: the Windows English one if there is one.
    """
    found: dict[int, str] = {}
    for key in sorted(records, key=lambda k: _parse(k)[:3] != (3, 1, 0x409)):
        name_id = _parse(key)[3]
        if name_id >= first and name_id not in found and records[key] is not None:
            found[name_id] = str(records[key])
    return dict(sorted(found.items()))


#: The names shown for every font, the others only font by font: those a font is told by, then
#: the ones of the page Info and license.
MAIN_IDS = (1, 2, 4, 6, 16, 17, 0, 7, 8, 9, 10, 11, 12, 13, 14)
_WINDOWS_ENGLISH = (3, 1, 0x409)


def main_names(now: dict[str, Any], after: dict[str, Any] | None) -> dict[str, Json]:
    """
    The main names of a font, by name ID: the string now and after the edits, and the
    parameters of ``set-name`` that write it. A name is read from its Windows English record,
    else from the first Windows one, else from the first of any platform.

    A name read from the Windows English record, or that the font doesn't have, is set without
    a platform: ftcli then writes it to the Windows records, and to the Macintosh ones of the
    fonts that have them, so the platforms don't end up with different names.
    """
    after = now if after is None else after
    by_id: dict[int, list[str]] = {}
    for key in now.keys() | after.keys():
        by_id.setdefault(name_id_of(key), []).append(key)
    names: dict[str, Json] = {}
    for name_id in MAIN_IDS:
        keys = sorted(
            by_id.get(name_id, ()),
            key=lambda k: (_parse(k)[:3] != _WINDOWS_ENGLISH, _parse(k)[0] != 3, _parse(k)),
        )
        if not keys:
            names[str(name_id)] = {"string": None, "after": None, "set": {"name_id": name_id}}
            continue
        platform_id, enc_id, lang_id, _ = _parse(keys[0])
        code = language_code(platform_id, lang_id)
        setter: Json | None = None
        if (platform_id, enc_id, lang_id) == _WINDOWS_ENGLISH:
            setter = {"name_id": name_id}
        elif code and platform_id in (1, 3):
            # set-name writes only Macintosh and Windows records, in a known language.
            setter = {"name_id": name_id, "platform_id": platform_id, "language_string": code}
        names[str(name_id)] = {
            "string": now.get(keys[0]),
            "after": after.get(keys[0]),
            "set": setter,
        }
    return names


def changes(now: dict[str, Any], after: dict[str, Any] | None) -> int:
    """How many records the edits add, change or delete."""
    if after is None:
        return 0
    return sum(now.get(k) != after.get(k) for k in now.keys() | after.keys())


def records_json(now: dict[str, Any], after: dict[str, Any] | None) -> list[Json]:
    """
    The records of a font for the page, by name ID: the string now and after the edits, and
    the parameters of ``set-name`` and ``del-names`` that stand for the record.
    """
    after = now if after is None else after
    records = []
    for key in sorted(now.keys() | after.keys(), key=lambda k: (_parse(k)[3], _parse(k))):
        platform_id, enc_id, lang_id, name_id = _parse(key)
        code = language_code(platform_id, lang_id)
        old, new = now.get(key), after.get(key)
        status = (
            "added"
            if old is None
            else "deleted"
            if new is None
            else "changed"
            if old != new
            else ""
        )
        records.append(
            {
                "key": key,
                "name_id": name_id,
                "name": name_label(name_id),
                "platform": PLATFORMS.get(platform_id, str(platform_id)),
                "language": code or f"{lang_id:#06x}",
                "string": old,
                "after": new,
                "status": status,
                # set-name writes only Macintosh and Windows records, in a known language.
                "set": (
                    {"name_id": name_id, "platform_id": platform_id, "language_string": code}
                    if code and platform_id in (1, 3)
                    else None
                ),
                # A record in a language ftcli doesn't know would take the others with it.
                "remove": (
                    {"name_ids": [name_id], "platform_id": platform_id, "language_string": code}
                    if code or platform_id == 0
                    else None
                ),
            }
        )
    return records
