"""
The details of one font, for the Details panel of the Fonts tool: read from its file when the
font is shown, nothing kept. The same values as ``ftcli print font-info``, in groups.
"""

from pathlib import Path
from typing import Any

from fontTools.misc.timeTools import timestampToString
from fontTools.ttLib import TTLibError
from foundrytools_cli.lib.core.font import Font

from font_things.workspace import FontFile

Json = dict[str, Any]
Line = tuple[str, str]


def _text(value: object) -> str:
    return "" if value is None else str(value)


def _features(font: Font) -> list[str]:
    tags: set[str] = set()
    for tag in ("GSUB", "GPOS"):
        if tag in font.ttfont:
            feature_list = font.ttfont[tag].table.FeatureList
            if feature_list is not None:
                tags.update(record.FeatureTag for record in feature_list.FeatureRecord)
    return sorted(tags)


def _axes(font: Font) -> list[Line]:
    fvar = font.ttfont["fvar"]
    return [
        (axis.axisTag, f"{axis.minValue:g} · {axis.defaultValue:g} · {axis.maxValue:g}")
        for axis in fvar.axes
    ]


def _instances(font: Font) -> list[Line]:
    name = font.t_name
    return [
        (
            name.get_debug_name(inst.subfamilyNameID) or f"#{i + 1}",
            ", ".join(f"{tag} {value:g}" for tag, value in inst.coordinates.items()),
        )
        for i, inst in enumerate(font.ttfont["fvar"].instances)
    ]


def _names(font: Font) -> list[Line]:
    name = font.t_name
    return [
        ("Family", name.get_best_family_name()),
        ("Style", name.get_best_subfamily_name()),
        ("Full name", name.get_debug_name(4)),
        ("PostScript name", name.get_debug_name(6)),
        ("Unique ID", name.get_debug_name(3)),
        ("Version string", name.get_debug_name(5)),
        ("Vendor", font.t_os_2.vendor_id.strip()),
    ]


def _style(font: Font) -> list[Line]:
    os2 = font.t_os_2
    flags = [
        label
        for label, on in (
            ("bold", font.flags.is_bold),
            ("italic", font.flags.is_italic),
            ("oblique", font.flags.is_oblique),
        )
        if on
    ]
    return [
        ("usWeightClass · usWidthClass", f"{os2.weight_class} · {os2.width_class}"),
        ("Style flags", ", ".join(flags) or "regular"),
        ("Italic angle", f"{font.t_post.italic_angle:g}"),
        ("Use typo metrics", "yes" if os2.fs_selection.use_typo_metrics else "no"),
        ("Embedding", _text(os2.embed_level)),
    ]


def _metrics(font: Font) -> list[Line]:
    os2, hhea = font.t_os_2, font.t_hhea
    return [
        ("Units per em", _text(font.t_head.units_per_em)),
        ("hhea ascent / descent / gap", f"{hhea.ascent} / {hhea.descent} / {hhea.line_gap}"),
        (
            "Typo ascender / descender / gap",
            f"{os2.typo_ascender} / {os2.typo_descender} / {os2.typo_line_gap}",
        ),
        ("Win ascent / descent", f"{os2.win_ascent} / {os2.win_descent}"),
        ("x-height · cap height", f"{_text(os2.x_height) or '–'} · {_text(os2.cap_height) or '–'}"),
    ]


def _file(font: Font, entry: FontFile) -> list[Line]:
    head = font.t_head
    return [
        ("Version", entry.version),
        ("Glyphs", str(entry.glyphs)),
        ("Hinting", entry.hinting or "none"),
        ("Created", timestampToString(head.created_timestamp)),
        ("Modified", timestampToString(head.modified_timestamp)),
        ("File size", f"{Path(entry.path).stat().st_size / 1024:,.1f} KB"),
    ]


def font_details(entry: FontFile) -> Json:
    """The details of a font, in sections of label/value lines; ``error`` if it can't be read."""
    try:
        font = Font(entry.path, lazy=True)
    except (TTLibError, OSError) as e:
        return {"file": entry.file, "error": f"The font can't be read: {e}"}
    try:
        sections: list[Json] = [
            {"title": "File", "lines": _file(font, entry)},
            {"title": "Names", "lines": _names(font)},
            {"title": "Style", "lines": _style(font)},
            {"title": "Vertical metrics", "lines": _metrics(font)},
        ]
        if entry.variable:
            sections.append({"title": "Axes (min · default · max)", "lines": _axes(font)})
            sections.append({"title": "Named instances", "lines": _instances(font)})
        return {
            "file": entry.file,
            "title": f"{entry.family} {entry.style}".strip(),
            "format": entry.format,
            "sections": sections,
            # TTFont has keys() but can't be iterated.
            "tables": sorted(t.strip() for t in font.ttfont.keys() if t != "GlyphOrder"),  # noqa: SIM118
            "features": _features(font),
        }
    except Exception as e:  # noqa: BLE001 - a broken table must not break the panel
        return {"file": entry.file, "error": f"The font can't be read: {type(e).__name__}: {e}"}
    finally:
        font.close()
