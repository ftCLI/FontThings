"""
The static fonts of the instances of variable fonts: the page Instances of Variable fonts.

Which instances and with which names (:func:`outputs`): the named instances of the fonts, those
that wait for Write and those only exported, named by the axis names. What is kept of a group of
families is an :class:`~.files.InstancesGroup`.
:func:`make` makes one static font; the variable font is never changed.
"""

import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from io import BytesIO
from pathlib import Path
from typing import Any

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import OverlapMode, instantiateVariableFont
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.utils.output_files import output_file
from foundrytools_cli.lib.utils.ps_names import to_ascii

from font_things.instancer import names
from font_things.instancer.edits import (
    SLOPE_WORDS,
    FamilyEdits,
    family_in,
    key_of,
    same_location,
    upright_first,
)
from font_things.instancer.files import InstanceEntry, InstancesGroup
from font_things.instancer.names import Names, VariableFont

Json = dict[str, Any]
Location = dict[str, float]

#: What to do with the contours that overlap, by the value kept in ``options``.
OVERLAPS: dict[str, OverlapMode] = {
    "keep": OverlapMode.KEEP_AND_SET_FLAGS,
    "remove": OverlapMode.REMOVE,
}
DEFAULT_OPTIONS: Json = {"overlaps": "keep"}
#: The names an instance has its own, in every language: the variable font's are not true of it.
_OWN_NAMES = (1, 2, 3, 4, 6, 16, 17, 18, 21, 22, 25)


def options_of(kept: Mapping[str, Any]) -> Json:
    """The options of the export, from those kept in ``instances.json``."""
    overlaps = kept.get("overlaps")
    return {"overlaps": overlaps if overlaps in OVERLAPS else DEFAULT_OPTIONS["overlaps"]}


@dataclass(frozen=True)
class Instance:
    """An instance of a group of families."""

    at: Location
    #: "fvar": of the fonts; "waiting": added to them at the next Write; "added": only exported.
    origin: str
    export: bool


@dataclass(frozen=True)
class Output:
    """A static font to make: one of the variable fonts at an instance."""

    font_id: int
    at: Location
    names: Names

    @property
    def file(self) -> str:
        """The name of its file, without the extension."""
        return self.names.postscript

    @property
    def title(self) -> str:
        """What it is called while it is made."""
        return self.names.full


def _entry(group: InstancesGroup, at: Location) -> InstanceEntry | None:
    return next((e for e in group.instances if same_location(e.at, at)), None)


def instances(
    fonts: Sequence[tuple[int, VariableFont]], edits: FamilyEdits, group: InstancesGroup
) -> list[Instance]:
    """
    The instances of a group: its named instances, as they will be after the next Write, and those
    only exported, in the order of the axes.
    """
    first = fonts[0][1]
    found: list[Instance] = []

    def add(at: Mapping[str, float], origin: str) -> None:
        loc = first.location(at)
        if any(same_location(i.at, loc) for i in found):
            return
        kept = _entry(group, loc)
        found.append(Instance(loc, origin, kept.export if kept is not None else True))

    for _, vf in fonts:
        for i in vf.instances:
            entry = edits.entry(first.location(i.at))
            if entry is None or entry.fvar != "remove":
                add(i.at, "fvar")
    for e in edits.instances:
        if e.fvar == "add":
            add(e.at, "waiting")
    for e in group.instances:
        add(e.at, "added")
    tags = [a.tag for a in first.axes]
    return sorted(found, key=lambda i: [i.at[t] for t in tags])


def family_of(vf: VariableFont, key: str, group: InstancesGroup) -> str:
    """
    The family of the static fonts of a variable font: the one typed, or its own. The italic
    family of an upright one ("Exposure VAR Italic") goes in that family: Italic is in the style.
    """
    if group.family_name:
        return group.family_name
    base = family_in(key)
    if any(vf.family == f"{base} {word}" for word in SLOPE_WORDS):
        return base
    return vf.family


def names_of(
    vf: VariableFont, edits: FamilyEdits, group: InstancesGroup, key: str, at: Location
) -> Names:
    """
    The names of the static font of ``vf`` at ``at``. A named instance of the font whose values
    have no name takes the name it has in the font.
    """
    axes = names.with_edits(vf, edits.axes)
    return named(vf, axes, at, family_of(vf, key, group), group.super_family)


def named(
    vf: VariableFont, axes: Sequence[names.Axis], at: Location, family: str, super_family: bool
) -> Names:
    """The names of ``vf`` at ``at`` in a family; those of :func:`names_of`."""
    composed = names.compose(vf, axes, at, family, super_family)
    if not composed.missing:
        return composed
    now = next((i for i in vf.instances if same_location(vf.location(i.at), at)), None)
    if now is None or not now.style.strip():
        return composed
    style = " ".join(now.style.split())
    words = style.split(" ")
    slope = next((w for w in SLOPE_WORDS if words[-1] == w), None) if composed.italic else None
    if composed.italic and slope is None:
        style, slope = ("Italic" if style == "Regular" else f"{style} Italic"), "Italic"
        words = style.split(" ")
    rest = " ".join(words[:-1] if slope else words)
    linked = rest in ("", "Regular", "Bold")
    postscript, problem = names.postscript_name(family, style)
    # The problem of the PostScript name was about the other style.
    kept = tuple(p for p in composed.problems if "PostScript name" not in p)
    return replace(
        composed,
        family=family,
        style=style,
        family_id1=family if linked else f"{family} {rest}",
        style_id2=names.RIBBI[2 * (rest == "Bold") + composed.italic],
        full=f"{family} {style}",
        postscript=postscript,
        missing=(),
        problems=kept + ((problem,) if problem else ()),
    )


def outputs(
    fonts: Sequence[tuple[int, VariableFont]],
    edits: FamilyEdits,
    group: InstancesGroup,
    key: str,
    at: Location,
) -> list[Output]:
    """What an instance becomes: a static font of each variable font whose axes reach it."""
    return [
        Output(font_id, at, names_of(vf, edits, group, key, at))
        for font_id, vf in fonts
        if all(a.minimum - 1e-4 <= at[a.tag] <= a.maximum + 1e-4 for a in vf.axes)
    ]


def change(group: InstancesGroup, listed: Iterable[Instance], what: Json) -> str:
    """
    Changes what is exported of a group and says what it did, in words: ``kind``

    * ``export`` (``at``: a list of locations, ``on``);
    * ``add`` (``at``: a list of locations): instances only exported;
    * ``remove`` (``at``: a list of locations) and ``place`` (``at``, ``to``): of those added here;
    * ``family_name`` (``name``) and ``super_family`` (``on``).
    """
    kind = what["kind"]
    now = list(listed)

    def at_of(raw: Mapping[str, Any]) -> Location:
        return {t: float(v) for t, v in raw.items()}

    def drop(at: Location) -> None:
        group.instances = [e for e in group.instances if not same_location(e.at, at)]

    if kind == "export":
        for at in map(at_of, what["at"]):
            drop(at)
            added = any(i.origin == "added" and same_location(i.at, at) for i in now)
            # One added here has to be kept to be listed; one of the fonts only when it is left out.
            if added or not what["on"]:
                group.instances.append(InstanceEntry(at, export=bool(what["on"])))
        return f"{'Export' if what['on'] else 'Leave out'} {_count(len(what['at']))}"
    if kind == "add":
        for at in map(at_of, what["at"]):
            if any(same_location(i.at, at) for i in now):
                drop(at)
                continue
            drop(at)
            group.instances.append(InstanceEntry(at))
        return f"Add {_count(len(what['at']))}"
    if kind in ("remove", "place"):
        places = list(map(at_of, what["at"] if kind == "remove" else [what["at"]]))
        for at in places:
            if not any(i.origin == "added" and same_location(i.at, at) for i in now):
                raise ValueError("Only an instance added here can be changed or removed.")
        if kind == "place":
            to = at_of(what["to"])
            if any(same_location(i.at, to) for i in now):
                raise ValueError("There is an instance with these values already.")
            kept = _entry(group, places[0])
            group.instances.append(InstanceEntry(to, export=kept is None or kept.export))
        for at in places:
            drop(at)
        return "Move an instance" if kind == "place" else f"Remove {_count(len(places))}"
    if kind == "family_name":
        group.family_name = " ".join(str(what["name"] or "").split()) or None
        return f"Family name: {group.family_name or 'as the variable fonts'}"
    if kind == "super_family":
        group.super_family = bool(what["on"])
        return f"Widths and other words in the {'style' if group.super_family else 'family'}"
    raise ValueError(f"Unknown change: {kind}")


def put(
    fonts: Sequence[tuple[int, VariableFont]],
    edits: FamilyEdits,
    group: InstancesGroup,
    raw: Mapping[str, float],
    on: bool,
    listed: bool = True,
) -> str:
    """
    Puts an instance in the variable fonts at the next Write, or takes it out: then it stays in
    the list, only exported, unless not ``listed``. What it did, in words.
    """
    at = fonts[0][1].location(raw)
    has = any(same_location(vf.location(i.at), at) for _, vf in fonts for i in vf.instances)
    entry, kept = edits.entry(at), _entry(group, at)
    if entry is not None:
        edits.instances.remove(entry)
    if on and not has:
        edits.instances.append(InstanceEntry(at, fvar="add"))
    elif has and not on:
        edits.instances.append(InstanceEntry(at, fvar="remove"))
    if kept is not None and (on and kept.export or not listed):
        group.instances.remove(kept)
    if not on and listed and kept is None:
        group.instances.append(InstanceEntry(at))
    if on:
        return "Put an instance in the fonts"
    return "Take an instance out of the fonts" if listed else "Remove an instance"


def _count(n: int) -> str:
    return "an instance" if n == 1 else f"{n} instances"


def group_json(
    fonts: Sequence[tuple[int, VariableFont]], edits: FamilyEdits, group: InstancesGroup, key: str
) -> Json:
    """What the page shows of a group: its instances, with the static fonts each one becomes."""
    fonts = upright_first(fonts, key)
    listed = instances(fonts, edits, group)
    found: list[Json] = []
    for i in listed:
        made = outputs(fonts, edits, group, key, i.at)
        missing = list(dict.fromkeys(m for o in made for m in o.names.missing))
        found.append(
            {
                "key": key_of(i.at),
                "at": i.at,
                "origin": i.origin,
                "export": i.export,
                "missing": [{"tag": t, "value": v} for t, v in missing],
                "problems": list(dict.fromkeys(p for o in made for p in o.names.problems)),
                "outputs": [output_json(o) for o in made],
            }
        )
    return {
        "family": key,
        "family_name": group.family_name or "",
        "super_family": group.super_family,
        "instances": found,
    }


def output_json(o: Output) -> Json:
    n = o.names
    return {
        "id": o.font_id,
        "file": o.file,
        "family": n.family,
        "style": n.style,
        "family_id1": n.family_id1,
        "style_id2": n.style_id2,
        "full": n.full,
        "postscript": n.postscript,
        "dropped": names.postscript_dropped(n),
        "weight_class": n.weight_class,
        "width_class": n.width_class,
    }


# Making ----------------------------------------------------------------------------------------


def stem_of(name: str) -> str:
    """A PostScript name as the name of a file: without what a file can't have."""
    return re.sub(r'[\\/:*?"<>|\x00-\x1f]', "", name).rstrip(". ")


def out_path(stem: str, outlines: str, folder: Path, overwrite: bool) -> Path:
    """The file of a static font: its PostScript name, with a number if it can't be replaced."""
    extension = ".otf" if outlines == "PostScript" else ".ttf"
    return Path(output_file(stem_of(stem), folder, extension, overwrite=overwrite))


def make(data: bytes, output: Output, options: Mapping[str, Any], stamp: bool = False) -> Font:
    """
    The static font of a variable font (its bytes) at an instance, with its names, its classes and
    its style. A web font becomes a desktop one.
    """
    source = TTFont(BytesIO(data), recalcTimestamp=stamp)
    source.flavor = None
    static = instantiateVariableFont(
        source,
        axisLimits=dict(output.at),
        inplace=True,
        overlap=OVERLAPS[options["overlaps"]],
        updateFontNames=False,
        downgradeCFF2="CFF2" in source,
    )
    for tag in ("STAT", "cvar", "avar"):
        if tag in static:
            del static[tag]
    # The variable font could be signed: the static one is another font.
    if "DSIG" in static:
        del static["DSIG"]
    font = Font(static)
    set_names(font, output.names)
    return font


def set_names(font: Font, n: Names) -> None:
    """Its names, its classes and the flags of its style."""
    table = font.t_name
    table.remove_mac_names()
    table.remove_names(name_ids=_OWN_NAMES)
    table.set_name(1, n.family_id1)
    table.set_name(2, n.style_id2)
    table.set_name(4, n.full)
    table.set_name(6, n.postscript)
    if not n.ribbi:
        table.set_name(16, n.family)
        table.set_name(17, n.style)
    table.build_unique_identifier()
    # Those of the axes and of the named instances.
    font.ttfont["name"].removeUnusedNames(font.ttfont)
    if "OS/2" in font.ttfont:
        os2 = font.ttfont["OS/2"]
        if n.weight_class is not None:
            os2.usWeightClass = n.weight_class
        if n.width_class is not None:
            os2.usWidthClass = n.width_class
        bold = n.style_id2.startswith("Bold")
        # Bits 0 (Italic), 5 (Bold) and 6 (Regular); the others stay as in the variable font.
        os2.fsSelection &= ~0b1100001
        os2.fsSelection |= n.italic | bold << 5 | (not n.italic and not bold) << 6
        head = font.ttfont["head"]
        head.macStyle = (head.macStyle & ~0b11) | bold | n.italic << 1
    if "CFF " in font.ttfont:
        cff = font.ttfont["CFF "].cff
        cff.fontNames[0] = n.postscript
        top = cff.topDictIndex[0]
        # The strings of CFF are ASCII: a name that has no plain letters is the PostScript one.
        full, family = to_ascii(n.full), to_ascii(n.family)
        top.FullName = full if full.isascii() else n.postscript
        top.FamilyName = family if family.isascii() else n.postscript.split("-")[0]
