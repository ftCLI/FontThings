"""
The two files of the instancer in ``ftCLI_files``, both with ``"version": 1``.

* ``axis_names.json`` (:class:`AxisNamesFile`): of each group of families, what changes of the
  axes as STAT names them (role, order, the names of the values, their classes). Only the
  differences from STAT are kept.
* ``instances.json`` (:class:`InstancesFile`): the work of the project, the instances to export
  and the changes to fvar that wait for Write. A named instance of the fonts is kept only when
  something changes for it.

A group is found by the families of its variable fonts (name ID 16, or 1), not by their files:
the names stay after a Rename and in another folder with the same fonts. A family is in one
group only; a group ``"chosen": true`` was made by hand (families joined, or kept apart). A file
of an unknown version is not read (:class:`FileProblem`); an entry it can't read is left out and
said (``problems``), and the rest is read.
"""

import json
import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, get_args

from font_things.instancer.names import ROLES, AxisEdit, ValueEdit

FOLDER = "ftCLI_files"
AXIS_NAMES = "axis_names.json"
INSTANCES = "instances.json"
VERSION = 1
#: Between the family, the axes and the file in the name of a group (``edits.told_apart``).
SEP = " · "

Fvar = Literal["add", "remove", "rename"]
FVAR: tuple[Fvar, ...] = get_args(Fvar)


class FileProblem(ValueError):
    """A file of the instancer that can't be read at all."""


class FamilyConflict(ValueError):
    """A family renamed to one that another group already has."""


@dataclass
class AxisNamesGroup:
    families: list[str]
    axes: dict[str, AxisEdit] = field(default_factory=dict)
    #: The families were joined or kept apart by hand: the group stays also without axes.
    chosen: bool = False


@dataclass
class InstanceEntry:
    """An instance that differs from those of the fonts."""

    at: dict[str, float]
    #: Exported as a static font.
    export: bool = True
    #: What changes in fvar at the next Write.
    fvar: Fvar | None = None


@dataclass(frozen=True)
class Limit:
    """What a limited variable font keeps of an axis: a range with its default, or one value."""

    minimum: float
    default: float
    maximum: float

    @property
    def pinned(self) -> bool:
        return self.minimum == self.maximum


@dataclass
class InstancesGroup:
    families: list[str]
    #: The family of the static fonts; None: the one of the variable fonts.
    family_name: str | None = None
    #: False: width, optical size and other words go into the family of the static fonts.
    super_family: bool = True
    instances: list[InstanceEntry] = field(default_factory=list)
    #: The limited variable fonts: what they keep of the axes, by tag (the others stay whole).
    limits: dict[str, Limit] = field(default_factory=dict)
    #: Their family; None: the one of the variable fonts.
    limited_name: str | None = None


@dataclass
class AxisNamesFile:
    groups: list[AxisNamesGroup] = field(default_factory=list)
    #: The entries left out, said in words.
    problems: list[str] = field(default_factory=list)


@dataclass
class InstancesFile:
    groups: list[InstancesGroup] = field(default_factory=list)
    #: The options of the export (overlaps, autohint), as they are.
    options: dict[str, Any] = field(default_factory=dict)
    problems: list[str] = field(default_factory=list)


def group_of[G: (AxisNamesGroup, InstancesGroup)](groups: list[G], family: str) -> G | None:
    """The group of a family."""
    return next((g for g in groups if family in g.families), None)


def rename_family[G: (AxisNamesGroup, InstancesGroup)](groups: list[G], old: str, new: str) -> bool:
    """
    Puts ``new`` in the place of ``old`` in the families of its group, as when FontThings writes a
    new family into a variable font. The other families of the group stay. Raises
    :class:`FamilyConflict` when another group has ``new``: the groups are never joined alone.
    """
    group = group_of(groups, old)
    if group is None or old == new:
        return False
    other = group_of(groups, new)
    if other is not None and other is not group:
        raise FamilyConflict(f"{new} already has axis names of its own, apart from {old}")
    group.families = list(dict.fromkeys(new if f == old else f for f in group.families))
    return True


def _number(raw: object) -> float | None:
    if isinstance(raw, bool) or not isinstance(raw, int | float) or not math.isfinite(raw):
        return None
    return float(raw)


def _class(raw: object) -> int | None:
    return raw if isinstance(raw, int) and not isinstance(raw, bool) and raw >= 1 else None


def _num(value: float) -> int | float:
    return int(value) if value.is_integer() else value


def _families(raw: object) -> list[str] | None:
    if not isinstance(raw, list) or not raw:
        return None
    if not all(isinstance(f, str) and f.strip() for f in raw):
        return None
    return list(dict.fromkeys(raw))


def _load(path: Path) -> dict[str, Any] | None:
    """The json of a file of the instancer; None when there is none."""
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise FileProblem(f"{path.name} can't be read: {exc}") from exc
    if not isinstance(data, dict):
        raise FileProblem(f"{path.name} is not an object")
    if data.get("version") != VERSION:
        raise FileProblem(
            f"{path.name} has version {data.get('version')!r}: this FontThings reads version"
            f" {VERSION}"
        )
    return data


def _groups(data: Mapping[str, Any], name: str, problems: list[str]) -> list[dict[str, Any]]:
    raw = data.get("groups", [])
    if not isinstance(raw, list):
        problems.append(f"{name}: groups is not a list")
        return []
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for k, g in enumerate(raw, 1):
        families = _families(g.get("families")) if isinstance(g, dict) else None
        if families is None:
            problems.append(f"{name}: group {k} has no families")
            continue
        twice = [f for f in families if f in seen]
        if twice:
            problems.append(
                f"{name}: {', '.join(twice)} in more than one group, group {k} left out"
            )
            continue
        seen.update(families)
        out.append({**g, "families": families})
    return out


def _value_edit(raw: object) -> ValueEdit | None:
    if not isinstance(raw, dict):
        return None
    value = _number(raw.get("value"))
    name = raw.get("name")
    if value is None or (name is not None and (not isinstance(name, str) or not name.strip())):
        return None
    removed = raw.get("removed") is True
    elidable = raw.get("elidable")
    linked = _number(raw.get("linked"))
    cls = _class(raw.get("class"))
    if "class" in raw and cls is None:
        return None
    if not removed and name is None and elidable is None and cls is None and linked is None:
        return None
    return ValueEdit(
        value=value,
        name=name.strip() if isinstance(name, str) else None,
        elidable=elidable if isinstance(elidable, bool) else None,
        cls=cls,
        linked=linked,
        removed=removed,
    )


def read_axis_names(folder: Path) -> AxisNamesFile:
    """``ftCLI_files/axis_names.json`` of a folder of fonts; empty when there is none."""
    out = AxisNamesFile()
    data = _load(folder / FOLDER / AXIS_NAMES)
    if data is None:
        return out
    for g in _groups(data, AXIS_NAMES, out.problems):
        group = AxisNamesGroup(families=g["families"], chosen=g.get("chosen") is True)
        axes = g.get("axes", {})
        for tag, raw in (axes if isinstance(axes, dict) else {}).items():
            where = f"{AXIS_NAMES}: {tag} of {g['families'][0]}"
            if not isinstance(raw, dict) or len(tag) != 4:
                out.problems.append(f"{where} can't be read")
                continue
            role = raw.get("role")
            order = raw.get("order")
            edit = AxisEdit(
                role=role if role in ROLES else None,
                order=order if isinstance(order, int) and not isinstance(order, bool) else None,
            )
            if role is not None and edit.role is None:
                out.problems.append(f"{where}: {role!r} is no role")
            values = raw.get("values", [])
            for v in values if isinstance(values, list) else []:
                e = _value_edit(v)
                if e is None:
                    out.problems.append(f"{where}: a value can't be read ({v!r})")
                else:
                    edit.values.append(e)
            group.axes[tag] = edit
        out.groups.append(group)
    return out


def _limit(raw: object) -> Limit | None:
    if not isinstance(raw, dict):
        return None
    if "at" in raw:
        at = _number(raw["at"])
        return None if at is None else Limit(at, at, at)
    lo, default, hi = (_number(raw.get(k)) for k in ("min", "default", "max"))
    if lo is None or default is None or hi is None or not lo <= default <= hi:
        return None
    return Limit(lo, default, hi)


def _limit_json(limit: Limit) -> dict[str, Any]:
    if limit.pinned:
        return {"at": _num(limit.default)}
    return {
        "min": _num(limit.minimum),
        "default": _num(limit.default),
        "max": _num(limit.maximum),
    }


def read_instances(folder: Path) -> InstancesFile:
    """``ftCLI_files/instances.json`` of a folder of fonts; empty when there is none."""
    out = InstancesFile()
    data = _load(folder / FOLDER / INSTANCES)
    if data is None:
        return out
    options = data.get("options", {})
    out.options = dict(options) if isinstance(options, dict) else {}
    for g in _groups(data, INSTANCES, out.problems):
        family_name = g.get("family_name")
        group = InstancesGroup(
            families=g["families"],
            family_name=family_name.strip()
            if isinstance(family_name, str) and family_name.strip()
            else None,
            super_family=g.get("super_family") is not False,
        )
        instances = g.get("instances", [])
        for raw in instances if isinstance(instances, list) else []:
            at = raw.get("at") if isinstance(raw, dict) else None
            coords = {t: _number(v) for t, v in at.items()} if isinstance(at, dict) and at else None
            fvar = raw.get("fvar") if isinstance(raw, dict) else None
            if (
                coords is None
                or any(v is None for v in coords.values())
                or (fvar is not None and fvar not in FVAR)
            ):
                out.problems.append(
                    f"{INSTANCES}: an instance of {g['families'][0]} can't be read ({raw!r})"
                )
                continue
            group.instances.append(
                InstanceEntry(
                    at={t: v for t, v in coords.items() if v is not None},
                    export=raw.get("export") is not False,
                    fvar=fvar,
                )
            )
        limited = g.get("limited")
        if isinstance(limited, dict):
            name = limited.get("family_name")
            group.limited_name = name.strip() or None if isinstance(name, str) else None
            limits = limited.get("limits", {})
            for tag, raw in (limits if isinstance(limits, dict) else {}).items():
                limit = _limit(raw)
                if limit is None or len(tag) != 4:
                    out.problems.append(
                        f"{INSTANCES}: the limits of {tag} of {g['families'][0]} can't be read"
                    )
                else:
                    group.limits[tag] = limit
        out.groups.append(group)
    return out


def _write(folder: Path, name: str, data: dict[str, Any]) -> Path:
    path = folder / FOLDER / name
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps({"version": VERSION, **data}, indent=2, ensure_ascii=False) + "\n"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)
    return path


def _value_json(e: ValueEdit) -> dict[str, Any]:
    out: dict[str, Any] = {"value": _num(e.value)}
    if e.removed:
        out["removed"] = True
        return out
    if e.name is not None:
        out["name"] = e.name
    if e.cls is not None:
        out["class"] = e.cls
    if e.elidable is not None:
        out["elidable"] = e.elidable
    if e.linked is not None:
        out["linked"] = _num(e.linked)
    return out


def write_axis_names(folder: Path, data: AxisNamesFile) -> Path:
    """Writes ``axis_names.json``, without the groups and the axes that change nothing."""
    groups = []
    for g in data.groups:
        axes: dict[str, Any] = {}
        for tag, edit in g.axes.items():
            axis: dict[str, Any] = {}
            if edit.role is not None:
                axis["role"] = edit.role
            if edit.order is not None:
                axis["order"] = edit.order
            if edit.values:
                axis["values"] = [_value_json(e) for e in sorted(edit.values, key=_by_value)]
            if axis:
                axes[tag] = axis
        if axes or g.chosen:
            groups.append(
                {"families": g.families, **({"chosen": True} if g.chosen else {}), "axes": axes}
            )
    return _write(folder, AXIS_NAMES, {"groups": groups})


def _by_value(e: ValueEdit) -> float:
    return e.value


def write_instances(folder: Path, data: InstancesFile) -> Path:
    """Writes ``instances.json``, without the groups that change nothing."""
    groups = []
    for g in data.groups:
        group: dict[str, Any] = {"families": g.families}
        if g.family_name:
            group["family_name"] = g.family_name
        if not g.super_family:
            group["super_family"] = False
        instances = []
        for i in g.instances:
            entry: dict[str, Any] = {"at": {t: _num(v) for t, v in sorted(i.at.items())}}
            if not i.export:
                entry["export"] = False
            if i.fvar is not None:
                entry["fvar"] = i.fvar
            instances.append(entry)
        if instances:
            group["instances"] = instances
        limited: dict[str, Any] = {}
        if g.limited_name:
            limited["family_name"] = g.limited_name
        if g.limits:
            limited["limits"] = {t: _limit_json(v) for t, v in sorted(g.limits.items())}
        if limited:
            group["limited"] = limited
        if len(group) > 1:
            groups.append(group)
    out: dict[str, Any] = {"groups": groups}
    if data.options:
        out["options"] = data.options
    return _write(folder, INSTANCES, out)


def follow_moves(folder: Path, moves: Sequence[tuple[str, str]]) -> None:
    """
    Files renamed or moved (their paths in the folder, before and after): a variable font worked
    on alone has the path of its file in the name of its group.
    """
    to = {f"{SEP}{old}": f"{SEP}{new}" for old, new in moves}

    def followed(name: str) -> str:
        end = next((e for e in to if name.endswith(e)), None)
        return name if end is None else name[: -len(end)] + to[end]

    def follow(groups: Sequence[AxisNamesGroup] | Sequence[InstancesGroup]) -> bool:
        before = [g.families for g in groups]
        for g in groups:
            g.families = [followed(f) for f in g.families]
        return before != [g.families for g in groups]

    names, instances = read_axis_names(folder), read_instances(folder)
    if follow(names.groups):
        write_axis_names(folder, names)
    if follow(instances.groups):
        write_instances(folder, instances)
