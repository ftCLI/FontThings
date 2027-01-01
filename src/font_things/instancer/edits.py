"""
What waits for Write in the axes and the named instances of the variable fonts of a family
(the pages of the tool Variable fonts): the names of the values of the axes and their order,
which go into STAT, and the named instances added, removed or named again, which go into fvar.

The role of an axis and the class of a value of a custom weight or width axis are not in the font:
they stay in ``axis_names.json`` and only change the names composed.
"""

import copy
import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field, replace
from typing import Any

from fontTools.otlLib.builder import buildStatTable
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._f_v_a_r import NamedInstance as FvarInstance

from font_things.instancer import names
from font_things.instancer.files import SEP, InstanceEntry
from font_things.instancer.names import Axis, AxisEdit, AxisValue, ValueEdit, VariableFont, same

Json = dict[str, Any]


@dataclass
class FamilyEdits:
    """The changes of a family that wait."""

    axes: dict[str, AxisEdit] = field(default_factory=dict)
    #: The named instances added, removed or named again (``fvar`` of each entry).
    instances: list[InstanceEntry] = field(default_factory=list)

    def entry(self, at: dict[str, float]) -> InstanceEntry | None:
        return next((e for e in self.instances if same_location(e.at, at)), None)

    def copy(self) -> "FamilyEdits":
        return copy.deepcopy(self)

    def empty(self) -> bool:
        return not self.instances and not any(
            e.role or e.order is not None or e.values for e in self.axes.values()
        )


def same_location(a: dict[str, float], b: dict[str, float]) -> bool:
    return a.keys() == b.keys() and all(same(a[t], b[t]) for t in a)


def key_of(at: dict[str, float]) -> str:
    return ";".join(f"{t}={at[t]:g}" for t in sorted(at))


def _location(vf: VariableFont, at: dict[str, float]) -> dict[str, float]:
    return vf.location(at)


def _in_stat(vf: VariableFont, tag: str, value: float) -> AxisValue | None:
    axis = vf.axis(tag)
    return axis.named(value) if axis is not None else None


def _value_waits(vf: VariableFont, tag: str, e: ValueEdit) -> bool:
    """Whether a value edited changes STAT of a font (its class and the role never do)."""
    if vf.axis(tag) is None:
        return False
    now = _in_stat(vf, tag, e.value)
    if e.removed:
        return now is not None
    if now is None:
        return bool(e.name)
    return (
        (e.name is not None and e.name != now.name)
        or (e.elidable is not None and e.elidable != now.elidable)
        or (e.linked is not None and (now.linked is None or not same(e.linked, now.linked)))
    )


def _instance_now(vf: VariableFont, at: dict[str, float]) -> names.NamedInstance | None:
    loc = _location(vf, at)
    return next((i for i in vf.instances if same_location(_location(vf, i.at), loc)), None)


Change = tuple[str, str | None, str | None]


def changes(vf: VariableFont, edits: FamilyEdits) -> list[Change]:
    """What a write would change in a font: (what, now, after); empty when nothing."""
    out: list[Change] = []
    axes = names.with_edits(vf, edits.axes)
    for tag, edit in edits.axes.items():
        axis = vf.axis(tag)
        if axis is None:
            continue
        for e in edit.values:
            if not _value_waits(vf, tag, e):
                continue
            now = axis.named(e.value)
            what = f"{axis.name} {e.value:g}"
            if e.removed:
                out.append((what, now.name if now else None, "No name"))
            elif now is None:
                out.append((what, None, e.name))
            elif e.name is not None and e.name != now.name:
                out.append((what, now.name, e.name))
            else:
                out.append((f"{what} left out of the names", str(now.elidable), str(e.elidable)))
        if edit.order is not None and edit.order != axis.order:
            out.append(
                (f"Place of the word of {axis.name}", _place(axis.order), _place(edit.order))
            )
    for entry in edits.instances:
        inst = _instance_now(vf, entry.at)
        composed = names.instance_names(vf, axes, entry.at)
        where = ", ".join(f"{t} {v:g}" for t, v in vf.location(entry.at).items())
        if entry.fvar == "add" and inst is None and composed.complete:
            out.append((f"Named instance at {where}", None, composed.style))
        elif entry.fvar == "remove" and inst is not None:
            out.append((f"Named instance at {where}", inst.style, "Removed"))
        elif (
            entry.fvar == "rename"
            and inst is not None
            and composed.complete
            and (inst.style, inst.postscript) != (composed.style, composed.postscript)
        ):
            out.append((f"Named instance at {where}", inst.style, composed.style))
    return out


def _place(order: int | None) -> str | None:
    return None if order is None else f"Word {order + 1}"


def said(found: list[Change]) -> list[str]:
    """The changes in words, for the log."""
    return [f"{what}: {now or 'none'} → {after or 'none'}" for what, now, after in found]


def _value_json(axis: Axis, base: Axis, edit: AxisEdit | None) -> list[Json]:
    """The values of an axis with what changed of each, removed ones included."""
    edits = {f"{e.value:g}": e for e in edit.values} if edit else {}
    out: list[Json] = []
    seen: set[str] = set()
    for v in axis.values:
        key = f"{v.value:g}"
        seen.add(key)
        was = base.named(v.value)
        change = ""
        if key in edits:
            if was is None:
                change = "new"
            elif was.name != v.name:
                change = "renamed"
            elif (was.elidable, was.cls, was.linked) != (v.elidable, v.cls, v.linked):
                change = "changed"
        out.append(
            {
                "value": v.value,
                "name": v.name,
                "elidable": v.elidable,
                "cls": v.cls,
                "linked": v.linked,
                "change": change,
                "was": was.name if was is not None and change == "renamed" else None,
            }
        )
    for key, e in edits.items():
        was = base.named(e.value)
        if e.removed and was is not None and key not in seen:
            out.append(
                {
                    "value": was.value,
                    "name": was.name,
                    "elidable": was.elidable,
                    "cls": was.cls,
                    "linked": was.linked,
                    "change": "removed",
                    "was": None,
                }
            )
    return sorted(out, key=lambda v: v["value"])


def family_json(
    fonts: Sequence[tuple[int, VariableFont]], edits: FamilyEdits, key: str | None = None
) -> Json:
    """
    What the page shows of a group of families (``key``, its first): its axes with their names,
    its named instances (named as in its upright font, the first; each font has its own names in
    ``fonts``).
    """
    key = key if key is not None else fonts[0][1].id
    fonts = upright_first(fonts, key)
    first = fonts[0][1]
    axes = names.with_edits(first, edits.axes)
    axes_json = [
        {
            "tag": a.tag,
            "name": a.name,
            "min": a.minimum,
            "default": a.default,
            "max": a.maximum,
            "role": a.role,
            "order": a.order,
            "role_changed": bool(edits.axes.get(a.tag) and edits.axes[a.tag].role),
            "values": _value_json(a, base, edits.axes.get(a.tag)),
        }
        for a, base in zip(axes, first.axes, strict=True)
    ]
    found: list[Json] = []

    def add(at: dict[str, float], origin: str) -> None:
        loc = _location(first, at)
        if any(same_location(i["at"], loc) for i in found):
            return
        entry = edits.entry(loc)
        if origin == "added" and (entry is None or entry.fvar != "add"):
            return
        per_font = []
        for font_id, vf in fonts:
            now = _instance_now(vf, loc)
            fresh = names.instance_names(vf, names.with_edits(vf, edits.axes), loc)
            per_font.append(
                {
                    "id": font_id,
                    "has": now is not None,
                    "style": now.style if now else None,
                    "postscript": now.postscript if now else None,
                    "fresh_style": fresh.style,
                    "fresh_postscript": fresh.postscript,
                }
            )
        fresh = names.instance_names(first, axes, loc)
        now = _instance_now(first, loc)
        found.append(
            {
                "key": key_of(loc),
                "at": loc,
                "origin": origin,
                "change": entry.fvar if entry is not None and entry.fvar else "",
                "style": now.style if now else None,
                "postscript": now.postscript if now else None,
                "fresh_style": fresh.style,
                "fresh_postscript": fresh.postscript,
                "missing": [{"tag": t, "value": v} for t, v in fresh.missing],
                "problems": list(fresh.problems),
                "fonts": per_font,
            }
        )

    for _, vf in fonts:
        for i in vf.instances:
            add(i.at, "fvar")
    for e in edits.instances:
        add(e.at, "added")
    tags = [a.tag for a in first.axes]
    found.sort(key=lambda i: [i["at"][t] for t in tags])
    return {
        "family": key,
        "title": family_in(key),
        "alone": len(fonts) == 1 and _FILE.search(key) is not None,
        "families": list(dict.fromkeys([key] + [vf.id for _, vf in fonts])),
        "tags": list(tags_of(first)),
        "fonts": [i for i, _ in fonts],
        "axes": axes_json,
        "order": [a.tag for a in sorted(axes, key=_rank)],
        "instances": found,
        "waiting": [i for i, vf in fonts if changes(vf, edits)],
    }


def _rank(axis: Axis) -> tuple[int, int]:
    if axis.order is not None:
        return (0, axis.order)
    return (1, names.FALLBACK_ORDER.index(axis.role) if axis.role in names.FALLBACK_ORDER else 9)


# Writing -------------------------------------------------------------------------------------


def name_id(font: TTFont, text: str) -> int:
    """The name ID of a text, one the font has (256 and over) or a new one, on its platforms."""
    table = font["name"]
    mac = any(r.platformID == 1 for r in table.names)
    found = table.addMultilingualName({"en": text}, ttFont=font, mac=mac, minNameID=255)
    return int(found)


def _stat_changes(vf: VariableFont, edits: FamilyEdits) -> bool:
    for tag, edit in edits.axes.items():
        axis = vf.axis(tag)
        if axis is None:
            continue
        if edit.order is not None and edit.order != axis.order:
            return True
        if any(_value_waits(vf, tag, e) for e in edit.values):
            return True
    return False


def _stat_value(v: Any) -> Json:
    """A value of STAT (format 1, 2 or 3) as it is, for ``buildStatTable``."""
    value: Json = {"name": v.ValueNameID, "flags": v.Flags}
    if v.Format == 2:
        return value | {
            "nominalValue": v.NominalValue,
            "rangeMinValue": v.RangeMinValue,
            "rangeMaxValue": v.RangeMaxValue,
        }
    value["value"] = v.Value
    if v.Format == 3:
        value["linkedValue"] = v.LinkedValue
    return value


def _write_stat(font: TTFont, vf: VariableFont, axes: Sequence[Axis]) -> None:
    """
    STAT made again with the names of ``axes``: format 1, or 3 with a linked value. An axis that
    only STAT has (``ital`` of a font whose italic is another file) stays as it is.
    """
    ranges: dict[tuple[str, float], tuple[float, float]] = {}
    others: list[Json] = []
    only_stat: dict[str, Json] = {}
    places: list[str] = []
    elided = 2
    if "STAT" in font:
        stat = font["STAT"].table
        tags = [a.AxisTag for a in stat.DesignAxisRecord.Axis] if stat.DesignAxisRecord else []
        if getattr(stat, "ElidedFallbackNameID", None):
            elided = stat.ElidedFallbackNameID
        if tags:
            design = stat.DesignAxisRecord.Axis
            places = [a.AxisTag for a in sorted(design, key=lambda a: a.AxisOrdering)]
            only_stat = {
                a.AxisTag: {"tag": a.AxisTag, "name": a.AxisNameID, "values": []}
                for a in design
                if vf.axis(a.AxisTag) is None
            }
        records = stat.AxisValueArray.AxisValue if stat.AxisValueArray else []
        for v in records:
            if v.Format != 4 and v.AxisIndex < len(tags) and tags[v.AxisIndex] in only_stat:
                only_stat[tags[v.AxisIndex]]["values"].append(_stat_value(v))
            elif v.Format == 2 and v.AxisIndex < len(tags):
                ranges[tags[v.AxisIndex], float(v.NominalValue)] = (
                    float(v.RangeMinValue),
                    float(v.RangeMaxValue),
                )
            elif v.Format == 4:
                # A location of several axes stays as it is.
                others.append(
                    {
                        "name": str(font["name"].getDebugName(v.ValueNameID) or ""),
                        "location": {tags[r.AxisIndex]: r.Value for r in v.AxisValueRecord},
                        "flags": v.Flags,
                    }
                )
    ordered = sorted(axes, key=_rank)
    records_json = []
    for k, a in enumerate(ordered):
        values = []
        for v in a.values:
            value: Json = {"name": v.name, "flags": 2 if v.elidable else 0}
            if (a.tag, v.value) in ranges:
                lo, hi = ranges[a.tag, v.value]
                value |= {"nominalValue": v.value, "rangeMinValue": lo, "rangeMaxValue": hi}
            else:
                value["value"] = v.value
                if v.linked is not None:
                    value["linkedValue"] = v.linked
            values.append(value)
        records_json.append(
            {"tag": a.tag, "name": a.name, "ordering": a.order if a.order is not None else k}
            | {"values": values}
        )
    if only_stat:
        # They keep their place among the words; the others take, in their order, the places left.
        rest = iter(records_json)
        records_json = [only_stat[t] if t in only_stat else next(rest) for t in places]
        records_json += rest
        for k, record in enumerate(records_json):
            record["ordering"] = k
    buildStatTable(
        font,
        records_json,
        locations=others or None,
        elidedFallbackName=elided,
        macNames=any(r.platformID == 1 for r in font["name"].names),
    )


def apply(font: TTFont, edits: FamilyEdits, messages: list[str]) -> bool:
    """Put the changes of a family into one of its variable fonts; whether it changed."""
    vf = names.read(font)
    found = changes(vf, edits)
    if not found:
        return False
    axes = names.with_edits(vf, edits.axes)
    if _stat_changes(vf, edits):
        _write_stat(font, vf, axes)
    fvar = font["fvar"]
    tags = [a.axisTag for a in fvar.axes]

    def where(instance: FvarInstance) -> dict[str, float]:
        return {t: float(instance.coordinates.get(t, 0)) for t in tags}

    for entry in edits.instances:
        loc = vf.location(entry.at)
        index = next(
            (k for k, i in enumerate(fvar.instances) if same_location(where(i), loc)), None
        )
        composed = names.instance_names(vf, axes, loc)
        if entry.fvar == "remove" and index is not None:
            del fvar.instances[index]
        elif entry.fvar == "rename" and index is not None and composed.complete:
            instance = fvar.instances[index]
            instance.subfamilyNameID = name_id(font, composed.style)
            instance.postscriptNameID = name_id(font, composed.postscript)
        elif entry.fvar == "add" and index is None and composed.complete:
            instance = FvarInstance()
            instance.coordinates = loc
            instance.flags = 0
            instance.subfamilyNameID = name_id(font, composed.style)
            instance.postscriptNameID = name_id(font, composed.postscript)
            point = [loc[t] for t in tags]
            at = next(
                (k for k, i in enumerate(fvar.instances) if [where(i)[t] for t in tags] > point),
                len(fvar.instances),
            )
            fvar.instances.insert(at, instance)
    font["name"].removeUnusedNames(font)
    messages.extend(said(found))
    return True


def kept_in_file(edits: FamilyEdits) -> FamilyEdits:
    """What stays of the edits once written: the roles and the classes, which no table keeps."""
    kept = FamilyEdits()
    for tag, edit in edits.axes.items():
        values = [ValueEdit(e.value, cls=e.cls) for e in edit.values if e.cls and not e.removed]
        if edit.role or values:
            kept.axes[tag] = AxisEdit(role=edit.role, values=values)
    return kept


#: The words that end the family of the italic fonts of a family that has its own for them.
SLOPE_WORDS = ("Italic", "Oblique", "Slanted", "Slant")


def tags_of(vf: VariableFont) -> tuple[str, ...]:
    return tuple(sorted(a.tag for a in vf.axes))


#: Between the family, its axes and its file in the name of a group.
_FILE = re.compile(SEP + r".*\.(ttf|otf|woff2?)$", re.IGNORECASE)


def told_apart(
    read: Sequence[tuple[int, VariableFont, str]], chosen: Sequence[Sequence[str]] = ()
) -> list[tuple[int, VariableFont]]:
    """
    The fonts (each with its file) with the name that groups them (``told``): the family, with the
    axes where the fonts of a family have different ones ("Acme · wght, wdth"), or their limits
    where only these differ, and with the file where it is worked on alone (one of ``chosen``).
    """

    def design(vf: VariableFont) -> tuple[tuple[str, float, float], ...]:
        return tuple(sorted((a.tag, a.minimum, a.maximum) for a in vf.axes))

    designs: dict[str, list[tuple[tuple[str, float, float], ...]]] = {}
    for _, vf, _ in read:
        if design(vf) not in (known := designs.setdefault(vf.family, [])):
            known.append(design(vf))
    alone = {f for g in chosen for f in g}
    out: list[tuple[int, VariableFont]] = []
    for i, vf, file in read:
        told = vf.family
        mine, others = design(vf), designs[vf.family]
        if len(others) > 1:
            same_tags = [o for o in others if [t for t, _, _ in o] == [t for t, _, _ in mine]]
            limits = len(same_tags) > 1
            # In the order of the first font: two of a group can have their axes in another one.
            first = next(v for _, v, _ in read if v.family == vf.family and design(v) == mine)
            axes = (f"{a.tag} {a.minimum:g}–{a.maximum:g}" if limits else a.tag for a in first.axes)
            told += SEP + ", ".join(axes)
        if f"{told}{SEP}{file}" in alone:
            told += SEP + file
        out.append((i, replace(vf, told=told)))
    return out


def resolved(
    families: Sequence[str], fonts: Sequence[tuple[int, VariableFont, str]]
) -> list[list[str]]:
    """
    A group of ``axis_names.json`` or ``instances.json`` with the names its fonts have now
    (``fonts`` as in :func:`told_apart`). The name of a group says its axes only while the folder
    has other fonts of its family, and these come and go: "Acme · wght, wdth" is "Acme" without
    them, and "Acme" is each of its groups with them. Fonts with other axes are never in one
    group: one list each. A family the folder doesn't have stays as it is.
    """
    now = [(vf, file) for (_, vf), (_, _, file) in zip(told_apart(fonts), fonts, strict=True)]
    found: dict[tuple[str, ...], list[str]] = {}
    absent: list[str] = []
    for name in families:
        family, *rest = name.split(SEP)
        file = rest.pop() if _FILE.search(name) else None
        mine = [(vf, f) for vf, f in now if name == (vf.id if file is None else vf.id + SEP + f)]
        if not mine:
            tags = tuple(sorted(p.split(" ")[0] for p in rest[0].split(", "))) if rest else None
            mine = [
                (vf, f)
                for vf, f in now
                if vf.family == family and file in (None, f) and tags in (None, tags_of(vf))
            ]
        for vf, f in mine:
            ids = found.setdefault(tags_of(vf), [])
            new = vf.id if file is None else vf.id + SEP + f
            if new not in ids:
                ids.append(new)
        if not mine:
            absent.append(name)
    out = list(found.values()) or [[]]
    out[0] += absent
    return out


def family_in(key: str) -> str:
    """The family in the name of a group."""
    return key.split(SEP)[0]


def group_keys(
    read: Iterable[tuple[int, VariableFont]], chosen: Sequence[Sequence[str]] = ()
) -> dict[str, str]:
    """
    The group of each family, by its first family. The groups chosen by hand come first; then a
    family that is another one with a slope word at its end ("Exposure VAR Italic") and the same
    axes is in the group of that one: their fonts take the same named instances.
    """
    tags: dict[str, tuple[str, ...]] = {}
    for _, vf in read:
        tags.setdefault(vf.id, tags_of(vf))
    keys: dict[str, str] = {}
    for family in tags:
        group = next((g for g in chosen if family in g), None)
        if group is not None:
            keys[family] = group[0]
            continue
        keys[family] = family
        for word in SLOPE_WORDS:
            own, _, rest = family.partition(SEP)
            if not own.endswith(f" {word}"):
                continue
            base = own[: -len(word) - 1].rstrip() + (SEP + rest if rest else "")
            if tags.get(base) == tags[family] and not any(base in g for g in chosen):
                keys[family] = base
                break
    return keys


def families(
    read: Iterable[tuple[int, VariableFont]], chosen: Sequence[Sequence[str]] = ()
) -> dict[str, list[tuple[int, VariableFont]]]:
    """The variable fonts by group of families (:func:`group_keys`), in the order of the folder."""
    fonts = list(read)
    keys = group_keys(fonts, chosen)
    out: dict[str, list[tuple[int, VariableFont]]] = {}
    for font_id, vf in fonts:
        out.setdefault(keys[vf.id], []).append((font_id, vf))
    return out


def upright_first(
    fonts: Sequence[tuple[int, VariableFont]], key: str
) -> list[tuple[int, VariableFont]]:
    """The fonts of a group with the upright one of its first family first."""
    return sorted(fonts, key=lambda f: (f[1].italic, f[1].id != key))
