"""
The Features tool: ``ftcli gsub copy-feature`` on the fonts of the folder, the names of the
stylistic sets and of the character variants, and the features some languages are without.

A copy gives the lookups of one or more substitution features a new tag, for the applications that
don't support the original one: Word has no small caps of the font (``smcp``), but it applies its
stylistic sets, one at a time. The features of each font are read with the folder; the preview
draws a text with them.
"""

import re
from collections.abc import Callable, Iterator
from itertools import zip_longest
from pathlib import Path
from typing import Any

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font

from font_things import jobs
from font_things.glyphs import subtables
from font_things.name_records import used_name_ids
from font_things.saving import save_font

Json = dict[str, Any]

#: The lines of a preview: the first in the panel, all of them in its dialog.
LINES = 6

_SET = re.compile(r"ss(0[1-9]|1[0-9]|20)")
_VARIANT = re.compile(r"cv(0[1-9]|[1-9][0-9])")
_LAYOUT = ("GSUB", "GPOS")
#: Turkish and the languages written as it is: a ligature of f and i would hide which i it is.
_DOTLESS = {"TRK", "AZE", "CRT", "KAZ", "TAT", "GAG"}
_LIGATURES = {"liga", "clig", "dlig", "hlig"}


#: A font whose features were not read.
EMPTY: Json = {"features": [], "taken": [], "languages": [], "error": ""}


def is_set(tag: str) -> bool:
    """Whether a tag is a stylistic set (``ss01``-``ss20``), the only one with a name to show."""
    return _SET.fullmatch(tag) is not None


def records(ttfont: TTFont, table: str) -> list[Any]:
    if table not in ttfont:
        return []
    feature_list = ttfont[table].table.FeatureList
    return list(feature_list.FeatureRecord) if feature_list else []


def _name_id(params: Any) -> int:
    """The ID of the name of a set or of a character variant; 0 without one."""
    return getattr(params, "UINameID", 0) or getattr(params, "FeatUILabelNameID", 0) or 0


def _missing(ttfont: TTFont) -> Iterator[tuple[str, Any, Any, dict[str, list[int]]]]:
    """
    The languages without some of the features their script has by default: the key of each
    ("latn/ESP"), its table, and the features missing with their indices. An application takes the
    features of the language of the text alone, not also those of the script. The features a
    language is without on purpose are left out.
    """
    for table_tag in _LAYOUT:
        layout_records = records(ttfont, table_tag)
        scripts = ttfont[table_tag].table.ScriptList if layout_records else None
        for script in scripts.ScriptRecord if scripts else ():
            default = script.Script.DefaultLangSys
            for language in script.Script.LangSysRecord if default else ():
                tag = str(language.LangSysTag).strip()
                has = {layout_records[i].FeatureTag for i in language.LangSys.FeatureIndex}
                missing: dict[str, list[int]] = {}
                for i in default.FeatureIndex:
                    feature = str(layout_records[i].FeatureTag)
                    if feature in has or (tag in _DOTLESS and feature in _LIGATURES):
                        continue
                    missing.setdefault(feature, []).append(i)
                if missing:
                    yield f"{str(script.ScriptTag).strip()}/{tag}", table_tag, language, missing


def _languages(ttfont: TTFont) -> list[Json]:
    """
    The languages without some features, with the codes of the script (``Latn``) and of the
    language (``es``), for their names in words.
    """
    found: dict[str, set[str]] = {}
    for key, _, _, missing in _missing(ttfont):
        found.setdefault(key, set()).update(missing)
    return [
        {
            "key": key,
            "script": hb.ot_tag_to_script(key.split("/")[0].ljust(4)) or "",
            "code": hb.ot_tag_to_language(key.split("/")[1].ljust(4)) or "",
            "missing": sorted(tags),
        }
        for key, tags in sorted(found.items())
    ]


def read(ttfont: TTFont) -> Json:
    """
    The substitution features of a font by tag, each with the name the font gives it; ``taken``
    are the stylistic sets of ``GPOS``, which are not free either; ``languages`` those without
    some of the features.
    """
    try:
        found: dict[str, str] = {}
        for record in records(ttfont, "GSUB"):
            name_id = _name_id(record.Feature.FeatureParams)
            name = ttfont["name"].getDebugName(name_id) if name_id else None
            found[record.FeatureTag] = found.get(record.FeatureTag) or name or ""
        taken = {r.FeatureTag for r in records(ttfont, "GPOS") if is_set(r.FeatureTag)}
        languages = _languages(ttfont)
    except Exception as e:  # noqa: BLE001 - a table that can't be read is said in the row
        return _unread(e)
    features = [{"tag": tag, "name": name} for tag, name in sorted(found.items())]
    return {"features": features, "taken": sorted(taken), "languages": languages, "error": ""}


def _unread(error: Exception) -> Json:
    return {**EMPTY, "error": f"{type(error).__name__}: {error}"}


def read_file(path: Path) -> Json:
    try:
        with TTFont(path, lazy=True) as ttfont:
            return read(ttfont)
    except Exception as e:  # noqa: BLE001 - as above
        return _unread(e)


#: What only a context changes, and its lookups don't tell in characters.
_SAMPLES = {
    "frac": ("1/2", "3/4", "12/25"),
    "ordn": ("1a", "2o", "1st", "2nd", "3rd"),
    "kern": ("AV", "To", "Ty", "Va", "We", "LT"),
}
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


def inputs(ttfont: TTFont, tag: str, contexts: bool = True) -> list[list[str]]:
    """
    The glyphs the lookups of a feature take: one, or the several of a ligature or, with
    ``contexts``, of a context (an example of it).
    """
    table = ttfont["GSUB"].table if "GSUB" in ttfont else None
    if table is None or table.LookupList is None:
        return []
    lookups = table.LookupList.Lookup
    left = [
        i for r in records(ttfont, "GSUB") if r.FeatureTag == tag for i in r.Feature.LookupListIndex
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
                if contexts and inside and all(c.glyphs for c in covers):
                    found += [[c.glyphs[0] for c in covers]]
    return found


def _systems(ttfont: TTFont, tags: list[str]) -> list[System]:
    """The languages that have some features of their own (Romanian, Catalan), by their tags."""
    table = ttfont["GSUB"].table
    layout_records = records(ttfont, "GSUB")
    wanted = {i for i, record in enumerate(layout_records) if record.FeatureTag in tags}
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
            for glyphs in inputs(ttfont, tag)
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
    elif records(ttfont, "GSUB"):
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


def _tag(tag: str) -> str:
    """A tag as the font has it (four characters)."""
    if not re.fullmatch(r"[\x21-\x7e]{1,4} *", tag) or len(tag) > 4:
        raise ValueError(f"'{tag}' can't be the tag of a feature: it has 1 to 4 characters.")
    return tag.ljust(4)


def preview_language(
    ttfont: TTFont, face: Any, codes: dict[str, list[int]], text: str, key: str
) -> Json:
    """
    Some lines of text in a language ("latn/ESP") as it is, and with the features of its script
    it is without. With no ``text``, those that change, as in ``preview``.
    """
    font = hb.Font(face)
    script, language = (tag.ljust(4) for tag in key.split("/"))
    now, then = (script, language), (script, "dflt")
    tags = sorted({tag for k, _, _, missing in _missing(ttfont) if k == key for tag in missing})

    def placed(line: str, system: System) -> list[tuple[int, int, int]]:
        buffer = _shape(font, line, tags, True, system)
        found = zip(buffer.glyph_infos, buffer.glyph_positions, strict=True)
        return [(info.codepoint, at.x_advance, at.x_offset) for info, at in found]

    if text:
        changed, lines = [], [text]
    else:
        tried = [
            t for t in _texts(ttfont, codes, tags) if all(map(font.get_nominal_glyph, map(ord, t)))
        ]
        changed = [t for t in tried if placed(t, now) != placed(t, then)]
        size, gap = (18, "") if all(len(t) == 1 for t in changed) else (6, " ")
        lines = [gap.join(changed[i : i + size]) for i in range(0, len(changed), size)]
    return {
        "count": len(changed),
        "lines": [
            {
                "language": "",
                "before": _draw(font, line, tags, True, now),
                "after": _draw(font, line, tags, True, then),
            }
            for line in lines[:LINES]
        ],
        "more": len(lines) > LINES,
    }


def check_copies(copies: list[Json]) -> list[Json]:
    """
    The copies to make, each with its tags as the font has them: ``old`` (some features), ``new``,
    ``name`` (the one to show) and ``needs`` (the features a font must have for this copy).

    :raises ValueError: If a feature is missing, a tag can't be one, or two copies have the same.
    """
    checked = [
        {
            "old": [_tag(tag) for tag in copy["old"]],
            "new": _tag(copy["new"]),
            "name": copy.get("name", "").strip(),
            "needs": [_tag(tag) for tag in copy.get("needs", [])],
        }
        for copy in copies
    ]
    if not checked or not all(copy["old"] for copy in checked):
        raise ValueError("Choose the features to copy.")
    old = {tag for copy in checked for tag in copy["old"]}
    new = [copy["new"] for copy in checked]
    for tag in new:
        if tag in old:
            raise ValueError(f"{tag.strip()} is one of the features to copy.")
        if new.count(tag) > 1:
            raise ValueError(f"Two copies have the tag {tag.strip()}.")
    return checked


def _add_name(font: Font, name: str) -> int:
    try:
        return font.t_name.add_ui_name(name)
    except ValueError as e:
        # foundrytools-cli 3.11.0 counts from the highest ID, also one over the limit.
        raise ValueError(
            "the name can't be added, as the font has names with IDs that are not valid: "
            "delete them in Check › Problems"
        ) from e


def _tidy(tags: list[str]) -> str:
    return " and ".join(tag.strip() for tag in tags)


def _copy(font: Font, copies: list[Json], remove_old: bool) -> list[str]:
    """Copy the features in an open font: what was done, nothing when there is nothing to do."""
    if "GSUB" not in font.ttfont:
        return []
    tags = font.t_gsub.get_feature_tags()
    todo = []
    for copy in copies:
        present = [tag for tag in copy["old"] if tag in tags]
        if present and copy["new"] not in tags and tags.issuperset(copy["needs"]):
            todo.append((present, copy))
    done = []
    for i, (present, copy) in enumerate(todo):
        # A feature goes with the last copy that takes it.
        later = {tag for others, _ in todo[i + 1 :] for tag in others}
        last = [tag for tag in present if tag not in later] if remove_old else []
        name_id = _add_name(font, copy["name"]) if copy["name"] and is_set(copy["new"]) else None
        # The lib removes all the features of a copy or none.
        whole = last == present
        font.t_gsub.merge_features(present, copy["new"], keep_old=not whole, ui_name_id=name_id)
        if last and not whole:
            _drop(font, last)
        done.append(f"{_tidy(present)} copied to {copy['new'].strip()}")
    return done


def _drop(font: Font, tags: list[str]) -> None:
    """Remove some features, and what refers to the others follows."""
    table = font.t_gsub.table.table
    records = table.FeatureList.FeatureRecord
    index: dict[int, int] = {}
    kept: list[Any] = []
    for i, record in enumerate(records):
        if record.FeatureTag not in tags:
            index[i] = len(kept)
            kept.append(record)
    table.FeatureList.FeatureRecord = kept
    for script in table.ScriptList.ScriptRecord:
        systems = [language.LangSys for language in script.Script.LangSysRecord]
        for system in (script.Script.DefaultLangSys, *systems):
            if system is not None:
                system.FeatureIndex = [index[i] for i in system.FeatureIndex if i in index]
                system.ReqFeatureIndex = index.get(system.ReqFeatureIndex, 0xFFFF)
    variations = getattr(table, "FeatureVariations", None)
    for variation in variations.FeatureVariationRecord if variations else ():
        substitution = variation.FeatureTableSubstitution
        left = [r for r in substitution.SubstitutionRecord if r.FeatureIndex in index]
        for record in left:
            record.FeatureIndex = index[record.FeatureIndex]
        substitution.SubstitutionRecord = left
    font.t_gsub.mark_modified()


def _set_params(tag: str, record: Any, name_id: int) -> None:
    """Point a feature to its name; 0 is none."""
    feature = record.Feature
    if is_set(tag):
        feature.FeatureParams = None
        if name_id:
            feature.FeatureParams = otTables.FeatureParamsStylisticSet()
            feature.FeatureParams.Version = 0
            feature.FeatureParams.UINameID = name_id
        return
    # A character variant can have more than its name: a tooltip, a sample, its characters.
    params = feature.FeatureParams
    if params is None and name_id:
        params = feature.FeatureParams = otTables.FeatureParamsCharacterVariants()
        params.Format = params.CharCount = params.NumNamedParameters = 0
        params.FeatUITooltipTextNameID = params.SampleTextNameID = 0
        params.FirstParamUILabelNameID = 0
        params.Character = []
    if params is not None:
        params.FeatUILabelNameID = name_id


def _rename(font: Font, names: dict[str, str]) -> list[str]:
    """Name the sets and the variants an open font has; an empty name is removed."""
    done = []
    table = font.ttfont["name"]
    for tag, name in names.items():
        found = [
            record
            for layout in _LAYOUT
            for record in records(font.ttfont, layout)
            if record.FeatureTag == tag
        ]
        if not found:
            continue
        ids = {_name_id(record.Feature.FeatureParams) for record in found}
        if {table.getDebugName(i) or "" if i else "" for i in ids} == {name}:
            continue
        for record in found:
            _set_params(tag, record, 0)
        # The names no other feature or axis has: one is used again, the others go.
        used = used_name_ids(font)
        own = sorted(i for i in ids if i > 255 and i not in used)  # noqa: PLR2004
        for name_id in own if not name else own[1:]:
            table.removeNames(nameID=name_id)
        if name:
            if own:
                # In the languages of the old name too: a translation of it would be wrong now.
                table.removeNames(nameID=own[0])
                font.t_name.set_name(own[0], name)
            name_id = own[0] if own else _add_name(font, name)
            for record in found:
                _set_params(tag, record, name_id)
        done.append(f"{tag} named {name}" if name else f"The name of {tag} removed")
    return done


def _add_languages(font: Font, keys: set[str]) -> list[str]:
    """Give some languages the features of their script they are without."""
    done: dict[str, set[str]] = {}
    for key, _, language, missing in _missing(font.ttfont):
        if key not in keys:
            continue
        system = language.LangSys
        indices = {i for found in missing.values() for i in found}
        system.FeatureIndex = sorted({*system.FeatureIndex, *indices})
        done.setdefault(key, set()).update(missing)
    return [f"{key}: {', '.join(t.strip() for t in sorted(tags))}" for key, tags in done.items()]


def _change(
    path: Path, change: Callable[[Font], list[str]], options: SaveOptions, stamp: bool
) -> Json:
    """
    Change a font and save it; one where ``change`` did nothing stays as it is. ``before`` holds
    the bytes of the file before (for Undo) when the font is saved over it.
    """

    def failed(text: str) -> Json:
        return {"status": "failed", "messages": [text], "out_file": ""}

    try:
        original = path.read_bytes()
        font = Font(path, recalc_timestamp=stamp)
    except Exception as e:  # noqa: BLE001 - reported for the font
        return failed(f"The font can't be read: {e}")
    try:
        done = change(font)
        if not done:
            return {"status": "unchanged", "messages": [], "out_file": ""}
        jobs.step("Saving…")
        out_file = save_font(font, options)
    except Exception as e:  # noqa: BLE001 - as above
        return failed(str(e))
    finally:
        font.close()
    report: Json = {"status": "saved", "messages": done, "out_file": str(out_file)}
    if Path(out_file).resolve() == path.resolve():
        report["before"] = original
    return report


def copy_features(
    path: Path, copies: list[Json], remove_old: bool, options: SaveOptions, stamp: bool = False
) -> Json:
    """
    Copy features to new tags (``check_copies``) and save the font; a copy whose features the
    font doesn't have, or whose tag it has already, is left out.
    """
    return _change(path, lambda font: _copy(font, copies, remove_old), options, stamp)


def name_features(
    path: Path, names: dict[str, str], options: SaveOptions, stamp: bool = False
) -> Json:
    """Set the names of the stylistic sets and of the character variants a font has."""
    return _change(path, lambda font: _rename(font, names), options, stamp)


def check_names(names: dict[str, str]) -> dict[str, str]:
    """:raises ValueError: If there is no name, or a feature can't have one."""
    if not names:
        raise ValueError("Type the names to change.")
    for tag in names:
        if not is_set(tag) and not _VARIANT.fullmatch(tag):
            raise ValueError(f"{tag} can't have a name: only ss01-ss20 and cv01-cv99 can.")
    return {tag: name.strip() for tag, name in sorted(names.items())}


def add_to_languages(
    path: Path, keys: list[str], options: SaveOptions, stamp: bool = False
) -> Json:
    """Give some languages ("latn/ESP") the features of their script they are without."""
    return _change(path, lambda font: _add_languages(font, set(keys)), options, stamp)
