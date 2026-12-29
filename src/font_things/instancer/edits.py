"""
What waits for Write in the axes and the named instances of the variable fonts of a family
(Names and style › Axes and instances): the names of the values of the axes and their order,
which go into STAT, and the named instances added, removed or named again, which go into fvar.

The role of an axis and the class of a value of a custom weight or width axis are not in the font:
they stay in ``axis_names.json`` and only change the names composed.
"""

import copy
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Any

from fontTools.otlLib.builder import buildStatTable
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._f_v_a_r import NamedInstance as FvarInstance

from font_things.instancer import names
from font_things.instancer.files import InstanceEntry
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
    key = key if key is not None else fonts[0][1].family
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
        "families": list(dict.fromkeys([key] + [vf.family for _, vf in fonts])),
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


def _name_id(font: TTFont, text: str) -> int:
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


def _write_stat(font: TTFont, vf: VariableFont, axes: Sequence[Axis]) -> None:
    """STAT made again with the names of ``axes``: format 1, or 3 with a linked value."""
    ranges: dict[tuple[str, float], tuple[float, float]] = {}
    others: list[Json] = []
    elided = 2
    if "STAT" in font:
        stat = font["STAT"].table
        tags = [a.AxisTag for a in stat.DesignAxisRecord.Axis] if stat.DesignAxisRecord else []
        if getattr(stat, "ElidedFallbackNameID", None):
            elided = stat.ElidedFallbackNameID
        records = stat.AxisValueArray.AxisValue if stat.AxisValueArray else []
        for v in records:
            if v.Format == 2 and v.AxisIndex < len(tags):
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
            instance.subfamilyNameID = _name_id(font, composed.style)
            instance.postscriptNameID = _name_id(font, composed.postscript)
        elif entry.fvar == "add" and index is None and composed.complete:
            instance = FvarInstance()
            instance.coordinates = loc
            instance.flags = 0
            instance.subfamilyNameID = _name_id(font, composed.style)
            instance.postscriptNameID = _name_id(font, composed.postscript)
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
        tags.setdefault(vf.family, tags_of(vf))
    keys: dict[str, str] = {}
    for family in tags:
        group = next((g for g in chosen if family in g), None)
        if group is not None:
            keys[family] = group[0]
            continue
        keys[family] = family
        for word in SLOPE_WORDS:
            if not family.endswith(f" {word}"):
                continue
            base = family[: -len(word) - 1].rstrip()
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
        out.setdefault(keys[vf.family], []).append((font_id, vf))
    return out


def upright_first(
    fonts: Sequence[tuple[int, VariableFont]], key: str
) -> list[tuple[int, VariableFont]]:
    """The fonts of a group with the upright one of its first family first."""
    return sorted(fonts, key=lambda f: (f[1].italic, f[1].family != key))
