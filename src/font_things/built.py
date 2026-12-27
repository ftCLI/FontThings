"""
What Line height and Build names would put into a font, among the values the pages of the values
show: the ascender, the descender and the line gap; the names, the weight and width classes, the
flags of the style. They wait for the shared Write, which puts them into the font before the edits
made by hand (:mod:`font_things.waiting`).
"""

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from foundrytools_cli.lib.assistant.session import commit_row
from foundrytools_cli.lib.core.font import Font

from font_things import info, metrics, name_records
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
#: The values the names change; what else changes with a line height is of the line height.
_NAMES_KEYS = {
    "os2.weight",
    "os2.width",
    "os2.fs-selection-bits",
    "head.mac-style-bits",
    *_OS2_FLAGS.values(),
    *_HEAD_FLAGS.values(),
    *_CFF_KEYS,
}
#: The tables with values that the line height changes.
_LINE_TABS = ("OS/2", "hhea")
_USE_TYPO_METRICS = 1 << 7


@dataclass(frozen=True)
class LineHeight:
    """The line height that waits for a font: what it gives, and what writes it."""

    plan: Json
    #: The family measured, the options, the values by hand (:func:`metrics.set_metrics`).
    work: tuple[Any, metrics.Options, dict[str, int | None]]


@dataclass(frozen=True)
class Waits:
    """What waits for a font, besides the edits."""

    names: Waiting | None = None
    line: LineHeight | None = None

    def of(self, tab: str) -> "Waits | None":
        """What of it can change the values of a tab; none when nothing can."""
        line = self.line if tab in _LINE_TABS else None
        return Waits(self.names, line) if self.names or line else None

    def is_line(self, key: str) -> bool:
        """Whether a value that changes comes from the line height, not from the names."""
        return self.line is not None and (self.names is None or key not in _NAMES_KEYS)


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


def values_after(tab: str, values: Json, waits: Waits) -> Json:
    """
    The values of a tab once the line height and the names built are written, from those the font
    has: the font is not opened, as this is asked for every font of the folder.
    """
    if waits.line is not None:
        values = _with_line(tab, values, waits.line.plan["metrics"])
    return _with_names(tab, values, waits.names.after) if waits.names is not None else values


def _with_line(tab: str, values: Json, after: Json) -> Json:
    if tab == "hhea" and values:
        return {
            **values,
            "hhea.ascent": after["hhea_ascender"],
            "hhea.descent": after["hhea_descender"],
            "hhea.line-gap": after["hhea_line_gap"],
        }
    if tab == "OS/2" and values:
        return {
            **values,
            "os2.typo-metrics": True,
            "os2.fs-selection-bits": values["os2.fs-selection-bits"] | _USE_TYPO_METRICS,
        }
    return values


def _with_names(tab: str, values: Json, after: FontValues) -> Json:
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


def needs_font(waits: Waits) -> bool:
    """Whether :func:`values_after` can't tell: an old OS/2 table that the line height upgrades."""
    return waits.line is not None and waits.line.plan["os2_version"] is not None


def preview(path: Path, tab: str, waits: Waits, edits: info.FontEdits) -> Json | None:
    """
    The values of a tab once the line height, the names built and then the edits are written, as
    Write does it, on a copy of the font in memory; none for a font where they fail, which Write
    reports.
    """

    def build(font: Font) -> None:
        if waits.line is not None:
            metrics.set_metrics(font, *waits.line.work, [])
        if waits.names is not None:
            commit_row(font, waits.names.row, waits.names.options)

    try:
        return info.preview(path, tab, edits, build).values
    except Exception:  # noqa: BLE001 - the edits that fail are said by their own preview
        return None
