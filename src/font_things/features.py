"""
The Features tool: ``ftcli gsub copy-feature`` on the fonts of the folder.

A copy gives the lookups of one or more substitution features a new tag, for the applications that
don't support the original one: Word has no small caps of the font (``smcp``), but it applies its
stylistic sets, one at a time. The features of each font are read with the folder; the preview
draws a text with them.
"""

import re
from collections.abc import Iterator
from itertools import zip_longest
from pathlib import Path
from typing import Any

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font

from font_things import jobs
from font_things.glyphs import subtables
from font_things.saving import save_font

Json = dict[str, Any]

#: The lines of a preview: the first in the panel, all of them in its dialog.
LINES = 6

_SET = re.compile(r"ss(0[1-9]|1[0-9]|20)")


def is_set(tag: str) -> bool:
    """Whether a tag is a stylistic set (``ss01``-``ss20``), the only one with a name to show."""
    return _SET.fullmatch(tag) is not None


def _records(ttfont: TTFont, table: str) -> list[Any]:
    if table not in ttfont:
        return []
    feature_list = ttfont[table].table.FeatureList
    return list(feature_list.FeatureRecord) if feature_list else []


def read(ttfont: TTFont) -> Json:
    """
    The substitution features of a font by tag, each with the name the font gives it; ``taken``
    are the stylistic sets of ``GPOS``, which are not free either.
    """
    try:
        found: dict[str, str] = {}
        for record in _records(ttfont, "GSUB"):
            params = record.Feature.FeatureParams
            name_id = getattr(params, "UINameID", 0) or getattr(params, "FeatUILabelNameID", 0)
            name = ttfont["name"].getDebugName(name_id) if name_id else None
            found[record.FeatureTag] = found.get(record.FeatureTag) or name or ""
        taken = {r.FeatureTag for r in _records(ttfont, "GPOS") if is_set(r.FeatureTag)}
    except Exception as e:  # noqa: BLE001 - a table that can't be read is said in the row
        return {"features": [], "taken": [], "error": f"{type(e).__name__}: {e}"}
    features = [{"tag": tag, "name": name} for tag, name in sorted(found.items())]
    return {"features": features, "taken": sorted(taken), "error": ""}


def read_file(path: Path) -> Json:
    try:
        with TTFont(path, lazy=True) as ttfont:
            return read(ttfont)
    except Exception as e:  # noqa: BLE001 - as above
        return {"features": [], "taken": [], "error": f"{type(e).__name__}: {e}"}


#: What only a context changes, and its lookups don't tell in characters.
_SAMPLES = {"frac": ("1/2", "3/4", "12/25"), "ordn": ("1a", "2o", "1st", "2nd", "3rd")}
#: How many texts are tried for a preview: a font of ideographs has thousands.
_TRIED = 3000
#: The script and the language a text is shaped in, by their OpenType tags; none is the default.
System = tuple[str, str] | None


def _shape(font: Any, text: str, tags: list[str], on: bool, system: System) -> Any:
    buffer = hb.Buffer()
    buffer.add_str(text)
    buffer.guess_segment_properties()
    if system is not None:
        buffer.set_script_from_ot_tag(system[0])
        buffer.set_language_from_ot_tag(system[1])
    # Off, and not only left out: some are on by themselves (liga, calt, locl).
    hb.shape(font, buffer, dict.fromkeys(tags, on))
    return buffer


def _draw(font: Any, text: str, tags: list[str], on: bool, system: System) -> Json:
    """A line of text with some features on or off: the outline and the place of each glyph."""
    buffer = _shape(font, text, tags, on, system)
    drawn, x = [], 0
    for info, position in zip(buffer.glyph_infos, buffer.glyph_positions, strict=True):
        pen = SVGPathPen(None)
        font.draw_glyph_with_pen(info.codepoint, pen)
        drawn.append([pen.getCommands(), x + position.x_offset, position.y_offset])
        x += position.x_advance
    ids = [info.codepoint for info in buffer.glyph_infos]
    return {"glyphs": drawn, "ids": ids, "width": x, "upm": font.face.upem}


def _nested(rule: Any) -> set[int]:
    """The lookups a rule of a context applies."""
    records = getattr(rule, "SubstLookupRecord", None) or getattr(rule, "LookupRecord", None)
    return {record.LookupListIndex for record in records or ()}


def _rules(subtable: Any) -> Iterator[Any]:
    """The rules of a context, in any of its formats."""
    yield subtable
    for name in ("SubRuleSet", "SubClassSet", "ChainSubRuleSet", "ChainSubClassSet"):
        for rules in getattr(subtable, name, None) or ():
            yield from getattr(rules, name.removesuffix("Set"), None) or ()


def _inputs(ttfont: TTFont, tag: str) -> list[list[str]]:
    """The glyphs the lookups of a feature take: one, or the several a ligature or a context."""
    table = ttfont["GSUB"].table
    if table.LookupList is None:
        return []
    lookups = table.LookupList.Lookup
    left = [
        i
        for r in _records(ttfont, "GSUB")
        if r.FeatureTag == tag
        for i in r.Feature.LookupListIndex
    ]
    found: list[list[str]] = []
    seen: set[int] = set()
    while left:
        index = left.pop(0)
        if index in seen:
            continue
        seen.add(index)
        for subtable in subtables(lookups[index]):
            kind = type(subtable).__name__
            if kind in ("SingleSubst", "MultipleSubst"):
                found += [[glyph] for glyph in subtable.mapping]
            elif kind == "AlternateSubst":
                found += [[glyph] for glyph in subtable.alternates]
            elif kind == "LigatureSubst":
                for first, ligatures in subtable.ligatures.items():
                    found += [[first, *ligature.Component] for ligature in ligatures]
            else:
                for rule in _rules(subtable):
                    left += sorted(_nested(rule))
                # A context by coverages: the first glyph of each, before and after it too.
                before = getattr(subtable, "BacktrackCoverage", None) or []
                inside = getattr(subtable, "InputCoverage", None) or []
                after = getattr(subtable, "LookAheadCoverage", None) or []
                covers = [*reversed(before), *inside, *after]
                if inside and all(c.glyphs for c in covers):
                    found += [[c.glyphs[0] for c in covers]]
    return found


def _systems(ttfont: TTFont, tags: list[str]) -> list[System]:
    """The languages that have some features of their own (Romanian, Catalan), by their tags."""
    table = ttfont["GSUB"].table
    records = _records(ttfont, "GSUB")
    wanted = {i for i, record in enumerate(records) if record.FeatureTag in tags}
    return [
        (str(script.ScriptTag), str(language.LangSysTag))
        for script in (table.ScriptList.ScriptRecord if table.ScriptList else ())
        for language in script.Script.LangSysRecord
        if wanted & set(language.LangSys.FeatureIndex)
    ]


def _plain_first(text: str) -> tuple[bool, bool, bool, str]:
    """Letters without accents, numbers, signs, and then the others."""
    return (not text.isascii(), not text.isalpha(), not text.isdigit(), text)


def _texts(ttfont: TTFont, codes: dict[str, list[int]], tags: list[str]) -> list[str]:
    """What to try, one feature after the other: the plainest first."""
    lists = []
    for tag in tags:
        texts = {
            "".join(chr(min(codes[glyph])) for glyph in glyphs)
            for glyphs in _inputs(ttfont, tag)
            if all(codes.get(glyph) for glyph in glyphs)
        }
        lists.append([*_SAMPLES.get(tag, ()), *sorted(texts, key=_plain_first)])
    mixed = [text for row in zip_longest(*lists) for text in row if text]
    return list(dict.fromkeys(mixed))[:_TRIED]


def _changed(
    ttfont: TTFont, font: Any, codes: dict[str, list[int]], tags: list[str]
) -> dict[tuple[str, System], list[str]]:
    """The texts that some features change, by the script and the language they change them in."""
    systems = _systems(ttfont, tags)
    found: dict[tuple[str, System], list[str]] = {}
    for text in _texts(ttfont, codes, tags):
        for system in (None, *systems):
            off = _shape(font, text, tags, False, system)
            on = _shape(font, text, tags, True, system)
            ids = [[info.codepoint for info in b.glyph_infos] for b in (off, on)]
            if ids[0] != ids[1]:
                # Digits have no script: on a line of their own they are shaped as they are here.
                found.setdefault((str(off.script), system), []).append(text)
                break
    return found


def preview(
    ttfont: TTFont, face: Any, codes: dict[str, list[int]], text: str, tags: list[str]
) -> Json:
    """
    Some lines of text without and with some features. With no ``text`` they are what the features
    change in this font: each character, ligature or context is shaped, and kept if its glyphs
    are others (``count``). ``codes``: the characters of each glyph.
    """
    font = hb.Font(face)
    tags = [tag.ljust(4) for tag in tags]
    lines: list[tuple[str, System]] = []
    count = 0
    if text:
        lines = [(text, None)]
    elif _records(ttfont, "GSUB"):
        for (_, system), texts in _changed(ttfont, font, codes, tags).items():
            count += len(texts)
            single = all(len(t) == 1 for t in texts)
            size, gap = (18, "") if single else (6, " ")
            rows = [gap.join(texts[i : i + size]) for i in range(0, len(texts), size)]
            lines += [(row, system) for row in rows]
    return {
        "count": count,
        "lines": [
            {
                "language": system[1].strip() if system else "",
                "before": _draw(font, line, tags, False, system),
                "after": _draw(font, line, tags, True, system),
            }
            for line, system in lines[:LINES]
        ],
        "more": len(lines) > LINES,
    }


def check_choice(old: list[str], new: str) -> tuple[list[str], str]:
    """
    The tags of a copy, as the font has them (four characters).

    :raises ValueError: If no feature is chosen, or a tag can't be one.
    """
    if not old:
        raise ValueError("Choose the features to copy.")
    for tag in (*old, new):
        if not re.fullmatch(r"[\x21-\x7e]{1,4} *", tag) or len(tag) > 4:
            raise ValueError(f"'{tag}' can't be the tag of a feature: it has 1 to 4 characters.")
    tags = [tag.ljust(4) for tag in old]
    if new.ljust(4) in tags:
        raise ValueError(f"{new} is one of the features to copy.")
    return tags, new.ljust(4)


def _copy(font: Font, old: list[str], new: str, ui_name: str, remove_old: bool) -> list[str] | None:
    """Copy the features in an open font: the ones copied, or None when there is nothing to do."""
    if "GSUB" not in font.ttfont:
        return None
    tags = font.t_gsub.get_feature_tags()
    present = [tag for tag in old if tag in tags]
    if not present or new in tags:
        return None
    name_id = None
    if ui_name and is_set(new):
        try:
            name_id = font.t_name.add_ui_name(ui_name)
        except ValueError as e:
            # foundrytools-cli 3.11.0 counts from the highest ID, also one over the limit.
            raise ValueError(
                "the name can't be added, as the font has names with IDs that are not valid: "
                "delete them in Check › Problems"
            ) from e
    copied = font.t_gsub.merge_features(present, new, keep_old=not remove_old, ui_name_id=name_id)
    return present if copied else None


def copy_features(  # noqa: PLR0913 - the options of the command
    path: Path,
    old: list[str],
    new: str,
    ui_name: str,
    remove_old: bool,
    options: SaveOptions,
    stamp: bool = False,
) -> Json:
    """
    Copy the features ``old`` that a font has to the tag ``new`` and save it; a font without them,
    or that already has the new one, stays as it is. ``before`` holds the bytes of the file
    before (for Undo) when the font is saved over it.
    """

    def failed(text: str) -> Json:
        return {"status": "failed", "messages": [text], "out_file": ""}

    try:
        original = path.read_bytes()
        font = Font(path, recalc_timestamp=stamp)
    except Exception as e:  # noqa: BLE001 - reported for the font
        return failed(f"The font can't be read: {e}")
    try:
        copied = _copy(font, old, new, ui_name, remove_old)
        if copied is None:
            return {"status": "unchanged", "messages": [], "out_file": ""}
        jobs.step("Saving…")
        out_file = save_font(font, options)
    except Exception as e:  # noqa: BLE001 - as above
        return failed(str(e))
    finally:
        font.close()
    names = " and ".join(tag.strip() for tag in copied)
    report: Json = {
        "status": "saved",
        "messages": [f"{names} copied to {new.strip()}"],
        "out_file": str(out_file),
    }
    if Path(out_file).resolve() == path.resolve():
        report["before"] = original
    return report
