"""
Zones and stems, chosen by hand: the heights and the stem widths that the hints of a PostScript
font line up with (BlueValues, OtherBlues, StdHW, StdVW, StemSnapH and StemSnapV of its CFF table).

The page draws what was measured on the glyphs (``measure``): how wide their stems are and where
they end, with the values in the font and those foundrytools-cli would choose. What is chosen there
(:class:`Choice`) waits for the shared Write, which puts it in the font (``apply``).

Only for static fonts, as the Hinting tool.
"""

import math
from collections.abc import Iterable
from dataclasses import dataclass, replace
from io import BytesIO
from pathlib import Path
from typing import Any

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.app import otf_recalc_stems, otf_recalc_zones
from foundrytools_cli.lib.app.otf_dehint import run as otf_dehint
from foundrytools_cli.lib.app.otf_fix_hintmasks import DEFAULT_TOLERANCE
from foundrytools_cli.lib.app.otf_fix_hintmasks import run as otf_fix_hintmasks
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.core.tables.cff_ import CFFTable
from foundrytools_cli.lib.operations import OperationResult
from foundrytools_cli.lib.utils.path_tools import get_temp_file_path

from font_things import jobs, pixels, ps_hints
from font_things.outlines import _sfnt
from font_things.workspace import hinting_of, ps_hinted

Json = dict[str, Any]

#: The letters and the figures, measured at first: they say how the font is drawn.
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
#: The letters that say what a zone is for: the page has the rule (``zoneName`` of stems.ts).
NAMING = "gpqyxzoHIO170bdhl"
#: With fewer of them than this the font has other glyphs to look at: all are measured.
FEW = 8
#: The most glyphs measured: each takes some milliseconds.
MOST = 3000
#: StemSnap values nearer than this are of no use (Adobe Technical Note 5049).
SNAP_APART = 5
MOST_SNAP = otf_recalc_stems.MAX_STEM_SNAP_VALUES
MOST_BLUES = otf_recalc_zones.MAX_BLUE_VALUES_PAIRS
#: otfautohint refuses a font with fewer zones than this, the baseline and another one.
FEWEST_BLUES = 2
MOST_OTHER = otf_recalc_zones.MAX_OTHER_BLUES_PAIRS

#: What a write can do to the hints of the glyphs.
HINTS = ("keep", "new", "fix", "remove")

#: The values of the CFF table and their names.
FIELDS = {
    "StdHW": "Standard horizontal stem",
    "StemSnapH": "Horizontal stem widths",
    "StdVW": "Standard vertical stem",
    "StemSnapV": "Vertical stem widths",
    "BlueValues": "Zones from the baseline up",
    "OtherBlues": "Other zones",
    "FamilyBlues": "Zones of the family",
    "FamilyOtherBlues": "Other zones of the family",
}


@dataclass(frozen=True)
class Zone:
    """Two heights the hints bring to the same pixel: ``kind`` is baseline, top or bottom."""

    low: int
    high: int
    kind: str


@dataclass(frozen=True)
class Choice:
    """The zones and the stems of a font, as chosen in the page."""

    std_h: int | None = None
    snap_h: tuple[int, ...] = ()
    std_v: int | None = None
    snap_v: tuple[int, ...] = ()
    zones: tuple[Zone, ...] = ()
    #: What a write does to the hints of the glyphs: keep, new, fix or remove (``HINTS``). Empty
    #: until it is chosen: a hinted font whose values change gets new ones (:func:`hints_of`).
    hints: str = ""
    #: New hints with the overlapping stems fixed, and how far apart two stems are to become one.
    fix_stems: bool = True
    tolerance: int = DEFAULT_TOLERANCE
    #: The zones of the Regular of the family, pair by pair: FamilyBlues and FamilyOtherBlues. Only
    #: Recalculate changes them.
    family: tuple[int, ...] = ()
    family_other: tuple[int, ...] = ()

    def json(self) -> Json:
        return {
            "std_h": self.std_h,
            "snap_h": list(self.snap_h),
            "std_v": self.std_v,
            "snap_v": list(self.snap_v),
            "zones": [{"low": z.low, "high": z.high, "kind": z.kind} for z in self.zones],
            "hints": self.hints,
            "fix_stems": self.fix_stems,
            "tolerance": self.tolerance,
            "family": list(self.family),
            "family_other": list(self.family_other),
        }

    def values(self) -> Json:
        """As the CFF table keeps them: the baseline is the first zone of BlueValues."""
        base = [z for z in self.zones if z.kind == "baseline"]
        top = [z for z in self.zones if z.kind == "top"]
        return {
            "StdHW": self.std_h,
            "StemSnapH": list(self.snap_h),
            "StdVW": self.std_v,
            "StemSnapV": list(self.snap_v),
            "BlueValues": [v for z in base + top for v in (z.low, z.high)],
            "OtherBlues": [v for z in self.zones if z.kind == "bottom" for v in (z.low, z.high)],
            "FamilyBlues": list(self.family),
            "FamilyOtherBlues": list(self.family_other),
        }


def choice_of(data: Json) -> Choice:
    """A choice from the page, in order: ``ValueError`` when it makes no sense."""

    def width(value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
            raise ValueError(f"A stem is a whole number of units over 0, not {value}.")
        return value

    def stems(std: str, snap: str) -> tuple[int | None, tuple[int, ...]]:
        one = None if data.get(std) is None else width(data[std])
        found = {width(v) for v in data.get(snap) or []}
        return one, tuple(sorted(found | ({one} if one is not None else set())))

    zones = []
    for z in data.get("zones") or []:
        if z["kind"] not in ("baseline", "top", "bottom"):
            raise ValueError(f"Unknown kind of zone: {z['kind']}")
        low, high = sorted((int(z["low"]), int(z["high"])))
        zones.append(Zone(low, high, z["kind"]))
    (std_h, snap_h), (std_v, snap_v) = stems("std_h", "snap_h"), stems("std_v", "snap_v")
    ordered = tuple(sorted(zones, key=lambda z: (z.low, z.high)))
    family, other = (tuple(map(int, data.get(k) or ())) for k in ("family", "family_other"))
    hints = str(data.get("hints") or "")
    if hints and hints not in HINTS:
        raise ValueError(f"Unknown change of the hints: {hints}")
    tolerance = data.get("tolerance", DEFAULT_TOLERANCE)
    if isinstance(tolerance, bool) or not isinstance(tolerance, int) or not 0 <= tolerance <= 100:
        raise ValueError(f"A tolerance from 0 to 100, not {tolerance}.")
    return Choice(
        std_h=std_h,
        snap_h=snap_h,
        std_v=std_v,
        snap_v=snap_v,
        zones=ordered,
        hints=hints,
        fix_stems=bool(data.get("fix_stems", True)),
        tolerance=tolerance,
        family=family,
        family_other=other,
    )


def same_values(a: Choice, b: Choice) -> bool:
    return a.values() == b.values()


def hints_of(choice: Choice, now: Choice, hinted: bool) -> str:
    """What a write does to the hints, also when it was not chosen: one of ``HINTS``."""
    if choice.hints:
        return choice.hints
    # Those it has were made for the old values.
    return "new" if hinted and not same_values(choice, now) else "keep"


def settled(choice: Choice, now: Choice, hinted: bool) -> Choice:
    """A choice without what changes nothing, so that it is equal to ``now`` when a write is too."""
    hints = choice.hints
    if (hints == "keep" and (not hinted or same_values(choice, now))) or (
        hints in ("fix", "remove") and not hinted
    ):
        hints = ""
    does = hints_of(replace(choice, hints=hints), now, hinted)
    return replace(
        choice,
        hints=hints,
        fix_stems=choice.fix_stems if does == "new" else True,
        tolerance=choice.tolerance if does == "fix" else DEFAULT_TOLERANCE,
    )


def without_values(choice: Choice) -> Choice:
    """The choice with no zone nor stem, as a font that was never hinted."""
    return Choice(hints=choice.hints, fix_stems=choice.fix_stems, tolerance=choice.tolerance)


def _pairs(values: Iterable[float] | None) -> list[tuple[int, int]]:
    ints = [round(v) for v in values or ()]
    return [(ints[i], ints[i + 1]) for i in range(0, len(ints) - 1, 2)]


def _from_values(values: Json) -> Choice:
    """The choice that makes these values of the CFF table."""

    def stems(std: str, snap: str) -> tuple[int | None, tuple[int, ...]]:
        widths = {round(v) for v in values.get(snap) or ()}
        one = values.get(std)
        if one is not None:
            widths.add(round(one))
        return None if one is None else round(one), tuple(sorted(widths))

    blue, other = _pairs(values.get("BlueValues")), _pairs(values.get("OtherBlues"))
    zones = [Zone(*pair, "top" if i else "baseline") for i, pair in enumerate(blue)]
    zones += [Zone(*pair, "bottom") for pair in other]
    return Choice(
        *stems("StdHW", "StemSnapH"),
        *stems("StdVW", "StemSnapV"),
        tuple(sorted(zones, key=lambda z: (z.low, z.high))),
        family=tuple(round(v) for v in values.get("FamilyBlues") or ()),
        family_other=tuple(round(v) for v in values.get("FamilyOtherBlues") or ()),
    )


def fd_index_of(ttfont: TTFont) -> int:
    """The Private dict with the values of the letters: a CID font has several."""
    cff = CFFTable(ttfont)
    if len(cff.private_dicts) == 1:
        return 0
    cmap = ttfont.getBestCmap() or {}
    chars = "".join(s.flat_chars + s.round_chars for s in otf_recalc_zones.DEFAULT_ZONE_SPECS)
    return int(cff.get_fd_index(cmap[ord(c)] for c in chars if ord(c) in cmap))


def read_now(ttfont: TTFont, fd_index: int | None = None) -> Choice:
    """The values a font has, without measuring it: read for every font when a folder is opened."""
    index = fd_index_of(ttfont) if fd_index is None else fd_index
    now = CFFTable(ttfont).get_hinting_data(index)
    return _from_values({k: v for k, v in now.items() if v is not None})


def read_edges(path: Path) -> Json:
    """
    Where the letters that give a zone its name end, at the bottom and at the top (``ends``), and
    the units per em.
    """
    with TTFont(path, lazy=True) as ttfont:
        cmap = ttfont.getBestCmap() or {}
        drawn = ttfont.getGlyphSet()
        found: Json = {}
        for char in NAMING:
            if (name := cmap.get(ord(char))) is None:
                continue
            bounds = BoundsPen(drawn)
            drawn[name].draw(bounds)
            if bounds.bounds is not None:
                found[char] = [_round(bounds.bounds[1]), _round(bounds.bounds[3])]
        return {"upm": ttfont["head"].unitsPerEm, "ends": found}


def problems(choice: Choice, blue_scale: float, blue_fuzz: float, new_hints: bool) -> list[Json]:
    """
    What keeps the values from being written (``stops``), and what only makes them of little use.
    ``about`` is where the page says it: horizontal, vertical or zones.
    """
    found: list[Json] = []

    def add(about: str, text: str, stops: bool = True) -> None:
        found.append({"about": about, "text": text, "stops": stops})

    for about, std, snap in (
        ("horizontal", choice.std_h, choice.snap_h),
        ("vertical", choice.std_v, choice.snap_v),
    ):
        if std is None:
            add(about, f"Choose the standard width of the {about} stems")
        if len(snap) > MOST_SNAP:
            add(about, f"At most {MOST_SNAP} widths: {len(snap)} are chosen")
        near = [(a, b) for a, b in zip(snap, snap[1:], strict=False) if b - a < SNAP_APART]
        if near:
            a, b = near[0]
            add(about, f"{a} and {b} are less than {SNAP_APART} units apart", stops=False)

    zones = choice.zones
    base = [z for z in zones if z.kind == "baseline"]
    if not base:
        add("zones", "The zone of the baseline is missing")
    elif len(base) > 1:
        add("zones", "Only one zone can be the baseline")
    elif any(z.kind == "top" and z.low < base[0].low for z in zones):
        add("zones", "A zone for the tops of the glyphs is under the baseline")
    elif new_hints and len(zones) - sum(z.kind == "bottom" for z in zones) < FEWEST_BLUES:
        add("zones", "New hints need one more zone, such as the x-height")
    tallest = otf_recalc_zones.get_max_zone_height(blue_scale)
    for z in zones:
        if z.high - z.low > tallest:
            add("zones", f"{z.low} to {z.high} is taller than the {tallest} units BlueScale allows")
    apart = 2 * round(blue_fuzz) + 1
    for under, over in zip(zones, zones[1:], strict=False):
        if over.low - under.high < apart:
            add("zones", f"{under.high} and {over.low} are less than {apart} units apart")
    if len(zones) - sum(z.kind == "bottom" for z in zones) > MOST_BLUES:
        add("zones", f"At most {MOST_BLUES} zones, with the baseline, for the tops of the glyphs")
    if sum(z.kind == "bottom" for z in zones) > MOST_OTHER:
        add("zones", f"At most {MOST_OTHER} zones for the bottoms of the glyphs")
    return found


# What is measured ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Measured:
    """What was read and measured of a font."""

    now: Choice
    #: What foundrytools-cli would choose; ``None`` when it can't (``why``).
    found: Choice | None
    why: str
    #: The Private dict the values go in, and what it gets when it has none.
    fd_index: int
    blue_scale: float
    blue_fuzz: float
    more: Json
    hinted: bool
    upm: int
    angle: float
    glyphs: list[Json]
    #: How many glyphs the font has, and whether all those of the font were asked for.
    total: int
    whole: bool

    def json(self) -> Json:
        return {
            "now": self.now.json(),
            "found": self.found.json() if self.found else None,
            "why": self.why,
            "max_zone": otf_recalc_zones.get_max_zone_height(self.blue_scale),
            "hinted": self.hinted,
            "upm": self.upm,
            "angle": self.angle,
            "glyphs": self.glyphs,
            "total": self.total,
            "whole": self.whole,
        }


def measure(path: Path, whole: bool, curves: bool = False) -> Measured:
    """
    The stems and the heights of the letters and the figures of a PostScript font, or of its
    ``whole`` glyph set, with the values it has and those foundrytools-cli would choose.
    Only the stems with straight sides, as ``ftcli otf recalc-stems``, or with ``curves`` those of
    the round strokes too.
    """
    font = Font(TTFont(BytesIO(_sfnt(path)[0]), lazy=False))
    try:
        cff = font.t_cff_
        hinted = bool(hinting_of(font))
        angle = float(font.ttfont["post"].italicAngle) if "post" in font.ttfont else 0.0
        if abs(angle) < otf_recalc_stems.MIN_ITALIC_ANGLE:
            angle = 0.0
        order = font.ttfont.getGlyphOrder()
        names = _letters(font.ttfont)
        if whole or len(names) < FEW:
            whole, names = True, order[:MOST]
        # Before they are measured: that changes the font.
        glyphs = _glyphs(font.ttfont, names)
        nows = [dict(cff.get_hinting_data(i)) for i in range(len(cff.private_dicts))]
        now_of = [_from_values({k: v for k, v in n.items() if v is not None}) for n in nows]
        why, fd_index = "", 0
        found: Choice | None = None
        more: Json = {}
        try:
            zones, values = ps_hints.measured(font, curves)
            fd_index = zones.fd_index
            found = _from_values(values)
            more = {k: values[k] for k in ("BlueScale", "BlueShift") if k in values}
        except ValueError as e:
            why = str(e)
        _stems_of(font, names, glyphs, angle, curves)
        now = nows[fd_index]
        scale = more.get("BlueScale") or now.get("BlueScale") or otf_recalc_zones.DEFAULT_BLUE_SCALE
        fuzz = now.get("BlueFuzz")
        return Measured(
            now=now_of[fd_index],
            found=found,
            why=why,
            fd_index=fd_index,
            blue_scale=scale,
            blue_fuzz=otf_recalc_zones.DEFAULT_BLUE_FUZZ if fuzz is None else fuzz,
            more=more,
            hinted=hinted,
            upm=font.t_head.units_per_em,
            angle=angle,
            glyphs=glyphs,
            total=len(order),
            whole=whole,
        )
    finally:
        font.close()


def _letters(ttfont: TTFont) -> list[str]:
    cmap = ttfont.getBestCmap() or {}
    return list(dict.fromkeys(cmap[ord(c)] for c in LETTERS if ord(c) in cmap))


def _round(value: float) -> int:
    return math.floor(value + 0.5)


def _glyphs(ttfont: TTFont, names: list[str]) -> list[Json]:
    """The drawings that are not empty, and where they end at the bottom and at the top."""
    codes: dict[str, int] = {}
    for code, name in sorted((ttfont.getBestCmap() or {}).items()):
        codes.setdefault(name, code)
    drawn = ttfont.getGlyphSet()
    found: list[Json] = []
    for name in names:
        bounds = BoundsPen(drawn)
        drawn[name].draw(bounds)
        if bounds.bounds is None:
            continue
        pen = SVGPathPen(drawn, ntos=lambda v: str(_round(v)))
        drawn[name].draw(pen)
        found.append(
            {
                "name": name,
                "code": codes.get(name),
                "width": _round(drawn[name].width),
                "d": pen.getCommands(),
                "low": _round(bounds.bounds[1]),
                "high": _round(bounds.bounds[3]),
                "h": [],
                "v": [],
            }
        )
    return found


def _stems_of(font: Font, names: list[str], glyphs: list[Json], angle: float, curves: bool) -> None:
    """
    The stems of the glyphs, as otfautohint finds them: where each one starts and ends. Those of an
    italic font are found on the glyphs made upright, and so are the places of the vertical ones.
    """
    file = get_temp_file_path()
    upright: Path | None = None
    try:
        font.ttfont.flavor = None
        font.ttfont.save(file, reorderTables=None)
        if angle:
            upright = otf_recalc_stems._deslant(file, angle)
        with ps_hints.AUTOHINT:
            report, _ = otf_recalc_stems._get_report(upright or file, names, curves)
    finally:
        file.unlink(missing_ok=True)
        if upright is not None:
            upright.unlink(missing_ok=True)
    for glyph in glyphs:
        stems = report.glyphs.get(glyph["name"])
        if not stems:
            continue
        for key, places in (("h", stems.hstems_pos), ("v", stems.vstems_pos)):
            glyph[key] = [[_round(low), _round(high)] for low, high in sorted(places) if high > low]


# What is written -------------------------------------------------------------------------------


@dataclass(frozen=True)
class Work:
    """What a write puts into a font: the values chosen and where they go."""

    choice: Choice
    #: The values the font has.
    now: Choice
    fd_index: int
    more: Json
    blue_scale: float
    blue_fuzz: float
    hinted: bool

    @property
    def hints(self) -> str:
        return hints_of(self.choice, self.now, self.hinted)

    def problems(self) -> list[Json]:
        """Those of the values that were not touched are of the font: they stop nothing."""
        new = self.hints == "new"
        found = problems(self.choice, self.blue_scale, self.blue_fuzz, new)
        if not same_values(self.choice, self.now):
            # No zones nor stems at all is a choice too, when the hints go with them.
            gone = same_values(self.choice, Choice()) and self.hints in ("keep", "remove")
            return [] if gone else found
        # otfautohint hints a font with no zones, but not one with the baseline alone.
        blues = sum(z.kind != "bottom" for z in self.choice.zones)
        stops = new and 0 < blues < FEWEST_BLUES
        return [{**p, "stops": stops and p["about"] == "zones" and p["stops"]} for p in found]

    def lines(self) -> list[tuple[str, str | None, str | None]]:
        """What a write changes, in words, now and after."""
        old, new = self.now.values(), self.choice.values()

        def text(value: Any) -> str | None:
            return " ".join(map(str, value)) or None if isinstance(value, list) else value

        found = [(label, text(old[k]), text(new[k])) for k, label in FIELDS.items()]
        lines: list[tuple[str, str | None, str | None]] = []
        if self.hints == "new":
            lines.append(("Hints", "PostScript" if self.hinted else None, "new ones"))
        elif self.hints == "fix":
            lines.append(("Hints", "PostScript", "overlapping stems fixed"))
        elif self.hints == "remove":
            lines.append(("Hints", "PostScript", None))
        return lines + [line for line in found if line[1] != line[2]]


def work_of(measured: Measured, choice: Choice) -> Work:
    m = measured
    return Work(
        settled(choice, m.now, m.hinted),
        m.now,
        m.fd_index,
        m.more,
        m.blue_scale,
        m.blue_fuzz,
        m.hinted,
    )


def read_work(path: Path) -> Work:
    """A font with nothing chosen, without measuring it."""
    with TTFont(BytesIO(_sfnt(path)[0]), lazy=True) as ttfont:
        index = fd_index_of(ttfont)
        now = read_now(ttfont, index)
        private = CFFTable(ttfont).get_hinting_data(index)
        scale = private.get("BlueScale") or otf_recalc_zones.DEFAULT_BLUE_SCALE
        fuzz = private.get("BlueFuzz")
        return Work(
            choice=now,
            now=now,
            fd_index=index,
            more={},
            blue_scale=scale,
            blue_fuzz=otf_recalc_zones.DEFAULT_BLUE_FUZZ if fuzz is None else fuzz,
            hinted=ps_hinted(ttfont),
        )


def put(font: Font, work: Work) -> None:
    """The values in the font: a list of snap widths with the standard one alone is left out."""
    values = work.choice.values()
    for std, snap in (("StdHW", "StemSnapH"), ("StdVW", "StemSnapV")):
        if values[snap] == [values[std]] and not font.t_cff_.get_hinting_data(work.fd_index).get(
            snap
        ):
            values[snap] = None
    values = {k: v if v != [] else None for k, v in values.items()}
    font.t_cff_.set_hinting_data(fd_index=work.fd_index, **values, **work.more)


def apply(font: Font, work: Work, messages: list[str]) -> bool:
    """
    Put the zones and the stems in a font, and do to its hints what was chosen: whether the font
    changed, as it can have no overlapping stems to fix.
    """
    changed = not same_values(work.choice, work.now)
    if changed:
        put(font, work)
    result = OperationResult()
    if _hints(font, work, result):
        ps_hints.subroutinize(font)
        changed = True
    messages += [str(m) for m in result.messages]
    return changed


def _hints(
    font: Font, work: Work, result: OperationResult, glyphs: Iterable[str] | None = None
) -> bool:
    """Do to the hints what was chosen: whether they changed (new ones only for ``glyphs``)."""
    if work.hints == "new":
        jobs.step("Hinting the glyphs…")
        ps_hints.hint(font, result, work.choice.fix_stems, glyphs)
    elif work.hints == "fix":
        fixed = otf_fix_hintmasks(font, tolerance=work.choice.tolerance)
        ps_hints.tell_stems(result, fixed)
        return bool(fixed.modified)
    elif work.hints == "remove":
        return bool(otf_dehint(font, drop_hinting_data=same_values(work.choice, Choice())))
    return work.hints != "keep"


def step_title(old: Choice, new: Choice) -> str:
    """What changed from a choice to the next one."""
    parts = [
        name
        for name, changed in (
            ("zones", old.zones != new.zones),
            ("horizontal stems", (old.std_h, old.snap_h) != (new.std_h, new.snap_h)),
            ("vertical stems", (old.std_v, old.snap_v) != (new.std_v, new.snap_v)),
        )
        if changed
    ]
    words = "zones and stems" if len(parts) > 1 else parts[0] if parts else ""
    if not words or old.hints != new.hints:
        words = {"new": "new hints", "fix": "fixed stems", "remove": "no hints"}.get(
            new.hints, words or "hints as they are"
        )
    return words[0].upper() + words[1:]


def try_choice(path: Path, work: Work | None, text: str) -> pixels.Tried:
    """A text in the font with the values chosen: only its glyphs are hinted again."""
    before = _sfnt(path)[0]
    font = Font(TTFont(BytesIO(before), lazy=False))
    try:
        ids, own = pixels.glyphs_of(font.ttfont, text)
        if work is None:
            return pixels.Tried(before, before, ids, own, [])
        if not same_values(work.choice, work.now):
            put(font, work)
        names = dict.fromkeys(font.ttfont.getGlyphName(i) for i in ids)
        _hints(font, work, OperationResult(), names)
        return pixels.Tried(before, pixels.data_of(font), ids, own, [])
    finally:
        font.close()
