"""
What Save puts in a variable font: the names of the values of its axes and the order of their words
(STAT), its named instances (fvar).

The page gives only what changed, so that a font keeps what nobody touched: its other records of
STAT (the axis ``ital`` of a font without it in fvar, the ranges, the linked values) and the
instances that only it has.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal, Self

from fontTools.otlLib.builder import buildStatTable
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables
from fontTools.ttLib.tables._f_v_a_r import NamedInstance

from font_things.variable.names import name_id, postscript_name, same, same_place

ELIDABLE = 2
NO_NAME = 0xFFFF


@dataclass(frozen=True)
class ValueChange:
    value: float
    #: None: the value has no name any more.
    name: str | None
    elidable: bool


@dataclass(frozen=True)
class InstanceChange:
    kind: Literal["add", "remove", "rename"]
    at: dict[str, float]
    #: Its name in each font, by id: "Bold" in the upright one, "Bold Italic" in the other.
    styles: dict[int, str]


@dataclass(frozen=True)
class Changes:
    values: dict[str, list[ValueChange]] = field(default_factory=dict)
    #: The axes in the order of their words; None when it stays.
    order: list[str] | None = None
    instances: list[InstanceChange] = field(default_factory=list)

    @classmethod
    def from_json(cls, raw: Mapping[str, Any]) -> Self:
        return cls(
            values={
                tag: [
                    ValueChange(float(v["value"]), v["name"], bool(v["elidable"])) for v in values
                ]
                for tag, values in raw["values"].items()
            },
            order=raw["order"],
            instances=[
                InstanceChange(
                    i["kind"],
                    {t: float(v) for t, v in i["at"].items()},
                    {int(k): style for k, style in i["styles"].items()},
                )
                for i in raw["instances"]
            ],
        )


def apply(font: TTFont, changes: Changes, font_id: int, family: str) -> None:
    """Put the changes in a variable font; ``family`` is the one of its PostScript names."""
    if any(changes.values.values()) or changes.order is not None:
        _stat(font, changes)
    _fvar(font, changes.instances, font_id, family)
    font["name"].removeUnusedNames(font)


def _axis_records(font: TTFont) -> dict[str, tuple[int, Any]]:
    """The axes of STAT by tag, with their index. Those of fvar that STAT lacks are added."""
    if "STAT" not in font or not font["STAT"].table.DesignAxisRecord:
        name = font["name"]
        axes = [
            {"tag": a.axisTag, "name": name.getDebugName(a.axisNameID) or a.axisTag, "values": []}
            for a in font["fvar"].axes
        ]
        buildStatTable(
            font, axes, macNames=any(r.platformID == 1 for r in name.names), elidedFallbackName=2
        )
    stat = font["STAT"].table
    records = stat.DesignAxisRecord.Axis
    for a in font["fvar"].axes:
        if all(r.AxisTag != a.axisTag for r in records):
            record = otTables.AxisRecord()
            record.AxisTag, record.AxisNameID = a.axisTag, a.axisNameID
            record.AxisOrdering = max((r.AxisOrdering for r in records), default=-1) + 1
            records.append(record)
    stat.DesignAxisCount = len(records)
    return {r.AxisTag: (i, r) for i, r in enumerate(records)}


def _stat(font: TTFont, changes: Changes) -> None:
    axes = _axis_records(font)
    stat = font["STAT"].table
    if stat.AxisValueArray is None:
        stat.AxisValueArray = otTables.AxisValueArray()
        stat.AxisValueArray.AxisValue = []
    values = stat.AxisValueArray.AxisValue
    for tag, edits in changes.values.items():
        if tag not in axes:
            continue
        index = axes[tag][0]
        for e in edits:
            found = [
                v
                for v in values
                if v.Format != 4
                and v.AxisIndex == index
                and same(v.NominalValue if v.Format == 2 else v.Value, e.value)
            ]
            if e.name is None:
                values[:] = [v for v in values if v not in found]
                continue
            if not found:
                value = otTables.AxisValue()
                value.Format, value.AxisIndex, value.Flags = 1, index, 0
                value.Value, value.ValueNameID = e.value, None
                found = [value]
                # After the others of its axis that come before it.
                after = [
                    k
                    for k, v in enumerate(values)
                    if v.Format != 4
                    and v.AxisIndex == index
                    and (v.NominalValue if v.Format == 2 else v.Value) < e.value
                ]
                values.insert(after[-1] + 1 if after else len(values), value)
            for v in found:
                v.Flags = v.Flags | ELIDABLE if e.elidable else v.Flags & ~ELIDABLE
                if v.ValueNameID is None or font["name"].getDebugName(v.ValueNameID) != e.name:
                    v.ValueNameID = name_id(font, e.name)
    stat.AxisValueCount = len(values)
    if not values:
        stat.AxisValueArray = None
    if changes.order is not None:
        _order(font, [axes[t][1] for t in changes.order if t in axes])


def _order(font: TTFont, wanted: Sequence[Any]) -> None:
    """The words in this order, in the places these axes have: an axis of STAT alone keeps its."""
    records = font["STAT"].table.DesignAxisRecord.Axis
    now = sorted(records, key=lambda r: r.AxisOrdering)
    queue = iter(wanted)
    for place, record in enumerate([next(queue) if r in wanted else r for r in now]):
        record.AxisOrdering = place


def _fvar(font: TTFont, edits: Sequence[InstanceChange], font_id: int, family: str) -> None:
    fvar = font["fvar"]
    axes = fvar.axes
    # A font whose instances have no PostScript name gets none for the new ones either.
    with_postscript = not fvar.instances or any(
        i.postscriptNameID != NO_NAME for i in fvar.instances
    )

    def place(instance: Any) -> dict[str, float]:
        return {a.axisTag: instance.coordinates.get(a.axisTag, a.defaultValue) for a in axes}

    def call(instance: Any, style: str) -> None:
        instance.subfamilyNameID = name_id(font, style)
        instance.postscriptNameID = (
            name_id(font, postscript_name(family, style)) if with_postscript else NO_NAME
        )

    for e in edits:
        at = {a.axisTag: e.at.get(a.axisTag, a.defaultValue) for a in axes}
        found = [i for i in fvar.instances if same_place(place(i), at)]
        if e.kind == "remove":
            fvar.instances = [i for i in fvar.instances if i not in found]
        elif e.kind == "rename":
            for i in found:
                call(i, e.styles[font_id])
        elif not found:
            new = NamedInstance()
            new.flags, new.coordinates = 0, at
            call(new, e.styles[font_id])
            point = list(at.values())
            before = [k for k, i in enumerate(fvar.instances) if list(place(i).values()) > point]
            fvar.instances.insert(before[0] if before else len(fvar.instances), new)
