"""
The names of an instance of a variable font, from the font and the axis names of its family.

The font comes first: the words of the values, their order and which ones are elidable come from
its STAT table, the classes from the values of ``wght`` and ``wdth``. ``axis_names.json``
(:class:`AxisEdit`) only adds what the font lacks or what the user changed. Nothing is guessed:
a value without a name, or a custom weight or width value without its class, is reported
(:attr:`Names.missing`, :attr:`Names.problems`) and the instance can't be named until it has one.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Literal, get_args

from fontTools.ttLib import TTFont
from foundrytools_cli.lib.utils.ps_names import (
    MAX_POSTSCRIPT_NAME_LENGTH,
    postscript_name_dropped,
    to_ascii,
)

Role = Literal["weight", "width", "optical", "slope", "other", "none"]
ROLES: tuple[Role, ...] = get_args(Role)
#: The role of the registered axes; any other axis is another word ("SuperSoft", "Mono").
KIND: dict[str, Role] = {
    "wght": "weight",
    "wdth": "width",
    "opsz": "optical",
    "ital": "slope",
    "slnt": "slope",
}
#: The order of the words when STAT doesn't say it: "Condensed Display SuperSoft Bold Italic".
FALLBACK_ORDER: tuple[Role, ...] = ("width", "optical", "other", "weight", "slope")
#: usWidthClass of a width in percent, as the OpenType specification pairs them.
WIDTH_CLASSES: tuple[tuple[float, int], ...] = (
    (50, 1),
    (62.5, 2),
    (75, 3),
    (87.5, 4),
    (100, 5),
    (112.5, 6),
    (125, 7),
    (150, 8),
    (200, 9),
)
#: The four styles of a family linked by name ID 1 and 2.
RIBBI = ("Regular", "Italic", "Bold", "Bold Italic")
#: Two values closer than this are the same value (fvar keeps 16.16 fixed numbers).
_SAME = 1e-4


def width_class(percent: float) -> int:
    """usWidthClass of a ``wdth`` value: the class of the nearest width of the specification."""
    return min(WIDTH_CLASSES, key=lambda w: abs(w[0] - percent))[1]


def same(a: float, b: float) -> bool:
    return abs(a - b) < _SAME


@dataclass(frozen=True)
class AxisValue:
    """A name of a value of an axis, as STAT keeps it (format 1 or 3, the nominal value of 2)."""

    value: float
    name: str
    elidable: bool = False
    #: usWeightClass or usWidthClass of the value, for a custom weight or width axis only.
    cls: int | None = None
    #: The value linked to this one (Regular -> Bold), the linked value of STAT format 3.
    linked: float | None = None


@dataclass
class Axis:
    """An axis of a variable font, with the names of its values."""

    tag: str
    name: str
    minimum: float
    default: float
    maximum: float
    role: Role
    #: The place of its word in the names (AxisOrdering of STAT); None without STAT.
    order: int | None
    values: list[AxisValue] = field(default_factory=list)

    def named(self, value: float) -> AxisValue | None:
        return next((v for v in self.values if same(v.value, value)), None)


@dataclass(frozen=True)
class NamedInstance:
    """A named instance of fvar."""

    at: dict[str, float]
    style: str
    #: Its PostScript name; None when fvar has none.
    postscript: str | None


@dataclass
class VariableFont:
    """What naming the instances needs of a variable font."""

    #: The family: name ID 16, or 1.
    family: str
    #: Italic by its flags or its angle (an axis of slope says it per instance).
    italic: bool
    weight_class: int
    width_class: int
    axes: list[Axis]
    instances: list[NamedInstance]
    #: Whether the font has a STAT table.
    has_stat: bool
    #: What tells it from the other fonts of its family with other axes ("Muoto VAR · wght, wdth"),
    #: or the file when it is worked on alone; empty when the family is enough
    #: (`edits.told_apart`).
    told: str = ""

    @property
    def id(self) -> str:
        """The family, with what tells it from the others of the same name."""
        return self.told or self.family

    def axis(self, tag: str) -> Axis | None:
        return next((a for a in self.axes if a.tag == tag), None)

    def location(self, at: Mapping[str, float]) -> dict[str, float]:
        """Every axis at its value: the default where ``at`` doesn't say it."""
        return {a.tag: float(at.get(a.tag, a.default)) for a in self.axes}


def _name(font: TTFont, name_id: int | None) -> str:
    if name_id is None or name_id == 0xFFFF:
        return ""
    return str(font["name"].getDebugName(name_id) or "")


def read(font: TTFont) -> VariableFont:
    """The axes, the names of their values and the named instances of a variable font."""
    fvar = font["fvar"]
    order: dict[str, int] = {}
    values: dict[str, list[AxisValue]] = {a.axisTag: [] for a in fvar.axes}
    if "STAT" in font and font["STAT"].table.DesignAxisRecord:
        stat = font["STAT"].table
        tags = [a.AxisTag for a in stat.DesignAxisRecord.Axis]
        order = {a.AxisTag: a.AxisOrdering for a in stat.DesignAxisRecord.Axis}
        records = stat.AxisValueArray.AxisValue if stat.AxisValueArray else []
        for v in records:
            # Format 4 names a location of several axes: it names no value of one axis.
            if v.Format == 4 or v.AxisIndex >= len(tags) or tags[v.AxisIndex] not in values:
                continue
            value = AxisValue(
                value=float(v.NominalValue if v.Format == 2 else v.Value),
                name=_name(font, v.ValueNameID),
                elidable=bool(v.Flags & 2),
                linked=float(v.LinkedValue) if v.Format == 3 else None,
            )
            listed = values[tags[v.AxisIndex]]
            if value.name and not any(same(x.value, value.value) for x in listed):
                listed.append(value)
    axes = [
        Axis(
            tag=a.axisTag,
            name=_name(font, a.axisNameID) or a.axisTag,
            minimum=float(a.minValue),
            default=float(a.defaultValue),
            maximum=float(a.maxValue),
            role=KIND.get(a.axisTag, "other"),
            order=order.get(a.axisTag),
            values=sorted(values[a.axisTag], key=lambda v: v.value),
        )
        for a in fvar.axes
    ]
    instances = [
        NamedInstance(
            at={k: float(v) for k, v in i.coordinates.items()},
            style=_name(font, i.subfamilyNameID),
            postscript=_name(font, i.postscriptNameID) or None,
        )
        for i in fvar.instances
    ]
    os2 = font.get("OS/2", None)
    italic = bool(
        (os2 is not None and os2.fsSelection & 1)
        or font["head"].macStyle & 2
        or ("post" in font and font["post"].italicAngle != 0)
    )
    return VariableFont(
        family=_name(font, 16) or _name(font, 1),
        italic=italic,
        weight_class=os2.usWeightClass if os2 is not None else 400,
        width_class=os2.usWidthClass if os2 is not None else 5,
        axes=axes,
        instances=instances,
        has_stat="STAT" in font,
    )


@dataclass(frozen=True)
class ValueEdit:
    """A value of ``axis_names.json``: a name added, or what changes of a name of STAT."""

    value: float
    #: None: the name of STAT stays (only the other fields change).
    name: str | None = None
    elidable: bool | None = None
    cls: int | None = None
    linked: float | None = None
    #: A name of STAT to take away.
    removed: bool = False


@dataclass
class AxisEdit:
    """What ``axis_names.json`` changes of an axis of a family."""

    role: Role | None = None
    order: int | None = None
    values: list[ValueEdit] = field(default_factory=list)


def with_edits(vf: VariableFont, edits: Mapping[str, AxisEdit]) -> list[Axis]:
    """The axes of a font with the changes of its group of ``axis_names.json`` on top."""
    axes: list[Axis] = []
    for axis in vf.axes:
        edit = edits.get(axis.tag)
        if edit is None:
            axes.append(replace(axis, values=list(axis.values)))
            continue
        values = list(axis.values)
        for e in edit.values:
            i = next((k for k, v in enumerate(values) if same(v.value, e.value)), None)
            if e.removed:
                if i is not None:
                    del values[i]
                continue
            if i is None:
                if e.name:
                    values.append(AxisValue(e.value, e.name, bool(e.elidable), e.cls, e.linked))
                continue
            old = values[i]
            values[i] = AxisValue(
                value=old.value,
                name=e.name or old.name,
                elidable=old.elidable if e.elidable is None else e.elidable,
                cls=old.cls if e.cls is None else e.cls,
                linked=old.linked if e.linked is None else e.linked,
            )
        axes.append(
            replace(
                axis,
                role=edit.role or axis.role,
                order=axis.order if edit.order is None else edit.order,
                values=sorted(values, key=lambda v: v.value),
            )
        )
    return axes


@dataclass(frozen=True)
class Names:
    """The names and the classes of an instance."""

    #: The typographic family (name ID 16, or 1 when the style is one of RIBBI).
    family: str
    #: The typographic style (name ID 17, or 2).
    style: str
    #: Name ID 1 and 2: the family and one of the four linked styles.
    family_id1: str
    style_id2: str
    full: str
    postscript: str
    #: None: a custom weight axis whose value has no class yet.
    weight_class: int | None
    width_class: int | None
    italic: bool
    #: The values without a name: (axis tag, value).
    missing: tuple[tuple[str, float], ...] = ()
    #: What keeps the names from being written, said in words.
    problems: tuple[str, ...] = ()

    @property
    def complete(self) -> bool:
        return not self.missing and not self.problems

    @property
    def ribbi(self) -> bool:
        """Whether name ID 1 and 2 are the whole name (no ID 16 and 17 needed)."""
        return self.family_id1 == self.family and self.style_id2 == self.style


def _num(value: float) -> str:
    return f"{value:g}"


def _is_italic(axis: Axis, value: float) -> bool:
    if axis.tag == "ital":
        return value >= 1 - _SAME
    if axis.tag == "slnt":
        return not same(value, 0)
    return not same(value, axis.default)


def postscript_part(text: str) -> str:
    """A family or a style as a PostScript name has it: without what it can't have."""
    dropped = postscript_name_dropped(to_ascii(text))
    return "".join(c for c in to_ascii(text) if not c.isspace() and c not in dropped)


def postscript_name(family: str, style: str) -> tuple[str, str | None]:
    """
    The PostScript name of a family and a style, and why it can't be used, or None.

    It is written without what it can't have (spaces, brackets, "%"...) and with plain letters
    for those with accents: "Exposure [-100]" is Exposure--100. The minus stays: without it -100
    and 100 would have the same name.
    """
    parts = postscript_part(family), postscript_part(style)
    name = "-".join(parts)
    for part, text, what in (
        (parts[0], family, "family name"),
        (parts[1], style, "names of the axis values"),
    ):
        if not any(c.isalnum() for c in part):
            return name, (
                f"“{text}” has no letter or number that a PostScript name can have: "
                f"change the {what}"
            )
    if len(name) > MAX_POSTSCRIPT_NAME_LENGTH:
        return name, (
            f"The PostScript name {name} has {len(name)} characters, over "
            f"{MAX_POSTSCRIPT_NAME_LENGTH}: shorten the family name or the name of an axis value"
        )
    return name, None


def postscript_dropped(names: "Names") -> str:
    """The characters of the names that the PostScript name doesn't have, each once."""
    return postscript_name_dropped(to_ascii(names.full))


def compose(
    vf: VariableFont,
    axes: Sequence[Axis],
    at: Mapping[str, float],
    family_name: str | None = None,
    super_family: bool = True,
    classes: bool = True,
) -> Names:
    """
    The names of the instance of ``vf`` at ``at``, with the names of the values of ``axes``.

    ``family_name`` takes the place of the family of the font. Without ``super_family`` the words
    of width, optical size and the other axes go into the family ("Fraunces 72pt SuperSoft").
    Without ``classes`` a custom axis whose value has no class yet is no problem.
    """
    parts: list[tuple[int, Role, str]] = []
    missing: list[tuple[str, float]] = []
    problems: list[str] = []
    weight_class: int | None = vf.weight_class
    width_cls: int | None = vf.width_class
    italic: bool | None = None
    weight_value: tuple[Axis, float] | None = None
    for axis in axes:
        value = float(at.get(axis.tag, axis.default))
        named = axis.named(value)
        if axis.role == "slope":
            italic = (italic or False) or _is_italic(axis, value)
        if axis.role == "weight":
            weight_value = (axis, value)
            if axis.tag == "wght":
                weight_class = min(1000, max(1, round(value)))
            else:
                weight_class = named.cls if named else None
        if axis.role == "width":
            width_cls = width_class(value) if axis.tag == "wdth" else named.cls if named else None
        if axis.role == "none":
            continue
        if named is None:
            missing.append((axis.tag, value))
            continue
        if not named.elidable:
            rank = axis.order if axis.order is not None else 100 + FALLBACK_ORDER.index(axis.role)
            parts.append((rank, axis.role, named.name))
        for kind, cls in (("weight", weight_class), ("width", width_cls)):
            custom = axis.role == kind and axis.tag not in ("wght", "wdth")
            if classes and custom and cls is None:
                problems.append(f"{axis.name} {_num(value)} ({named.name}) has no {kind} class")
    if italic is None:
        italic = vf.italic
    parts.sort(key=lambda p: p[0])
    if italic and not any(role == "slope" for _, role, _ in parts):
        parts.append((1000, "slope", "Italic"))

    def in_family(role: Role) -> bool:
        return not super_family and role in ("width", "optical", "other")

    family = " ".join(
        [(family_name or "").strip() or vf.family]
        + [word for _, role, word in parts if in_family(role)]
    )
    words = [(role, word) for _, role, word in parts if not in_family(role)]
    style = " ".join(word for _, word in words) or "Regular"
    # Regular, Italic, Bold, Bold Italic: the only words are the slope and a weight linked as
    # bold to an elidable regular one.
    rest = [(role, word) for role, word in words if role != "slope"]
    bold = False
    if weight_value is not None and len(rest) == 1 and rest[0][0] == "weight":
        axis, value = weight_value
        bold = any(v.linked is not None and same(v.linked, value) for v in axis.values)
    if not rest or bold or [w for _, w in rest] == ["Regular"]:
        family_id1 = family
        style_id2 = RIBBI[2 * bold + italic]
    else:
        family_id1 = " ".join([family] + [w for r, w in words if not (italic and r == "slope")])
        style_id2 = RIBBI[italic]
    postscript, problem = postscript_name(family, style)
    if problem:
        problems.append(problem)
    return Names(
        family=family,
        style=style,
        family_id1=family_id1,
        style_id2=style_id2,
        full=f"{family} {style}",
        postscript=postscript,
        weight_class=weight_class,
        width_class=width_cls,
        italic=italic,
        missing=tuple(missing),
        problems=tuple(problems),
    )


def instance_names(vf: VariableFont, axes: Sequence[Axis], at: Mapping[str, float]) -> Names:
    """
    The names of a named instance of fvar: one family, every word in the style ("Exposure-Bold"),
    whatever the super family of the static fonts. fvar has no class: only a static font needs it.
    """
    return compose(vf, axes, at, super_family=True, classes=False)
