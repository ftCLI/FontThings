"""
The Outlines and glyphs tool: the commands of foundrytools-cli that change the outlines, the glyphs
and the character map (``ftcli font``, ``cmap``, ``otf check-outlines``/``round-coordinates``,
``subr``/``desubr``, ``ttf decompose``/``scale-upm``), from the operations catalog. Round
coordinates also takes the TrueType fonts (:mod:`font_things.rounding`), which ``ftcli`` does not;
the commands on the subroutines tell the fonts they are of use to (:mod:`font_things.subroutines`).

As in Fix, a check runs every command on a copy of each font in memory and keeps what it would
change: the glyphs (drawn before and after on request), the names, the mappings. Applying runs one
command on the outlines, or the chosen commands on the glyphs in the order of the list, on each
font and saves it once; the bytes of the fonts
saved over the originals are kept, so that Undo puts them back.
"""

from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import Any

from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import Operation, OperationError, get_operation
from foundrytools_cli.lib.utils.unicode import OS_2_UNICODE_RANGES

from font_things import jobs, rounding, subroutines
from font_things.converter import UPM_STEPS
from font_things.fix import _paragraphs, _param_json, _scope, _summary
from font_things.saving import save_font

Json = dict[str, Any]
#: Parameter values of the commands, by operation id.
Params = dict[str, dict[str, Any]]


@dataclass(frozen=True)
class Command:
    """A command of the tool: an operation of the catalog, its name and what it changes."""

    id: str
    group: str
    title: str
    #: What an item of the check is: "glyph" (drawn), "name", "mapping", "subtable", "font".
    unit: str


#: The group of the commands on the ranges the font declares in OS/2.
RANGES = "Character ranges"
SUBROUTINES = "Subroutines"
#: The groups whose commands are applied one at a time: on outlines that another command redrew
#: first, one does not do what its check showed.
ALONE = ("Contours", "Units per em", SUBROUTINES)
#: The commands, in the order of the list and of Apply.
COMMANDS: tuple[Command, ...] = (
    Command("ttf.decompose", "Contours", "Decompose components", "glyph"),
    Command("font.correct-contours", "Contours", "Correct contours", "glyph"),
    Command("otf.check-outlines", "Contours", "Check outlines", "glyph"),
    Command("font.simplify-contours", "Contours", "Simplify contours", "glyph"),
    Command("font.add-extremes", "Contours", "Add extremes", "glyph"),
    Command("otf.round-coordinates", "Contours", "Round coordinates", "glyph"),
    Command("font.remove-glyphs", "Glyphs", "Remove glyphs", "glyph"),
    Command("cmap.rebuild", "Glyphs", "Map glyphs by their names", "mapping"),
    Command("cmap.drop-mac", "Glyphs", "Drop the Macintosh subtables", "subtable"),
    Command("font.set-production-names", "Glyphs", "Production names", "name"),
    Command("font.sort-glyphs", "Glyphs", "Sort glyphs", "font"),
    # After the commands on the characters, which they follow.
    Command("os2.recalc-unicode-ranges", RANGES, "Unicode ranges", "range"),
    Command("os2.recalc-codepage-ranges", RANGES, "Code page ranges", "code page"),
    Command("ttf.scale-upm", "Units per em", "Scale units per em", "font"),
    Command(subroutines.ADD, SUBROUTINES, "Add subroutines", "font"),
    Command(subroutines.REMOVE, SUBROUTINES, "Remove subroutines", "font"),
)
_BY_ID = {c.id: c for c in COMMANDS}
#: The commands that do more here than on the command line, in the place of the catalog's.
_OWN = {rounding.ROUND: rounding.operation(), **subroutines.operations()}

#: How the page names a parameter, when its name alone does not say it.
LABELS = {
    ("font.correct-contours", "min_area"): "Smallest path",
    ("font.correct-contours", "keep_hinting"): "Keep the hinting of the other glyphs",
    ("font.correct-contours", "ignore_errors"): "Leave the glyphs that fail as they are",
    ("font.correct-contours", "keep_unused_subroutines"): "Keep unused subroutines",
    ("font.simplify-contours", "keep_hinting"): "Keep the hinting of the other glyphs",
    ("font.add-extremes", "keep_hinting"): "Keep the hinting of the other glyphs",
    ("font.remove-glyphs", "glyph_names"): "Names",
    ("font.remove-glyphs", "unreachable_only"): "Only those no character or feature reaches",
    ("font.set-production-names", "store_names"): "Store the names in TrueType fonts without them",
    ("font.sort-glyphs", "sort_by"): "By",
    ("cmap.rebuild", "from_glyph_names"): "Also correct the mappings the names contradict",
    ("otf.check-outlines", "subroutinize"): "Subroutinize",
    ("otf.round-coordinates", "subroutinize"): "Subroutinize",
    ("otf.round-coordinates", "drop_hinting_data"): "Drop the hinting data",
    ("ttf.scale-upm", "target_upm"): "Units per em",
    ("os2.recalc-unicode-ranges", "percentage"): "Smallest part of a range (%)",
}
#: The usual values of a number, which its arrow keys go to (as the units per em of the Converter).
STEPS: dict[tuple[str, str], Json] = {
    ("ttf.scale-upm", "target_upm"): {"steps": list(UPM_STEPS), "increment": None}
}
#: The parameters the page does not show (``-gid``: the IDs change with every edit).
HIDDEN = {("font.remove-glyphs", "glyph_ids")}
#: The values the tool starts with, where they differ from the command line's.
DEFAULTS: Params = {
    "font.remove-glyphs": {"unreachable_only": True},
    "ttf.scale-upm": {"target_upm": 1000},
}

#: The code pages by their bit of OS/2.ulCodePageRange, as the OpenType specification names them.
CODE_PAGES = {
    0: "Latin 1",
    1: "Latin 2: Eastern Europe",
    2: "Cyrillic",
    3: "Greek",
    4: "Turkish",
    5: "Hebrew",
    6: "Arabic",
    7: "Windows Baltic",
    8: "Vietnamese",
    16: "Thai",
    17: "Japanese",
    18: "Chinese: Simplified",
    19: "Korean Wansung",
    20: "Chinese: Traditional",
    21: "Korean Johab",
    29: "Macintosh character set",
    30: "OEM character set",
    31: "Symbol character set",
    48: "IBM Greek",
    49: "MS-DOS Russian",
    50: "MS-DOS Nordic",
    51: "Arabic (864)",
    52: "MS-DOS Canadian French",
    53: "Hebrew (862)",
    54: "MS-DOS Icelandic",
    55: "MS-DOS Portuguese",
    56: "IBM Turkish",
    57: "IBM Cyrillic",
    58: "Latin 2 (852)",
    59: "MS-DOS Baltic",
    60: "Greek (737)",
    61: "Arabic (708)",
    62: "Latin 1 (850)",
    63: "US (437)",
}

#: Commands whose items are the glyphs whose outlines change.
_OUTLINE_UNITS = {"glyph"}


def command(op_id: str) -> Command:
    try:
        return _BY_ID[op_id]
    except KeyError:
        raise OperationError(f"Unknown command {op_id}") from None


def operation(op_id: str) -> Operation:
    return _OWN.get(op_id) or get_operation(command(op_id).id)


def catalog() -> list[Json]:
    """What the page shows about each command."""
    out = []
    for c in COMMANDS:
        op = operation(c.id)
        params = []
        for p in op.params:
            if (c.id, p.name) in HIDDEN:
                continue
            params.append(
                {
                    **_param_json(p),
                    "label": LABELS.get((c.id, p.name), ""),
                    **STEPS.get((c.id, p.name), {}),
                }
            )
        out.append(
            {
                "id": c.id,
                "group": c.group,
                "title": c.title,
                "cli": f"{op.group} {op.name}",
                "unit": c.unit,
                "summary": _summary(op),
                "description": _paragraphs(op.description),
                "scope": _scope(op),
                "params": params,
            }
        )
    return out


def bind_params(params: Params) -> Params:
    """
    Every command with all its parameters: the given values, then the tool's defaults, then the
    command line's.

    :raises OperationError: For an unknown command or parameter, or an invalid value.
    """
    unknown = set(params) - set(_BY_ID)
    if unknown:
        raise OperationError(f"Unknown command(s): {', '.join(sorted(unknown))}")
    bound: Params = {}
    for c in COMMANDS:
        op = operation(c.id)
        values = DEFAULTS.get(c.id, {}) | params.get(c.id, {})
        # A command that needs a value it does not have yet (no names to remove) is bound with
        # what it has: the check says what is missing.
        names = {p.name: p for p in op.params}
        bound[c.id] = {k: names[k].check(v) for k, v in values.items() if k in names}
        for name, p in names.items():
            bound[c.id].setdefault(name, p.default)
    return bound


def _sfnt(path: Path) -> tuple[bytes, str | None]:
    """The font as plain sfnt data, decoded once for every command (WOFF2), and what it was."""
    data = path.read_bytes()
    font = TTFont(BytesIO(data), lazy=True)
    try:
        if font.flavor is None:
            return data, None
        flavor, font.flavor = font.flavor, None
        buffer = BytesIO()
        font.save(buffer, reorderTables=False)
        return buffer.getvalue(), flavor
    finally:
        font.close()


def _outlines(ttfont: TTFont) -> dict[str, tuple[Any, ...]]:
    """Each glyph as the list of its drawing commands (its components as components)."""
    glyph_set = ttfont.getGlyphSet()
    found: dict[str, tuple[Any, ...]] = {}
    for name in ttfont.getGlyphOrder():
        pen = RecordingPen()
        try:
            glyph_set[name].draw(pen)
        except Exception:  # noqa: BLE001 - a glyph that can't be drawn counts as changed
            found[name] = ("error",)
            continue
        found[name] = (glyph_set[name].width, tuple(pen.value))
    return found


def _ranges(op_id: str, ttfont: TTFont) -> dict[int, str]:
    """The ranges a font declares, by bit, with their names."""
    os2 = ttfont["OS/2"]
    if op_id == "os2.recalc-codepage-ranges":
        return {bit: CODE_PAGES.get(bit, f"Bit {bit}") for bit in os2.getCodePageRanges()}
    # A bit of several blocks has the name of the first one.
    names = {block.bit_number: block.block_name for block in reversed(OS_2_UNICODE_RANGES)}
    return {bit: names.get(bit, f"Bit {bit}") for bit in os2.getUnicodeRanges()}


def _items(c: Command, before: TTFont, before_outlines: Any, font: Font, result: Any) -> list[str]:
    """What a command changed in a font, as the page lists it."""
    after = font.ttfont
    if c.id == "font.remove-glyphs":
        kept = set(after.getGlyphOrder())
        return [g for g in before.getGlyphOrder() if g not in kept]
    if c.id == "font.set-production-names":
        old, new = before.getGlyphOrder(), after.getGlyphOrder()
        return [f"{a} → {b}" for a, b in zip(old, new, strict=False) if a != b]
    if c.id == "font.sort-glyphs":
        old, new = before.getGlyphOrder(), after.getGlyphOrder()
        moved = sum(a != b for a, b in zip(old, new, strict=False))
        return [f"{moved} glyphs move"] if moved else []
    if c.id == "ttf.scale-upm":
        old_upm, new_upm = before["head"].unitsPerEm, after["head"].unitsPerEm
        return [f"{old_upm} → {new_upm} units per em"] if old_upm != new_upm else []
    if c.group == RANGES:
        was, now_is = _ranges(c.id, before), _ranges(c.id, after)
        return [
            *(f"Add {now_is[bit]}" for bit in sorted(now_is.keys() - was.keys())),
            *(f"Remove {was[bit]}" for bit in sorted(was.keys() - now_is.keys())),
        ]
    if c.unit in _OUTLINE_UNITS:
        now = _outlines(after)
        return sorted(g for g, drawing in now.items() if before_outlines.get(g) != drawing)
    items = [item.replace(" -> ", " → ") for m in result.messages for item in m.items]
    return items or [m.text for m in result.messages if not m.items]


def _messages(result: Any, items: list[str]) -> list[str]:
    """The messages the items do not already say (warnings, mostly)."""
    shown = set(items)
    return [
        str(m)
        for m in result.messages
        if not m.items
        and m.text not in shown
        and not m.text.endswith(("...", ":"))
        and not m.text.startswith("  ")
    ]


def _missing(op: Operation, values: dict[str, Any]) -> str | None:
    """What a command needs before it can run, or None."""
    if op.id == "font.remove-glyphs" and not values.get("glyph_names"):
        # Unchecked, "only the unreachable glyphs" selects nothing either.
        values = {**values, "unreachable_only": values.get("unreachable_only") or None}
    try:
        op.bind(**values)
    except OperationError as e:
        if op.id == "font.remove-glyphs":
            return "Give names to remove, or choose the glyphs no character or feature reaches"
        return str(e).removeprefix(f"{op.id}: ")
    return None


def check_font(path: Path, params: Params, op_ids: list[str] | None = None) -> dict[str, Json]:
    """
    What each command (those of ``op_ids``, or all) would change in a font: ``status`` is
    ``needed`` (with ``items``), ``ok``, ``n/a`` (with ``reason``), ``missing`` (with ``reason``:
    a value to give) or ``error``.
    """
    try:
        data, flavor = _sfnt(path)
        before = TTFont(BytesIO(data), lazy=False)
        before_outlines = _outlines(before)
    except Exception as e:  # noqa: BLE001 - shown on every command of the font
        return {
            c.id: {"status": "error", "messages": [str(e)], "items": []}
            for c in COMMANDS
            if op_ids is None or c.id in op_ids
        }
    report: dict[str, Json] = {}
    for c in COMMANDS:
        if op_ids is not None and c.id not in op_ids:
            continue
        op = operation(c.id)
        font = Font(TTFont(BytesIO(data), lazy=False))
        try:
            reason = op.not_applicable_reason(font) or subroutines.not_for(op.id, flavor)
            if reason is not None:
                report[c.id] = {"status": "n/a", "reason": reason, "messages": [], "items": []}
                continue
            missing = _missing(op, params[c.id])
            if missing is not None:
                report[c.id] = {"status": "missing", "reason": missing, "messages": [], "items": []}
                continue
            jobs.step(f"{c.title}…")
            result = op.run(font, **params[c.id])
            items = _items(c, before, before_outlines, font, result) if result.modified else []
            status = "error" if result.failed else "needed" if items else "ok"
            # The items name the ranges already.
            messages = [] if c.group == RANGES and items else _messages(result, items)
            report[c.id] = {"status": status, "messages": messages, "items": items}
        except Exception as e:  # noqa: BLE001 - a command that fails on a font is reported
            report[c.id] = {
                "status": "error",
                "messages": [f"{type(e).__name__}: {e}"],
                "items": [],
            }
        finally:
            font.close()
    before.close()
    return report


def run_on_copy(path: Path, op_id: str, values: dict[str, Any]) -> tuple[TTFont, TTFont]:
    """A font before and after a command, in memory (for the drawings of the glyphs)."""
    data, _ = _sfnt(path)
    before = TTFont(BytesIO(data), lazy=False)
    font = Font(TTFont(BytesIO(data), lazy=False))
    operation(op_id).run(font, **values)
    return before, font.ttfont


def _drawing(ttfont: TTFont, name: str) -> Json | None:
    """A glyph as an SVG path and its points (x, y, on-curve), with its advance width."""
    glyph_set = ttfont.getGlyphSet()
    if name not in glyph_set:
        return None
    glyph = glyph_set[name]
    pen = SVGPathPen(glyph_set)
    glyph.draw(pen)
    points: list[list[int]] = []

    class _Points:
        def beginPath(self, **kwargs: Any) -> None: ...  # noqa: N802
        def endPath(self) -> None: ...  # noqa: N802
        def addComponent(self, *args: Any, **kwargs: Any) -> None: ...  # noqa: N802

        def addPoint(  # noqa: N802
            self, pt: tuple[float, float], segmentType: str | None = None, *args: Any, **kw: Any
        ) -> None:
            points.append([round(pt[0]), round(pt[1]), 1 if segmentType else 0])

    try:
        glyph.drawPoints(_Points())
    except Exception:  # noqa: BLE001 - the outline is drawn, without its points
        points = []
    return {"d": pen.getCommands(), "pts": points, "adv": glyph.width}


def glyph_drawings(before: TTFont, after: TTFont, name: str) -> Json:
    """A glyph before and after a command, and the vertical metrics of the em."""
    return {
        "glyph": name,
        "before": _drawing(before, name),
        "after": _drawing(after, name),
        "upm": before["head"].unitsPerEm,
    }


def apply_commands(
    path: Path, op_ids: list[str], params: Params, options: SaveOptions, stamp: bool = False
) -> Json:
    """
    Run the commands in order on a font and save it once, if one of them changed it; a command
    that does not apply to the font, or lacks a value, is skipped. ``before`` holds the bytes of
    the file before (for Undo) when the font is saved over it.
    """
    messages: list[str] = []
    try:
        original = path.read_bytes()
        font = Font(path, recalc_timestamp=stamp)
    except Exception as e:  # noqa: BLE001
        return {"status": "failed", "messages": [f"The font can't be read: {e}"], "out_file": ""}
    try:
        changed = False
        for op_id in op_ids:
            c = command(op_id)
            op = operation(c.id)
            if (
                op.not_applicable_reason(font) is not None
                or subroutines.not_for(op.id, font.ttfont.flavor)
                or _missing(op, params[op_id])
            ):
                continue
            jobs.step(f"{c.title}…")
            try:
                result = op.run(font, **params[op_id])
            except Exception as e:  # noqa: BLE001
                messages.append(f"{c.title}: {type(e).__name__}: {e}")
                return {"status": "failed", "messages": messages, "out_file": ""}
            messages.extend(f"{c.title}: {m}" for m in result.messages)
            if result.failed:
                return {"status": "failed", "messages": messages, "out_file": ""}
            changed = changed or result.modified
        if not changed:
            return {"status": "unchanged", "messages": messages, "out_file": ""}
        jobs.step("Saving…")
        out_file = save_font(font, options)
        report: Json = {"status": "saved", "messages": messages, "out_file": str(out_file)}
        if Path(out_file).resolve() == path.resolve():
            report["before"] = original
        return report
    except Exception as e:  # noqa: BLE001 - the save itself
        messages.append(f"The font can't be saved: {e}")
        return {"status": "failed", "messages": messages, "out_file": ""}
    finally:
        font.close()
