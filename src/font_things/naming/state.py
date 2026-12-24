"""An open project: what ``ftcli assistant`` keeps in ``ftCLI_files``, read without writing."""

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from enum import Enum
from pathlib import Path

from fontTools.ttLib import TTFont
from foundrytools_cli.lib.app import assistant_commit
from foundrytools_cli.lib.assistant.fonts_data import FontRow
from foundrytools_cli.lib.assistant.naming import FontInfo, NameSet, NamingOptions, build_names
from foundrytools_cli.lib.assistant.session import AssistantProject
from foundrytools_cli.lib.assistant.styles_mapping import StylesMapping
from foundrytools_cli.lib.core.font import Font

#: The name IDs written by ``commit``, with their labels, in display order.
NAME_IDS: dict[int, str] = {
    1: "Family name",
    2: "Style name",
    3: "Unique ID",
    4: "Full name",
    5: "Version",
    6: "PostScript name",
    16: "OT family name",
    17: "OT style name",
    21: "WWS family name",
    22: "WWS style name",
}


#: The weights linked as regular and bold by default (as ``ftcli assistant commit`` does since
#: foundrytools-cli PR 497; set here too, for the releases before it).
LINKED_STYLES = (400, 700)


def default_options() -> NamingOptions:
    """The options of a project without ``assistant_options.json``."""
    return NamingOptions(linked_styles=LINKED_STYLES)


class Source(Enum):
    """Where the rows of a project come from."""

    #: No fonts data yet: the rows were built from the fonts. Nothing is saved.
    SCANNED = "scanned"
    #: ``ftCLI_files/fonts_data.json``.
    SAVED = "saved"
    #: The ``fonts_data.csv`` of earlier versions; it is saved as JSON.
    LEGACY = "legacy"


@dataclass
class ProjectState:
    """Everything the window shows for a fonts folder."""

    project: AssistantProject
    mapping: StylesMapping
    rows: list[FontRow]
    options: NamingOptions
    source: Source
    #: Whether ``styles_mapping.json`` exists (otherwise the default mapping is used).
    has_mapping_file: bool
    #: Fonts that could not be read, and messages about the project files.
    errors: list[str] = field(default_factory=list)


def open_project(
    folder: Path,
    recursive: bool = False,
    on_progress: Callable[[str], None] | None = None,
) -> ProjectState:
    """
    Read the project of a fonts folder. Nothing is written: a missing styles mapping is the
    default one, missing fonts data is built from the fonts, missing options are the defaults.
    A file that cannot be read is reported in :attr:`ProjectState.errors` and replaced by its
    default.
    """
    project = AssistantProject(folder, recursive=recursive)
    errors: list[str] = []

    has_mapping_file = project.styles_mapping_file.exists()
    mapping = StylesMapping()
    if has_mapping_file:
        try:
            mapping = project.load_styles_mapping()
        except Exception as e:  # noqa: BLE001 - any unreadable file falls back to the defaults
            errors.append(f"{e}. Using the default styles mapping.")
            has_mapping_file = False

    try:
        options = project.load_options() or default_options()
    except Exception as e:  # noqa: BLE001
        errors.append(f"{e}. Using the default options.")
        options = default_options()

    rows: list[FontRow] | None = None
    source = Source.SCANNED
    if project.fonts_data_source.exists():
        try:
            rows = project.load_rows()
            source = Source.LEGACY if project.uses_legacy_fonts_data else Source.SAVED
        except Exception as e:  # noqa: BLE001
            errors.append(f"{e}. The rows are built from the fonts instead.")
    if rows is None:
        if on_progress is not None:
            on_progress("Reading the fonts…")

        def on_error(file: Path | None, error: Exception) -> None:
            errors.append(f"{file}: {error}")

        rows = project.scan_rows(mapping, on_error=on_error)

    return ProjectState(
        project=project,
        mapping=mapping,
        rows=rows,
        options=options,
        source=source,
        has_mapping_file=has_mapping_file,
        errors=errors,
    )


@dataclass
class PreviewLine:
    """A value that ``commit`` writes: what the font has now and what it will get."""

    label: str
    current: str
    new: str

    @property
    def changed(self) -> bool:
        return self.current != self.new


def _yes_no(value: bool) -> str:
    return "Yes" if value else "No"


def current_values(file: Path) -> tuple[dict[int, str], dict[str, str]]:
    """
    The names of a font for :data:`NAME_IDS` (English Windows record, else the best other one),
    and its classes and style flags.
    """
    with TTFont(file, lazy=True, fontNumber=0) as font:
        names: dict[int, str] = {}
        if "name" in font:
            table = font["name"]
            for name_id in NAME_IDS:
                record = table.getName(name_id, 3, 1, 0x409)
                value = record.toUnicode() if record is not None else table.getDebugName(name_id)
                if value is not None:
                    names[name_id] = value
        other: dict[str, str] = {}
        if "OS/2" in font:
            os2 = font["OS/2"]
            selection = os2.fsSelection
            other = {
                "usWeightClass": str(os2.usWeightClass),
                "usWidthClass": str(os2.usWidthClass),
                "Bold": _yes_no(bool(selection & 1 << 5)),
                "Italic": _yes_no(bool(selection & 1)),
                "Oblique": _yes_no(bool(selection & 1 << 9)),
            }
        return names, other


def names_after_commit(
    name_set: NameSet, current: dict[int, str], options: NamingOptions
) -> dict[int, str]:
    """
    The names a font has after ``commit``, as ``assistant_commit.run`` writes them: nameID 16/17
    are removed when equal to nameID 1/2, nameID 21/22 when the font is WWS-consistent (unless
    excluded), and the other names are kept.
    """
    after = dict(current)
    for name_id in sorted(name_set.names):
        string = name_set.names[name_id]
        if name_id in (16, 17) and after.get(name_id - 15) == string:
            after.pop(name_id, None)
        else:
            after[name_id] = string
    if name_set.wws_consistent:
        for name_id in (21, 22):
            if name_id not in options.exclude_name_ids:
                after.pop(name_id, None)
    return after


def preview_lines(state: ProjectState, row: FontRow) -> tuple[list[PreviewLine], list[str]]:
    """
    What ``commit`` would write to the font of a row, next to the current values, and the
    warnings. A font that does not exist or cannot be read has empty current values.
    """
    name_set = state.project.preview(row, state.options)
    file = state.project.font_file(row)
    try:
        names, other = current_values(file) if file.exists() else ({}, {})
    except Exception:  # noqa: BLE001 - the preview still shows the new values
        names, other = {}, {}
    new = names_after_commit(name_set, names, state.options)
    lines = [
        PreviewLine(f"{label} (ID {name_id})", names.get(name_id, ""), new.get(name_id, ""))
        for name_id, label in NAME_IDS.items()
        if name_id in names or name_id in new
    ]
    new_other = {
        "usWeightClass": str(name_set.weight_class),
        "usWidthClass": str(name_set.width_class),
        "Bold": _yes_no(name_set.is_bold),
        "Italic": _yes_no(name_set.is_italic),
        "Oblique": _yes_no(name_set.is_oblique),
    }
    lines.extend(PreviewLine(k, other.get(k, ""), v) for k, v in new_other.items())
    return lines, list(name_set.warnings)


@dataclass
class RowNames:
    """The full name of a font now and after writing, for the table."""

    current: str
    new: str
    postscript: str
    #: The names (and their IDs), classes and style flags that writing changes:
    #: "label: now → after".
    changes: list[str]
    warnings: list[str]

    @property
    def changed(self) -> bool:
        """Writing changes the font: any name of :data:`NAME_IDS`, a class or a style flag."""
        return bool(self.changes) or self.current != self.new


class NamesCache:
    """
    The names of the rows after writing, built without reading the fonts again: the values the
    names depend on (version, vendor, dates) and the current names are read once per file.
    """

    def __init__(self) -> None:
        self._fonts: dict[Path, tuple[FontInfo, dict[int, str], dict[str, str]]] = {}

    def clear(self) -> None:
        self._fonts.clear()

    def _font(self, file: Path) -> tuple[FontInfo, dict[int, str], dict[str, str]]:
        if file not in self._fonts:
            try:
                with Font(file, lazy=True) as font:
                    info = assistant_commit.get_font_info(font)
                names, other = current_values(file)
            except Exception:  # noqa: BLE001 - a missing or broken font has no current names
                info, names, other = FontInfo(font_revision=1.0), {}, {}
            self._fonts[file] = (info, names, other)
        return self._fonts[file]

    def current_name(self, state: ProjectState, row: FontRow, name_id: int) -> str:
        """A name of the row's font as it is now ("" when the font has none or cannot be read)."""
        return self._font(state.project.font_file(row))[1].get(name_id, "")

    def names(self, state: ProjectState, row: FontRow) -> RowNames:
        info, current, other = self._font(state.project.font_file(row))
        try:
            name_set = build_names(row, info, state.options)
        except Exception as e:  # noqa: BLE001 - shown in the table
            return RowNames(current.get(4, ""), "", "", [], [f"Cannot build the names: {e}"])
        after = names_after_commit(name_set, current, state.options)
        changes = [
            f"{label} (ID {name_id}): {current.get(name_id) or '—'}"
            f" → {after.get(name_id) or '— (removed)'}"
            for name_id, label in NAME_IDS.items()
            if current.get(name_id, "") != after.get(name_id, "")
        ]
        if other:
            new_other = {
                "usWeightClass": str(name_set.weight_class),
                "usWidthClass": str(name_set.width_class),
                "Bold": _yes_no(name_set.is_bold),
                "Italic": _yes_no(name_set.is_italic),
                "Oblique": _yes_no(name_set.is_oblique),
            }
            changes.extend(
                f"{label}: {other.get(label) or '—'} → {value}"
                for label, value in new_other.items()
                if other.get(label) != value
            )
        return RowNames(
            current=current.get(4, ""),
            new=after.get(4, ""),
            postscript=after.get(6, ""),
            changes=changes,
            warnings=list(name_set.warnings),
        )

    def super_family_effect(self, state: ProjectState) -> tuple[int, bool]:
        """
        How many of the checked rows the Super family option gives other names, on or off, and
        whether any would with every name written: with none, no font has a width or an optical
        size in its names.
        """

        def differs(row: FontRow, info: FontInfo, options: NamingOptions) -> bool:
            try:
                on = build_names(row, info, replace(options, super_family=True))
                off = build_names(row, info, replace(options, super_family=False))
            except Exception:  # noqa: BLE001 - its names can't be built: the table says so
                return False
            cff = options.cff and row.file_name.lower().endswith(".otf")
            return on.names != off.names or (cff and on.cff_family_name != off.cff_family_name)

        count, possible = 0, False
        every_name = replace(state.options, exclude_name_ids=set())
        for row in state.rows:
            if row.selected:
                info = self._font(state.project.font_file(row))[0]
                count += differs(row, info, state.options)
                possible = possible or differs(row, info, every_name)
        return count, possible


def colliding_rows(rows: list[FontRow], names: list[RowNames]) -> set[int]:
    """The checked rows whose new full or PostScript name is the same as another checked row's."""
    full: dict[str, list[int]] = {}
    postscript: dict[str, list[int]] = {}
    for i, (row, row_names) in enumerate(zip(rows, names, strict=True)):
        if not row.selected:
            continue
        if row_names.new:
            full.setdefault(row_names.new.casefold(), []).append(i)
        if row_names.postscript:
            postscript.setdefault(row_names.postscript, []).append(i)
    return {i for group in (*full.values(), *postscript.values()) if len(group) > 1 for i in group}
