"""An open project: what ``ftcli assistant`` keeps in ``ftCLI_files``, read without writing."""

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from enum import Enum
from pathlib import Path

from fontTools.ttLib import TTLibError
from foundrytools_cli.lib.app import assistant_commit
from foundrytools_cli.lib.assistant.fonts_data import FontRow, row_from_font
from foundrytools_cli.lib.assistant.naming import (
    MENU_NAME_LEN,
    FontInfo,
    NamingOptions,
    build_names,
)
from foundrytools_cli.lib.assistant.session import AssistantProject
from foundrytools_cli.lib.assistant.styles_mapping import StylesMapping
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.utils.font_finder import iter_files

from font_things.naming.reads import FontReads
from font_things.naming.values import (
    NAME_IDS,
    FontValues,
    describe_changes,
    read_values,
    values_after_commit,
)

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


def _known_rows(
    project: AssistantProject,
    mapping: StylesMapping,
    reads: FontReads,
    on_error: Callable[[Path, Exception], None],
) -> list[FontRow]:
    """As ``AssistantProject.scan_rows``, opening only the files that ``reads`` doesn't know."""
    rows: list[FontRow] = []
    for path in iter_files((project.input_path,), project.recursive):
        known, row = reads.row(path, mapping)
        if not known:
            try:
                font = Font(path, lazy=True)
            except (TTLibError, OSError, AssertionError, KeyError):
                # Not a font: as in the scan of the folder.
                continue
            with font:
                try:
                    if not font.is_variable:
                        row = row_from_font(font, mapping, project.root)
                except Exception as e:  # noqa: BLE001 - reported with its file
                    on_error(path, e)
        if row is not None:
            rows.append(row)
    rows.sort(key=lambda r: r.file_name)
    return rows


def open_project(
    folder: Path,
    recursive: bool = False,
    on_progress: Callable[[str], None] | None = None,
    reads: FontReads | None = None,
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

        if reads is None:
            rows = project.scan_rows(mapping, on_error=on_error)
        else:
            rows = _known_rows(project, mapping, reads, on_error)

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


def preview_lines(state: ProjectState, row: FontRow) -> tuple[list[PreviewLine], list[str]]:
    """
    What ``commit`` would write to the font of a row, next to the current values, and the
    warnings. A font that does not exist or cannot be read has empty current values.
    """
    name_set = state.project.preview(row, state.options)
    file = state.project.font_file(row)
    try:
        current = read_values(file) if file.exists() else FontValues()
    except Exception:  # noqa: BLE001 - the preview still shows the new values
        current = FontValues()
    after = values_after_commit(name_set, current, state.options)
    names, new = current.names, after.names
    lines = [
        PreviewLine(f"{label} (ID {name_id})", names.get(name_id, ""), new.get(name_id, ""))
        for name_id, label in NAME_IDS.items()
        if name_id in names or name_id in new
    ]
    # The flags of head follow the ones of OS/2: shown only when they change by themselves.
    lines.extend(
        PreviewLine(label, old, after.flags[label])
        for label, old in current.flags.items()
        if not label.endswith("(head)") or old != after.flags[label]
    )
    return lines, list(name_set.warnings)


@dataclass
class RowNames:
    """The full name of a font now and after writing, for the table."""

    current: str
    new: str
    #: The PostScript name after writing, and now.
    postscript: str
    current_postscript: str
    #: The names (and their IDs), classes and style flags that writing changes:
    #: "label: now → after".
    changes: list[str]
    warnings: list[str]
    #: The OT family and style name, as font menus show them ("" when they are not written, or
    #: the same as the family and style name).
    menu_name: str = ""

    @property
    def changed(self) -> bool:
        """Writing changes the font: any name it writes, a class or a style flag."""
        return bool(self.changes)


def _menu_name(names: dict[int, str]) -> str:
    if 16 not in names or 17 not in names:
        return ""
    if (names[16], names[17]) == (names.get(1), names.get(2)):
        return ""
    return f"{names[16]} {names[17]}"


class NamesCache:
    """
    The names of the rows after writing, built without reading the fonts again: the values the
    names depend on (version, vendor, dates) and the current names are read once per file.
    """

    def __init__(self, reads: FontReads | None = None) -> None:
        #: What was read when the folder was opened: taken from there while the file is the same.
        self._reads = reads
        self._fonts: dict[Path, tuple[FontInfo, FontValues]] = {}

    def clear(self) -> None:
        self._fonts.clear()

    def _font(self, file: Path) -> tuple[FontInfo, FontValues]:
        if file not in self._fonts:
            known = self._reads.values(file) if self._reads is not None else None
            if known is not None:
                self._fonts[file] = known
                return known
            try:
                with Font(file, lazy=True) as font:
                    info = assistant_commit.get_font_info(font)
                values = read_values(file)
            except Exception:  # noqa: BLE001 - a missing or broken font has no current names
                info, values = FontInfo(font_revision=1.0), FontValues()
            self._fonts[file] = (info, values)
        return self._fonts[file]

    def current_name(self, state: ProjectState, row: FontRow, name_id: int) -> str:
        """A name of the row's font as it is now ("" when the font has none or cannot be read)."""
        return self._font(state.project.font_file(row))[1].names.get(name_id, "")

    def names(self, state: ProjectState, row: FontRow) -> RowNames:
        info, values = self._font(state.project.font_file(row))
        current = values.names
        try:
            name_set = build_names(row, info, state.options)
        except Exception as e:  # noqa: BLE001 - shown in the table
            return RowNames(
                current.get(4, ""), "", "", current.get(6, ""), [], [f"Cannot build the names: {e}"]
            )
        values_after = values_after_commit(name_set, values, state.options)
        after = values_after.names
        return RowNames(
            current=current.get(4, ""),
            new=after.get(4, ""),
            postscript=after.get(6, ""),
            current_postscript=current.get(6, ""),
            changes=describe_changes(values, values_after),
            warnings=list(name_set.warnings),
            menu_name=_menu_name(name_set.names),
        )

    def after(self, state: ProjectState, row: FontRow) -> FontValues | None:
        """The values of the row's font after writing its names (none when they can't be built)."""
        info, values = self._font(state.project.font_file(row))
        try:
            return values_after_commit(build_names(row, info, state.options), values, state.options)
        except Exception:  # noqa: BLE001 - said in the table of the names
            return None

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


def similar_rows(rows: list[FontRow], names: list[RowNames]) -> set[int]:
    """The checked rows whose name differs from another's only after what Word on Windows shows."""
    starts: dict[str, dict[str, list[int]]] = {}
    for i, (row, row_names) in enumerate(zip(rows, names, strict=True)):
        if row.selected and row_names.menu_name:
            group = starts.setdefault(row_names.menu_name[:MENU_NAME_LEN], {})
            group.setdefault(row_names.menu_name, []).append(i)
    return {i for g in starts.values() if len(g) > 1 for ids in g.values() for i in ids}
