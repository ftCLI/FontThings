"""
The Vertical metrics tool: ``ftcli fix vertical-metrics`` on the fonts of the open folder.

Each font is measured once (:func:`measure_font`, kept while its file stays the same); the fonts
are grouped into families as the command line does, and :func:`plan` tells, font by font, the
values the family gives it, next to the ones it has, without changing anything. :func:`write_font`
writes them.

The options are the ones of the command line, but the values chosen by hand (ascender, descender,
line gap) are given to each family on its own: a family of a folder with others gets them alone.
"""

from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path
from typing import Any

from foundrytools_cli.lib import Font
from foundrytools_cli.lib.app import fix_vertical_metrics as vm
from foundrytools_cli.lib.batch import SaveOptions

from font_things import jobs
from font_things.saving import save_font

Json = dict[str, Any]

METHODS: dict[str, str] = {
    vm.Method.GF.value: "Google Fonts",
    vm.Method.BBOX.value: "Bounding box",
    vm.Method.KEEP_LINE_HEIGHT.value: "Keep line height",
}
METHOD_HELP: dict[str, str] = {
    vm.Method.GF.value: (
        "Ascender from Abreveacute or Agrave, descender from the deepest of a-z, in the tallest "
        "font of the family; lines shorter than the minimum line height are enlarged."
    ),
    vm.Method.BBOX.value: "Typo and hhea the same as the win values: the family bounding box.",
    vm.Method.KEEP_LINE_HEIGHT.value: (
        "Each font keeps the line height it has, for families already in use; only the win "
        "values change."
    ),
}
#: The values a family can have chosen by hand, as the command line names them.
MANUAL = ("ascender", "descender", "line_gap")
#: The minimum line height, as a multiple of the em, can be chosen in this range (0 = off).
MIN_LINE_HEIGHT_MAX = 3.0


@dataclass(frozen=True)
class Options:
    method: str = vm.Method.GF.value
    min_line_height: float = float(vm.DEFAULT_MIN_LINE_HEIGHT)
    single_family: bool = False

    def to_json(self) -> Json:
        return {
            "method": self.method,
            "min_line_height": self.min_line_height,
            "single_family": self.single_family,
        }


DEFAULT_OPTIONS = Options()


def bind_options(options: Options, name: str, value: Any) -> Options:
    """``options`` with ``name`` set to ``value``; ``ValueError`` says why a value is wrong."""
    if name == "method":
        if value not in METHODS:
            raise ValueError(f"Unknown method: {value}")
        return Options(value, options.min_line_height, options.single_family)
    if name == "min_line_height":
        if isinstance(value, bool) or not isinstance(value, int | float):
            raise ValueError("The minimum line height is a number")
        if not 0 <= value <= MIN_LINE_HEIGHT_MAX:
            raise ValueError(f"The minimum line height is from 0 to {MIN_LINE_HEIGHT_MAX:g}")
        return Options(options.method, float(value), options.single_family)
    if name == "single_family":
        return Options(options.method, options.min_line_height, bool(value))
    raise ValueError(f"Unknown option: {name}")


def check_manual(name: str, value: Any) -> int | None:
    """A value chosen by hand for a family, checked: ``None`` gives it back to the method."""
    if name not in MANUAL:
        raise ValueError(f"Unknown value: {name}")
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError("A whole number of font units")
    if name == "line_gap" and value < 0:
        raise ValueError("The line gap can't be negative")
    if name == "descender" and value > 0:
        raise ValueError("The descender is below the baseline: 0 or less")
    if abs(value) > 32767:
        raise ValueError("From -32768 to 32767")
    return value


@dataclass(frozen=True)
class Measured:
    """What a font gave: its family (the name that groups it) and its measure, or the error."""

    family: str = ""
    measure: vm.FamilyMeasure | None = None
    error: str = ""


def measure_font(path: Path) -> Measured:
    """Measure a font of the folder, as the first pass of the command line does."""
    try:
        with Font(path, lazy=True) as font:
            return Measured(vm.family_key(font), vm.measure(font))
    except Exception as e:  # noqa: BLE001 - shown on the row of the font
        return Measured(error=f"Not measured: {type(e).__name__}: {e}")


def families(measured: dict[int, Measured], single_family: bool) -> dict[str, vm.FamilyMeasure]:
    """The measure of each family: the merged measures of its fonts."""
    found: dict[str, vm.FamilyMeasure] = {}
    for m in measured.values():
        if m.measure is None:
            continue
        key = "" if single_family else m.family
        found[key] = found[key].merge(m.measure) if key in found else m.measure
    return found


def _source_json(source: vm.Source | None, folder: Path) -> Json | None:
    if source is None:
        return None
    file = ""
    if source.file is not None:
        try:
            file = source.file.relative_to(folder).as_posix()
        except ValueError:
            file = source.file.name
    return {
        "glyph": source.glyph,
        "file": file,
        "instance": source.instance or "",
        "location": dict(source.location) if source.location else None,
    }


def family_json(measure: vm.FamilyMeasure, folder: Path) -> Json:
    """The extremes of a family, as fractions of the em, and where each comes from."""

    def em(value: Fraction | None) -> float | None:
        return None if value is None else float(value)

    return {
        "y_max": em(measure.y_max),
        "y_min": em(measure.y_min),
        "ascender": em(measure.ascender),
        "descender": em(measure.descender),
        "sources": {
            "ascender": _source_json(measure.ascender_source, folder),
            "descender": _source_json(measure.descender_source, folder),
            "top": _source_json(measure.y_max_source, folder),
            "bottom": _source_json(measure.y_min_source, folder),
        },
    }


def _metrics_json(m: vm.VerticalMetrics | None) -> Json | None:
    if m is None:
        return None
    return {
        "typo_ascender": m.typo_ascender,
        "typo_descender": m.typo_descender,
        "typo_line_gap": m.typo_line_gap,
        "hhea_ascender": m.hhea_ascender,
        "hhea_descender": m.hhea_descender,
        "hhea_line_gap": m.hhea_line_gap,
        "win_ascent": m.win_ascent,
        "win_descent": m.win_descent,
    }


def _arguments(options: Options, manual: dict[str, int | None]) -> Json:
    """The arguments of :func:`vm.preview` and :func:`vm.run`, but the font and its family."""
    return {
        "method": vm.Method(options.method),
        "ascender": manual.get("ascender"),
        "descender": manual.get("descender"),
        "line_gap": manual.get("line_gap"),
        "min_line_height": Fraction(options.min_line_height).limit_denominator(1000),
    }


def plan_font(
    path: Path, family: vm.FamilyMeasure, options: Options, manual: dict[str, int | None]
) -> Json:
    """
    What writing gives a font: its values now (``current``) and after (``metrics``), whether it
    changes, its line height (a multiple of the em, before and after) and the notes of ftcli.
    """
    try:
        with Font(path, lazy=True) as font:
            result = vm.preview(font, family, **_arguments(options, manual))
            upm = font.t_head.units_per_em
    except Exception as e:  # noqa: BLE001 - shown on the row of the font
        return {"status": "error", "error": f"{type(e).__name__}: {e}"}
    current = result.current
    return {
        "status": "change" if result.modified else "ok",
        "upm": upm,
        "current": _metrics_json(current),
        "metrics": _metrics_json(result.metrics),
        "line_height": float(result.line_height) if result.line_height is not None else None,
        "line_height_before": (
            (current.typo_ascender - current.typo_descender + current.typo_line_gap) / upm
            if current is not None and upm
            else None
        ),
        "use_typo_metrics": result.use_typo_metrics,
        "os2_version": result.os2_upgraded_from,
        "notes": [{"level": n.level, "text": n.text, "family": n.family} for n in vm.notes(result)],
    }


def set_metrics(
    font: Font,
    family: vm.FamilyMeasure,
    options: Options,
    manual: dict[str, int | None],
    messages: list[str],
) -> bool:
    """Put the values into an open font; whether they change it. ``messages`` gets what was done."""
    result = vm.run(font, family, **_arguments(options, manual))
    messages.append(result.metrics.describe(result.current))
    messages += [n.text for n in vm.notes(result)]
    return bool(result.modified)


def write_font(
    path: Path,
    family: vm.FamilyMeasure,
    options: Options,
    manual: dict[str, int | None],
    save: SaveOptions,
    stamp: bool = False,
) -> Json:
    """Write the values into a font and save it, if they change it."""
    try:
        font = Font(path, recalc_timestamp=stamp)
    except Exception as e:  # noqa: BLE001
        return {"status": "failed", "messages": [f"The font can't be read: {e}"], "out_file": ""}
    try:
        jobs.step("Setting the metrics…")
        messages: list[str] = []
        if not set_metrics(font, family, options, manual, messages):
            return {"status": "unchanged", "messages": messages, "out_file": ""}
        jobs.step("Saving…")
        out_file = save_font(font, save)
        return {"status": "saved", "messages": messages, "out_file": str(out_file)}
    except Exception as e:  # noqa: BLE001
        return {"status": "failed", "messages": [f"{type(e).__name__}: {e}"], "out_file": ""}
    finally:
        font.close()


def command(options: Options, manual: dict[str, int | None]) -> str:
    """The command line that does the same, for "Same as"."""
    parts = ["ftcli fix vertical-metrics"]
    if options.method != DEFAULT_OPTIONS.method:
        parts.append(f"-m {options.method}")
    for name in MANUAL:
        if manual.get(name) is not None:
            parts.append(f"--{name.replace('_', '-')} {manual[name]}")
    if options.method == vm.Method.GF.value and options.min_line_height != float(
        vm.DEFAULT_MIN_LINE_HEIGHT
    ):
        parts.append(f"--min-line-height {options.min_line_height:g}")
    if options.single_family:
        parts.append("--single-family")
    parts.append("FOLDER")
    return " ".join(parts)


#: The glyphs of the preview, besides those of the extremes of the family: a capital, a lowercase
#: with an ascender and one with a descender.
PREVIEW_CODEPOINTS = (0x48, 0x64, 0x67)


def preview_glyphs(path: Path, names: list[str]) -> Json:
    """
    The outlines of the glyphs a preview draws, as SVG paths in font units (y up): ``H``, ``d``,
    ``g`` and the glyphs ``names`` (those that gave the extremes of the family) that the font has,
    once each, at the default location.
    """
    from fontTools.pens.svgPathPen import SVGPathPen

    with Font(path, lazy=True) as font:
        ttfont = font.ttfont
        cmap = ttfont.getBestCmap() or {}
        order = set(ttfont.getGlyphOrder())
        wanted = [cmap[cp] for cp in PREVIEW_CODEPOINTS if cp in cmap]
        wanted += [n for n in names if n in order]
        glyph_set = ttfont.getGlyphSet()
        glyphs = []
        for name in dict.fromkeys(wanted):
            pen = SVGPathPen(glyph_set)
            glyph_set[name].draw(pen)
            glyphs.append(
                {"name": name, "advance": glyph_set[name].width, "path": pen.getCommands()}
            )
        return {"upm": font.t_head.units_per_em, "glyphs": glyphs}
