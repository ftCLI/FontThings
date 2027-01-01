"""
The values of the font tables in the Fonts tool, one row per font, as ``ftcli os2 …`` sets
them; the records of the ``name`` table (:mod:`font_things.name_records`); the names of the
``CFF`` table, set by the ``ftcli cff`` commands (:mod:`font_things.cff_names`); ``head``, only
shown.

An edit waits in memory as a call of a foundrytools-cli operation. What each font would get is
computed on a copy of the font in memory, so Fonts shows each value now and after writing,
with the side effects of the operations (setting Regular clears Italic and Bold, for example).
Writing runs the operations on each font in a fixed order and saves it once.
"""

from collections.abc import Callable, Iterator
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import Level, Operation, Param

from font_things import caret, cff_names, name_records
from font_things.saving import save_font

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
    #: ``int``, ``float``, ``text`` (a short code: the vendor ID, a version), ``string`` (a
    #: name, in a wider column), ``flag``, ``choice`` or ``bits`` (a whole bit field as a
    #: number, for the Bits panel; its bits are columns of their own).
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
    #: The width of the column in pixels; 0: by its kind.
    width: int = 0
    #: Shown in the table; ``False``: only in the Bits panel (the legacy style bits, and the
    #: fields as numbers, kind ``bits``).
    table: bool = True
    #: The operation that deletes the value, and its flag: for a value that can be removed
    #: from the font (the names of CFF and its unique ID). Emptied, such a value is deleted.
    delete: tuple[str, str] | None = None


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


def operation(op_id: str) -> Operation:
    """An operation of the catalog, or one of Fonts' own: the ``cff`` commands and the caret."""
    return caret.OPERATIONS.get(op_id) or cff_names.operation(op_id)


def _caret(font: Font) -> list[int]:
    hhea = font.t_hhea
    return [hhea.caret_slope_rise, hhea.caret_slope_run, hhea.caret_offset]


def _set_caret(font: Font, value: list[int]) -> None:
    hhea = font.t_hhea
    hhea.caret_slope_rise, hhea.caret_slope_run, hhea.caret_offset = value


def _style_flags(font: Font) -> list[int]:
    return [int(font.t_os_2.table.fsSelection), int(font.ttfont["head"].macStyle)]


def _set_style_flags(font: Font, value: list[int]) -> None:
    font.t_os_2.table.fsSelection, font.ttfont["head"].macStyle = value


#: The fix of the style flags (``ftcli fix fs-selection``), as a recalculation.
STYLE_FLAGS = "fix.fs-selection"
#: The version of the OS/2 table that has every value the pages edit, and the oldest one that is
#: not a problem: before it there is no x-height, cap height nor max context.
NEW_OS2, OLDEST_OS2 = 4, 2
#: The values that need a version of the OS/2 table, by operation and parameter.
NEEDS_OS2 = {
    ("os2.fsselection", "use_typo_metrics"): 4,
    ("os2.fsselection", "wws_consistent"): 4,
    ("os2.fsselection", "oblique"): 4,
    ("os2.set-attrs", "x_height"): 2,
    ("os2.set-attrs", "cap_height"): 2,
}
#: The italic angle, which the caret follows.
ITALIC_ANGLE, ITALIC_ANGLE_PARAM = "post.italic-angle", "italic_angle"
#: The recalculation of the caret, slope and offset: part of :data:`SLOPE` and of an edit of the
#: angle, never offered alone.
CARET = caret.RECALC_CARET.id
#: The recalculation of the whole slope (:func:`slope`): it is not an operation but edits of the
#: angle, the caret and the Italic flag, each one seen and taken back as if set by hand.
SLOPE, SLOPE_TITLE = "post.recalc-slope", "Slope (angle, caret and italic bits)"
#: Two angles (degrees) are the same within this, as for ``ftcli fix italic-angle``: the angle
#: the designer declared (-11) stays when the glyphs measure about the same (-11.25).
ANGLE_TOLERANCE = 0.5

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
    # The slope and the offset together, from the italic angle: an edit of the angle adds it.
    CARET: Recalc("Caret (slope and offset)", _caret, _set_caret, again=True),
    # Regular follows Bold and Italic, and head.macStyle follows OS/2.fsSelection: the fix of
    # the Fix tool, which Fonts offers where it sees that the flags contradict each other.
    STYLE_FLAGS: Recalc("Style flags (fsSelection)", _style_flags, _set_style_flags, again=True),
}


def _flag(name: str) -> Callable[[Font], Value]:
    return lambda f: bool(getattr(f.t_os_2.fs_selection, name))


def _fs(name: str, param: str, bit: int, letter: str) -> Column:
    """A flag of ``OS/2.fsSelection``, shown as a letter."""
    return Column(
        f"os2.{param.replace('_', '-')}",
        name,
        f"fsSelection bit {bit}",
        "flag",
        _flag(param),
        "os2.fsselection",
        param,
        letter=letter,
    )


def _bit_field(key: str, field: str, read: Callable[[Font], Any]) -> Column:
    """A whole bit field as a number, for the Bits panel: its bits are columns of their own."""
    return Column(f"{key}-bits", field, field, "bits", lambda f: int(read(f)), table=False)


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
            _bit_field("os2.fs-type", "fsType", lambda f: f.t_os_2.table.fsType),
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
            replace(_fs("Regular", "regular", 6, "R"), set_only=True, recalc=STYLE_FLAGS),
            _fs("Oblique", "oblique", 9, "O"),
            replace(_fs("WWS consistent", "wws_consistent", 8, "W"), key="os2.wws"),
            replace(_fs("Use typo metrics", "use_typo_metrics", 7, "T"), key="os2.typo-metrics"),
            # Bits 1-4: legacy styles that the applications of today ignore, so not in the
            # table; the Bits panel shows and sets them.
            replace(_fs("Underscore", "underscore", 1, "U"), table=False),
            replace(_fs("Negative", "negative", 2, "N"), table=False),
            replace(_fs("Outlined", "outline", 3, "L"), key="os2.outlined", table=False),
            replace(_fs("Strikeout", "strikeout", 4, "S"), table=False),
            _bit_field("os2.fs-selection", "fsSelection", lambda f: f.t_os_2.table.fsSelection),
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
            ),
            Column(
                "os2.code-pages",
                "Code pages",
                "ulCodePageRange1-2 (bits set)",
                "int",
                lambda f: len(f.t_os_2.codepage_ranges),
            ),
            Column(
                "os2.max-context",
                "Max context",
                "usMaxContext",
                "int",
                lambda f: f.t_os_2.max_context,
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
                recalc=CARET,
            ),
            Column(
                "hhea.run",
                "Slope run",
                "caretSlopeRun",
                "int",
                _hhea("caret_slope_run"),
                "hhea.set-attrs",
                "caret_slope_run",
                recalc=CARET,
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
                recalc=CARET,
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
                recalc=SLOPE,
            ),
            Column(
                "post.fixed-pitch",
                "Monospaced",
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


#: The dates of ``head`` count the seconds from 1904.
EPOCH = datetime(1904, 1, 1, tzinfo=UTC)


def _head(read: Callable[[Any], Value]) -> Callable[[Font], Value]:
    return lambda f: read(f.ttfont["head"])


def _date(seconds: int) -> str:
    try:
        return (EPOCH + timedelta(seconds=int(seconds))).strftime("%Y-%m-%d %H:%M")
    except (OverflowError, ValueError):
        return str(seconds)


def _bits(value: int) -> str:
    return ", ".join(str(bit) for bit in range(16) if value >> bit & 1) or "none"


def _mac_style(name: str, param: str, bit: int, fs_bit: int, letter: str) -> Column:
    """
    A style bit of ``head.macStyle`` (Bold, Italic, Underline, Outline): set with the fsSelection
    flag of OS/2, as the OS/2 tab does (``os2.fsselection`` keeps the two fields and the Regular
    bit consistent). Shadow, Condensed and Extended are only shown in the Bits panel: no command
    sets them, and the applications of today ignore them.
    """
    return Column(
        f"head.{param}",
        name,
        f"macStyle bit {bit}, with fsSelection bit {fs_bit}",
        "flag",
        _head(lambda h: bool(h.macStyle >> bit & 1)),
        "os2.fsselection",
        param,
        letter=letter,
    )


def _head_int(key: str, name: str, attr: str) -> Column:
    return Column(f"head.{key}", name, attr, "int", _head(lambda h: int(getattr(h, attr))))


#: ``head``: ftcli has no command for it. Bold, Italic, Underline and Outline are set as in
#: OS/2, in both tables; the rest is only shown.
HEAD_GROUPS = (
    Group(
        "version",
        "Revision and units",
        "Revision",
        "columns",
        (
            Column(
                "head.revision",
                "Revision",
                "fontRevision",
                "text",
                _head(lambda h: f"{h.fontRevision:.3f}"),
            ),
            _head_int("upm", "Units per em", "unitsPerEm"),
        ),
    ),
    Group(
        "dates",
        "Dates (UTC)",
        "Dates",
        "columns",
        (
            Column(
                "head.created",
                "Created",
                "created",
                "text",
                _head(lambda h: _date(h.created)),
                width=164,
            ),
            Column(
                "head.modified",
                "Modified",
                "modified",
                "text",
                _head(lambda h: _date(h.modified)),
                width=164,
            ),
        ),
    ),
    Group(
        "macstyle",
        "Style (macStyle)",
        "Style",
        "flags",
        (
            replace(_mac_style("Bold", "bold", 0, 5, "B"), recalc=STYLE_FLAGS),
            replace(_mac_style("Italic", "italic", 1, 0, "I"), recalc=STYLE_FLAGS),
            # Underline and Outline: legacy styles, only in the Bits panel.
            replace(_mac_style("Underline", "underscore", 2, 1, "U"), table=False),
            replace(_mac_style("Outline", "outline", 3, 3, "L"), table=False),
            _bit_field("head.mac-style", "macStyle", lambda f: f.ttfont["head"].macStyle),
        ),
    ),
    Group(
        "bbox",
        "Bounding box",
        "Box",
        "columns",
        (
            _head_int("x-min", "x min", "xMin"),
            _head_int("y-min", "y min", "yMin"),
            _head_int("x-max", "x max", "xMax"),
            _head_int("y-max", "y max", "yMax"),
        ),
    ),
    Group(
        "other",
        "Other",
        "Other",
        "columns",
        (
            _head_int("lowest-ppem", "Lowest PPEM", "lowestRecPPEM"),
            Column(
                "head.flags", "Flags", "flags (bits set)", "text", _head(lambda h: _bits(h.flags))
            ),
            _bit_field("head.flags", "flags", lambda f: f.ttfont["head"].flags),
            _head_int("direction", "Direction", "fontDirectionHint"),
        ),
    ),
)


def _cff(key: str, option: str, field_: str, width: int) -> Column:
    """A name of the ``CFF`` table, set by ``ftcli cff set-names``."""
    return Column(
        f"cff.{key}",
        cff_names.TITLES[option],
        field_,
        "string",
        lambda f: cff_names.value(f, option),
        "cff.set-names",
        option,
        width=width,
        # The PostScript name is the only one a CFF font can't be without.
        delete=("cff.del-names", option) if option in cff_names.DELETE_MENU else None,
    )


#: The names of ``CFF``: an edit is a ``cff set-names`` command, as a click on a record of the
#: name tab is a ``name set-name`` one.
CFF_GROUPS = (
    Group(
        "names",
        "Names",
        "Names",
        "columns",
        (
            _cff("font-name", "font_name", "fontNames[0]", 200),
            _cff("full-name", "full_name", "FullName", 200),
            _cff("family-name", "family_name", "FamilyName", 180),
            _cff("weight", "weight", "Weight", 104),
        ),
    ),
    Group(
        "legal",
        "Version and legal",
        "Legal",
        "columns",
        (
            _cff("version", "version", "version", 88),
            _cff("notice", "notice", "Notice", 240),
            _cff("copyright", "copyright", "Copyright", 240),
        ),
    ),
    Group(
        "other",
        "Other",
        "Other",
        "columns",
        (
            Column(
                "cff.unique-id",
                "Unique ID",
                "UniqueID",
                "int",
                lambda f: cff_names.value(f, "unique_id"),
                "cff.set-names",
                "unique_id",
                # A value of the Type 1 fonts, that fonts no longer need.
                delete=("cff.del-names", "unique_id"),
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
    "head": HEAD_GROUPS,
    "CFF": CFF_GROUPS,
}
TABS: dict[str, tuple[Column, ...]] = {
    tab: tuple(c for g in groups for c in g.columns) for tab, groups in GROUPS.items()
}
#: The tabs that show the records of a table (one font at a time), not values in columns.
RECORD_TABS = ("name",)
#: The commands that wait in the order they were given (and Undo takes back), after the other
#: edits: ``ftcli name`` and ``ftcli cff``.
COMMAND_OPS = (*name_records.TITLES, *cff_names.OPERATIONS)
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
    #: The ``ftcli name`` and ``ftcli cff`` commands (:data:`COMMAND_OPS`), in the order they
    #: were given, after the other operations (the unique ID takes the vendor ID set in OS/2):
    #: the number of the action that gave each one (for Undo), the operation and its
    #: parameters.
    commands: list[tuple[int, str, dict[str, Any]]] = field(default_factory=list)

    def __bool__(self) -> bool:
        return bool(self.params or self.recalcs or self.commands)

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
        for _, op_id, params in self.commands:
            yield op_id, params

    def changes_cff(self) -> bool:
        """Whether a command changes the names of the ``CFF`` table."""
        return any(op_id in cff_names.CHANGE_NAMES for _, op_id, _ in self.commands)


def group_json(group: Group) -> Json:
    return {
        "id": group.id,
        "title": group.title,
        "button": group.button,
        "kind": group.kind,
        "columns": [c.key for c in group.columns if c.table],
    }


def limits(column: Column) -> tuple[float | None, float | None]:
    """The limits of a typed value: where ftcli has none, what the table can hold."""
    if column.op is None or column.param is None:
        return None, None
    param = next(p for p in operation(column.op).params if p.name == column.param)
    least, most = param.min, param.max
    if column.kind == "int":
        # A whole number without limits of its own is of 16 bits with a sign.
        least = -32768 if least is None else least
        most = 32767 if most is None else most
    return least, most


def column_json(column: Column) -> Json:
    op = operation(column.op) if column.op else None
    param = next(p for p in op.params if p.name == column.param) if op else None
    return {
        "key": column.key,
        "name": column.name,
        "field": column.field,
        "letter": column.letter,
        "kind": column.kind,
        "width": column.width,
        "editable": op is not None,
        "set_only": column.set_only,
        "choices": [list(c) for c in column.choices],
        "min": limits(column)[0],
        "max": limits(column)[1],
        "help": " ".join((param.help if param else "").replace("``", "").split()),
        "recalc": column.recalc,
        "table": column.table,
        # A command deletes the value (``info_delete``): emptied, or with the bin.
        "deletable": column.delete is not None,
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
            for p in sorted(operation(op_id).params, key=lambda p: p.name != "name_id")
        ],
    }


def recalc_json(op_id: str) -> Json:
    """A recalculation of the menu, with the options of its operation (``-p``, ``-gn``)."""
    if op_id == SLOPE:
        return {"id": SLOPE, "title": SLOPE_TITLE, "command": "", "params": []}
    return op_json(op_id, RECALCS[op_id].title)


def menus_json(tab: str) -> Json | None:
    """
    The commands of the toolbar of a tab: ``ftcli name`` in the name tab, ``ftcli cff`` in the
    CFF one. A command with a ``preset`` runs with it, without asking for options.
    """
    if tab == "name":
        return {
            "delete": [op_json(o, t) for o, t in name_records.DELETE_MENU],
            "build": [op_json(o, t) for o, t in name_records.BUILD_MENU],
            "others": {o: op_json(o, t) for o, t in name_records.OTHERS},
            "name_ids": {str(k): v for k, v in name_records.NAME_IDS.items()},
        }
    if tab == "CFF":
        delete = op_json("cff.del-names", "")
        return {
            "delete": [
                {
                    **delete,
                    "title": cff_names.TITLES[option],
                    "command": f"{delete['command']} --{option.replace('_', '-')}",
                    "params": [],
                    "preset": {option: True},
                }
                for option in cff_names.DELETE_MENU
            ],
            "build": [],
            "others": {"cff.find-replace": op_json("cff.find-replace", "Find and replace")},
            "name_ids": {},
        }
    return None


def check_params(op_id: str, params: dict[str, Any]) -> dict[str, Any]:
    """
    The options of an operation, checked by it; empty ones are left out, but for the new string
    of ``find-replace``: an empty one removes the old string.
    """
    given = {k: v for k, v in params.items() if v is not None and (v != "" or k == "new_string")}
    missing = [p.name for p in operation(op_id).params if p.required and p.name not in given]
    if missing:
        label = PARAM_LABELS.get(missing[0], (missing[0],))[0]
        raise ValueError(f"{label}: a value is required.")
    try:
        return operation(op_id).bind(**given)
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
    if column.kind == "string" and not str(value).strip():
        raise ValueError(f"{column.name} can't be empty: the font needs it.")
    try:
        bound = operation(column.op).bind(**{column.param: value})[column.param]
    except Exception as e:
        raise ValueError(str(e).split(": ", 2)[-1]) from e
    least, most = limits(column)
    if column.kind == "int" and bound is not None and not (least or 0) <= bound <= (most or 0):
        raise ValueError(f"{column.name} goes from {least} to {most}.")
    return bound


def set_value(edits: FontEdits, column: Column, value: Any, now: Value) -> None:
    """
    Add an edit: the operation of the column with the value. A value equal to the one the font
    has now removes the edit; a value set by hand replaces its recalculation (of the caret, only
    that value: the other two stay recalculated).
    """
    if column.op is None or column.param is None:
        raise ValueError(f"{column.name} can't be set.")
    # The caret is three values: one of them set by hand leaves the other two recalculated.
    if column.recalc and column.recalc != CARET:
        edits.drop_recalc(column.recalc)
    params = edits.params.setdefault(column.op, {})
    for other in CONFLICTS.get((column.op, column.param), ()):
        params.pop(other, None)
    # Under a recalculated caret, the value the font has now is an edit like any other.
    kept = column.recalc == CARET and CARET in edits.recalcs
    if (value == now and not kept) or (
        column.op == "os2.upgrade" and now is not None and value <= now
    ):
        params.pop(column.param, None)
    else:
        params[column.param] = value
    if not params:
        del edits.params[column.op]
    if column.key == ITALIC_ANGLE:
        # The caret always follows the italic angle, slope and offset together. A recalculation
        # that the user asked for (it has its values) stays, whatever becomes of the angle.
        if ITALIC_ANGLE_PARAM in edits.params.get(column.op, {}):
            if CARET not in edits.recalcs:
                edits.set_recalc(CARET, None, {})
        elif edits.recalcs.get(CARET) is None:
            edits.drop_recalc(CARET)


def own_edit(edits: FontEdits, column: Column) -> str | None:
    """
    The edit of a value that can be taken back alone: ``"set"`` for a value set by hand,
    ``"recalc"`` for its recalculation. ``None`` when the value has neither: if it changes, it is
    because of another edit (the caret that follows the italic angle, a flag that follows
    another one).
    """
    if column.param in edits.params.get(column.op or "", {}):
        return "set"
    angle = COLUMNS[ITALIC_ANGLE]
    follows = column.recalc == CARET and ITALIC_ANGLE_PARAM in edits.params.get(angle.op or "", {})
    return "recalc" if column.recalc in edits.recalcs and not follows else None


def reset_value(edits: FontEdits, column: Column) -> bool:
    """
    Drop the edit of a value (:func:`own_edit`); the other edits stay. ``False`` if the value
    has none of its own.
    """
    own = own_edit(edits, column)
    if own == "set":
        params = edits.params[column.op or ""]
        params.pop(column.param or "", None)
        if not params:
            del edits.params[column.op or ""]
        # The caret that followed the italic angle goes back with it.
        if column.key == ITALIC_ANGLE and edits.recalcs.get(CARET, 0) is None:
            edits.drop_recalc(CARET)
    elif own == "recalc" and column.recalc:
        edits.drop_recalc(column.recalc)
    return own is not None


#: The four RIBBI styles of a family, the values of the name (name ID 2), with the
#: Bold and Italic flags that go with each one.
LINKED_STYLES = {
    "Regular": (False, False),
    "Italic": (False, True),
    "Bold": (True, False),
    "Bold Italic": (True, True),
}
#: The style flags the style name follows, in OS/2 and in head (the same edits).
#: Fonts shows them as one value, the RIBBI style, which has this key.
RIBBI = "os2.ribbi"
STYLE_KEYS = ("os2.bold", "os2.italic", "os2.regular", "head.bold", "head.italic")


def has_style_flags(edits: FontEdits | None) -> bool:
    """Whether the edits change the style flags: one set by hand, or recalculated."""
    if edits is None:
        return False
    params = {COLUMNS[key].param for key in STYLE_KEYS}
    return STYLE_FLAGS in edits.recalcs or not params.isdisjoint(
        edits.params.get("os2.fsselection", {})
    )


def drop_style_name(edits: FontEdits, record: dict[str, Any] | None) -> bool:
    """
    Take a style away from the style name (``record``: the parameters that set it), when
    no style flag is changed any more. ``False`` if there is none.
    """
    if has_style_flags(edits):
        return False
    # As the commands keep them, with the parameters not given at their defaults.
    styles = [
        check_params("name.set-name", {**(record or {"name_id": 2}), "name_string": style})
        for style in LINKED_STYLES
    ]
    left = [c for c in edits.commands if not (c[1] == "name.set-name" and c[2] in styles)]
    dropped = len(left) != len(edits.commands)
    edits.commands[:] = left
    return dropped


#: The commands that write or delete a record without reading the other names.
_PLAIN_NAME_OPS = ("name.set-name", "name.del-names")


def name_set_before(
    commands: list[tuple[int, str, dict[str, Any]]], op_id: str, options: dict[str, Any]
) -> int | None:
    """
    Where, in the ``commands`` of a font, is the ``set-name`` that this one takes the place
    of: the one that set the same records to another string, if no command after it may have
    read the name (only names set or deleted since). ``None`` if there is none.
    """
    if op_id != "name.set-name":
        return None
    records = {k: v for k, v in options.items() if k != "name_string"}
    for at in range(len(commands) - 1, -1, -1):
        _, before_id, before = commands[at]
        if before_id not in _PLAIN_NAME_OPS:
            return None
        if (
            before_id == op_id
            and {k: v for k, v in before.items() if k != "name_string"} == records
        ):
            return None if before == options else at
    return None


def command_title(op_id: str, options: dict[str, Any]) -> str:
    """A name or CFF command in words, with what tells it from another one of its kind."""
    if op_id == "cff.del-names":
        names = ", ".join(cff_names.TITLES[k] for k, v in options.items() if v)
        return f"Delete {names} (CFF)"
    if op_id == "cff.set-names":
        names = ", ".join(cff_names.TITLES.get(k, k) for k, v in options.items() if v is not None)
        return f"Set {names} (CFF)"
    if op_id == "cff.find-replace":
        return f"Replace “{options.get('old_string')}” with “{options.get('new_string')}” (CFF)"
    if op_id == "name.find-replace":
        return f"Replace “{options.get('old_string')}” with “{options.get('new_string')}”"
    if op_id == "name.set-name":
        # A name by its title (Family name), one that has none by its number.
        name_id = options.get("name_id")
        name = name_records.NAME_IDS.get(name_id) if isinstance(name_id, int) else None
        return f"{name or f'Name ID {name_id}'}: “{options.get('name_string')}”"
    title = name_records.TITLES.get(op_id, op_id)
    if op_id == "name.del-names":
        ids = ", ".join(str(i) for i in options.get("name_ids") or ())
        return f"Delete names by ID ({ids})" if ids else "Delete names by ID"
    if ".del-" in op_id:
        return f"Delete {title[0].lower()}{title[1:]}"
    if op_id.startswith("name.build"):
        return f"Build {title[0].lower()}{title[1:]}"
    return title


def changes(all_edits: dict[int, FontEdits]) -> list[Json]:
    """
    The edits of the fonts, one line for each with the fonts that have it, in the order they
    are written: the values set by hand (``set``, with the ``value`` when the fonts get the
    same one), the recalculations (``recalc``, with the ``keys`` of the values they compute)
    and the commands (``command``, with the ``keys`` of the main names when it sets or deletes
    them). A caret that follows the italic angle is not an edit of its own.
    """
    setters: dict[tuple[str, str], Column] = {}
    for column in COLUMNS.values():
        if column.op and column.param:
            setters.setdefault((column.op, column.param), column)
    lines: dict[str, Json] = {}
    values: dict[str, list[Any]] = {}
    for font_id, edits in sorted(all_edits.items()):
        for op_id in ORDER:
            if op_id in edits.recalcs:
                if edits.recalcs[op_id] is None:
                    continue
                line = lines.setdefault(
                    f"recalc:{op_id}",
                    {
                        "kind": "recalc",
                        "title": RECALCS[op_id].title,
                        "keys": [c.key for c in COLUMNS.values() if c.recalc == op_id],
                        "fonts": [],
                    },
                )
                line["fonts"].append(font_id)
            for param, value in edits.params.get(op_id, {}).items():
                setter = setters.get((op_id, param))
                key = setter.key if setter else f"{op_id}:{param}"
                line = lines.setdefault(
                    f"set:{key}",
                    {
                        "kind": "set",
                        "key": key,
                        "title": setter.name if setter else param,
                        "fonts": [],
                    },
                )
                line["fonts"].append(font_id)
                values.setdefault(f"set:{key}", []).append(value)
    for line_id, given in values.items():
        lines[line_id]["value"] = given[0] if all(v == given[0] for v in given) else None
    # The commands come last, in the order they were given.
    commands: dict[int, Json] = {}
    for font_id, edits in sorted(all_edits.items()):
        for action, op_id, options in edits.commands:
            line = commands.setdefault(
                action, {"kind": "command", "title": command_title(op_id, options), "fonts": []}
            )
            line["fonts"].append(font_id)
            # A main name set or deleted: the value of the table it changes.
            name_ids = (
                [options.get("name_id")]
                if op_id == "name.set-name"
                else (options.get("name_ids") or [])
                if op_id == "name.del-names"
                else []
            )
            keys = [f"name.{i}" for i in name_ids if i in name_records.MAIN_IDS]
            if keys:
                line["keys"] = keys
    lines.update({f"command:{action}": line for action, line in sorted(commands.items())})
    return [{"id": line_id, **line} for line_id, line in lines.items()]


def drop_change(edits: FontEdits, change: str) -> None:
    """Take an edit (the ``id`` of a line of :func:`changes`) back from a font."""
    kind, _, what = change.partition(":")
    if kind == "command":
        edits.commands = [c for c in edits.commands if str(c[0]) != what]
    elif kind == "recalc":
        edits.drop_recalc(what)
        # The caret still follows an italic angle that changes.
        angle = COLUMNS[ITALIC_ANGLE]
        if what == CARET and ITALIC_ANGLE_PARAM in edits.params.get(angle.op or "", {}):
            edits.set_recalc(CARET, None, {})
    elif what in COLUMNS:
        reset_value(edits, COLUMNS[what])
    else:
        op_id, _, param = what.rpartition(":")
        edits.params.get(op_id, {}).pop(param, None)
        if not edits.params.get(op_id, True):
            del edits.params[op_id]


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
        return values_of(font, tab)
    finally:
        font.close()


def values_of(font: Font, tab: str) -> dict[str, Value]:
    """The values of a tab in an open font (see :func:`read_values`)."""
    if not _has(font, tab):
        return dict.fromkeys((c.key for c in TABS[tab]), None)
    return _read_tab(font, tab)


def _run(font: Font, op_id: str, params: dict[str, Any]) -> list[str]:
    """
    Run an operation on a font: its warnings. The other messages (``underline_thickness: 50 ->
    60``) say what the table already shows.

    :raises RuntimeError: If the operation failed.
    """
    old = _upgrade_os2(font, op_id, params)
    op = operation(op_id)
    reason = op.not_applicable_reason(font)
    if reason is not None:
        return [f"{op.name}: {reason}"]
    result = op.run(font, **op.bind(**params))
    if result.failed:
        raise RuntimeError("; ".join(f"{op.name}: {m}" for m in result.messages) or op.name)
    return [
        *old,
        *(f"{op.name}: {m}" for m in result.messages if m.level in (Level.WARNING, Level.ERROR)),
    ]


def _upgrade_os2(font: Font, op_id: str, params: dict[str, Any]) -> list[str]:
    """
    Upgrades the OS/2 table of a font whose version doesn't have a value to set (Oblique, in one
    before 4): the value alone could not be written. A flag turned off needs no upgrade.
    """
    needs = [v for (o, p), v in NEEDS_OS2.items() if o == op_id and params.get(p)]
    if not needs or "OS/2" not in font.ttfont or (now := font.t_os_2.version) >= max(needs):
        return []
    font.t_os_2.upgrade(NEW_OS2)
    return [f"The OS/2 table goes from version {now} to {NEW_OS2}, which this value needs."]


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


def _cff_names(font: Font, edits: FontEdits) -> tuple[Any, ...] | None:
    """The CFF names of a font that the commands change, before them."""
    if not edits.changes_cff() or "CFF " not in font.ttfont:
        return None
    return cff_names.read(font)


def _modified(font: Font, cff: tuple[Any, ...] | None) -> bool:
    """
    Whether the operations changed the font: the tables compared with the font as it was read,
    and the CFF names with ``cff`` (``CFF`` keeps no copy to compare: a command that changed a
    name, then one that put it back, leave it marked as changed).
    """
    if cff is None:
        return font.is_modified
    changes = font.changes()
    if "CFF " in changes and cff_names.read(font) == cff:
        del changes["CFF "]
    return bool(changes)


def preview(
    path: Path, tab: str, edits: FontEdits, first: Callable[[Font], None] | None = None
) -> Preview:
    """
    A tab of a font after writing the edits, computed on a copy of the font in memory (the
    recalculations put back their computed values, the quick ones run again). ``first`` is what
    else is written into the font, before them.
    """
    font = _open(path)
    try:
        if first is not None:
            first(font)
        cff = _cff_names(font, edits)
        messages: list[str] = []
        for op_id, params in edits.calls():
            if op_id in edits.recalcs and not RECALCS[op_id].again:
                RECALCS[op_id].put(font, edits.recalcs[op_id])
            else:
                done = _run(font, op_id, params)
                if op_id not in edits.recalcs:
                    messages.extend(done)
        modified = _modified(font, cff)
        return Preview(_read_tab(font, tab), messages, modified)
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


def slope(path: Path, angle: float | None) -> float:
    """
    The italic angle of a font measured on its H, or ``angle`` (the one it has, after the edits
    that wait) when the two are the same within :data:`ANGLE_TOLERANCE`.

    :raises FontError: If the font has no H to measure.
    """
    font = _open(path)
    try:
        measured = float(font.calc_italic_angle())
    finally:
        font.close()
    if angle is not None and abs(angle - measured) <= ANGLE_TOLERANCE:
        return angle
    # A tenth of a degree, as angles are declared; + 0.0 as -0.0 is 0.
    return round(measured, 1) + 0.0


def run_edits(font: Font, edits: FontEdits, messages: list[str]) -> bool:
    """Run the operations of the edits on an open font; whether they change it."""
    cff = _cff_names(font, edits)
    for op_id, params in edits.calls():
        messages.extend(_run(font, op_id, params))
    return _modified(font, cff)


def write_font(path: Path, edits: FontEdits, options: SaveOptions, stamp: bool = False) -> Json:
    """
    Run the operations of the edits on a font and save it once, if they changed it. An operation
    that fails leaves the font unsaved. With ``stamp``, the saved font gets the current time as
    ``head.modified`` (``ftcli -rts``).
    """
    try:
        font = Font(path, recalc_timestamp=stamp)
    except Exception as e:  # noqa: BLE001
        return {"status": "failed", "messages": [f"The font can't be read: {e}"], "out_file": ""}
    messages: list[str] = []
    try:
        cff = _cff_names(font, edits)
        for op_id, params in edits.calls():
            try:
                messages.extend(_run(font, op_id, params))
            except Exception as e:  # noqa: BLE001
                messages.append(str(e))
                return {"status": "failed", "messages": messages, "out_file": ""}
        # The tables compared with the font as it was read: commands that undo each other leave
        # it unchanged.
        if not _modified(font, cff):
            return {"status": "unchanged", "messages": messages, "out_file": ""}
        out_file = save_font(font, options)
        return {"status": "saved", "messages": messages, "out_file": str(out_file)}
    except Exception as e:  # noqa: BLE001 - the save itself
        messages.append(f"The font can't be saved: {e}")
        return {"status": "failed", "messages": messages, "out_file": ""}
    finally:
        font.close()
