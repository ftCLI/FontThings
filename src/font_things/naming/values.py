"""
What ``commit`` writes to a font, as values: the ones the font has now and the ones it will have.
They are worked out without the font, so that the table can show every row at once, but they
follow ``assistant_commit.run`` step by step: a font counts as changed only when writing saves it.
"""

from dataclasses import dataclass, field, replace
from pathlib import Path

from fontTools.ttLib import TTFont
from foundrytools_cli.lib.app.assistant_commit import CFF_NAME_ATTRS
from foundrytools_cli.lib.assistant.naming import NameSet, NamingOptions

#: The name IDs written by ``commit``, with their labels, in display order.
NAME_IDS: dict[int, str] = {
    1: "Family name",
    2: "Style name",
    3: "Unique ID",
    4: "Full name",
    5: "Version",
    6: "PostScript name",
    16: "OT family name",
    17: "OT style name",
    21: "WWS family name",
    22: "WWS style name",
}

#: A name record: its ID, platform, encoding and language.
RecordKey = tuple[int, int, int, int]
WINDOWS_ENGLISH = (3, 1, 0x409)
MAC_ENGLISH = (1, 0, 0)

#: The bits of fsSelection that ``commit`` writes in every font, and from OS/2 version 4.
SELECTION_BITS = {"Bold": 5, "Italic": 0, "Regular": 6}
SELECTION_BITS_V4 = {"Oblique": 9, "WWS consistent": 8}
MAC_STYLE_BITS = {"Bold (head)": 0, "Italic (head)": 1}
CFF_LABELS = (
    "CFF PostScript name",
    "CFF full name",
    "CFF family name",
    "CFF weight",
    "CFF version",
)


def platform_label(platform_id: int, encoding_id: int, language_id: int) -> str:
    """A short label of a name record's platform, empty for Windows English (US)."""
    if (platform_id, encoding_id, language_id) == WINDOWS_ENGLISH:
        return ""
    if platform_id == 1:
        return "Mac" if language_id == 0 else f"Mac, language {language_id}"
    if platform_id == 3:
        return (
            f"Windows {language_id:#06x}"
            if encoding_id == 1
            else f"Windows {encoding_id}/{language_id:#06x}"
        )
    if platform_id == 0:
        return "Unicode"
    return f"Platform {platform_id}/{encoding_id}/{language_id:#x}"


@dataclass(frozen=True)
class FontValues:
    """The names, classes and style flags of a font that ``commit`` can change."""

    #: The records of :data:`NAME_IDS`, in the order of the table.
    records: dict[RecordKey, str] = field(default_factory=dict)
    #: ``usWeightClass`` and ``usWidthClass``, then the style flags, by label.
    flags: dict[str, str] = field(default_factory=dict)
    #: The CFF names, by label (none for a font without a CFF table).
    cff: dict[str, str | None] = field(default_factory=dict)

    @property
    def names(self) -> dict[int, str]:
        """A value per name ID: the English Windows record, else the best other one."""
        names: dict[int, str] = {}
        for name_id in NAME_IDS:
            values = {key[1:]: v for key, v in self.records.items() if key[0] == name_id}
            if values:
                first = next(iter(values.values()))
                names[name_id] = values.get(WINDOWS_ENGLISH, values.get(MAC_ENGLISH, first))
        return names


def read_values(file: Path) -> FontValues:
    """The values a font has now."""
    with TTFont(file, lazy=True, fontNumber=0) as font:
        return values_of(font)


def values_of(font: TTFont) -> FontValues:
    """The values of an open font (see :func:`read_values`)."""
    records: dict[RecordKey, str] = {}
    if "name" in font:
        for record in font["name"].names:
            if record.nameID in NAME_IDS:
                key = (record.nameID, record.platformID, record.platEncID, record.langID)
                records[key] = record.toUnicode(errors="replace")
    flags: dict[str, str] = {}
    if "OS/2" in font:
        os2 = font["OS/2"]
        flags = {
            "usWeightClass": str(os2.usWeightClass),
            "usWidthClass": str(os2.usWidthClass),
        }
        bits = SELECTION_BITS | (SELECTION_BITS_V4 if os2.version >= 4 else {})
        flags |= {label: _yes_no(os2.fsSelection >> bit & 1) for label, bit in bits.items()}
    if "head" in font:
        style = font["head"].macStyle
        flags |= {label: _yes_no(style >> bit & 1) for label, bit in MAC_STYLE_BITS.items()}
    cff: dict[str, str | None] = {}
    if "CFF " in font:
        table = font["CFF "].cff
        top_dict = table.topDictIndex[0]
        values: list[str | None] = [", ".join(table.fontNames)]
        values += [getattr(top_dict, attr, None) for attr in CFF_NAME_ATTRS]
        cff = dict(zip(CFF_LABELS, values, strict=True))
    return FontValues(records, flags, cff)


def values_after_commit(
    name_set: NameSet, current: FontValues, options: NamingOptions
) -> FontValues:
    """
    The values of a font after ``commit``, as ``assistant_commit.run`` writes them: each name in
    the English Windows record, and in the Macintosh one only if the font has that name there;
    nameID 16/17 are removed when equal to nameID 1/2, nameID 21/22 when the font is
    WWS-consistent (unless excluded). The bits of OS/2 version 4 are written only from it.
    """
    records = dict(current.records)

    def remove(name_id: int) -> None:
        for key in [k for k in records if k[0] == name_id]:
            del records[key]

    def write(name_id: int, platform: tuple[int, int, int], string: str) -> None:
        # The English records of the platform in another encoding go, as in NameTable.set_name.
        for key in [k for k in records if k[:2] == (name_id, platform[0])]:
            if key[3] == platform[2]:
                del records[key]
        records[name_id, *platform] = string

    for name_id in sorted(name_set.names):
        string = name_set.names[name_id]
        if name_id in (16, 17) and records.get((name_id - 15, *WINDOWS_ENGLISH)) == string:
            remove(name_id)
            continue
        write(name_id, WINDOWS_ENGLISH, string)
        if any(key[:2] == (name_id, 1) for key in records):
            write(name_id, MAC_ENGLISH, string)
    if name_set.wws_consistent:
        for name_id in (21, 22):
            if name_id not in options.exclude_name_ids:
                remove(name_id)

    written = {
        "usWeightClass": str(name_set.weight_class),
        "usWidthClass": str(name_set.width_class),
        "Bold": _yes_no(name_set.is_bold),
        "Italic": _yes_no(name_set.is_italic),
        "Regular": _yes_no(not (name_set.is_bold or name_set.is_italic)),
        "Oblique": _yes_no(name_set.is_oblique),
        "WWS consistent": _yes_no(name_set.wws_consistent),
        "Bold (head)": _yes_no(name_set.is_bold),
        "Italic (head)": _yes_no(name_set.is_italic),
    }
    after = replace(current, records=records, flags={k: written[k] for k in current.flags})
    if options.cff and current.cff:
        values = (
            name_set.cff_font_name,
            name_set.cff_full_name,
            name_set.cff_family_name,
            name_set.cff_weight,
            name_set.cff_version,
        )
        after = replace(after, cff=dict(zip(CFF_LABELS, values, strict=True)))
    return after


def describe_changes(current: FontValues, after: FontValues) -> list[str]:
    """The values that writing changes, one per line: "label: now → after"."""
    changes = []
    keys = current.records.keys() | after.records.keys()
    for key in sorted(keys, key=lambda k: (k[0], k[1] != 3, k[1:])):
        old, new = current.records.get(key), after.records.get(key)
        if old != new:
            platform = platform_label(*key[1:])
            label = f"{NAME_IDS[key[0]]} (ID {key[0]}{f', {platform}' if platform else ''})"
            changes.append(f"{label}: {old or '—'} → {new or '— (removed)'}")
    for before, now in ((current.flags, after.flags), (current.cff, after.cff)):
        changes.extend(
            f"{label}: {before[label] or '—'} → {value}"
            for label, value in now.items()
            if before[label] != value
        )
    return changes


def _yes_no(value: object) -> str:
    return "Yes" if value else "No"
