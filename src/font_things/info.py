"""
The Font info tool: the values of the font tables, one row per font, as ``ftcli os2 …`` sets
them.

An edit waits in memory as a call of a foundrytools-cli operation. What each font would get is
computed on a copy of the font in memory, so the table shows each value now and after writing,
with the side effects of the operations (setting Regular clears Italic and Bold, for example).
Writing runs the operations on each font in a fixed order and saves it once.
"""

from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from foundrytools_cli.lib.batch import SaveOptions, save_font
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import get_operation

Json = dict[str, Any]
Value = int | str | bool | None


@dataclass(frozen=True)
class Column:
    """A value of a table, shown in a column; set by an operation, or only recalculated."""

    key: str
    label: str
    #: ``int``, ``text``, ``flag`` or ``choice``.
    kind: str
    read: Callable[[Font], Value]
    #: The operation that sets the value, and its parameter; ``None`` for a value that is only
    #: recalculated.
    op: str | None = None
    param: str | None = None
    #: The operation of the Recalculate menu that computes the value.
    recalc: str | None = None
    choices: tuple[tuple[int, str], ...] = ()
    #: A flag that the operation can only set (Regular: setting Italic or Bold clears it).
    set_only: bool = False


@dataclass(frozen=True)
class Recalc:
    """An operation of the Recalculate menu, and the values it changes (for the preview)."""

    title: str
    get: Callable[[Font], Any]
    put: Callable[[Font, Any], None]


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
    "os2.recalc-avg-width": Recalc("Average width (xAvgCharWidth)", _avg_width, _set_avg_width),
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
}


def _flag(name: str) -> Callable[[Font], Value]:
    return lambda f: bool(getattr(f.t_os_2.fs_selection, name))


OS2 = (
    Column(
        "os2.version",
        "Version",
        "choice",
        lambda f: f.t_os_2.version,
        "os2.upgrade",
        "target_version",
        choices=OS2_VERSIONS,
    ),
    Column(
        "os2.weight",
        "usWeightClass",
        "int",
        lambda f: f.t_os_2.weight_class,
        "os2.set-attrs",
        "weight_class",
    ),
    Column(
        "os2.width",
        "usWidthClass",
        "int",
        lambda f: f.t_os_2.width_class,
        "os2.set-attrs",
        "width_class",
    ),
    Column(
        "os2.vendor",
        "achVendID",
        "text",
        lambda f: f.t_os_2.vendor_id,
        "os2.set-attrs",
        "vendor_id",
    ),
    Column(
        "os2.embedding",
        "Embedding",
        "choice",
        lambda f: f.t_os_2.embed_level,
        "os2.fstype",
        "embed_level",
        choices=EMBEDDING,
    ),
    Column(
        "os2.no-subsetting",
        "No subsetting",
        "flag",
        lambda f: f.t_os_2.no_subsetting,
        "os2.fstype",
        "no_subsetting",
    ),
    Column(
        "os2.bitmap-only",
        "Bitmap only",
        "flag",
        lambda f: f.t_os_2.bitmap_embed_only,
        "os2.fstype",
        "bitmap_embed_only",
    ),
    Column("os2.italic", "Italic", "flag", _flag("italic"), "os2.fsselection", "italic"),
    Column("os2.bold", "Bold", "flag", _flag("bold"), "os2.fsselection", "bold"),
    Column(
        "os2.regular",
        "Regular",
        "flag",
        _flag("regular"),
        "os2.fsselection",
        "regular",
        set_only=True,
    ),
    Column("os2.oblique", "Oblique", "flag", _flag("oblique"), "os2.fsselection", "oblique"),
    Column("os2.wws", "WWS", "flag", _flag("wws_consistent"), "os2.fsselection", "wws_consistent"),
    Column(
        "os2.typo-metrics",
        "Typo metrics",
        "flag",
        _flag("use_typo_metrics"),
        "os2.fsselection",
        "use_typo_metrics",
    ),
    Column(
        "os2.x-height",
        "sxHeight",
        "int",
        lambda f: f.t_os_2.x_height,
        "os2.set-attrs",
        "x_height",
        recalc="os2.recalc-x-height",
    ),
    Column(
        "os2.cap-height",
        "sCapHeight",
        "int",
        lambda f: f.t_os_2.cap_height,
        "os2.set-attrs",
        "cap_height",
        recalc="os2.recalc-cap-height",
    ),
    Column("os2.avg-width", "xAvgCharWidth", "int", _avg_width, recalc="os2.recalc-avg-width"),
    Column(
        "os2.unicode-ranges",
        "Unicode ranges",
        "int",
        lambda f: len(f.t_os_2.unicode_ranges),
        recalc="os2.recalc-unicode-ranges",
    ),
    Column(
        "os2.code-pages",
        "Code pages",
        "int",
        lambda f: len(f.t_os_2.codepage_ranges),
        recalc="os2.recalc-codepage-ranges",
    ),
    Column(
        "os2.max-context",
        "usMaxContext",
        "int",
        lambda f: f.t_os_2.max_context,
        recalc="os2.recalc-max-context",
    ),
)

#: The tabs of the tool, in the order of the header; the ones without columns are not built yet.
TABS: dict[str, tuple[Column, ...]] = {
    "name": (),
    "OS/2": OS2,
    "hhea": (),
    "post": (),
    "head": (),
    "CFF": (),
}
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
ORDER = ("os2.upgrade", *RECALCS, "os2.fstype", "os2.fsselection", "os2.set-attrs")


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

    def __bool__(self) -> bool:
        return bool(self.params or self.recalcs)

    def calls(self) -> Iterator[tuple[str, dict[str, Any]]]:
        """The operations to run, in :data:`ORDER`, with their parameters."""
        for op_id in ORDER:
            if op_id in self.recalcs:
                yield op_id, {}
            elif op_id in self.params:
                yield op_id, self.params[op_id]


def column_json(column: Column) -> Json:
    op = get_operation(column.op) if column.op else None
    param = next(p for p in op.params if p.name == column.param) if op else None
    return {
        "key": column.key,
        "label": column.label,
        "kind": column.kind,
        "editable": op is not None,
        "set_only": column.set_only,
        "choices": [list(c) for c in column.choices],
        "min": param.min if param else None,
        "max": param.max if param else None,
        "help": " ".join((param.help if param else "").replace("``", "").split()),
        "recalc": column.recalc,
    }


def check_value(column: Column, value: Any) -> Any:
    """
    The value, checked by the operation that sets it.

    :raises ValueError: For a value that is only recalculated, or that the operation refuses.
    """
    if column.op is None or column.param is None:
        raise ValueError(f"{column.label} is only recalculated.")
    if column.set_only and value is not True:
        raise ValueError(f"{column.label} can only be set: set Italic or Bold to clear it.")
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
        raise ValueError(f"{column.label} is only recalculated.")
    if column.recalc:
        edits.recalcs.pop(column.recalc, None)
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
        return _read(font, TABS[tab])
    finally:
        font.close()


def _run(font: Font, op_id: str, params: dict[str, Any]) -> tuple[list[str], bool]:
    """
    Run an operation on a font: its messages, and whether it changed the font.

    :raises RuntimeError: If the operation failed.
    """
    op = get_operation(op_id)
    reason = op.not_applicable_reason(font)
    if reason is not None:
        return [f"{op.name}: {reason}"], False
    result = op.run(font, **op.bind(**params))
    messages = [f"{op.name}: {m}" for m in result.messages]
    if result.failed:
        raise RuntimeError("; ".join(messages) or f"{op.name} failed")
    return messages, result.modified


def preview(path: Path, tab: str, edits: FontEdits) -> tuple[dict[str, Value], list[str]]:
    """
    The values of a tab after writing the edits, computed on a copy of the font in memory (the
    recalculations put back their computed values), and the messages of the operations.
    """
    font = _open(path)
    try:
        messages: list[str] = []
        for op_id, params in edits.calls():
            if op_id in edits.recalcs:
                RECALCS[op_id].put(font, edits.recalcs[op_id])
            else:
                messages.extend(_run(font, op_id, params)[0])
        return _read(font, TABS[tab]), messages
    finally:
        font.close()


def recalc(path: Path, op_id: str, edits: FontEdits) -> tuple[Any, Any]:
    """
    What a recalculation computes for a font, on a copy in memory after the operations that
    writing runs before it (the version): the values before and after it.
    """
    font = _open(path)
    try:
        if "os2.upgrade" in edits.params:
            _run(font, "os2.upgrade", edits.params["os2.upgrade"])
        before = RECALCS[op_id].get(font)
        _run(font, op_id, {})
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
        changed = False
        for op_id, params in edits.calls():
            try:
                done, modified = _run(font, op_id, params)
            except Exception as e:  # noqa: BLE001
                messages.append(str(e))
                return {"status": "failed", "messages": messages, "out_file": ""}
            messages.extend(done)
            changed = changed or modified
        if not changed:
            return {"status": "unchanged", "messages": messages, "out_file": ""}
        out_file = save_font(font, options)
        return {"status": "saved", "messages": messages, "out_file": str(out_file)}
    except Exception as e:  # noqa: BLE001 - the save itself
        messages.append(f"The font can't be saved: {e}")
        return {"status": "failed", "messages": messages, "out_file": ""}
    finally:
        font.close()
