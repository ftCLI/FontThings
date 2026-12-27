"""
What Build names would put into a font, among the values the pages of the values show: the names it
makes, the weight and width classes, the flags of the style. They wait for the shared Write, which
puts them into the font before the edits made by hand (:mod:`font_things.waiting`).
"""

from pathlib import Path
from typing import Any

from foundrytools_cli.lib.assistant.session import commit_row
from foundrytools_cli.lib.core.font import Font

from font_things import info, name_records
from font_things.naming.api import Waiting
from font_things.naming.values import (
    CFF_LABELS,
    MAC_STYLE_BITS,
    NAME_IDS,
    SELECTION_BITS,
    SELECTION_BITS_V4,
    FontValues,
)

Json = dict[str, Any]

#: The columns with a flag of the style, by the label of :class:`FontValues`.
_OS2_FLAGS = {
    "Bold": "os2.bold",
    "Italic": "os2.italic",
    "Regular": "os2.regular",
    "Oblique": "os2.oblique",
    "WWS consistent": "os2.wws",
}
_HEAD_FLAGS = {"Bold (head)": "head.bold", "Italic (head)": "head.italic"}
_CFF_KEYS = ("cff.font-name", "cff.full-name", "cff.family-name", "cff.weight", "cff.version")


def _flags(values: Json, after: FontValues, keys: dict[str, str], bits_of: str, bits: Any) -> Json:
    """The flags of a table, each alone and in the whole bit field."""
    found: Json = {}
    field = values.get(bits_of)
    for label, key in keys.items():
        if label not in after.flags or values.get(key) is None:
            continue
        on = after.flags[label] == "Yes"
        found[key] = on
        if field is not None:
            field = field | 1 << bits[label] if on else field & ~(1 << bits[label])
    if field is not None:
        found[bits_of] = field
    return found


def values_after(tab: str, values: Json, after: FontValues) -> Json:
    """
    The values of a tab once the names built are written, from those the font has: the font is
    not opened, as this is asked for every font of the folder.
    """
    if tab in info.RECORD_TABS:
        kept = {k: v for k, v in values.items() if name_records.name_id_of(k) not in NAME_IDS}
        built = {
            name_records.record_key(platform_id, enc_id, lang_id, name_id): string
            for (name_id, platform_id, enc_id, lang_id), string in after.records.items()
        }
        return kept | built
    if tab == "OS/2" and "usWeightClass" in after.flags:
        return {
            **values,
            "os2.weight": int(after.flags["usWeightClass"]),
            "os2.width": int(after.flags["usWidthClass"]),
            **_flags(
                values,
                after,
                _OS2_FLAGS,
                "os2.fs-selection-bits",
                SELECTION_BITS | SELECTION_BITS_V4,
            ),
        }
    if tab == "head":
        return values | _flags(values, after, _HEAD_FLAGS, "head.mac-style-bits", MAC_STYLE_BITS)
    if tab == "CFF" and after.cff:
        return values | {
            key: after.cff[label] for key, label in zip(_CFF_KEYS, CFF_LABELS, strict=True)
        }
    return values


def preview(path: Path, tab: str, waits: Waiting, edits: info.FontEdits) -> Json | None:
    """
    The values of a tab once the names built and then the edits are written, as Write does it, on
    a copy of the font in memory; none for a font where they fail, which Write reports.
    """

    def build(font: Font) -> None:
        commit_row(font, waits.row, waits.options)

    try:
        return info.preview(path, tab, edits, build).values
    except Exception:  # noqa: BLE001 - the edits that fail are said by their own preview
        return None
