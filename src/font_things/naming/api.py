"""
The Naming tool on the Python side: the project of the open folder and the actions on it, as in
Font Naming Assistant. :class:`font_things.api.Api` opens it on the folder of the workspace and
calls its public methods for the page (``naming(method, args)``).

The page never keeps a state of its own: after each change it gets a new :meth:`NamingApi.snapshot`.
"""

import copy
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any

from foundrytools_cli.lib.assistant.fonts_data import (
    SOURCE_FAMILY_SUBFAMILY,
    SOURCE_FILE_NAME,
    SOURCES,
    FontRow,
    row_from_font,
)
from foundrytools_cli.lib.assistant.naming import (
    NAME_IDS,
    SHORTEN_OPTICAL_IDS,
    SHORTEN_SLOPE_IDS,
    SHORTEN_WEIGHT_IDS,
    SHORTEN_WIDTH_IDS,
    NamingOptions,
)
from foundrytools_cli.lib.assistant.session import options_from_dict, options_to_dict
from foundrytools_cli.lib.assistant.styles_mapping import StylesMapping, StyleWords
from foundrytools_cli.lib.batch import FontStatus, SaveOptions
from foundrytools_cli.lib.core.font import Font

from font_things.naming import edits, family_names
from font_things.naming.apply import CollisionError, apply_rows, find_collisions, find_similar_names
from font_things.naming.details import LABELS, font_details
from font_things.naming.reads import FontReads
from font_things.naming.state import (
    NamesCache,
    ProjectState,
    RowNames,
    Source,
    colliding_rows,
    default_options,
    open_project,
    preview_lines,
    similar_rows,
)
from font_things.naming.values import FontValues
from font_things.workspace import FONT_SUFFIXES

Json = dict[str, Any]

#: What the style is detected from: the family and the style of the columns, by those
#: names (the best ones of the font: name IDs 21 and 22, or 16 and 17, or 1 and 2).
RECALC_SOURCES = {**SOURCES, SOURCE_FAMILY_SUBFAMILY: "Family + style"}
#: What the page says about where the rows come from.
SOURCE_TEXT = {
    Source.SCANNED: "New project: read from the fonts, nothing saved yet",
    Source.SAVED: "Project in ftCLI_files",
    Source.LEGACY: "Project from fonts_data.csv: it is saved as JSON",
}


#: The kinds of entries of the styles mapping, as the page names them.
MAPPING_KINDS = ("weights", "widths", "slopes", "optical")
#: The usWeightClass and usWidthClass ranges.
CLASS_RANGES = {"weights": (1, 1000), "widths": (1, 9)}
#: The option of the word left out of the names, for the kinds of the mapping that have one,
#: and the fields of a row that hold the class (none for optical sizes) and the two words.
ELIDABLE = {
    "weights": ("weight_elidable", "us_weight_class", "wgt", "weight"),
    "widths": ("width_elidable", "us_width_class", "wdt", "width"),
    "optical": ("optical_elidable", "", "opt", "optical"),
}


def words_from(short: str, long: str) -> StyleWords:
    """A (short, long) pair, ordered by length as the styles mapping keeps it."""
    short, long = str(short).strip(), str(long).strip()
    if not short or not long:
        raise ValueError("Both words are needed.")
    first, second = sorted((short, long), key=len)
    return first, second


def _words_by_key(mapping: StylesMapping, kind: str) -> dict[int, StyleWords]:
    """The entries of a kind, by class (weights, widths) or by order from 1 (optical sizes)."""
    if kind == "optical":
        return {i + 1: words for i, words in enumerate(mapping.optical_sizes)}
    return dict(getattr(mapping, kind))


def follow_elidable(state: ProjectState, kind: str, before: dict[int, StyleWords]) -> None:
    """
    The word left out of the names (Regular, Normal, an optical size) renamed in the mapping: the
    option takes the new word, and the rows that have the old one in that class get the new words,
    so that it is still left out of their names. The other words reach the rows on Detect style
    from.
    """
    if kind not in ELIDABLE:
        return
    option, class_field, short_field, long_field = ELIDABLE[kind]
    elidable = getattr(state.options, option).lower()
    after = _words_by_key(state.mapping, kind)
    for key, (old_short, old_long) in before.items():
        if old_long.lower() != elidable or key not in after or after[key] == (old_short, old_long):
            continue
        new_short, new_long = after[key]
        setattr(state.options, option, new_long)
        for row in state.rows:
            if class_field and getattr(row, class_field) != key:
                continue
            if getattr(row, long_field).lower() == old_long.lower():
                setattr(row, short_field, new_short)
                setattr(row, long_field, new_long)
        return


def mapping_to_json(mapping: StylesMapping) -> Json:
    return {
        "weights": [[k, *v] for k, v in sorted(mapping.weights.items())],
        "widths": [[k, *v] for k, v in sorted(mapping.widths.items())],
        "slopes": [["italic", *mapping.italic], ["oblique", *mapping.oblique]],
        "optical": [[i + 1, *v] for i, v in enumerate(mapping.optical_sizes)],
    }


def _fonts(count: int) -> str:
    return f"{count} font" if count == 1 else f"{count} fonts"


#: The fields of the rows as Undo names them.
FIELD_TITLES = {
    "family": "Family",
    "width": "Width",
    "weight": "Weight",
    "slope": "Slope",
    "optical": "Optical size",
}
#: The kinds of the styles mapping as Undo names them.
KIND_TITLES = {
    "weights": "weights",
    "widths": "widths",
    "slopes": "slopes",
    "optical": "optical sizes",
}


def _words(short: str, long: str) -> str:
    return long if not short or short == long else f"{long} ({short})"


def plain_warning(text: str) -> str:
    """The warnings of ``commit_row`` without the names of the CLI (fonts data, --linked-styles)."""
    if text.startswith("is_bold is ") and "bold flag set" in text:
        return (
            "The bold flag was not set in the font: set, as the bold weight of the linked styles."
        )
    if text.startswith("is_bold is ") and "bold flag cleared" in text:
        return (
            "The bold flag was set in the font: cleared, as only the bold weight of the "
            "linked styles has it."
        )
    return text


def display_file_name(file_name: str) -> str:
    """
    The file as the table shows it: relative to the fonts folder, as the fonts data stores it.
    A path the fonts data keeps absolute shows only the file name (the full path is a tooltip).
    """
    if PureWindowsPath(file_name).is_absolute() or PurePosixPath(file_name).is_absolute():
        return PureWindowsPath(file_name).name
    return file_name


#: How many steps Undo keeps.
HISTORY_LIMIT = 100


@dataclass
class Step:
    """A step of Undo or Redo: what the change did, and the project as it was on its other side."""

    title: str
    rows: list[FontRow]
    mapping: StylesMapping
    options: NamingOptions
    #: Its place among the changes of all the pages (0: not given yet).
    at: int = 0


@dataclass(frozen=True)
class Waiting:
    """What the names built would put into a font: its values after them, its row, the options."""

    after: FontValues
    row: FontRow
    options: NamingOptions


class NamingApi:
    """The project of a fonts folder, and the actions on it."""

    def __init__(
        self, folder: Path, recursive: bool = False, reads: FontReads | None = None
    ) -> None:
        self._state: ProjectState | None = None
        self._reads = reads
        self._names = NamesCache(reads)
        #: Whether the project was saved since it was opened (Revert restores the files).
        self._saved_since_open = False
        #: Why the last automatic save failed, if it did.
        self._save_error = ""
        #: The project files as they were when the folder was opened (None: missing).
        self._opened_files: dict[Path, bytes | None] = {}
        self._opened: tuple[Path, bool] = (folder, recursive)
        #: Whether the family names suggestions were dismissed for the open folder.
        self._family_dismissed = False
        self._lock = threading.Lock()
        #: How far the running write is (fonts done, fonts to write, the font being written).
        self._progress: Json | None = None
        #: Undo and Redo: every change to the rows, the styles mapping and the options.
        self._undo: list[Step] = []
        self._redo: list[Step] = []
        self._open(folder, recursive)

    @property
    def opened(self) -> tuple[Path, bool]:
        """The folder of the project, and whether its subfolders were read."""
        return self._opened

    def _open(self, folder: Path, recursive: bool) -> None:
        self._state = open_project(folder, recursive=recursive, reads=self._reads)
        self._names.clear()
        self._saved_since_open = False
        self._save_error = ""
        self._family_dismissed = False
        self._undo.clear()
        self._redo.clear()
        self._opened = (folder, recursive)
        self._opened_files = {
            file: file.read_bytes() if file.is_file() else None
            for file in self._project_files(self._state)
        }
        # Saved rows don't know the fonts added to the folder since (a conversion, a copy):
        # they get their rows, as scanning would give them. The project is saved on the next change.
        if self._state.source != Source.SCANNED:
            self._add_rows(self._folder_fonts())

    def _add_rows(self, paths: list[Path]) -> int:
        """
        A row for each static font of ``paths`` that has none yet, at the end (the ids of the
        other rows stay), also in the steps of Undo and Redo, so that going back keeps them.
        Returns how many rows were added.
        """
        state = self._require()
        listed = {state.project.font_file(row).resolve() for row in state.rows}
        added: list[FontRow] = []
        for path in sorted(paths):
            if path.resolve() in listed:
                continue
            if self._reads is not None:
                known, row = self._reads.row(path, state.mapping)
                if known:
                    if row is not None:
                        added.append(row)
                    continue
            try:
                with Font(path) as font:
                    if font.is_variable:
                        continue
                    added.append(row_from_font(font, state.mapping, state.project.root))
            except Exception as e:  # noqa: BLE001 - a font that can't be read is reported
                state.errors.append(f"{path}: {e}")
        for step in [*self._undo, *self._redo]:
            step.rows.extend(copy.deepcopy(added))
        state.rows.extend(added)
        return len(added)

    def _folder_fonts(self) -> list[Path]:
        folder, recursive = self._opened
        found = folder.rglob("*") if recursive else folder.glob("*")
        return [p for p in found if p.is_file() and p.suffix.lower() in FONT_SUFFIXES]

    def fonts_added(self, paths: list[Path]) -> None:
        """Another tool added fonts to the folder (the Converter): they get their rows."""
        with self._lock:
            if self._add_rows(paths):
                self._names.clear()
                try:
                    self._save()
                except OSError as e:
                    self._save_error = f"The project could not be saved: {e}"

    def fonts_changed(self) -> None:
        """Another tool wrote fonts of the folder: their current names are read again."""
        with self._lock:
            self._names.clear()

    @staticmethod
    def _project_files(state: ProjectState) -> list[Path]:
        project = state.project
        return [project.styles_mapping_file, project.fonts_data_file, project.options_file]

    def revert(self) -> Json:
        """
        Put the project files back as they were when the folder was opened (removing the ones
        that did not exist), and read the project again.
        """
        with self._lock:
            state = self._require()
            for file, content in self._opened_files.items():
                if content is None:
                    file.unlink(missing_ok=True)
                else:
                    file.parent.mkdir(parents=True, exist_ok=True)
                    file.write_bytes(content)
            project_dir = state.project.project_dir
            if project_dir.is_dir() and not any(project_dir.iterdir()):
                project_dir.rmdir()
            self._open(*self._opened)
            return self._snapshot()

    # State -----------------------------------------------------------------------------------

    def snapshot(self) -> Json:
        with self._lock:
            return self._snapshot()

    def _require(self) -> ProjectState:
        if self._state is None:
            raise RuntimeError("No fonts folder is open.")
        return self._state

    def _snapshot(self) -> Json:
        state = self._require()
        names = [self._names.names(state, row) for row in state.rows]
        collisions = colliding_rows(state.rows, names)
        similar = similar_rows(state.rows, names)
        mapping = state.mapping
        super_family, super_family_possible = self._names.super_family_effect(state)
        return {
            "folder": str(state.project.root),
            "source": SOURCE_TEXT[state.source],
            "revertable": self._saved_since_open,
            "undo": self._undo[-1].title if self._undo else None,
            "redo": self._redo[-1].title if self._redo else None,
            "save_error": self._save_error,
            "rows": [
                self._row(i, row, row_names, i in collisions, i in similar, mapping)
                for i, (row, row_names) in enumerate(zip(state.rows, names, strict=True))
            ],
            "collisions": find_collisions(state),
            "similar": find_similar_names(state),
            "errors": list(state.errors),
            "family_names": self._family_names(state, names),
            "uses_optical": any(row.optical or row.opt for row in state.rows),
            "super_family": {"fonts": super_family, "possible": super_family_possible},
            "mapping": mapping_to_json(mapping),
            "options": options_to_dict(state.options),
            "default_options": options_to_dict(default_options()),
            "name_ids": {
                "all": list(NAME_IDS),
                "shorten_width": list(SHORTEN_WIDTH_IDS),
                "shorten_weight": list(SHORTEN_WEIGHT_IDS),
                "shorten_slope": list(SHORTEN_SLOPE_IDS),
                "shorten_optical": list(SHORTEN_OPTICAL_IDS),
            },
            "choices": {
                "width": [[v, f"{v} · {_words(*w)}"] for v, w in sorted(mapping.widths.items())],
                "weight": [[v, f"{v} · {_words(*w)}"] for v, w in sorted(mapping.weights.items())],
                "slope": [[k, v] for k, v in edits.SLOPES.items()],
                "optical": [["", "None"]]
                + [[long, _words(short, long)] for short, long in mapping.optical_sizes],
                "recalc": [[k, v] for k, v in RECALC_SOURCES.items()],
            },
        }

    @staticmethod
    def _row(
        index: int,
        row: FontRow,
        names: RowNames,
        collision: bool,
        similar: bool,
        mapping: StylesMapping,
    ) -> Json:
        return {
            "id": index,
            "file": display_file_name(row.file_name),
            "path": row.file_name,
            "family": row.family_name,
            "width": row.us_width_class,
            "widthText": f"{row.us_width_class} · {_words(row.wdt, row.width)}",
            "weight": row.us_weight_class,
            "weightText": f"{row.us_weight_class} · {_words(row.wgt, row.weight)}",
            "slope": edits.slope_of(row),
            "slopeText": _words(row.slp, row.slope),
            "optical": row.optical,
            "opticalText": _words(row.opt, row.optical),
            "words": {
                "width": [row.wdt, row.width],
                "weight": [row.wgt, row.weight],
                "slope": [row.slp, row.slope],
                "optical": [row.opt, row.optical],
            },
            "own": edits.fields_with_own_words(row, mapping),
            "checked": row.selected,
            "old": names.current,
            "new": names.new,
            "ps": names.postscript,
            "changed": names.changed,
            "changes": names.changes,
            "warnings": names.warnings,
            "collision": collision,
            "similar": similar,
        }

    # Style words in the family names (experimental) ------------------------------------------

    def _family_analysis(self, state: ProjectState) -> family_names.Analysis:
        postscript = [self._names.current_name(state, row, 6) for row in state.rows]
        return family_names.analyze(state.rows, postscript, state.mapping)

    def _family_names(self, state: ProjectState, names: list[RowNames]) -> Json:
        analysis = self._family_analysis(state)
        suggestions = []
        for suggestion in analysis.suggestions:
            first = suggestion.rows[0]
            after = copy.deepcopy(state.rows[first])
            family_names.apply_change(after, analysis.changes[first], state.mapping)
            suggestions.append(
                {
                    "key": suggestion.key,
                    "old": suggestion.old,
                    "new": suggestion.new,
                    "rows": suggestion.rows,
                    "reasons": suggestion.reasons,
                    "example": {
                        "file": display_file_name(state.rows[first].file_name),
                        "before": names[first].new,
                        "after": self._names.names(state, after).new,
                    },
                }
            )
        return {
            "dismissed": self._family_dismissed,
            "suggestions": suggestions,
            "proposals": [
                {
                    "key": p.key,
                    "word": p.word,
                    "kind": p.kind,
                    "value": p.value,
                    "replaces": p.replaces,
                    "families": p.families,
                    "rows": p.rows,
                }
                for p in analysis.proposals
            ],
            "kept": analysis.kept,
        }

    def apply_family_names(self, keys: list[str]) -> Json:
        """Apply the family names suggestions with these keys (the others are left)."""
        with self._lock:
            state = self._require()
            before = self._copy()
            analysis = self._family_analysis(state)
            chosen = set(keys)
            for suggestion in analysis.suggestions:
                if suggestion.key in chosen:
                    for i in suggestion.rows:
                        family_names.apply_change(state.rows[i], analysis.changes[i], state.mapping)
            self._changed(before, "Clean family names")
            return self._snapshot()

    def accept_family_proposals(self, keys: list[str]) -> Json:
        """Put proposed words in the styles mapping, in one step; their rows get them."""
        with self._lock:
            state = self._require()
            before = self._copy()
            chosen = set(keys)
            proposals = [p for p in self._family_analysis(state).proposals if p.key in chosen]
            if not proposals:
                raise ValueError("This proposal no longer applies.")
            for proposal in proposals:
                family_names.accept_proposal(proposal, state.rows, state.mapping)
            what = f"“{proposals[0].word}”" if len(proposals) == 1 else f"{len(proposals)} words"
            self._changed(before, f"Add {what} to the styles mapping")
            return self._snapshot()

    def dismiss_family_names(self, value: bool = True) -> Json:
        """Hide (or show again) the family names suggestions until the folder is opened again."""
        with self._lock:
            self._require()
            self._family_dismissed = bool(value)
            return self._snapshot()

    # Edits -----------------------------------------------------------------------------------

    def set_checked(self, ids: list[int], value: bool) -> Json:
        """Check or uncheck rows (only the checked rows are written)."""
        with self._lock:
            state = self._require()
            before = self._copy()
            for i in ids:
                state.rows[i].selected = bool(value)
            self._changed(
                before, f"{'Write again' if value else 'Don’t write'}: {_fonts(len(ids))}"
            )
            return self._snapshot()

    def edit(self, ids: list[int], field: str, value: Any) -> Json:
        """Set the family, width, weight, slope or optical size of rows."""
        with self._lock:
            state = self._require()
            before = self._copy()
            for i in ids:
                row = state.rows[i]
                if field == "family":
                    if str(value).strip():
                        edits.set_family(row, str(value))
                elif field == "width":
                    edits.set_width(row, int(value), state.mapping)
                elif field == "weight":
                    edits.set_weight(row, int(value), state.mapping)
                elif field == "slope":
                    edits.set_slope(row, str(value), state.mapping)
                elif field == "optical":
                    edits.set_optical(row, str(value), state.mapping)
                else:
                    raise ValueError(f"Unknown field: {field}")
            self._changed(before, f"{FIELD_TITLES[field]} of {_fonts(len(ids))}")
            return self._snapshot()

    def edit_words(self, ids: list[int], field: str, value: Any, short: str, long: str) -> Json:
        """Set a value the styles mapping doesn't have, with its words, for some rows only."""
        words = words_from(short, long)
        with self._lock:
            state = self._require()
            before = self._copy()
            for i in ids:
                edits.set_words(state.rows[i], field, words, value)
            self._changed(before, f"{FIELD_TITLES[field]} of {_fonts(len(ids))}")
            return self._snapshot()

    def preview(self, row_id: int) -> Json:
        """What writing a row would write to its font, next to what the font has now."""
        with self._lock:
            state = self._require()
            if not 0 <= row_id < len(state.rows):
                raise ValueError(f"No row {row_id}.")
            lines, warnings = preview_lines(state, state.rows[row_id])
            return {
                "lines": [
                    {
                        # In words, with the field in the tooltip, as in Details.
                        "label": LABELS["OS/2"].get(line.label, line.label),
                        "field": f"OS/2.{line.label}" if line.label in LABELS["OS/2"] else "",
                        "old": line.current,
                        "new": line.new,
                        "changed": line.changed,
                    }
                    for line in lines
                ],
                "warnings": warnings,
            }

    def details(self, row_id: int) -> Json:
        """The name records, CFF names, classes and flags of a font, now and after writing."""
        with self._lock:
            state = self._require()
            if not 0 <= row_id < len(state.rows):
                raise ValueError(f"No row {row_id}.")
            row = state.rows[row_id]
            try:
                details = font_details(state, row)
            except Exception as e:  # noqa: BLE001 - shown in the panel
                return {"file": display_file_name(row.file_name), "error": str(e)}
            return {
                "file": display_file_name(details.file),
                "summary": details.summary,
                "sections": [
                    {
                        "title": section.title,
                        "note": section.note,
                        "compact": section.compact,
                        "lines": [
                            {
                                "label": line.label,
                                "old": line.old,
                                "new": line.new,
                                "changed": line.changed,
                                "other_platform": line.other_platform,
                                "field": line.field,
                            }
                            for line in section.lines
                        ],
                    }
                    for section in details.sections
                ],
                "warnings": [plain_warning(w) for w in details.warnings],
            }

    def recalc(self, ids: list[int], source: int = SOURCE_FILE_NAME) -> Json:
        """Detect the style of rows in the file name or in a name of the font."""
        with self._lock:
            state = self._require()
            before = self._copy()
            keep = [row.selected for row in state.rows]
            chosen = set(ids)
            for i, row in enumerate(state.rows):
                row.selected = i in chosen
            try:
                state.project.recalc_rows(
                    state.rows,
                    int(source),
                    state.mapping,
                    on_error=lambda f, e: state.errors.append(f"{f}: {e}"),
                )
            finally:
                for row, checked in zip(state.rows, keep, strict=True):
                    row.selected = checked
            self._changed(before, f"Detect the style of {_fonts(len(chosen))}")
            return self._snapshot()

    def rebuild(self) -> Json:
        """Build all the rows again from the fonts; the changes to the rows are lost."""
        with self._lock:
            state = self._require()
            before = self._copy()
            state.rows[:] = state.project.scan_rows(
                state.mapping, on_error=lambda f, e: state.errors.append(f"{f}: {e}")
            )
            self._names.clear()
            self._changed(before, "Read the fonts again")
            return self._snapshot()

    def save(self) -> Json:
        """
        Write ``styles_mapping.json``, ``fonts_data.json`` and, when the options are not the
        defaults or the file exists, ``assistant_options.json``.
        """
        with self._lock:
            self._save()
            return self._snapshot()

    def _save(self) -> None:
        state = self._require()
        project = state.project
        project.save_styles_mapping(state.mapping)
        project.save_rows(state.rows)
        if state.options != default_options() or project.options_file.exists():
            project.save_options(state.options)
        state.has_mapping_file = True
        state.source = Source.SAVED
        self._saved_since_open = True
        self._save_error = ""

    def _copy(self, title: str = "") -> Step:
        """The project as it is now: rows, styles mapping and options."""
        state = self._require()
        return Step(
            title,
            copy.deepcopy(state.rows),
            copy.deepcopy(state.mapping),
            copy.deepcopy(state.options),
        )

    def _put(self, step: Step) -> None:
        """Put the project back as a step keeps it."""
        state = self._require()
        state.rows[:] = copy.deepcopy(step.rows)
        state.mapping = copy.deepcopy(step.mapping)
        state.options = copy.deepcopy(step.options)
        self._names.clear()

    def _changed(self, before: Step | None = None, title: str = "") -> None:
        """
        Every change is saved at once: a failure is shown, the change is kept in memory. With
        ``before`` (the project before the change) the change is a step of Undo, unless it
        changed nothing.
        """
        if before is not None:
            now = self._copy()
            if (before.rows, before.mapping, before.options) != (
                now.rows,
                now.mapping,
                now.options,
            ):
                before.title = title
                self._undo.append(before)
                del self._undo[:-HISTORY_LIMIT]
                self._redo.clear()
        try:
            self._save()
        except OSError as e:
            self._save_error = f"The project could not be saved: {e}"

    def steps(self) -> tuple[list[Step], list[Step]]:
        """The steps of Undo and of Redo, as they are now (a write over the fonts ends them)."""
        with self._lock:
            return list(self._undo), list(self._redo)

    def put_steps(self, undo: list[Step], redo: list[Step] | None = None) -> None:
        """
        Put the steps of Undo and Redo back as :meth:`steps` gave them: a write over the fonts
        was taken back, and the changes made before it can be taken back again.
        """
        with self._lock:
            self._undo[:] = undo
            self._redo[:] = redo or []

    def travel(self, back: bool = True) -> Json:
        """Undo (``back``) or Redo the last change to the rows, styles mapping or options."""
        with self._lock:
            source, target = (self._undo, self._redo) if back else (self._redo, self._undo)
            if not source:
                raise ValueError(f"Nothing to {'undo' if back else 'redo'}.")
            step = source.pop()
            other = self._copy(step.title)
            other.at = step.at
            target.append(other)
            self._put(step)
            self._changed()
            return self._snapshot()

    # Styles mapping and options ----------------------------------------------------------------

    def set_mapping(self, kind: str, entries: list[list[Any]]) -> Json:
        """
        Replace one kind of entries of the styles mapping: ``[class, short, long]`` for weights
        and widths, ``[slope, short, long]`` for slopes, ``[order, short, long]`` for optical
        sizes. The rows are not changed, Detect style from applies the new words; but the word left
        out of the names follows at once (:func:`follow_elidable`).
        """
        with self._lock:
            state = self._require()
            step = self._copy()
            mapping = state.mapping
            before = _words_by_key(mapping, kind) if kind in ELIDABLE else {}
            if kind in CLASS_RANGES:
                low, high = CLASS_RANGES[kind]
                values: dict[int, StyleWords] = {}
                for value, short, long in entries:
                    number = int(value)
                    if not low <= number <= high:
                        raise ValueError(f"The class {number} is not between {low} and {high}.")
                    if number in values:
                        raise ValueError(f"The class {number} is there twice.")
                    values[number] = words_from(short, long)
                if not values:
                    raise ValueError("At least one class is needed.")
                setattr(mapping, kind, values)
            elif kind == "slopes":
                for slope, short, long in entries:
                    if slope not in ("italic", "oblique"):
                        raise ValueError(f"Unknown slope: {slope}")
                    setattr(mapping, slope, words_from(short, long))
            elif kind == "optical":
                mapping.optical_sizes = [words_from(short, long) for _, short, long in entries]
            else:
                raise ValueError(f"Unknown kind: {kind}")
            follow_elidable(state, kind, before)
            self._changed(step, f"Styles mapping: {KIND_TITLES[kind]}")
            return self._snapshot()

    def reset_mapping(self, kind: str) -> Json:
        """Restore the default entries of one kind of the styles mapping."""
        default = StylesMapping()
        with self._lock:
            state = self._require()
            step = self._copy()
            mapping = state.mapping
            before = _words_by_key(mapping, kind) if kind in ELIDABLE else {}
            if kind == "weights":
                mapping.reset_weights()
            elif kind == "widths":
                mapping.reset_widths()
            elif kind == "slopes":
                mapping.italic, mapping.oblique = default.italic, default.oblique
            elif kind == "optical":
                mapping.reset_optical_sizes()
            else:
                raise ValueError(f"Unknown kind: {kind}")
            follow_elidable(state, kind, before)
            self._changed(step, f"Default {KIND_TITLES[kind]} of the styles mapping")
            return self._snapshot()

    def set_options(self, values: Json) -> Json:
        """Replace the naming options with the values of the page (the keys of the JSON file)."""
        options = options_from_dict(values)
        if options.linked_styles is not None:
            regular, bold = options.linked_styles
            if regular == bold:
                raise ValueError("The regular and the bold weight must differ.")
            options.linked_styles = (min(regular, bold), max(regular, bold))
        for name in ("width_elidable", "weight_elidable", "optical_elidable"):
            setattr(options, name, getattr(options, name).strip())
        with self._lock:
            before = self._copy()
            self._require().options = options
            self._changed(before, "Rules")
            return self._snapshot()

    def reset_options(self) -> Json:
        with self._lock:
            before = self._copy()
            self._require().options = default_options()
            self._changed(before, "Default naming options")
            return self._snapshot()

    # Writing ---------------------------------------------------------------------------------

    def changing(self) -> dict[Path, Json]:
        """The rows a write would change (checked, with other names), by the file of their font."""
        with self._lock:
            state = self._require()
            return {
                state.project.font_file(row).resolve(): {
                    "old": names.current,
                    "new": names.new,
                    "changes": names.changes,
                }
                for row in state.rows
                if row.selected and (names := self._names.names(state, row)).changed
            }

    def waiting(self) -> dict[Path, Waiting]:
        """
        What waits for Write in the rows it would change, by the file of their font: nothing
        until something was changed here, as the names the rules would give are only proposed.
        """
        if not self.steps()[0]:
            return {}
        rows = self.rows_to_write()
        with self._lock:
            return {
                file: Waiting(after, row, options)
                for file, (row, options) in rows.items()
                if (after := self._names.after(self._require(), row)) is not None
            }

    def collisions(self) -> list[str]:
        with self._lock:
            return find_collisions(self._require())

    def similar(self) -> list[str]:
        with self._lock:
            return find_similar_names(self._require())

    def rows_to_write(self) -> dict[Path, tuple[FontRow, NamingOptions]]:
        """The rows :meth:`changing` finds, and the options, as they are now."""
        changing = self.changing()
        with self._lock:
            state = self._require()
            options = copy.deepcopy(state.options)
            return {
                file: (copy.deepcopy(row), options)
                for row in state.rows
                if (file := state.project.font_file(row).resolve()) in changing
            }

    def progress(self) -> Json:
        """
        How far the running write is: ``{"done", "total", "file"}``, or ``None`` when no write
        runs. Not locked: the page asks for it while ``write`` holds the lock.
        """
        return {"progress": self._progress}

    def write(
        self,
        output_dir: str | None = None,
        ids: list[int] | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
        on_file: Callable[[Path], None] | None = None,
    ) -> Json:
        """
        Save the project, then write the checked rows to their fonts (over the originals, or as
        copies in ``output_dir``); with ``ids``, only the checked rows among them. A font that
        would not change is left as it is. With ``reorder_tables``, the tables are saved in the
        order the OpenType specification recommends; with ``stamp``, the written fonts get the
        current time as ``head.modified``. ``on_file`` is called with each font before it is
        read: who keeps the file as it was can put it back.
        """
        self.save()
        with self._lock:
            state = self._require()
            options = SaveOptions(
                output_dir=Path(output_dir).expanduser() if output_dir else None,
                overwrite=True,
                reorder_tables=reorder_tables,
            )
            keep = [row.selected for row in state.rows]
            if ids is not None:
                chosen = set(ids)
                for i, row in enumerate(state.rows):
                    row.selected = row.selected and i in chosen

            def on_progress(done: int, total: int, file: Path) -> None:
                self._progress = {"done": done - 1, "total": total, "file": file.name}
                if on_file is not None:
                    on_file(file)

            self._progress = {"done": 0, "total": 0, "file": ""}
            try:
                report = apply_rows(state, options, on_progress, stamp)
            except CollisionError as e:
                raise ValueError("Nothing was written: " + "; ".join(e.collisions)) from e
            finally:
                self._progress = None
                for row, checked in zip(state.rows, keep, strict=True):
                    row.selected = checked
            self._names.clear()
            # The fonts written over have the names now: Undo stops here, as in Fonts.
            if options.output_dir is None and report.count(FontStatus.SAVED):
                self._undo.clear()
                self._redo.clear()
            result = {
                "written": report.count(FontStatus.SAVED),
                "unchanged": report.count(FontStatus.UNCHANGED),
                "failed": report.count(FontStatus.FAILED),
                "missing": report.missing,
                "fonts": [
                    {
                        "file": font.file.name,
                        "status": font.status.name.lower(),
                        "out_file": str(font.out_file) if font.out_file else "",
                        "warnings": [plain_warning(w) for w in font.warnings],
                        "error": font.error,
                    }
                    for font in report.fonts
                ],
            }
            return {"report": result, "snapshot": self._snapshot()}
