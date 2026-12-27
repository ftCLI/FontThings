"""
Fonts › Features: what each feature of a font does, to look at.

Every feature, of ``GSUB`` and of ``GPOS``, shows some texts it changes in that font: characters,
ligatures, contexts, pairs. Each is shaped with HarfBuzz without and with the feature, and kept only
if its glyphs, or their places, are others. A text typed is shaped with several features on.
"""

from typing import Any

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen

from font_things import features
from font_things.glyphs import GlyphFont, Location, subtables

Json = dict[str, Any]
System = features.System

#: The features an application applies by itself (HarfBuzz does, as the browsers).
AUTOMATIC = {
    *("abvm", "blwm", "calt", "ccmp", "clig", "curs", "dist", "fin2", "fin3", "fina", "init"),
    *("isol", "kern", "liga", "locl", "mark", "med2", "medi", "mkmk", "rclt", "rlig", "rvrn"),
}
#: The forms of a letter by its place in the word: a joiner stands for the letters around.
_JOINED = {"init": "{}\u200d", "medi": "\u200d{}\u200d", "fina": "\u200d{}"}
#: How many bases and marks are tried together, and the letters tried in pairs.
_BASES, _MARKS, _LETTERS = 24, 24, 60
_SIGNS = ".,:;-'\"’”"


def _hb_font(f: GlyphFont, location: Location) -> Any:
    font = hb.Font(f.hb_face)
    if location:
        font.set_variations(location)
    return font


def _system(key: str) -> System:
    """The tags of a language ("latn/ROM"); none is the default."""
    if not key:
        return None
    script, language = key.split("/")
    return script.ljust(4), language.ljust(4)


def _language(system: System) -> Json | None:
    if system is None:
        return None
    script, language = system
    return {
        "key": f"{script.strip()}/{language.strip()}",
        "script": hb.ot_tag_to_script(script) or "",
        "code": hb.ot_tag_to_language(language) or "",
    }


def listing(f: GlyphFont) -> Json:
    """The features of a font, with the names it gives them, and the languages it knows."""
    found: dict[str, Json] = {}
    systems: set[tuple[str, str]] = set()
    for table in ("GSUB", "GPOS"):
        records = features.records(f.font, table)
        for record in records:
            tag = str(record.FeatureTag)
            entry = found.setdefault(
                tag, {"tag": tag, "name": "", "tables": [], "auto": tag in AUTOMATIC}
            )
            if table not in entry["tables"]:
                entry["tables"].append(table)
            name_id = features._name_id(record.Feature.FeatureParams)
            if name_id and not entry["name"]:
                entry["name"] = f.font["name"].getDebugName(name_id) or ""
        scripts = f.font[table].table.ScriptList if records else None
        for script in scripts.ScriptRecord if scripts else ():
            for language in script.Script.LangSysRecord:
                systems.add((str(script.ScriptTag), str(language.LangSysTag)))
    return {
        "features": [found[tag] for tag in sorted(found)],
        "languages": [_language(system) for system in sorted(systems)],
    }


def _coverages(f: GlyphFont, tag: str) -> list[tuple[str, Any]]:
    """The subtables of the lookups of a feature of ``GPOS``, with their kind."""
    table = f.font["GPOS"].table if "GPOS" in f.font else None
    if table is None or table.LookupList is None:
        return []
    indices = {
        i
        for record in features.records(f.font, "GPOS")
        if record.FeatureTag == tag
        for i in record.Feature.LookupListIndex
    }
    return [
        (type(subtable).__name__, subtable)
        for i in sorted(indices)
        for subtable in subtables(table.LookupList.Lookup[i])
    ]


def _position_texts(f: GlyphFont, tag: str) -> list[str]:
    """What to try for a feature that moves the glyphs: letters in pairs, or with their marks."""

    def characters(glyphs: Any, most: int) -> list[str]:
        coded = {chr(min(f.codes[g])) for g in glyphs if f.codes.get(g)}
        return sorted(coded, key=features._plain_first)[:most]

    texts: list[str] = []
    for kind, subtable in _coverages(f, tag):
        if kind == "MarkBasePos":
            marks = characters(subtable.MarkCoverage.glyphs, _MARKS)
            bases = characters(subtable.BaseCoverage.glyphs, _BASES)
            texts += [base + mark for mark in marks for base in bases]
        elif kind == "MarkMarkPos":
            marks = characters(subtable.Mark1Coverage.glyphs, _MARKS)
            under = characters(subtable.Mark2Coverage.glyphs, _MARKS)
            texts += [f"o{a}{b}" for a in under for b in marks]
        elif kind == "PairPos":
            left = characters(subtable.Coverage.glyphs, _LETTERS)
            plain = [c for c in map(chr, range(33, 127)) if c.isalpha()] + list(_SIGNS)
            right = [c for c in plain if f.has(c)] or left
            texts += [a + b for a in left if a.isalpha() or a in _SIGNS for b in right]
        elif kind == "SinglePos":
            texts += [c + c for c in characters(subtable.Coverage.glyphs, _LETTERS)]
    return list(dict.fromkeys(texts))


def _places(buffer: Any) -> list[tuple[int, int, int, int]]:
    return [
        (info.codepoint, at.x_advance, at.x_offset, at.y_offset)
        for info, at in zip(buffer.glyph_infos, buffer.glyph_positions, strict=True)
    ]


def _changed(f: GlyphFont, tag: str) -> list[tuple[str, System, int]]:
    """The texts a feature changes, the language it needs, and how much wider they get."""
    if tag in f.kept:
        return f.kept[tag]
    font = _hb_font(f, {})
    found: list[tuple[str, System, int]] = []
    if tag in _JOINED:
        texts = [t for t in features._texts(f.font, f.codes, [tag]) if len(t) == 1]
        for text in (_JOINED[tag].format(t) for t in texts):
            off, on = (features._shape(font, text, [tag], v, None) for v in (False, True))
            if _places(off) != _places(on):
                found.append((text, None, 0))
    elif features.records(f.font, "GSUB"):
        for (_, system), changed in features._changed(f.font, font, f.codes, [tag]).items():
            found += [(text, system, 0) for text in changed]
    moved = []
    for text in _position_texts(f, tag):
        off, on = (features._shape(font, text, [tag], v, None) for v in (False, True))
        a, b = _places(off), _places(on)
        if a != b:
            wider = sum(p[1] for p in b) - sum(p[1] for p in a)
            moved.append((text, None, wider))
    if tag == "kern":
        # The pairs of letters first, and of these the strongest: they show it best.
        moved.sort(key=lambda m: (not m[0].isalpha(), -abs(m[2])))
    f.kept[tag] = found + moved
    return f.kept[tag]


def _draw(font: Any, text: str, on: dict[str, bool], system: System) -> Json:
    buffer = hb.Buffer()
    buffer.add_str(text)
    buffer.guess_segment_properties()
    if system is not None:
        buffer.set_script_from_ot_tag(system[0])
        buffer.set_language_from_ot_tag(system[1])
    hb.shape(font, buffer, on)
    drawn, x = [], 0
    for info, at in zip(buffer.glyph_infos, buffer.glyph_positions, strict=True):
        pen = SVGPathPen(None)
        font.draw_glyph_with_pen(info.codepoint, pen)
        drawn.append([pen.getCommands(), x + at.x_offset, at.y_offset])
        x += at.x_advance
    ids = [info.codepoint for info in buffer.glyph_infos]
    return {"glyphs": drawn, "ids": ids, "width": x, "upm": font.face.upem}


def _asked(chosen: dict[str, bool]) -> dict[str, bool]:
    """
    What to ask HarfBuzz for: nothing for what it does by itself. Asked for, a feature goes on every
    glyph, and the initial form of an Arabic letter would be in the middle of a word too.
    """
    return {tag: on for tag, on in chosen.items() if on is not (tag in AUTOMATIC)}


def examples(f: GlyphFont, tag: str, location: Location, most: int) -> Json:
    """Some texts a feature changes, without and with it, and how many there are."""
    changed = _changed(f, tag)
    font = _hb_font(f, location)
    # The languages the feature needs, each once.
    needs = {system for _, system, _ in changed if system}
    without_code = sum(
        any(not f.codes.get(glyph) for glyph in glyphs)
        for glyphs in features.inputs(f.font, tag, contexts=False)
    )
    return {
        "tag": tag,
        "count": len(changed),
        "uncoded": without_code,
        "languages": [_language(system) for system in sorted(needs)],
        "items": [
            {
                "text": text,
                "language": _language(system),
                "wider": wider,
                "before": _draw(font, text, {tag: False}, system),
                "after": _draw(font, text, {tag: True}, system),
            }
            for text, system, wider in changed[:most]
        ],
    }


def text(f: GlyphFont, typed: str, on: list[str], language: str, location: Location) -> Json:
    """
    A text with some features on and the others off, and each feature that changes it there: the
    text without and with that one, the others as they are chosen.
    """
    font, system = _hb_font(f, location), _system(language)
    tags = [entry["tag"] for entry in listing(f)["features"]]
    chosen = {tag: tag in on for tag in tags}
    drawn = _draw(font, typed, _asked(chosen), system)
    changes = {}
    for tag in tags:
        other = _draw(font, typed, _asked({**chosen, tag: not chosen[tag]}), system)
        places = [
            [d["ids"], d["width"], [glyph[1:] for glyph in d["glyphs"]]] for d in (drawn, other)
        ]
        if places[0] != places[1]:
            changes[tag] = {
                "before": other if chosen[tag] else drawn,
                "after": drawn if chosen[tag] else other,
            }
    return {"drawn": drawn, "names": [f.order[i] for i in drawn["ids"]], "changes": changes}
