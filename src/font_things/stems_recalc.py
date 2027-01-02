"""
Recalculate the zones and the stems of several PostScript fonts at once, for OTF Stemhist: each
gets what its own glyphs measure, with the options of ``ftcli otf recalc-zones`` and
``otf recalc-stems``. Nothing is written: what comes out waits for Write, as a choice made by hand.
"""

from collections.abc import Iterable
from dataclasses import dataclass, field, replace
from io import BytesIO
from pathlib import Path
from typing import Any

from fontTools.ttLib import TTFont
from foundrytools_cli.lib.app import otf_recalc_stems, otf_recalc_zones
from foundrytools_cli.lib.app.fix_vertical_metrics import family_key
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.utils.path_tools import get_temp_file_path

from font_things import hinting, stems
from font_things.outlines import _sfnt
from font_things.workspace import hinting_of

Json = dict[str, Any]
#: The samples of letters, each with the parameter of foundrytools-cli it is.
SAMPLES = ("std_h", "std_v", "snap_h", "snap_v")
MOST_DISTANCE = 20
MOST_ANGLE = 89


@dataclass(frozen=True)
class Options:
    """What to recalculate and how: the options of the two commands."""

    zones: bool = True
    stems: bool = True
    #: The zones that are not measured stay (``--replace`` is the contrary).
    keep: bool = True
    #: FamilyBlues too, with all the fonts as one family or not.
    family: bool = False
    single_family: bool = False
    #: The zones typed, by name: the flat edge and the overshoot.
    by_hand: dict[str, tuple[int, int]] = field(default_factory=dict)
    curves: bool = False
    max_h: int = otf_recalc_stems.DEFAULT_MAX_STEMS
    max_v: int = otf_recalc_stems.DEFAULT_MAX_STEMS
    #: Measure some letters, or every glyph.
    samples: bool = True
    letters: dict[str, str] = field(default_factory=dict)
    distance: int = 1
    #: ``None``: the one of each font.
    angle: float | None = None


def options_of(data: Json) -> Options:
    """The options from the page: ``ValueError`` when one can't be."""

    def whole(key: str, default: int, low: int, high: int) -> int:
        value = data.get(key, default)
        if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
            raise ValueError(f"A whole number from {low} to {high}, not {value}.")
        return value

    by_hand = {}
    for name, edges in (data.get("by_hand") or {}).items():
        if name not in otf_recalc_zones.ZONE_NAMES:
            raise ValueError(f"Unknown zone: {name}")
        flat, overshoot = edges
        by_hand[name] = (int(flat), int(overshoot))
    letters = {k: "".join(str((data.get("letters") or {}).get(k) or "").split()) for k in SAMPLES}
    angle = data.get("angle")
    if angle is not None and not -MOST_ANGLE <= float(angle) <= MOST_ANGLE:
        raise ValueError(f"An angle from -{MOST_ANGLE} to {MOST_ANGLE}, not {angle}.")
    options = Options(
        zones=bool(data.get("zones", True)),
        stems=bool(data.get("stems", True)),
        keep=bool(data.get("keep", True)),
        family=bool(data.get("family")),
        single_family=bool(data.get("single_family")),
        by_hand=by_hand,
        curves=bool(data.get("curves")),
        max_h=whole("max_h", 2, 1, stems.MOST_SNAP),
        max_v=whole("max_v", 2, 1, stems.MOST_SNAP),
        samples=bool(data.get("samples", True)),
        letters={k: v for k, v in letters.items() if v},
        distance=whole("distance", 1, 0, MOST_DISTANCE),
        angle=None if angle is None else float(angle),
    )
    if not options.zones and not options.stems:
        raise ValueError("Choose the zones, the stems or both.")
    return options


@dataclass(frozen=True)
class Recalculated:
    """What a font gets, and what its family takes from it."""

    work: stems.Work
    family: str
    #: The font with the lowest one is the Regular of the family, or the nearest to it.
    rank: tuple[Any, ...]
    blues: otf_recalc_zones.ZonesResult | None
    upm: int


def _set(font: Font, fd_index: int, choice: stems.Choice) -> None:
    values = {k: v if v != [] else None for k, v in choice.values().items()}
    font.t_cff_.set_hinting_data(fd_index=fd_index, **values)


def recalculate(path: Path, waiting: stems.Choice | None, options: Options) -> Recalculated:
    """
    Measure a font. What is not asked for stays as it is: in the font, or in what waits for Write.
    """
    font = Font(TTFont(BytesIO(_sfnt(path)[0]), lazy=False))
    try:
        hinted = bool(hinting_of(font))
        fd_index = stems.fd_index_of(font.ttfont)
        now = stems.read_now(font.ttfont, fd_index)
        choice = waiting or now
        if waiting is not None:
            _set(font, fd_index, waiting)
        blues: otf_recalc_zones.ZonesResult | None = None
        more: Json = {}
        try:
            blues = otf_recalc_zones.run(
                font, keep_existing=options.keep, overrides=options.by_hand
            )
        except ValueError:
            # A font without Latin letters: its stems can be measured all the same.
            if options.zones:
                raise
        if blues is not None:
            given = {"BlueScale": blues.blue_scale, "BlueShift": blues.blue_shift}
            more = {k: v for k, v in given.items() if v is not None}
        if options.zones and blues is not None:
            values = {"BlueValues": blues.blue_values, "OtherBlues": blues.other_blues}
            choice = replace(choice, zones=stems._from_values(values).zones)
            _set(font, fd_index, choice)
        if options.stems:
            choice = _stems(font, choice, options)
        private = font.t_cff_.get_hinting_data(fd_index)
        scale = more.get("BlueScale") or private.get("BlueScale")
        fuzz = private.get("BlueFuzz")
        return Recalculated(
            work=stems.Work(
                choice=choice,
                now=now,
                fd_index=fd_index,
                more=more,
                blue_scale=scale or otf_recalc_zones.DEFAULT_BLUE_SCALE,
                blue_fuzz=otf_recalc_zones.DEFAULT_BLUE_FUZZ if fuzz is None else fuzz,
                hinted=hinted,
            ),
            family="" if options.single_family else family_key(font),
            rank=(*otf_recalc_zones.standard_face_rank(font), str(path)),
            blues=blues if options.zones else None,
            upm=font.t_head.units_per_em,
        )
    finally:
        font.close()


def _stems(font: Font, choice: stems.Choice, options: Options) -> stems.Choice:
    file = get_temp_file_path()
    points = {k: {ord(c) for c in text} for k, text in options.letters.items()}
    try:
        font.ttfont.flavor = None
        font.ttfont.save(file, reorderTables=None)
        with hinting._AUTOHINT:
            found = otf_recalc_stems.run(
                file,
                report_all_stems=options.curves,
                max_distance=options.distance,
                max_h_stems=options.max_h,
                max_v_stems=options.max_v,
                use_samples=options.samples,
                std_h_codepoints=points.get("std_h"),
                std_v_codepoints=points.get("std_v"),
                snap_h_codepoints=points.get("snap_h"),
                snap_v_codepoints=points.get("snap_v"),
                italic_angle=options.angle,
            )
    except ValueError as e:
        # It names the file measured, which is not the one of the user.
        raise ValueError(str(e).split(" in font:")[0]) from e
    finally:
        file.unlink(missing_ok=True)
    return replace(
        choice,
        std_h=found.std_hw,
        snap_h=tuple(sorted(found.stem_snap_h)),
        std_v=found.std_vw,
        snap_v=tuple(sorted(found.stem_snap_v)),
    )


def with_families(found: Iterable[Recalculated]) -> list[stems.Work]:
    """
    The same fonts with the zones of their family (``ftcli otf recalc-zones --family``): those of
    its Regular, or of the font nearest to it, where they are not the ones of the font.
    """
    fonts = list(found)
    regular: dict[str, Recalculated] = {}
    for font in fonts:
        if font.blues is not None and (
            font.family not in regular or font.rank < regular[font.family].rank
        ):
            regular[font.family] = font
    works = []
    for font in fonts:
        first = regular.get(font.family)
        if font.blues is None or first is None or first.blues is None:
            works.append(font.work)
            continue
        zones = otf_recalc_zones.FamilyZones(
            first.blues.blue_values, first.blues.other_blues, first.upm
        )
        family, other = otf_recalc_zones.get_family_blues(zones, font.blues, font.upm)
        choice = replace(
            font.work.choice, family=tuple(family or ()), family_other=tuple(other or ())
        )
        works.append(replace(font.work, choice=choice))
    return works
