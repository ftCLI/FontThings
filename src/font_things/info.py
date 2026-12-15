"""
The Font info tool: the values of the font tables, one row per font, as ``ftcli os2 …`` sets
them; the records of the ``name`` table (:mod:`font_things.name_records`).

An edit waits in memory as a call of a foundrytools-cli operation. What each font would get is
computed on a copy of the font in memory, so the table shows each value now and after writing,
with the side effects of the operations (setting Regular clears Italic and Bold, for example).
Writing runs the operations on each font in a fixed order and saves it once.
"""

from collections.abc import Callable, Iterator
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

from foundrytools_cli.lib.batch import SaveOptions, save_font
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import Level, Param, get_operation

from font_things import name_records

Json = dict[str, Any]
Value = int | float | str | bool | None


@dataclass(frozen=True)
class Column:
    """A value of a table, shown in a column; set by an operation, or only recalculated."""

    key: str
    #: A short plain title, shown in the table.
    name: str
    #: The field of the table that holds the value, shown in the tooltip.
    field: str
    #: ``int``, ``float``, ``text``, ``flag`` or ``choice``.
    kind: str
    read: Callable[[Font], Value]
    #: The operation that sets the value, and its parameter; ``None`` for a value that is only
    #: recalculated, or only shown.
    op: str | None = None
    param: str | None = None
    #: The operation of the Recalculate menu that computes the value.
    recalc: str | None = None
    choices: tuple[tuple[int, str], ...] = ()
    #: A flag that the operation can only set (Regular: setting Italic or Bold clears it).
    set_only: bool = False
    #: A flag shown as a letter, in a group of kind ``flags`` or ``menu``.
    letter: str = ""
    #: A flag that is rarely set: shown after the others, past a divider.
    rare: bool = False


@dataclass(frozen=True)
class Group:
    """Columns shown together under a title; the table can hide a group."""

    id: str
    title: str
    #: The name on the button that shows or hides the group.
    button: str
    #: How the columns are shown: ``columns``, one column each; ``flags``, the flags as letters
    #: in one column; ``menu``, a value and the flags after it in one cell, set from one menu.
    kind: str
    columns: tuple[Column, ...]


@dataclass(frozen=True)
class Recalc:
    """An operation of the Recalculate menu, and the values it changes (for the preview)."""

    title: str
    get: Callable[[Font], Any]
    put: Callable[[Font, Any], None]
    #: Computed again in every preview, instead of putting back the value computed when it was
    #: asked: a quick recalculation that follows the edits before it (the average width follows
    #: the OS/2 version, the caret offset follows the italic angle), as writing does.
    again: bool = False


EMBEDDING = ((0, "Installable"), (2, "Restricted"), (4, "Preview & Print"), (8, "Editable"))
OS2_VERSIONS = tuple((v, str(v)) for v in range(1, 6))


def _avg_width(font: Font) -> int:
    return int(font.t_os_2.table.xAvgCharWidth)


def _set_avg_width(font: Font, value: int) -> None:
    font.t_os_2.table.xAvgCharWidth = value


def _set(attr: str) -> Callable[[Font, Any], None]:
    def put(font: Font, value: Any) -> None:
        setattr(font.t_os_2, attr, value)

    return put


#: The Recalculate menu, in order.
RECALCS: dict[str, Recalc] = {
    "os2.recalc-x-height": Recalc(
        "x-height (sxHeight)", lambda f: f.t_os_2.x_height, _set("x_height")
    ),
    "os2.recalc-cap-height": Recalc(
        "Cap height (sCapHeight)", lambda f: f.t_os_2.cap_height, _set("cap_height")
    ),
    "os2.recalc-avg-width": Recalc(
        "Average width (xAvgCharWidth)", _avg_width, _set_avg_width, again=True
    ),
    "os2.recalc-unicode-ranges": Recalc(
        "Unicode ranges",
        lambda f: sorted(f.t_os_2.unicode_ranges),
        lambda f, v: setattr(f.t_os_2, "unicode_ranges", set(v)),
    ),
    "os2.recalc-codepage-ranges": Recalc(
        "Code page ranges",
        lambda f: sorted(f.t_os_2.codepage_ranges),
        lambda f, v: setattr(f.t_os_2, "codepage_ranges", set(v)),
    ),
    "os2.recalc-max-context": Recalc(
        "Max context (usMaxContext)", lambda f: f.t_os_2.max_context, _set("max_context")
    ),
    "hhea.recalc-caret-offset": Recalc(
        "Caret offset (caretOffset)",
        lambda f: f.t_hhea.caret_offset,
        lambda f, v: setattr(f.t_hhea, "caret_offset", v),
        again=True,
    ),
}


def _flag(name: str) -> Callable[[Font], Value]:
    return lambda f: bool(getattr(f.t_os_2.fs_selection, name))


def _fs(name: str, param: str, bit: int, letter: str, attr: str = "", rare: bool = False) -> Column:
    """A flag of ``OS/2.fsSelection``, shown as a letter."""
    return Column(
        f"os2.{param.replace('_', '-')}",
        name,
        f"fsSelection bit {bit}",
        "flag",
        _flag(attr or param),
        "os2.fsselection",
        param,
        letter=letter,
        rare=rare,
    )


OS2_GROUPS = (
    Group(
        "classes",
        "Version and classes",
        "Classes",
        "columns",
        (
            Column(
                "os2.version",
                "Version",
                "version",
                "choice",
                lambda f: f.t_os_2.version,
                "os2.upgrade",
                "target_version",
                choices=OS2_VERSIONS,
            ),
            Column(
                "os2.weight",
                "Weight",
                "usWeightClass",
                "int",
                lambda f: f.t_os_2.weight_class,
                "os2.set-attrs",
                "weight_class",
            ),
            Column(
                "os2.width",
                "Width",
                "usWidthClass",
                "int",
                lambda f: f.t_os_2.width_class,
                "os2.set-attrs",
                "width_class",
            ),
            Column(
                "os2.vendor",
                "Vendor",
                "achVendID",
                "text",
                lambda f: f.t_os_2.vendor_id,
                "os2.set-attrs",
                "vendor_id",
            ),
        ),
    ),
    Group(
        "fstype",
        "Embedding (fsType)",
        "Embedding",
        "menu",
        (
            Column(
                "os2.embedding",
                "Embedding",
                "fsType bits 0-3",
                "choice",
                lambda f: f.t_os_2.embed_level,
                "os2.fstype",
                "embed_level",
                choices=EMBEDDING,
            ),
            Column(
                "os2.no-subsetting",
                "No subsetting",
                "fsType bit 8",
                "flag",
                lambda f: f.t_os_2.no_subsetting,
                "os2.fstype",
                "no_subsetting",
                letter="NS",
            ),
            Column(
                "os2.bitmap-only",
                "Bitmap embedding only",
                "fsType bit 9",
                "flag",
                lambda f: f.t_os_2.bitmap_embed_only,
                "os2.fstype",
                "bitmap_embed_only",
                letter="BO",
            ),
        ),
    ),
    Group(
        "fsselection",
        "Style (fsSelection)",
        "Style",
        "flags",
        (
            _fs("Italic", "italic", 0, "I"),
            _fs("Bold", "bold", 5, "B"),
            replace(_fs("Regular", "regular", 6, "R"), set_only=True),
            _fs("Oblique", "oblique", 9, "O"),
            replace(_fs("WWS", "wws_consistent", 8, "W"), key="os2.wws"),
            replace(_fs("Use typo metrics", "use_typo_metrics", 7, "T"), key="os2.typo-metrics"),
            _fs("Underscore", "underscore", 1, "U", rare=True),
            _fs("Negative", "negative", 2, "N", rare=True),
            _fs("Outline", "outline", 3, "L", attr="outlined", rare=True),
            _fs("Strikeout", "strikeout", 4, "S", rare=True),
        ),
    ),
    Group(
        "heights",
        "Heights and widths",
        "Heights",
        "columns",
        (
            Column(
                "os2.x-height",
                "x-height",
                "sxHeight",
                "int",
                lambda f: f.t_os_2.x_height,
                "os2.set-attrs",
                "x_height",
                recalc="os2.recalc-x-height",
            ),
            Column(
                "os2.cap-height",
                "Cap height",
                "sCapHeight",
                "int",
                lambda f: f.t_os_2.cap_height,
                "os2.set-attrs",
                "cap_height",
                recalc="os2.recalc-cap-height",
            ),
            Column(
                "os2.avg-width",
                "Avg width",
                "xAvgCharWidth",
                "int",
                _avg_width,
                recalc="os2.recalc-avg-width",
            ),
        ),
    ),
    Group(
        "ranges",
        "Ranges and context",
        "Ranges",
        "columns",
        (
            Column(
                "os2.unicode-ranges",
                "Unicode",
                "ulUnicodeRange1-4 (bits set)",
                "int",
                lambda f: len(f.t_os_2.unicode_ranges),
                recalc="os2.recalc-unicode-ranges",
            ),
            Column(
                "os2.code-pages",
                "Code pages",
                "ulCodePageRange1-2 (bits set)",
                "int",
                lambda f: len(f.t_os_2.codepage_ranges),
                recalc="os2.recalc-codepage-ranges",
            ),
            Column(
                "os2.max-context",
                "Max context",
                "usMaxContext",
                "int",
                lambda f: f.t_os_2.max_context,
                recalc="os2.recalc-max-context",
            ),
        ),
    ),
)


def _hhea(attr: str) -> Callable[[Font], Value]:
    return lambda f: int(getattr(f.t_hhea, attr))


def _slope_angle(font: Font) -> float:
    return round(font.t_hhea.run_rise_angle, 2)


HHEA_GROUPS = (
    Group(
        "metrics",
        "Vertical metrics",
        "Metrics",
        "columns",
        (
            Column(
                "hhea.ascent",
                "Ascender",
                "ascender",
                "int",
                _hhea("ascent"),
                "hhea.set-attrs",
                "ascent",
            ),
            Column(
                "hhea.descent",
                "Descender",
                "descender",
                "int",
                _hhea("descent"),
                "hhea.set-attrs",
                "descent",
            ),
            Column(
                "hhea.line-gap",
                "Line gap",
                "lineGap",
                "int",
                _hhea("line_gap"),
                "hhea.set-attrs",
                "line_gap",
            ),
        ),
    ),
    Group(
        "caret",
        "Caret",
        "Caret",
        "columns",
        (
            Column(
                "hhea.rise",
                "Slope rise",
                "caretSlopeRise",
                "int",
                _hhea("caret_slope_rise"),
                "hhea.set-attrs",
                "caret_slope_rise",
            ),
            Column(
                "hhea.run",
                "Slope run",
                "caretSlopeRun",
                "int",
                _hhea("caret_slope_run"),
                "hhea.set-attrs",
                "caret_slope_run",
            ),
            Column("hhea.angle", "Slope angle", "atan(run / rise), degrees", "float", _slope_angle),
            Column(
                "hhea.offset",
                "Offset",
                "caretOffset",
                "int",
                _hhea("caret_offset"),
                "hhea.set-attrs",
                "caret_offset",
                recalc="hhea.recalc-caret-offset",
            ),
        ),
    ),
)

POST_GROUPS = (
    Group(
        "style",
        "Italic angle and pitch",
        "Style",
        "columns",
        (
            Column(
                "post.italic-angle",
                "Italic angle",
                "italicAngle",
                "float",
                lambda f: round(f.t_post.italic_angle, 2),
                "post.set-attrs",
                "italic_angle",
            ),
            Column(
                "post.fixed-pitch",
                "Fixed pitch",
                "isFixedPitch",
                "flag",
                lambda f: bool(f.t_post.fixed_pitch),
                "post.set-attrs",
                "fixed_pitch",
            ),
        ),
    ),
    Group(
        "underline",
        "Underline",
        "Underline",
        "columns",
        (
            Column(
                "post.underline-position",
                "Position",
                "underlinePosition",
                "int",
                lambda f: int(f.t_post.underline_position),
                "post.set-attrs",
                "underline_position",
            ),
            Column(
                "post.underline-thickness",
                "Thickness",
                "underlineThickness",
                "int",
                lambda f: int(f.t_post.underline_thickness),
                "post.set-attrs",
                "underline_thickness",
            ),
        ),
    ),
    Group(
        "format",
        "Glyph names",
        "Format",
        "columns",
        (
            Column(
                "post.format",
                "Format",
                "formatType (2: names stored, 3: none)",
                "text",
                lambda f: f"{f.t_post.table.formatType:g}",
            ),
        ),
    ),
)


#: The tabs of the tool, in the order of the header, with their groups of columns; the ones
#: without groups are not built yet.
GROUPS: dict[str, tuple[Group, ...]] = {
    "name": (),
    "OS/2": OS2_GROUPS,
    "hhea": HHEA_GROUPS,
    "post": POST_GROUPS,
    "head": (),
    "CFF": (),
}
TABS: dict[str, tuple[Column, ...]] = {
    tab: tuple(c for g in groups for c in g.columns) for tab, groups in GROUPS.items()
}
#: The tabs that show the records of a table (one font at a time), not values in columns.
RECORD_TABS = ("name",)
#: The table each tab needs in a font.
TABLE_TAGS = {"OS/2": "OS/2", "hhea": "hhea", "post": "post", "head": "head", "CFF": "CFF "}
#: The ftcli commands of each tab, for the tabs not built yet.
COMMANDS = {
    "name": "ftcli name",
    "OS/2": "ftcli os2",
    "hhea": "ftcli hhea",
    "post": "ftcli post",
    "head": "",
    "CFF": "ftcli cff",
}

COLUMNS: dict[str, Column] = {c.key: c for columns in TABS.values() for c in columns}
#: The order in which writing runs the operations: the version first (the values of version 2
#: need it), then the recalculations, then the values set by hand, which win.
ORDER = (
    "os2.upgrade",
    # The caret offset is computed from the italic angle.
    "post.set-attrs",
    *RECALCS,
    "os2.fstype",
    "os2.fsselection",
    "os2.set-attrs",
    "hhea.set-attrs",
)


#: The parameters an edit removes: Regular clears Italic and Bold, which clear Regular.
CONFLICTS = {
    ("os2.fsselection", "regular"): ("italic", "bold"),
    ("os2.fsselection", "italic"): ("regular",),
    ("os2.fsselection", "bold"): ("regular",),
}


@dataclass
class FontEdits:
    """The edits of a font, waiting to be written."""

    #: The parameters of the operations that set values, by operation id.
    params: dict[str, dict[str, Any]] = field(default_factory=dict)
    #: The recalculations, with the values they computed (shown until written).
    recalcs: dict[str, Any] = field(default_factory=dict)
    #: The options of the recalculations (``-p``, ``-gn``), used again when writing.
    recalc_params: dict[str, dict[str, Any]] = field(default_factory=dict)
    #: The ``ftcli name`` commands, in the order they were given, after the other operations
    #: (the unique ID takes the vendor ID set in OS/2): the number of the action that gave
    #: each one (for Undo), the operation and its parameters.
    names: list[tuple[int, str, dict[str, Any]]] = field(default_factory=list)

    def __bool__(self) -> bool:
        return bool(self.params or self.recalcs or self.names)

    def set_recalc(self, op_id: str, value: Any, params: dict[str, Any]) -> None:
        self.recalcs[op_id] = value
        self.recalc_params[op_id] = params

    def drop_recalc(self, op_id: str) -> None:
        self.recalcs.pop(op_id, None)
        self.recalc_params.pop(op_id, None)

    def calls(self) -> Iterator[tuple[str, dict[str, Any]]]:
        """The operations to run, in :data:`ORDER`, with their parameters."""
        for op_id in ORDER:
            if op_id in self.recalcs:
                yield op_id, self.recalc_params.get(op_id, {})
            elif op_id in self.params:
                yield op_id, self.params[op_id]
        for _, op_id, params in self.names:
            yield op_id, params


def group_json(group: Group) -> Json:
    return {
        "id": group.id,
        "title": group.title,
        "button": group.button,
        "kind": group.kind,
        "columns": [c.key for c in group.columns],
    }


def column_json(column: Column) -> Json:
    op = get_operation(column.op) if column.op else None
    param = next(p for p in op.params if p.name == column.param) if op else None
    return {
        "key": column.key,
        "name": column.name,
        "field": column.field,
        "letter": column.letter,
        "rare": column.rare,
        "kind": column.kind,
        "editable": op is not None,
        "set_only": column.set_only,
        "choices": [list(c) for c in column.choices],
        "min": param.min if param else None,
        "max": param.max if param else None,
        "help": " ".join((param.help if param else "").replace("``", "").split()),
        "recalc": column.recalc,
    }


#: The labels of the options in the dialogs, and what an empty one means.
PARAM_LABELS = {
    "percentage": ("Minimum coverage (%)", ""),
    "glyph_name": ("Glyph", "None: the flat height"),
    "name_ids": ("Name IDs", "All"),
    "skip_name_ids": ("Skip name IDs", "None"),
    "platform_id": ("Platform", "All"),
    "language_string": ("Language", "All"),
    "old_string": ("Find", ""),
    "new_string": ("Replace with", ""),
    "name_string": ("String", ""),
    "name_id": ("Name ID", ""),
    "alternate": ("Alternate", ""),
}
#: When ``-p`` is not given, set-name and the build commands write Windows records, and
#: Macintosh ones only to fonts that have them.
WRITE_PLATFORMS = "Windows, and Macintosh if the font has Macintosh names"


def _param_json(param: Param) -> Json:
    label, empty = PARAM_LABELS.get(param.name, (param.name.replace("_", " ").capitalize(), ""))
    kind = (
        "bool"
        if param.type is bool
        else "list"
        if param.multiple
        else "float"
        if param.type is float
        else "int"
        if param.type is int
        else "text"
    )
    choices: list[list[Any]] = []
    if param.name == "platform_id":
        kind = "choice"
        values = param.choices or (0, 1, 3)
        if param.choices:
            empty = WRITE_PLATFORMS
        choices = [[v, name_records.PLATFORMS[v]] for v in values]
    return {
        "name": param.name,
        "label": label,
        "kind": kind,
        "default": param.default,
        "empty": empty,
        "required": param.required,
        "choices": choices,
        "min": param.min,
        "max": param.max,
        "flag": param.flags[0] if param.flags else "",
        "help": " ".join(param.help.replace("``", "").split()),
    }


def op_json(op_id: str, title: str) -> Json:
    """An operation of a menu, with the options of its command (``-p``, ``-gn``, ``-n``)."""
    return {
        "id": op_id,
        "title": title,
        "command": "ftcli " + op_id.replace(".", " "),
        # The name ID before its string (set-name).
        "params": [
            _param_json(p)
            for p in sorted(get_operation(op_id).params, key=lambda p: p.name != "name_id")
        ],
    }


def recalc_json(op_id: str) -> Json:
    """A recalculation of the menu, with the options of its operation (``-p``, ``-gn``)."""
    return op_json(op_id, RECALCS[op_id].title)


def name_menus_json() -> Json:
    """The ``ftcli name`` commands of the toolbar of the name tab."""
    return {
        "delete": [op_json(o, t) for o, t in name_records.DELETE_MENU],
        "build": [op_json(o, t) for o, t in name_records.BUILD_MENU],
        "others": {o: op_json(o, t) for o, t in name_records.OTHERS},
        "name_ids": {str(k): v for k, v in name_records.NAME_IDS.items()},
    }


def check_params(op_id: str, params: dict[str, Any]) -> dict[str, Any]:
    """
    The options of an operation, checked by it; empty ones are left out, but for the new string
    of ``find-replace``: an empty one removes the old string.
    """
    given = {k: v for k, v in params.items() if v is not None and (v != "" or k == "new_string")}
    missing = [p.name for p in get_operation(op_id).params if p.required and p.name not in given]
    if missing:
        label = PARAM_LABELS.get(missing[0], (missing[0],))[0]
        raise ValueError(f"{label}: a value is required.")
    try:
        return get_operation(op_id).bind(**given)
    except Exception as e:
        raise ValueError(str(e).split(": ", 2)[-1]) from e


def check_value(column: Column, value: Any) -> Any:
    """
    The value, checked by the operation that sets it.

    :raises ValueError: For a value that is only recalculated, or that the operation refuses.
    """
    if column.op is None or column.param is None:
        raise ValueError(
            f"{column.name} is only recalculated."
            if column.recalc
            else f"{column.name} is only shown: ftcli doesn't set it."
        )
    if column.set_only and value is not True:
        raise ValueError(f"{column.name} can only be set: set Italic or Bold to clear it.")
    try:
        return get_operation(column.op).bind(**{column.param: value})[column.param]
    except Exception as e:
        raise ValueError(str(e).split(": ", 2)[-1]) from e


def set_value(edits: FontEdits, column: Column, value: Any, now: Value) -> None:
    """
    Add an edit: the operation of the column with the value. A value equal to the one the font
    has now removes the edit; a value set by hand replaces its recalculation.
    """
    if column.op is None or column.param is None:
        raise ValueError(f"{column.name} can't be set.")
    if column.recalc:
        edits.drop_recalc(column.recalc)
    params = edits.params.setdefault(column.op, {})
    for other in CONFLICTS.get((column.op, column.param), ()):
        params.pop(other, None)
    if value == now or (column.op == "os2.upgrade" and now is not None and value <= now):
        params.pop(column.param, None)
    else:
        params[column.param] = value
    if not params:
        del edits.params[column.op]


def _open(path: Path) -> Font:
    """A copy of the font in memory, read when needed: changed, never saved."""
    return Font(path, lazy=True)


def _read_tab(font: Font, tab: str) -> dict[str, Value]:
    if tab in RECORD_TABS:
        return name_records.read_records(font)
    return _read(font, TABS[tab])


def _read(font: Font, columns: tuple[Column, ...]) -> dict[str, Value]:
    values: dict[str, Value] = {}
    for column in columns:
        try:
            values[column.key] = column.read(font)
        except Exception:  # noqa: BLE001 - a missing table or a version without the field
            values[column.key] = None
    return values


def _has(font: Font, tab: str) -> bool:
    return TABLE_TAGS.get(tab, tab) in font.ttfont


def read_values(path: Path, tab: str) -> dict[str, Value]:
    """The values of a tab in a font, as it is now; ``None`` where the font has none."""
    font = _open(path)
    try:
        if not _has(font, tab):
            return dict.fromkeys((c.key for c in TABS[tab]), None)
        return _read_tab(font, tab)
    finally:
        font.close()


def _run(font: Font, op_id: str, params: dict[str, Any]) -> list[str]:
    """
    Run an operation on a font: its warnings. The other messages (``underline_thickness: 50 ->
    60``) say what the table already shows.

    :raises RuntimeError: If the operation failed.
    """
    op = get_operation(op_id)
    reason = op.not_applicable_reason(font)
    if reason is not None:
        return [f"{op.name}: {reason}"]
    result = op.run(font, **op.bind(**params))
    if result.failed:
        raise RuntimeError("; ".join(f"{op.name}: {m}" for m in result.messages) or op.name)
    return [f"{op.name}: {m}" for m in result.messages if m.level in (Level.WARNING, Level.ERROR)]


@dataclass
class Preview:
    """A tab of a font after writing its edits."""

    #: The values of the tab.
    values: dict[str, Value]
    #: The warnings of the operations.
    messages: list[str]
    #: Whether writing changes the font, in any table: commands that undo each other (a name
    #: added, then deleted) or that find nothing to do leave it as it is.
    modified: bool


def preview(path: Path, tab: str, edits: FontEdits) -> Preview:
    """
    A tab of a font after writing the edits, computed on a copy of the font in memory (the
    recalculations put back their computed values, the quick ones run again).
    """
    font = _open(path)
    try:
        messages: list[str] = []
        for op_id, params in edits.calls():
            if op_id in edits.recalcs and not RECALCS[op_id].again:
                RECALCS[op_id].put(font, edits.recalcs[op_id])
            else:
                done = _run(font, op_id, params)
                if op_id not in edits.recalcs:
                    messages.extend(done)
        return Preview(_read_tab(font, tab), messages, font.is_modified)
    finally:
        font.close()


def recalc(
    path: Path, op_id: str, edits: FontEdits, params: dict[str, Any] | None = None
) -> tuple[Any, Any]:
    """
    What a recalculation computes for a font, on a copy in memory after the edits that writing
    runs before it (the OS/2 version, the italic angle): the values before and after it.
    """
    font = _open(path)
    try:
        for prior, prior_params in edits.calls():
            # The name commands come after all the others.
            if prior not in ORDER or ORDER.index(prior) >= ORDER.index(op_id):
                break
            if prior in edits.recalcs and not RECALCS[prior].again:
                RECALCS[prior].put(font, edits.recalcs[prior])
            else:
                _run(font, prior, prior_params)
        before = RECALCS[op_id].get(font)
        _run(font, op_id, params or {})
        return before, RECALCS[op_id].get(font)
    finally:
        font.close()


def write_font(path: Path, edits: FontEdits, options: SaveOptions) -> Json:
    """
    Run the operations of the edits on a font and save it once, if they changed it. An operation
    that fails leaves the font unsaved.
    """
    try:
        font = Font(path)
    except Exception as e:  # noqa: BLE001
        return {"status": "failed", "messages": [f"The font can't be read: {e}"], "out_file": ""}
    messages: list[str] = []
    try:
        for op_id, params in edits.calls():
            try:
                messages.extend(_run(font, op_id, params))
            except Exception as e:  # noqa: BLE001
                messages.append(str(e))
                return {"status": "failed", "messages": messages, "out_file": ""}
        # The tables compared with the font as it was read: commands that undo each other leave
        # it unchanged.
        if not font.is_modified:
            return {"status": "unchanged", "messages": messages, "out_file": ""}
        out_file = save_font(font, options)
        return {"status": "saved", "messages": messages, "out_file": str(out_file)}
    except Exception as e:  # noqa: BLE001 - the save itself
        messages.append(f"The font can't be saved: {e}")
        return {"status": "failed", "messages": messages, "out_file": ""}
    finally:
        font.close()
