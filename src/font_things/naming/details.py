"""
The details of one font, now and after writing: every name record, the CFF names, the classes and
the style flags. "After" is what ``commit`` would do, run on a copy of the font in memory.
"""

from dataclasses import dataclass, field
from pathlib import Path

from fontTools.ttLib import TTFont
from foundrytools_cli.lib.assistant.fonts_data import FontRow
from foundrytools_cli.lib.assistant.session import commit_row
from foundrytools_cli.lib.core.font import Font

from font_things.naming.state import NAME_IDS, ProjectState

#: The labels of the name IDs (OpenType spec).
NAME_LABELS: dict[int, str] = {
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
    18: "Compatible full (Mac)",
    19: "Sample text",
    20: "PostScript CID name",
    21: "WWS family name",
    22: "WWS style name",
    23: "Light background palette",
    24: "Dark background palette",
    25: "Variations PostScript prefix",
}

#: fsSelection bits (OS/2), by bit number.
FS_SELECTION = {
    0: "Italic",
    1: "Underscore",
    2: "Negative",
    3: "Outlined",
    4: "Strikeout",
    5: "Bold",
    6: "Regular",
    7: "Use typo metrics",
    8: "WWS consistent",
    9: "Oblique",
}

#: macStyle bits (head), by bit number.
MAC_STYLE = {
    0: "Bold",
    1: "Italic",
    2: "Underline",
    3: "Outline",
    4: "Shadow",
    5: "Condensed",
    6: "Extended",
}

#: The CFF top dict entries shown, after the font name.
CFF_KEYS = ("FullName", "FamilyName", "Weight", "version", "Notice", "Copyright")

#: The values in words, as Fonts names them: the field of the table stays in the tooltip.
LABELS: dict[str, dict[str, str]] = {
    "CFF": {
        "FontName": "PostScript name",
        "FullName": "Full name",
        "FamilyName": "Family name",
        "Weight": "Weight",
        "version": "Version",
        "Notice": "Notice",
        "Copyright": "Copyright",
    },
    "OS/2": {
        "usWeightClass": "Weight class",
        "usWidthClass": "Width class",
        "fsSelection": "Style flags",
        "achVendID": "Vendor",
        "fsType": "Embedding",
        "version": "Version",
    },
    "head": {"macStyle": "Style flags", "fontRevision": "Revision"},
    "post": {"italicAngle": "Italic angle", "isFixedPitch": "Fixed pitch"},
}

#: Text of a value that the font does not have.
ABSENT = ""


@dataclass
class DetailLine:
    label: str
    old: str
    new: str
    #: A name record other than Windows English (US): hidden until asked.
    other_platform: bool = False
    #: The field the value is in (``OS/2.usWeightClass``), when the label says it in words.
    field: str = ""

    @property
    def changed(self) -> bool:
        return self.old != self.new


@dataclass
class DetailSection:
    title: str
    lines: list[DetailLine] = field(default_factory=list)
    note: str = ""
    #: Shown one line per value, closed until opened.
    compact: bool = False


@dataclass
class FontDetails:
    file: str
    summary: list[tuple[str, str]]
    sections: list[DetailSection]
    warnings: list[str]


def _platform(platform_id: int, encoding_id: int, language_id: int) -> str:
    """A short label of a name record's platform, empty for Windows English (US)."""
    if (platform_id, encoding_id, language_id) == (3, 1, 0x409):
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


def _bits(value: int, names: dict[int, str]) -> str:
    return ", ".join(name for bit, name in names.items() if value & 1 << bit) or "none"


def _names(font: TTFont) -> dict[tuple[int, int, int, int], str]:
    if "name" not in font:
        return {}
    records = {}
    for record in font["name"].names:
        try:
            value = record.toUnicode()
        except UnicodeDecodeError:
            value = repr(record.string)
        records[(record.nameID, record.platformID, record.platEncID, record.langID)] = value
    return records


def _cff(font: TTFont) -> dict[str, str]:
    if "CFF " not in font:
        return {}
    cff = font["CFF "].cff
    values = {"FontName": str(cff.fontNames[0]) if cff.fontNames else ABSENT}
    top_dict = cff.topDictIndex[0]
    for key in CFF_KEYS:
        value = getattr(top_dict, key, None)
        values[key] = ABSENT if value is None else str(value)
    return values


def _flags(font: TTFont) -> dict[str, dict[str, str]]:
    tables: dict[str, dict[str, str]] = {}
    if "OS/2" in font:
        os2 = font["OS/2"]
        tables["OS/2"] = {
            "usWeightClass": str(os2.usWeightClass),
            "usWidthClass": str(os2.usWidthClass),
            "fsSelection": _bits(os2.fsSelection, FS_SELECTION),
            "achVendID": str(os2.achVendID).strip(),
            "fsType": f"{os2.fsType:#06x}",
            "version": str(os2.version),
        }
    if "head" in font:
        head = font["head"]
        tables["head"] = {
            "macStyle": _bits(head.macStyle, MAC_STYLE),
            "fontRevision": f"{head.fontRevision:.3f}",
        }
    if "post" in font:
        post = font["post"]
        tables["post"] = {
            "italicAngle": f"{post.italicAngle:g}",
            "isFixedPitch": "Yes" if post.isFixedPitch else "No",
        }
    return tables


def _summary(font: TTFont) -> list[tuple[str, str]]:
    if "CFF2" in font:
        outlines = "PostScript (CFF2)"
    elif "CFF " in font:
        outlines = "PostScript (CFF)"
    else:
        outlines = "TrueType"
    summary = [("Outlines", outlines)]
    if "fvar" in font:
        axes = " ".join(axis.axisTag for axis in font["fvar"].axes)
        summary.append(("Variable", f"{axes}, {len(font['fvar'].instances)} named instances"))
    summary.append(("Glyphs", str(font["maxp"].numGlyphs) if "maxp" in font else "?"))
    return summary


def font_details(state: ProjectState, row: FontRow) -> FontDetails:
    """The details of the font of a row. Raises if the font cannot be read."""
    file = Path(state.project.font_file(row))
    font = Font(file)
    try:
        before = font.ttfont
        old_names, old_cff, old_flags = _names(before), _cff(before), _flags(before)
        summary = _summary(before)
        result = commit_row(font, row, state.options)
        after = font.ttfont
        new_names, new_cff, new_flags = _names(after), _cff(after), _flags(after)
    finally:
        font.close()

    names = DetailSection("Names written")
    others = DetailSection("Other names", compact=True)
    for key in sorted(old_names.keys() | new_names.keys(), key=lambda k: (k[0], k[1] != 3, k[1:])):
        name_id = key[0]
        default = "Font-specific" if name_id >= 256 else "Reserved"
        label = f"{name_id} · {NAME_LABELS.get(name_id, default)}"
        platform = _platform(*key[1:])
        if platform:
            label += f" · {platform}"
        (names if name_id in NAME_IDS else others).lines.append(
            DetailLine(
                label, old_names.get(key, ABSENT), new_names.get(key, ABSENT), bool(platform)
            )
        )

    sections = [names, others] if others.lines else [names]
    if old_cff:
        cff = DetailSection("CFF names")
        for cff_key, value in old_cff.items():
            cff.lines.append(
                DetailLine(
                    LABELS["CFF"][cff_key],
                    value,
                    new_cff.get(cff_key, ABSENT),
                    field=f"CFF.{cff_key}",
                )
            )
        if not state.options.cff:
            cff.note = "Not written: “Write CFF names” is off in Naming options."
        sections.append(cff)
    for table, values in old_flags.items():
        section = DetailSection(table)
        new_values = new_flags.get(table, {})
        for flag, value in values.items():
            section.lines.append(
                DetailLine(
                    LABELS[table][flag],
                    value,
                    new_values.get(flag, ABSENT),
                    field=f"{table}.{flag}",
                )
            )
        sections.append(section)
    return FontDetails(
        file=row.file_name, summary=summary, sections=sections, warnings=result.warnings
    )
