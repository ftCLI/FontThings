"""
Limited variable fonts: the variable fonts of a group with less of their axes. An axis stays whole,
keeps a range (with its default, which can move in it) or keeps one value, and then it goes.

What is kept is of the group (:class:`~.files.InstancesGroup`: ``limits``), the same for its
upright and italic fonts. :func:`make` makes a new font; the variable font is never changed. The
names keep those of the font; only when the default moves they are made again, from the axis names.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from io import BytesIO
from typing import Any

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import OverlapMode, instantiateVariableFont
from foundrytools_cli.lib.core.font import Font

from font_things.instancer import edits as vf_edits
from font_things.instancer import names
from font_things.instancer.edits import SLOPE_WORDS, FamilyEdits, family_in, upright_first
from font_things.instancer.files import InstancesGroup, Limit
from font_things.instancer.names import AxisValue, Names, VariableFont
from font_things.instancer.static import named, set_names

Json = dict[str, Any]
Location = dict[str, float]


@dataclass(frozen=True)
class Output:
    """A limited variable font to make."""

    font_id: int
    #: What changes of the axes; empty when nothing does.
    limits: dict[str, Limit]
    #: The family of the font, and the one it gets.
    was: str
    family: str
    #: The names of the new default; None when it doesn't move: the font keeps its own.
    names: Names | None
    #: The name of its file, without the extension: "InterText-Italic[wght]".
    file: str
    problems: tuple[str, ...] = ()

    @property
    def title(self) -> str:
        """What it is called while it is made."""
        return self.file

    @property
    def missing(self) -> tuple[tuple[str, float], ...]:
        return self.names.missing if self.names is not None else ()


def _of(vf: VariableFont, group: InstancesGroup) -> tuple[dict[str, Limit], list[str]]:
    """What changes of the axes of a font, and what can't be done with them."""
    found: dict[str, Limit] = {}
    problems: list[str] = []
    for axis in vf.axes:
        limit = group.limits.get(axis.tag)
        if limit is None:
            continue
        lo, hi = max(axis.minimum, limit.minimum), min(axis.maximum, limit.maximum)
        if lo > hi:
            problems.append(
                f"{axis.name} goes from {axis.minimum:g} to {axis.maximum:g} in this font: "
                f"it doesn't have {limit.default:g}"
            )
            continue
        kept = Limit(lo, min(hi, max(lo, limit.default)), hi)
        if (lo, kept.default, hi) != (axis.minimum, axis.default, axis.maximum):
            found[axis.tag] = kept
    if found and all(a.tag in found and found[a.tag].pinned for a in vf.axes):
        problems.append(
            "With one value for every axis it is no variable font: make it in Static fonts"
        )
    return found, problems


def family_of(vf: VariableFont, key: str, group: InstancesGroup) -> str:
    """The family it gets: "Exposure VAR Italic" stays the italic family of the one typed."""
    new = group.limited_name
    if not new:
        return vf.family
    base = family_in(key)
    if vf.family.startswith(f"{base} "):
        return new + vf.family[len(base) :]
    return f"{new} Italic" if vf.family != base and vf.italic else new


def _default_names(
    vf: VariableFont, edits: FamilyEdits, family: str, limits: Mapping[str, Limit]
) -> Names | None:
    at = {a.tag: limits[a.tag].default if a.tag in limits else a.default for a in vf.axes}
    moved = {a.tag for a in vf.axes if not names.same(at[a.tag], a.default)}
    if not moved:
        return None
    axes = []
    for axis in names.with_edits(vf, edits.axes):
        if axis.tag not in moved:
            # The names and the classes of the font say it already.
            cls = vf.weight_class if axis.role == "weight" else vf.width_class
            now = axis.named(at[axis.tag]) or AxisValue(at[axis.tag], axis.name, elidable=True)
            others = [v for v in axis.values if not names.same(v.value, now.value)]
            axis = replace(axis, values=[*others, replace(now, cls=now.cls or cls)])
        axes.append(axis)
    return named(vf, axes, at, family, super_family=True)


def output(
    font_id: int, vf: VariableFont, edits: FamilyEdits, group: InstancesGroup, key: str
) -> Output:
    """What a variable font of a group becomes."""
    limits, problems = _of(vf, group)
    family = family_of(vf, key, group)
    new = _default_names(vf, edits, family, limits)
    if new is not None:
        problems += new.problems
    else:
        problem = names.postscript_name(family, "Regular")[1]
        problems += [problem] if problem else []
    left = sorted(a.tag for a in vf.axes if a.tag not in limits or not limits[a.tag].pinned)
    slope = vf.italic and family.split(" ")[-1] not in SLOPE_WORDS
    return Output(
        font_id=font_id,
        limits=limits,
        was=vf.family,
        family=family,
        names=new,
        file=f"{names.postscript_part(family)}{'-Italic' if slope else ''}[{','.join(left)}]",
        problems=tuple(problems),
    )


def outputs(
    fonts: Sequence[tuple[int, VariableFont]], edits: FamilyEdits, group: InstancesGroup, key: str
) -> list[Output]:
    return [output(i, vf, edits, group, key) for i, vf in upright_first(fonts, key)]


def named_instances(
    vf: VariableFont, edits: FamilyEdits, limits: Mapping[str, Limit]
) -> list[tuple[str, bool]]:
    """The named instances of a font, those that wait for Write too, and which ones stay."""
    axes = names.with_edits(vf, edits.axes)
    found: list[tuple[Location, str]] = []
    for i in vf.instances:
        at = vf.location(i.at)
        entry = edits.entry(at)
        change = entry.fvar if entry is not None else None
        new = names.instance_names(vf, axes, at)
        if change != "remove":
            found.append((at, new.style if change == "rename" and new.complete else i.style))
    for e in edits.instances:
        at = vf.location(e.at)
        new = names.instance_names(vf, axes, at)
        if e.fvar == "add" and new.complete and all(at != there for there, _ in found):
            found.append((at, new.style))
    found.sort(key=lambda f: [f[0][a.tag] for a in vf.axes])
    return [
        (style, all(v.minimum <= at[t] <= v.maximum for t, v in limits.items()))
        for at, style in found
    ]


def change(group: InstancesGroup, first: VariableFont, what: Json) -> str:
    """
    Changes what the limited fonts of a group are and says what it did, in words: ``kind``

    * ``limit`` (``tag``, ``limit``): what is kept of an axis: None (whole), ``{"at"}`` or
      ``{"min", "default", "max"}``;
    * ``limited_name`` (``name``): their family.
    """
    if what["kind"] == "limited_name":
        group.limited_name = " ".join(str(what["name"] or "").split()) or None
        return f"Family of the limited fonts: {group.limited_name or 'as the variable fonts'}"
    axis = first.axis(str(what["tag"]))
    if axis is None:
        raise ValueError(f"The fonts have no axis {what['tag']}.")
    raw = what["limit"]
    if raw is None:
        group.limits.pop(axis.tag, None)
        return f"Keep {axis.name} whole"
    if "at" in raw:
        raw = {"min": raw["at"], "default": raw["at"], "max": raw["at"]}
    limit = Limit(float(raw["min"]), float(raw["default"]), float(raw["max"]))
    if not axis.minimum <= limit.minimum <= limit.default <= limit.maximum <= axis.maximum:
        raise ValueError(
            f"{axis.name} goes from {axis.minimum:g} to {axis.maximum:g}, with the default "
            "between the first and the last value."
        )
    group.limits[axis.tag] = limit
    if limit.pinned:
        return f"Keep only {axis.name} {limit.default:g}"
    return f"Keep {axis.name} from {limit.minimum:g} to {limit.maximum:g}"


def group_json(
    fonts: Sequence[tuple[int, VariableFont]], edits: FamilyEdits, group: InstancesGroup, key: str
) -> Json:
    """What the page shows of a group: what it keeps of the axes, and what each font becomes."""
    found: list[Json] = []
    by_id = dict(fonts)
    for o in outputs(fonts, edits, group, key):
        vf = by_id[o.font_id]
        found.append(
            {
                "id": o.font_id,
                "file": o.file,
                "changed": bool(o.limits),
                "family": o.family,
                "style": o.names.style if o.names is not None else None,
                "at": {
                    a.tag: o.limits[a.tag].default if a.tag in o.limits else a.default
                    for a in vf.axes
                },
                "axes": [
                    {
                        "tag": a.tag,
                        "min": v.minimum,
                        "max": v.maximum,
                        "changed": a.tag in o.limits,
                    }
                    for a in vf.axes
                    for v in [o.limits.get(a.tag, Limit(a.minimum, a.default, a.maximum))]
                ],
                "missing": [{"tag": t, "value": v} for t, v in o.missing],
                "problems": list(o.problems),
                "instances": [
                    {"style": s, "kept": kept} for s, kept in named_instances(vf, edits, o.limits)
                ],
            }
        )
    return {
        "family_name": group.limited_name or "",
        "limits": {
            t: {"min": v.minimum, "default": v.default, "max": v.maximum}
            for t, v in group.limits.items()
        },
        "outputs": found,
    }


# Making ----------------------------------------------------------------------------------------


def make(data: bytes, output: Output, edits: FamilyEdits, stamp: bool = False) -> Font:
    """
    A limited variable font from a variable font (its bytes), with the changes of Axes and
    instances that wait for Write. A web font becomes a desktop one.
    """
    font = TTFont(BytesIO(data), recalcTimestamp=stamp)
    font.flavor = None
    vf_edits.apply(font, edits, [])
    instantiateVariableFont(
        font,
        axisLimits={
            t: v.default if v.pinned else (v.minimum, v.default, v.maximum)
            for t, v in output.limits.items()
        },
        inplace=True,
        overlap=OverlapMode.KEEP_AND_DONT_SET_FLAGS,
        updateFontNames=False,
    )
    made = Font(font)
    _name(made, output)
    return made


def _name(made: Font, output: Output) -> None:
    """
    The names of the new font. The named instances and STAT can point to a name of the font (its
    style, ID 2 or 17): they keep the text they had.
    """
    font = made.ttfont
    if output.names is None and output.family == output.was:
        return
    table = font["name"]
    texts = [
        (owner, attribute, table.getDebugName(getattr(owner, attribute)))
        for owner, attribute in _references(font)
        if getattr(owner, attribute) < 256
    ]
    old, new = names.postscript_part(output.was), names.postscript_part(output.family)
    prefix = table.getDebugName(25)
    if output.names is not None:
        set_names(made, output.names)
        if prefix:
            made.t_name.set_name(25, new)
    else:
        for record in table.names:
            before, after = (old, new) if record.nameID in (6, 25) else (output.was, output.family)
            text = record.toUnicode()
            if record.nameID in (1, 4, 6, 16, 21, 25) and text.startswith(before):
                table.setName(
                    after + text[len(before) :],
                    record.nameID,
                    record.platformID,
                    record.platEncID,
                    record.langID,
                )
        made.t_name.build_unique_identifier()
    for owner, attribute, text in texts:
        if text and table.getDebugName(getattr(owner, attribute)) != text:
            setattr(owner, attribute, vf_edits.name_id(font, text))
    for instance in font["fvar"].instances:
        ps = table.getDebugName(instance.postscriptNameID) or ""
        if old != new and ps.startswith(f"{old}-"):
            instance.postscriptNameID = vf_edits.name_id(font, new + ps[len(old) :])
    table.removeUnusedNames(font)


def _references(font: TTFont) -> list[tuple[Any, str]]:
    """What points to the name table, in fvar and in STAT."""
    fvar = font["fvar"]
    found: list[tuple[Any, str]] = [(a, "axisNameID") for a in fvar.axes]
    for i in fvar.instances:
        found += [(i, "subfamilyNameID"), (i, "postscriptNameID")]
    if "STAT" in font:
        stat = font["STAT"].table
        if getattr(stat, "ElidedFallbackNameID", None) is not None:
            found.append((stat, "ElidedFallbackNameID"))
        if stat.DesignAxisRecord:
            found += [(a, "AxisNameID") for a in stat.DesignAxisRecord.Axis]
        if stat.AxisValueArray:
            found += [(v, "ValueNameID") for v in stat.AxisValueArray.AxisValue]
    return found
