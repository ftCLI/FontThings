"""
The Python side of the interface: every public method of :class:`Api` can be called from the
page (``window.pywebview.api.<name>(...)`` in the app window, ``POST /api/<name>`` in browser
mode) and returns plain JSON data.

The page keeps no state of the folder: after each change it gets a new :meth:`Api.snapshot`.
"""

import copy
import platform
import threading
import time
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field, replace
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

from fontTools.ttLib import TTFont, TTLibError
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.files import folder_timestamps
from foundrytools_cli.lib.utils.css_builder import WebFontEntry

from font_things import (
    __version__,
    active_fonts,
    built,
    cff_names,
    converter,
    feature_compare,
    feature_view,
    features,
    files,
    glyphs,
    hinting,
    history,
    info,
    jobs,
    metrics,
    name_records,
    outlines,
    pixels,
    problems,
    specimen,
    stems,
    value_fixes,
    waiting,
)
from font_things.details import font_details
from font_things.fix import Params, apply_fixes, bind_params, check_font, fix_catalog
from font_things.info import FontEdits
from font_things.instancer import edits as vf_edits
from font_things.instancer import files as vf_files
from font_things.instancer import limited as limited_fonts
from font_things.instancer import names as vf_names
from font_things.instancer import static as static_fonts
from font_things.jobs import Job
from font_things.naming.api import NamingApi
from font_things.naming.reads import FontReads
from font_things.workspace import (
    CollectionFile,
    FontFile,
    Scan,
    ScanStoppedError,
    Workspace,
    open_workspace,
    read_font_file,
)

Json = dict[str, Any]
Level = Literal["info", "warning", "error"]
#: When a font file was last changed, and its size: a cached value of the file is still valid
#: while they are the same.
Stamp = tuple[int, int]
#: Only Windows lets a file get its creation date.
_WINDOWS = platform.system() == "Windows"

#: The values of the line height, as the dialog of Write names them.
LINE_LABELS = {
    "typo_ascender": "Typo ascender",
    "typo_descender": "Typo descender",
    "typo_line_gap": "Typo line gap",
    "hhea_ascender": "hhea ascender",
    "hhea_descender": "hhea descender",
    "hhea_line_gap": "hhea line gap",
    "win_ascent": "Win ascent",
    "win_descent": "Win descent",
}
#: The entries the log keeps; the oldest go first.
LOG_LIMIT = 500
#: How many steps Undo keeps.
UNDO_LIMIT = 100
#: How long, in seconds, closing the window waits for the font that is being written.
QUIT_WAIT = 30.0

#: How long, in seconds, a call of Features › Compare reads fonts before it says how far it is.
COMPARE_SECONDS = 0.3

#: What the page of the Naming tool can call on :class:`~font_things.naming.api.NamingApi`.
NAMING_METHODS = frozenset(
    {
        "snapshot",
        "set_checked",
        "edit",
        "edit_words",
        "preview",
        "details",
        "recalc",
        "rebuild",
        "revert",
        "travel",
        "set_mapping",
        "reset_mapping",
        "set_options",
        "reset_options",
        "apply_family_names",
        "accept_family_proposals",
        "dismiss_family_names",
        "write",
        "progress",
    }
)


#: Where the Help menu may go: the pages of the project and the documentation of ftcli.
HELP_LINKS = ("https://github.com/ftCLI/", "https://foundrytools-cli.readthedocs.io/")


class Api:
    """The folder open in the window, the log, and the actions on them."""

    def __init__(
        self,
        folder: str | None = None,
        recursive: bool = False,
        folder_dialog: Callable[[], str | None] | None = None,
    ) -> None:
        self._initial = folder
        #: The folder being opened, while its fonts are read.
        self._scan: Scan | None = None
        self._recursive = recursive
        self._folder_dialog = folder_dialog
        # The window: how to close it, set by the app. Closing waits for an answer when work
        # would be lost (see :meth:`_may_close_window`).
        self._close_window: Callable[[], None] | None = None
        self._quit_asked = False
        self._quit_confirmed = False
        self._workspace: Workspace | None = None
        self._log: list[Json] = []
        self._lock = threading.Lock()
        # Fix tool: the parameters of the fixes, the last check (by font id), the running job and
        # the report of the last apply.
        self._fix_params: Params = bind_params({})
        self._fix_results: dict[int, dict[str, Json]] | None = None
        self._fix_stale = False
        # Fonts that another tool wrote after the last check: their results were dropped.
        self._fix_unchecked: set[int] = set()
        self._fix_job: Job | None = None
        self._fix_report: Json | None = None
        # The writes over the fonts that can be taken back: Apply of Fix and of Outlines and
        # glyphs, Write of Vertical metrics. One list for the folder, whichever tool wrote.
        self._writes = history.WriteHistory()
        # Outlines and glyphs: as Fix.
        self._outlines_params: outlines.Params = outlines.bind_params({})
        #: The last check of each command on each font, by font id and command id. A command
        #: whose parameters change loses its results (and is in ``_outlines_changed``), a font
        #: written by a tool loses its own.
        self._outlines_results: dict[int, dict[str, Json]] = {}
        #: What the check that runs was asked: the commands to check on each font.
        self._outlines_todo: dict[int, list[str]] = {}
        self._outlines_changed: set[str] = set()
        self._outlines_job: Job | None = None
        self._outlines_report: Json | None = None
        self._glyph_fonts = glyphs.GlyphFonts()
        self._glyph_lock = threading.Lock()
        self._outlines_drawn: dict[tuple[Any, ...], tuple[Any, Any]] = {}
        # Features: what was read of each font, with the stamp of its file; the running copy and
        # the report of the last one.
        self._features_read: dict[Path, tuple[Stamp, Json]] = {}
        #: What Features › Compare read of each font; None: it can't be read.
        self._compare_read: dict[Path, tuple[Stamp, feature_compare.Read | None]] = {}
        self._features_job: Job | None = None
        self._features_report: Json | None = None
        # Hinting: what was read of each font, with the stamp of its file; the values of the
        # commands; the running command and the report of the last one.
        self._hinting_read: dict[Path, tuple[Stamp, Json]] = {}
        self._hinting_params: hinting.Params = hinting.bind_params({})
        self._hinting_job: Job | None = None
        self._hinting_report: Json | None = None
        #: The last previews, one made at a time; the number of the last one asked for.
        self._hinting_tried: dict[tuple[Any, ...], Any] = {}
        self._hinting_lock = threading.Lock()
        self._hinting_asked = 0
        # Naming tool: Font Naming Assistant on the open folder, opened when the tool is first used.
        self._naming: NamingApi | None = None
        #: What Naming needs of the fonts, read with the folder.
        self._naming_reads: FontReads | None = None
        # The values of the Fonts tool: the edits waiting to be written (by font id); the values
        # of each font now and after its edits, by font id and tab, with the stamp of the file
        # they were read from; the running job (recalculate or write) and the report of the last
        # write.
        self._info_edits: dict[int, FontEdits] = {}
        self._info_now: dict[tuple[int, str], tuple[Stamp, Json]] = {}
        self._info_after: dict[tuple[int, str], tuple[Stamp, Json]] = {}
        # The same with what waits in Line height and Build names under the edits: with the edits
        # and what waits when they were worked out.
        self._info_built: dict[
            tuple[int, str], tuple[Stamp, FontEdits | None, built.Waits, Json]
        ] = {}
        self._info_job: Job | None = None
        self._info_report: Json | None = None
        # How the last write went, and when: it stays until the folder changes.
        self._info_last_write: Json | None = None
        # The number of the last name command: each command of a font has the number of the
        # action that gave it (one for all its fonts).
        self._info_action = 0
        # Undo and Redo: for each step, what it was (for the tooltip) and the edits before it.
        self._info_undo: list[tuple[Json, dict[int, FontEdits]]] = []
        self._info_redo: list[tuple[Json, dict[int, FontEdits]]] = []
        # Converter tool: the options of each conversion, the running job and the report of the
        # last one.
        self._convert_options: dict[str, Json] = {
            t: converter.bind_options(t, {}) for t in converter.TARGETS
        }
        #: The ftcli commands of each target on the fonts of the folder.
        self._convert_commands: dict[str, list[str]] = {}
        self._convert_job: Job | None = None
        self._convert_report: Json | None = None
        # Vertical metrics tool: the options, the values chosen by hand for each family, the
        # measure of each font with the stamp of the file it was read from, what writing gives
        # each font (by what it depends on), the running job and the report of the last write.
        self._metrics_options = metrics.DEFAULT_OPTIONS
        self._metrics_manual: dict[str, dict[str, int | None]] = {}
        self._metrics_undo: list[_MetricsStep] = []
        self._metrics_redo: list[_MetricsStep] = []
        # The number of the last change, whatever page it was made in: the order of Undo.
        self._steps = 0
        # Variable fonts: the axes and named instances of the variable
        # fonts, read with the folder, and the changes that wait, by family.
        self._vf_read: dict[Path, tuple[Stamp, vf_names.VariableFont]] = {}
        self._vf_edits: dict[str, vf_edits.FamilyEdits] = {}
        # Zones and stems: what was measured of the last fonts shown, what was chosen, by font id.
        self._stems_measured: dict[tuple[Any, ...], stems.Measured] = {}
        self._stems_asked = 0
        self._stems_edits: dict[int, stems.Work] = {}
        self._stems_undo: list[_StemsStep] = []
        self._stems_redo: list[_StemsStep] = []
        # The groups of families joined or kept apart by hand (``chosen`` in axis_names.json).
        self._vf_chosen: list[list[str]] = []
        self._vf_undo: list[_VariableStep] = []
        self._vf_redo: list[_VariableStep] = []
        # What instances.json keeps of the folder, and the report of the last export.
        self._static = vf_files.InstancesFile()
        #: The file is of a version that can't be read: it is never written over.
        self._static_locked = False
        #: How the last export went, by kind: "static" and "limited".
        self._export_reports: dict[str, Json] = {}
        self._metrics_measured: dict[Path, tuple[Stamp, metrics.Measured]] = {}
        self._metrics_plans: dict[tuple[Any, ...], Json] = {}
        self._metrics_job: Job | None = None
        self._metrics_report: Json | None = None
        # Rename and organize tool: the options, what was read of each font (with the stamp of
        # its file), Undo and Redo (each step with what it did) and the report of the last step.
        self._files_options = files.DEFAULT_OPTIONS
        self._files_read: dict[Path, tuple[Stamp, files.FontNames]] = {}
        self._files_undo: list[Json] = []
        self._files_redo: list[Json] = []
        self._files_report: Json | None = None
        # Specimen tool: the pages of the preview (built when first asked) and whether an export
        # is running.
        self._specimen: specimen.Previews | None = None
        self._specimen_exporting = False
        #: The fonts the other apps can use, of any folder: closing the folder keeps them.
        self._active = active_fonts.ActiveFonts(active_fonts.this_system())
        threading.Thread(target=self._active.clean, daemon=True).start()

    # Folder ----------------------------------------------------------------------------------

    def initial(self) -> Json:
        """The folder given on the command line, if any, opened; else the start screen."""
        if self._initial:
            folder, self._initial = self._initial, None
            return self.open(folder, self._recursive) or self.snapshot()
        return self.snapshot()

    def pick_folder(self, recursive: bool = False) -> Json | None:
        """Ask for a fonts folder and open it; ``None`` when the dialog is cancelled."""
        folder = self._folder_dialog() if self._folder_dialog is not None else None
        return self.open(folder, recursive) if folder else None

    def open(self, folder: str, recursive: bool = False) -> Json | None:
        """
        Open a fonts folder: every tool works on its fonts. Nothing is written. ``None`` when it
        was stopped (:meth:`stop_opening`): what was open stays open.
        """
        scan = Scan(Path(folder).expanduser().resolve())
        read: dict[tuple[int, str], tuple[Stamp, Json]] = {}
        names = FontReads(scan.folder, _stamp)
        read_features: dict[Path, tuple[Stamp, Json]] = {}
        read_hinting: dict[Path, tuple[Stamp, Json]] = {}
        read_variable: dict[Path, tuple[Stamp, vf_names.VariableFont]] = {}

        def values(font_id: int, path: Path, font: Font) -> None:
            # Fonts, the checks and Naming need them: the file is not opened again for each.
            stamp = _stamp(path)
            for tab in info.TABS:
                read[font_id, tab] = (stamp, _info_values_of(font, tab))
            names.read(path, font)
            read_features[path] = (stamp, features.read(font.ttfont))
            read_hinting[path] = (stamp, hinting.read(font.ttfont))
            if "fvar" in font.ttfont:
                read_variable[path] = (stamp, vf_names.read(font.ttfont))

        self._scan = scan
        try:
            workspace = open_workspace(folder, recursive, scan, values)
        except ScanStoppedError:
            return None
        finally:
            if self._scan is scan:
                self._scan = None
        with self._lock:
            self._reset_tools()
            self._workspace = workspace
            self._info_now = read
            self._naming_reads = names
            self._features_read = read_features
            self._hinting_read = read_hinting
            self._vf_read = read_variable
            self._vf_edits = self._vf_from_file(workspace)
            self._static_from_file(workspace)
            where = " and subfolders" if recursive else ""
            self._add_log("info", f"Opened {workspace.folder}{where}: {_fonts(workspace)}")
            for error in workspace.errors:
                self._add_log("warning", f"Not read: {error}")
            self._active_refresh()
            return self._snapshot()

    def opening(self) -> Json | None:
        """
        How far the folder being opened is, or ``None``: asked while :meth:`open` runs, so it
        takes no lock.
        """
        scan = self._scan
        if scan is None:
            return None
        return {
            "name": scan.folder.name or str(scan.folder),
            "done": scan.done,
            "total": scan.total,
            "current": scan.current,
        }

    def stop_opening(self) -> None:
        """Stop opening a folder: what was open before stays open."""
        scan = self._scan
        if scan is not None:
            scan.stopped = True

    def reload(self) -> Json | None:
        """Read the open folder again: fonts changed, added or removed outside the app."""
        with self._lock:
            ws = self._require()
            folder, recursive = ws.folder, ws.recursive
        return self.open(str(folder), recursive)

    def close(self) -> Json:
        """Close the folder, back to the start screen."""
        with self._lock:
            if self._workspace is not None:
                self._add_log("info", f"Closed {self._workspace.folder}")
            self._reset_tools()
            self._workspace = None
            return self._snapshot()

    def unsaved(self) -> Json:
        """
        What closing the folder loses or stops: ``fonts``, how many have edits that wait for
        Write in the Fonts tool, and ``writing``, whether fonts are being written now. (Naming
        saves its project as it goes, and a check only reads.)
        """
        with self._lock:
            return self._unsaved()

    def info_waiting(self) -> list[str]:
        """
        The files (relative to the folder) of the fonts whose edits wait for Write in Fonts:
        Naming warns before writing over them, as Fonts' Write puts those edits on top.
        """
        with self._lock:
            ws = self._workspace
            if ws is None:
                return []
            return sorted(
                ws.fonts[i].file for i, e in self._info_edits.items() if e and i < len(ws.fonts)
            )

    def _unsaved(self) -> Json:
        writing = (
            (
                self._fix_job is not None
                and not self._fix_job.finished
                and self._fix_job.kind == "apply"
            )
            or (
                self._info_job is not None
                and not self._info_job.finished
                and self._info_job.kind == "write"
            )
            or (self._naming is not None and self._naming.progress()["progress"] is not None)
            or self._converting()
            or self._metrics_writing()
            or self._outlines_writing()
            or self._features_writing()
            or self._hinting_writing()
        )
        waiting_fonts = {i for i, e in self._info_edits.items() if e}
        if self._metrics_undo and self._workspace is not None:
            # A line height chosen and not written is lost too.
            waiting_fonts |= set(self._pending_line(self._workspace))
        if self._vf_undo and self._workspace is not None:
            waiting_fonts |= set(self._vf_waiting(self._workspace))
        waiting_fonts |= set(self._stems_edits)
        return {"fonts": len(waiting_fonts), "writing": writing}

    # Window ----------------------------------------------------------------------------------

    def _may_close_window(self) -> bool:
        """
        For the window's closing event: whether it can close now. ``False`` when work would be
        lost: the page is then asked to show its question, and answers with :meth:`quit_asked`.
        A page that never answered doesn't keep the window open: the next try closes it.
        """
        with self._lock:
            if self._quit_confirmed or self._quit_asked:
                return True
            try:
                unsaved = self._unsaved()
                self._quit_asked = bool(unsaved["fonts"] or unsaved["writing"])
            except Exception:  # noqa: BLE001 - it can't be told: the page asks all the same
                self._quit_asked = True
            return not self._quit_asked

    def quit_asked(self) -> Json:
        """The page shows its question about closing the window: what would be lost."""
        with self._lock:
            self._quit_asked = False
            return self._unsaved()

    def quit(self) -> None:
        """
        Close the window, whatever waits: the user said so. A font that is being written is
        finished first (the app would end in the middle of it); the others are left as they are.
        """
        with self._lock:
            self._quit_confirmed = True
            close = self._close_window
            jobs = [
                job
                for job in (
                    self._fix_job,
                    self._info_job,
                    self._convert_job,
                    self._metrics_job,
                    self._outlines_job,
                    self._features_job,
                    self._hinting_job,
                )
                if job is not None
            ]
            naming = self._naming
            specimen.shutdown(self._specimen)
            self._specimen = None
        deadline = time.monotonic() + QUIT_WAIT
        for job in jobs:
            job.cancel()
            job.wait(max(0.0, deadline - time.monotonic()))
        # Naming writes in its own call, which can't be stopped: it is given the time left.
        while naming is not None and naming.progress()["progress"] is not None:
            if time.monotonic() >= deadline:
                break
            time.sleep(0.05)
        if close is not None:
            close()

    # Fonts for the other apps ------------------------------------------------------------------

    def active_state(self) -> Json:
        """
        The fonts the other apps can use: ``fonts``, of any folder, with their id where they are
        in the open one, and ``supported``, whether this system can.
        """
        with self._lock:
            return self._active_state()

    def active_progress(self) -> Json | None:
        """How far the activation that runs is (``title``, ``done``, ``total``); takes no lock."""
        return self._active.progress

    def active_set(
        self, font_ids: list[int], on: bool, prefer: dict[str, str] | None = None
    ) -> Json:
        """
        Activate or deactivate fonts of the open folder: the state, with how it went in
        ``report``. A font is active in one file: where these fonts are in several, nothing is
        done until ``prefer`` says which (``format`` and ``folder``), and ``doubles`` of the
        state what there is to choose from. The other calls go on
        meanwhile, :meth:`active_progress` tells how far it is.
        """
        with self._lock:
            ws = self._require()
            fonts = [ws.fonts[i] for i in font_ids]
        system = self._active.system
        if not on:
            return self._active_done(self._active_drop([f.path for f in fonts]), False)
        if system is None:
            return self._active_done("Fonts can be activated only on Windows and macOS", True)
        found = [_source(f) for f in fonts if not f.flavor and f.path not in self._active.fonts]
        choice = _doubles(found)
        if choice is not None and prefer is None:
            with self._lock:
                return {**self._active_state(), "doubles": choice}
        prefer = prefer or {}
        usable = active_fonts.one_each(found, prefer.get("format", ""), prefer.get("folder", ""))
        web = sum(1 for f in fonts if f.flavor)
        installed = system.installed()
        start = time.monotonic()
        failed, replaced = self._active.activate(usable)
        n = len(usable) - len(failed)
        with self._lock:
            self._add_log("info", f"Activated {_count(n)} in {time.monotonic() - start:.2f} s")
            for path, why in failed:
                self._add_log("error", f"{path.name}: not activated: {why}")
        parts = [f"{_count(n)} activated: the other apps can use {'it' if n == 1 else 'them'}"]
        if n == 0:
            parts = ["No font activated"]
        if replaced:
            forms = {s.format for s in replaced}
            what = f"the {forms.pop()} version" if len(forms) == 1 else "another version"
            parts.append(f"{len(replaced)} took the place of {what}")
        same = len(found) - len(usable)
        if same:
            parts.append(f"{same} left out: the same fonts in other files")
        both = self._active.variable_and_static({f.family for f in usable})
        if both:
            named = f"{both[0]} is" if len(both) == 1 else f"{len(both)} families are"
            parts.append(f"{named} active both variable and static: apps may mix them")
        if web:
            parts.append(f"{web} web font{'s' if web != 1 else ''} left out (only TTF and OTF)")
        twice = sum(1 for f in usable if _full_names(f) & installed)
        if twice:
            parts.append(f"{twice} also installed: apps may show the installed version")
        if failed:
            parts.append(f"{len(failed)} refused by {system.name}")
        if n:
            parts.append(
                f"An app that doesn't show {'it' if n == 1 else 'them'} has to be restarted"
            )
        return self._active_done(" · ".join(parts), bool(failed) or n == 0)

    def active_drop(self, paths: list[str] | None = None) -> Json:
        """Deactivate these files, of any folder; ``None``: every font."""
        gone = list(self._active.fonts) if paths is None else [Path(p) for p in paths]
        return self._active_done(self._active_drop(gone), False)

    def _active_drop(self, paths: list[Path]) -> str:
        start = time.monotonic()
        n = self._active.deactivate(paths)
        with self._lock:
            self._add_log("info", f"Deactivated {_count(n)} in {time.monotonic() - start:.2f} s")
        return f"{_count(n)} deactivated"

    def _active_done(self, text: str, error: bool) -> Json:
        with self._lock:
            return self._active_state(text, error)

    def _active_state(self, text: str | None = None, error: bool = False) -> Json:
        ids = {f.path: i for i, f in enumerate(self._workspace.fonts)} if self._workspace else {}
        return {
            "supported": self._active.system is not None,
            "fonts": [{**f.json(), "id": ids.get(p)} for p, f in list(self._active.fonts.items())],
            "report": None if text is None else {"text": text, "error": error},
            "doubles": None,
        }

    def _active_refresh(self) -> None:
        """Fonts were written or read again: the other apps get those that are active anew."""
        fonts = self._workspace.fonts if self._workspace else []
        known = {f.path: _source(f) for f in fonts}
        changed = self._active.refresh(known.get)
        if changed:
            self._add_log("info", f"Given again to the other apps: {_count(len(changed))}")

    def _active_close(self) -> None:
        """The window is closed: the other apps lose the fonts."""
        self._active.close()

    # Fonts -----------------------------------------------------------------------------------

    def details(self, font_id: int) -> Json:
        """The details of a font of the open folder, read from its file."""
        with self._lock:
            fonts = self._require().fonts
            if not 0 <= font_id < len(fonts):
                raise ValueError(f"No font {font_id} in the folder.")
            entry = fonts[font_id]
        return font_details(entry)

    # Fix -------------------------------------------------------------------------------------

    def fix_state(self) -> Json:
        """The fixes, their parameters, the last check, the running job and the last report."""
        with self._lock:
            return self._fix_state()

    def fix_set_param(self, op_id: str, name: str, value: Any) -> Json:
        """Change a parameter of a fix. The last check stays, marked as made with other values."""
        with self._lock:
            params = {k: dict(v) for k, v in self._fix_params.items()}
            params.setdefault(op_id, {})[name] = value
            self._fix_params = bind_params(params)
            # An option of the fixes of the values doesn't change which fonts need them.
            if not op_id.startswith(f"{value_fixes.GROUP}."):
                self._fix_stale = self._fix_results is not None
            return self._fix_state()

    def fix_problems(self) -> Json:
        """
        What the values of the font files say is wrong, by font id and by the fix that puts it
        right (:func:`value_fixes.by_fix`): known without a check. The edits that wait are not in
        it: a fix changes the files, at once.
        """
        return {
            str(font_id): value_fixes.by_fix(found)
            for font_id, (_, found) in self._info_problems(edits=False).items()
            if found
        }

    def fix_reset_params(self) -> Json:
        with self._lock:
            self._fix_params = bind_params({})
            self._fix_stale = self._fix_results is not None
            return self._fix_state()

    def fix_check(self, font_ids: list[int] | None = None) -> Json:
        """
        Check the fonts with every fix, in a thread (see :meth:`fix_state`): ``font_ids`` (the
        fonts selected) when given; else only the fonts not checked (written by another tool
        after the last check, or left out of it), when there are some and the parameters did not
        change; otherwise every font of the folder. The page starts it: nothing checks the fonts
        by itself, but the fonts that a fix saves over the originals.
        """
        with self._lock:
            job = self._fix_job
            if job is not None and job.kind == "apply" and not job.finished:
                raise RuntimeError("Wait for the fix to finish.")
            unchecked = (
                self._fix_unchecked and self._fix_results is not None and not self._fix_stale
            )
            if font_ids is not None:
                n = len(self._require().fonts)
                self._start_check(sorted({i for i in font_ids if 0 <= i < n}), only=True)
            else:
                self._start_check(sorted(self._fix_unchecked) if unchecked else None)
            return self._fix_state()

    def fix_apply(
        self,
        fixes: list[str],
        font_ids: list[int],
        output_dir: str | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Run the fixes on the fonts, in a thread, and save each font that changed: over the
        original, or in ``output_dir`` (keeping the subfolders). The fonts that were overwritten
        are read again, and checked again if there was a check; the results of the other fonts are
        kept. With ``stamp``, the
        saved fonts get the current time as ``head.modified``.
        """
        with self._lock:
            ws = self._require()
            if self._fix_job is not None and not self._fix_job.finished:
                raise RuntimeError("Wait for the running check or fix to finish.")
            self._check_info_idle()
            self._check_convert_idle()
            self._check_metrics_idle()
            unknown = set(fixes) - set(self._fix_params)
            if unknown or not fixes:
                raise ValueError(f"Unknown or no fixes: {', '.join(sorted(unknown))}")
            fonts = [(i, ws.fonts[i]) for i in sorted(set(font_ids)) if 0 <= i < len(ws.fonts)]
            params = self._fix_params
            folder = ws.folder

            def work(item: tuple[int, FontFile]) -> Json:
                font_id, entry = item
                out = Path(output_dir).expanduser() if output_dir else None
                if out is not None:
                    out = out / Path(entry.file).parent
                options = SaveOptions(output_dir=out, overwrite=True, reorder_tables=reorder_tables)
                original = None if out else _bytes_of(entry.path)
                report = apply_fixes(entry.path, fixes, params, options, stamp)
                result = {"id": font_id, "file": entry.file, **report}
                if original is not None and report["status"] == "saved":
                    result["before"] = original
                # In the log at once, font by font, not at the end.
                with self._lock:
                    if self._workspace is ws:
                        self._log_fixed(result)
                return result

            by_id = {op["id"]: op["title"] for op in fix_catalog()}
            titles = [by_id[f] for f in fixes]

            def done(job: Job) -> None:
                self._fix_applied(job, folder, titles, overwrite=not output_dir)

            self._fix_report = None
            names = ", ".join(f.removeprefix("fix.") for f in fixes)
            self._add_log("info", f"Fix {names} on {len(fonts)} font(s)")
            self._fix_job = Job("apply", fonts, work, done, name=_file_of).start()
            return self._fix_state()

    def fix_undo(self) -> Json:
        """Put back the fonts of the last write over the originals, as they were before."""
        with self._lock:
            self._writes_travel(back=True, tool="fix")
            return self._fix_state()

    def fix_redo(self) -> Json:
        with self._lock:
            self._writes_travel(back=False, tool="fix")
            return self._fix_state()

    def fix_pause(self, paused: bool = True) -> Json:
        """Pause the running check or fix after the font it is working on, or resume it."""
        with self._lock:
            if self._fix_job is not None:
                self._fix_job.pause(paused)
            return self._fix_state()

    def fix_cancel(self) -> Json:
        """Stop the running check or fix after the font it is working on."""
        with self._lock:
            if self._fix_job is not None:
                self._fix_job.cancel()
            return self._fix_state()

    def pick_output_folder(self) -> str | None:
        return self._folder_dialog() if self._folder_dialog is not None else None

    def _start_check(self, font_ids: list[int] | None = None, only: bool = False) -> None:
        """
        Check every font, or only ``font_ids`` when the last check is still valid for the others
        (same parameters): their results are kept. With ``only`` (the fonts selected), only
        ``font_ids`` are checked anyway: when the last check no longer holds, the others count as
        not checked.
        """
        ws = self._require()
        if self._fix_job is not None and self._fix_job.kind == "check":
            self._fix_job.cancel()
        params = self._fix_params
        valid = self._fix_results is not None and not self._fix_stale
        ids = font_ids if font_ids is not None and (valid or only) else range(len(ws.fonts))
        kept = (
            {k: v for k, v in (self._fix_results or {}).items() if k not in set(ids)}
            if valid
            else {}
        )
        fonts = [(i, ws.fonts[i]) for i in ids]

        def work(item: tuple[int, FontFile]) -> Json:
            return {"id": item[0], "report": check_font(item[1].path, params)}

        def done(job: Job) -> None:
            with self._lock:
                if job is not self._fix_job or job.cancelled:
                    return
                self._fix_results = kept | {r["id"]: r["report"] for r in job.results}
                self._fix_stale = False
                self._fix_unchecked = set(range(len(ws.fonts))) - set(self._fix_results)

        self._fix_job = Job("check", fonts, work, done, name=_file_of).start()

    def _log_fixed(self, r: Json) -> None:
        if r["status"] == "saved":
            self._add_log("info", f"Saved {r['out_file']}")
        elif r["status"] == "failed":
            self._add_log("error", f"Not saved {r['file']}: {'; '.join(r['messages'][-1:])}")

    def _fix_applied(self, job: Job, folder: Path, titles: list[str], overwrite: bool) -> None:
        saved = [r for r in job.results if r["status"] == "saved"]
        failed = [r for r in job.results if r["status"] == "failed"]
        with self._lock:
            if job is not self._fix_job:
                return
            self._fix_report = {
                "saved": len(saved),
                "unchanged": sum(r["status"] == "unchanged" for r in job.results),
                "failed": len(failed),
                "cancelled": job.cancelled,
                "overwrite": overwrite,
                "fonts": [{k: v for k, v in r.items() if k != "before"} for r in job.results],
            }
            summary = f"Fix done: {len(saved)} saved, {len(failed)} failed"
            self._add_log("error" if failed else "info", summary)
            ws = self._workspace
            if not overwrite or not saved or ws is None or ws.folder != folder:
                return
            what = titles[0] if len(titles) == 1 else f"{len(titles)} fixes"
            self._writes_record(ws, f"Check: {what}", saved)
            changed = {r["id"]: ws.fonts[r["id"]].path for r in saved}
        # Only the saved fonts changed: read them again and check only them.
        entries: dict[int, FontFile] = {}
        unreadable: list[str] = []
        for font_id, path in changed.items():
            try:
                entries[font_id] = read_font_file(path, folder)
            except (TTLibError, OSError, AssertionError, KeyError) as e:
                unreadable.append(f"Can't read {path.relative_to(folder).as_posix()} again: {e}")
        with self._lock:
            if self._fix_job is not job or self._workspace is not ws:
                return
            for text in unreadable:
                self._add_log("error", text)
            for font_id, entry in entries.items():
                ws.fonts[font_id] = entry
            if self._naming is not None:
                self._naming.fonts_changed()
            # The problems of the values are fixed without a check: it doesn't start by itself.
            if self._fix_results is not None:
                self._start_check(sorted(changed))

    def _reset_tools(self) -> None:
        self._naming = None
        self._naming_reads = None
        if self._info_job is not None:
            self._info_job.cancel()
        self._info_job = None
        self._info_edits = {}
        self._info_now = {}
        self._info_after = {}
        self._info_built = {}
        self._info_report = None
        self._info_last_write = None
        self._info_undo, self._info_redo = [], []
        if self._fix_job is not None:
            self._fix_job.cancel()
        self._fix_job = None
        self._fix_results = None
        self._fix_stale = False
        self._fix_unchecked = set()
        self._fix_report = None
        if self._convert_job is not None:
            self._convert_job.cancel()
        self._convert_job = None
        self._convert_report = None
        if self._metrics_job is not None:
            self._metrics_job.cancel()
        self._metrics_job = None
        self._metrics_report = None
        self._metrics_measured = {}
        self._metrics_plans = {}
        self._metrics_manual = {}
        self._metrics_undo, self._metrics_redo = [], []
        self._files_undo, self._files_redo = [], []
        self._files_report = None
        if self._outlines_job is not None:
            self._outlines_job.cancel()
        self._outlines_job = None
        self._outlines_results = {}
        self._outlines_changed = set()
        self._outlines_report = None
        self._writes = history.WriteHistory()
        self._outlines_drawn = {}
        if self._features_job is not None:
            self._features_job.cancel()
        self._features_job = None
        self._features_report = None
        self._features_read = {}
        self._compare_read = {}
        if self._hinting_job is not None:
            self._hinting_job.cancel()
        self._hinting_job = None
        self._hinting_report = None
        self._hinting_read = {}
        self._hinting_tried = {}
        self._vf_read = {}
        self._vf_edits = {}
        self._vf_chosen = []
        self._vf_undo, self._vf_redo = [], []
        self._stems_measured = {}
        self._stems_edits = {}
        self._stems_undo, self._stems_redo = [], []
        self._static = vf_files.InstancesFile()
        self._static_locked = False
        self._export_reports = {}

    def _fix_fonts_changed(self, font_ids: Iterable[int]) -> None:
        """Another tool wrote these fonts: their last check no longer holds."""
        ids = set(font_ids)
        self._active_refresh()
        self._outlines_fonts_changed(ids)
        self._fix_report = None
        if self._fix_results is None:
            return
        self._fix_results = {k: v for k, v in self._fix_results.items() if k not in ids}
        self._fix_unchecked |= ids

    def _fix_state(self) -> Json:
        job = self._fix_job
        return {
            "catalog": fix_catalog(),
            "params": self._fix_params,
            "results": None
            if self._fix_results is None
            else {str(k): v for k, v in self._fix_results.items()},
            "stale": self._fix_stale,
            "unchecked": sorted(self._fix_unchecked),
            "job": job.progress() if job is not None else None,
            "report": self._fix_report,
            "waiting": self._edits_waiting(),
            "undo": self._writes.undo_title,
            "redo": self._writes.redo_title,
        }

    # The writes that can be taken back -------------------------------------------------------

    def _writes_record(
        self, ws: Workspace, what: str, saved: list[Json], extra: Any = None
    ) -> None:
        """
        A tool saved these fonts over themselves (``before``: the bytes each file had): one step
        of Undo, named after what it did and how many fonts it changed. ``extra`` is what the
        tool needs to be as it was before the write.
        """
        before = {ws.fonts[r["id"]].path: r["before"] for r in saved if "before" in r}
        self._writes.record(lambda n: f"{what} on {n} font{'s' if n != 1 else ''}", before, extra)

    def _writes_blocked(self) -> str | None:
        """Why a write can't be taken back now: a tool is writing the fonts, or reading them all."""
        recalculating = self._info_job is not None and not self._info_job.finished
        if self._unsaved()["writing"] or recalculating:
            return "A tool is working on the fonts: wait for it to finish."
        return None

    def _writes_travel(self, back: bool, tool: str) -> None:
        """
        Undo or redo the last write over the fonts, whichever tool made it; ``tool`` is the one
        that asks, which checks the fonts again where it had checked them.
        """
        ws = self._require()
        reason = self._writes_blocked()
        if reason:
            raise RuntimeError(reason)
        fixes_checked = set(self._fix_results or {})
        step = self._writes.travel(back)
        if step is None:
            return
        # A check that is running read some of these fonts as they were: it starts again (what
        # Outlines and glyphs checked so far stays; a font measured meanwhile is measured again).
        fix_again: set[int] = set()
        fix_stopped = False
        outlines_again: dict[int, list[str]] = {}
        job = self._fix_job
        if job is not None and not job.finished and job.kind == "check":
            fix_again = {i for i, _ in job.items}
            fix_stopped = True
            job.cancel()
        job = self._outlines_job
        if job is not None and not job.finished and job.kind == "check":
            checked = {r["id"] for r in job.results}
            outlines_again = {i: o for i, o in self._outlines_todo.items() if i not in checked}
            job.cancel()
        by_path = {f.path: i for i, f in enumerate(ws.fonts)}
        paths = {by_path[f.path]: f.path for f in step.fonts if f.path in by_path}
        self._add_log("info", f"{'Undone' if back else 'Redone'}: {step.title}")
        self._outlines_report = None
        self._features_report = None
        self._hinting_report = None
        self._metrics_report = None
        outlines_checked = self._outlines_checked(list(paths))
        changed = self._fonts_rewritten(ws, paths)
        if isinstance(step.extra, _InfoWrite):
            self._info_write_travelled(ws, step.extra, back)
        if isinstance(step.extra, _PendingWrite):
            self._info_write_travelled(ws, step.extra.info, back)
            if step.extra.line is not None:
                self._metrics_undo = list(step.extra.line) if back else []
                self._metrics_redo = []
            if step.extra.names is not None and self._naming is not None:
                self._naming.put_steps(step.extra.names if back else [])
            if step.extra.instances is not None:
                if back:
                    self._vf_undo = list(step.extra.instances[0])
                    # The groups too: files can be worked on alone or together since.
                    now = copy.deepcopy(step.extra.instances[1])
                    self._vf_edits, self._vf_chosen, self._static.groups = now
                    renamed = [(new, old) for old, new in step.extra.vf_renamed]
                    self._vf_save_file(ws, set(), renamed, chosen=True)
                    self._static_save(ws)
                else:
                    self._vf_undo = []
                    self._vf_written(ws, set(paths), step.extra.vf_renamed)
                self._vf_redo = []
            if step.extra.stems is not None:
                self._stems_write_travelled(ws, step.extra.stems, set(paths), back)
        # The names wait again in Naming (its project keeps them), with the steps of the
        # changes made before the write; made again, the write ends them as it did.
        naming = self._naming if isinstance(step.extra, _NamingWrite) else None
        if naming is not None and (not back or not any(naming.steps())):
            naming.put_steps(step.extra.undo if back else [])
        if tool == "outlines":
            for i in changed:
                ops = outlines_checked.get(i, [])
                more = [o for o in outlines_again.get(i, []) if o not in ops]
                if ops or more:
                    outlines_again[i] = ops + more
        if outlines_again:
            self._outlines_start_check(outlines_again)
        if tool == "fix":
            fix_again |= fixes_checked & set(changed)
        if fix_again:
            # A check stopped here goes on with its fonts alone, as it was asked.
            self._start_check(sorted(fix_again), only=fix_stopped)

    def _fonts_rewritten(self, ws: Workspace, paths: dict[int, Path]) -> list[int]:
        """
        These fonts were written: read them again, and the tools learn they changed (what they
        had checked, measured or read of them no longer holds). Returns the ids of those read.
        """
        changed: list[int] = []
        for font_id, path in paths.items():
            try:
                ws.fonts[font_id] = read_font_file(path, ws.folder)
            except (TTLibError, OSError, AssertionError, KeyError) as e:
                self._add_log("error", f"Can't read {path.name} again: {e}")
                continue
            changed.append(font_id)
        # The values Fonts read, even if the time and the size of the file look the same.
        for key in [k for k in self._info_now if k[0] in paths]:
            del self._info_now[key]
        for font_id, path in paths.items():
            self._info_changed(font_id)
            self._features_read.pop(path, None)
            self._hinting_read.pop(path, None)
            self._compare_read.pop(path, None)
            self._vf_read.pop(path, None)
        self._stems_fonts_changed(ws, changed)
        self._fix_fonts_changed(changed)
        if self._naming is not None:
            self._naming.fonts_changed()
        return changed

    # Outlines and glyphs -----------------------------------------------------------------------

    def outlines_state(self) -> Json:
        """The commands, their parameters, the last check, the running job, Undo and Redo."""
        with self._lock:
            return self._outlines_state()

    def outlines_set_param(self, op_id: str, name: str, value: Any) -> Json:
        """Change a parameter of a command: its last check no longer holds, the others do."""
        with self._lock:
            params = {k: dict(v) for k, v in self._outlines_params.items()}
            params.setdefault(op_id, {})[name] = value
            self._outlines_set_params(outlines.bind_params(params))
            return self._outlines_state()

    def outlines_reset_params(self) -> Json:
        with self._lock:
            self._outlines_set_params(outlines.bind_params({}))
            return self._outlines_state()

    def _outlines_set_params(self, params: dict[str, dict[str, Any]]) -> None:
        changed = {k for k in params if params[k] != self._outlines_params.get(k)}
        self._outlines_params = params
        for op_id in changed:
            if any(op_id in r for r in self._outlines_results.values()):
                self._outlines_changed.add(op_id)
            for report in self._outlines_results.values():
                report.pop(op_id, None)

    def outlines_check(self, op_ids: list[str], font_ids: list[int], again: bool = False) -> Json:
        """
        Run the commands on copies of the fonts, in a thread: on each font, the commands not
        checked yet (with ``again``, all of them). The checks made before stay.
        """
        with self._lock:
            ws = self._require()
            if self._outlines_writing():
                raise RuntimeError("Wait for the commands to be applied.")
            known = {c.id for c in outlines.COMMANDS}
            ops = [c.id for c in outlines.COMMANDS if c.id in op_ids]
            if set(op_ids) - known:
                raise ValueError(f"Unknown commands: {', '.join(sorted(set(op_ids) - known))}")
            if not ops:
                raise ValueError("Check the box of the commands to check first.")
            todo: dict[int, list[str]] = {}
            for i in sorted(set(font_ids)):
                if 0 <= i < len(ws.fonts):
                    done = self._outlines_results.get(i, {})
                    left = [o for o in ops if again or o not in done]
                    if left:
                        todo[i] = left
            if todo:
                self._outlines_start_check(todo)
            return self._outlines_state()

    # The glyph view of Fonts --------------------------------------------------------------------

    def _glyph_font(self, font_id: int) -> glyphs.GlyphFont:
        with self._lock:
            ws = self._require()
            if not 0 <= font_id < len(ws.fonts):
                raise ValueError(f"No font {font_id} in the folder.")
            path = Path(ws.fonts[font_id].path)
        return self._glyph_fonts.get(path, _stamp(path))

    def glyphs_list(self, font_id: int) -> Json:
        """The glyphs of a font, without their outlines, its lines and its axes."""
        with self._glyph_lock:
            return self._glyph_font(font_id).listing()

    def glyphs_paths(self, font_id: int, gids: list[int], location: dict[str, float]) -> Json:
        """The outlines of the glyphs in sight."""
        with self._glyph_lock:
            return self._glyph_font(font_id).paths(gids, location)

    def glyphs_line(self, font_id: int, text: str, location: dict[str, float]) -> Json:
        """A line of text at a location of the axes (the sample of Variable fonts)."""
        with self._glyph_lock:
            return self._glyph_font(font_id).line(text, location)

    def glyphs_glyph(self, font_id: int, gid: int, location: dict[str, float]) -> Json:
        """A glyph with its points, components, anchors and hints."""
        with self._glyph_lock:
            return self._glyph_font(font_id).glyph(gid, location)

    def glyphs_filter(self, font_id: int, kind: str) -> list[int]:
        """The glyphs of a filter that reads the whole font."""
        with self._glyph_lock:
            return self._glyph_font(font_id).filter(kind)

    def feature_view(self, font_id: int) -> Json:
        """The features of a font and the languages it knows."""
        with self._glyph_lock:
            return feature_view.listing(self._glyph_font(font_id))

    def feature_examples(
        self, font_id: int, tags: list[str], location: dict[str, float], most: int
    ) -> list[Json]:
        """Some texts each feature changes, without and with it."""
        with self._glyph_lock:
            f = self._glyph_font(font_id)
            return [feature_view.examples(f, tag, location, most) for tag in tags]

    def feature_text(
        self, font_id: int, text: str, on: list[str], language: str, location: dict[str, float]
    ) -> Json:
        """A text with some features on, and which of them change it."""
        with self._glyph_lock:
            return feature_view.text(self._glyph_font(font_id), text, on, language, location)

    def outlines_glyph(self, font_id: int, op_id: str, glyph: str) -> Json:
        """A glyph of a font before and after a command, drawn on a copy in memory."""
        with self._lock:
            ws = self._require()
            if not 0 <= font_id < len(ws.fonts):
                raise ValueError(f"No font {font_id} in the folder.")
            entry = ws.fonts[font_id]
            values = dict(self._outlines_params[outlines.command(op_id).id])
        key = (str(entry.path), _stamp(entry.path), op_id, repr(sorted(values.items())))
        fonts = self._outlines_drawn.get(key)
        if fonts is None:
            fonts = outlines.run_on_copy(entry.path, op_id, values)
            with self._lock:
                # Only the last few: each holds two fonts.
                while len(self._outlines_drawn) >= 4:
                    self._outlines_drawn.pop(next(iter(self._outlines_drawn)))
                self._outlines_drawn[key] = fonts
        return outlines.glyph_drawings(fonts[0], fonts[1], glyph)

    def outlines_apply(
        self,
        op_ids: list[str],
        font_ids: list[int],
        output_dir: str | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Run the commands, in the order of the list, on the fonts, in a thread, and save each font
        that changed: over the original (one step of Undo), or in ``output_dir``. Those on the
        outlines go one at a time (``outlines.ALONE``).
        """
        with self._lock:
            ws = self._require()
            if self._outlines_job is not None and not self._outlines_job.finished:
                raise RuntimeError("Wait for the running check to finish.")
            if self._fix_job is not None and not self._fix_job.finished:
                raise RuntimeError("Wait for the running check or fix to finish.")
            self._check_info_idle()
            self._check_convert_idle()
            self._check_metrics_idle()
            order = [c.id for c in outlines.COMMANDS]
            unknown = set(op_ids) - set(order)
            if unknown or not op_ids:
                raise ValueError(f"Unknown or no commands: {', '.join(sorted(unknown))}")
            chosen = [i for i in order if i in op_ids]
            if len(chosen) > 1 and any(outlines.command(i).group in outlines.ALONE for i in chosen):
                raise ValueError("The commands on the outlines are applied one at a time.")
            fonts = [(i, ws.fonts[i]) for i in sorted(set(font_ids)) if 0 <= i < len(ws.fonts)]
            params = self._outlines_params
            folder = ws.folder

            def work(item: tuple[int, FontFile]) -> Json:
                font_id, entry = item
                out = Path(output_dir).expanduser() if output_dir else None
                if out is not None:
                    out = out / Path(entry.file).parent
                options = SaveOptions(output_dir=out, overwrite=True, reorder_tables=reorder_tables)
                report = outlines.apply_commands(entry.path, chosen, params, options, stamp)
                result = {"id": font_id, "file": entry.file, **report}
                with self._lock:
                    if self._workspace is ws:
                        self._log_fixed(result)
                return result

            def done(job: Job) -> None:
                titles = [outlines.command(i).title for i in chosen]
                self._outlines_applied(job, folder, titles, overwrite=not output_dir)

            self._outlines_report = None
            titles = ", ".join(outlines.command(i).title for i in chosen)
            self._add_log("info", f"{titles} on {len(fonts)} font(s)")
            self._outlines_job = Job("apply", fonts, work, done, name=_file_of).start()
            return self._outlines_state()

    def outlines_undo(self) -> Json:
        """Put back the fonts of the last write over the originals, as they were before."""
        with self._lock:
            self._writes_travel(back=True, tool="outlines")
            return self._outlines_state()

    def outlines_redo(self) -> Json:
        with self._lock:
            self._writes_travel(back=False, tool="outlines")
            return self._outlines_state()

    def outlines_pause(self, paused: bool = True) -> Json:
        with self._lock:
            if self._outlines_job is not None:
                self._outlines_job.pause(paused)
            return self._outlines_state()

    def outlines_cancel(self) -> Json:
        with self._lock:
            if self._outlines_job is not None:
                self._outlines_job.cancel()
            return self._outlines_state()

    def _outlines_writing(self) -> bool:
        job = self._outlines_job
        return job is not None and not job.finished and job.kind == "apply"

    def _outlines_start_check(self, todo: dict[int, list[str]]) -> None:
        """Check, on each font, its commands (``todo``); what a running check did is kept."""
        ws = self._require()
        if self._outlines_job is not None and self._outlines_job.kind == "check":
            self._outlines_job.cancel()
        params = self._outlines_params
        self._outlines_todo = todo
        fonts = [(i, ws.fonts[i]) for i in todo]

        def work(item: tuple[int, FontFile]) -> Json:
            font_id, entry = item
            stamp = _stamp(entry.path)
            report = outlines.check_font(entry.path, params, todo[font_id])
            with self._lock:
                # Kept as soon as made: a check stopped halfway keeps the fonts it did. Not
                # the check of a font written meanwhile (an Undo): it read the font as it was.
                if self._workspace is ws and _stamp(entry.path) == stamp:
                    # Not the commands whose parameters changed meanwhile.
                    same = {
                        k: v for k, v in report.items() if self._outlines_params[k] == params[k]
                    }
                    self._outlines_results.setdefault(font_id, {}).update(same)
                    self._outlines_changed -= set(same)
            return {"id": font_id, "report": report}

        self._outlines_job = Job("check", fonts, work, lambda job: None, name=_file_of).start()

    def _outlines_checked(self, font_ids: list[int]) -> dict[int, list[str]]:
        """The commands checked on each of these fonts."""
        return {
            i: list(self._outlines_results[i]) for i in font_ids if self._outlines_results.get(i)
        }

    def _outlines_fonts_changed(self, font_ids: set[int]) -> None:
        """Another tool wrote these fonts: their last check no longer holds."""
        for i in font_ids:
            self._outlines_results.pop(i, None)

    def _outlines_applied(self, job: Job, folder: Path, titles: list[str], overwrite: bool) -> None:
        saved = [r for r in job.results if r["status"] == "saved"]
        failed = [r for r in job.results if r["status"] == "failed"]
        with self._lock:
            if job is not self._outlines_job:
                return
            self._outlines_report = {
                "saved": len(saved),
                "unchanged": sum(r["status"] == "unchanged" for r in job.results),
                "failed": len(failed),
                "total": len(job.items),
                "cancelled": job.cancelled,
                "overwrite": overwrite,
                "fonts": [{k: v for k, v in r.items() if k != "before"} for r in job.results],
            }
            self._add_log(
                "error" if failed else "info",
                f"{', '.join(titles)} done: {len(saved)} saved, {len(failed)} failed",
            )
            ws = self._workspace
            if not overwrite or not saved or ws is None or ws.folder != folder:
                return
            paths = {r["id"]: ws.fonts[r["id"]].path for r in saved}
            self._writes_record(ws, ", ".join(titles), saved)
            checked = self._outlines_checked(list(paths))
            changed = self._fonts_rewritten(ws, paths)
            todo = {i: ops for i, ops in checked.items() if i in changed}
            if todo:
                self._outlines_start_check(todo)

    def _outlines_state(self) -> Json:
        job = self._outlines_job
        return {
            "catalog": outlines.catalog(),
            "params": self._outlines_params,
            "results": {str(k): v for k, v in self._outlines_results.items()},
            # The commands whose parameters changed after their check.
            "changed": sorted(self._outlines_changed),
            "job": job.progress() if job is not None else None,
            "report": self._outlines_report,
            "undo": self._writes.undo_title,
            "redo": self._writes.redo_title,
            "waiting": self._edits_waiting(),
        }

    # Features --------------------------------------------------------------------------------

    def features_state(self) -> Json:
        """
        The substitution features of each font (read again when its file changed), the running
        copy, the report of the last one, Undo and Redo.
        """
        with self._lock:
            return self._features_state()

    def features_draw(self, font_id: int, text: str, tags: list[str]) -> Json:
        """A text in a font without and with some features; no text is what they change there."""
        with self._glyph_lock:
            f = self._glyph_font(font_id)
            return features.preview(f.font, f.hb_face, f.codes, text, tags)

    def features_draw_language(self, font_id: int, text: str, key: str) -> Json:
        """A text in a language as it is, and with the features of its script it is without."""
        with self._glyph_lock:
            f = self._glyph_font(font_id)
            return features.preview_language(f.font, f.hb_face, f.codes, text, key)

    def features_compare(self) -> Json:
        """
        How the fonts of each family differ in their features (``families``: by name, those with
        some difference). The fonts not read yet are read a few at a time: with some ``left`` of
        the ``total`` the page asks again.
        """
        with self._lock:
            ws = self._require()
            kept = self._compare_read
            entries = [(i, entry.path, entry.family) for i, entry in enumerate(ws.fonts)]
            writing = self._features_writing()
        # Without the lock: nothing else has to wait for these files.
        todo = []
        for _, path, _ in entries:
            stamp = _stamp(path)
            if path not in kept or kept[path][0] != stamp:
                todo.append((path, stamp))
        until = time.monotonic() + COMPARE_SECONDS
        while todo and not writing and time.monotonic() < until:
            path, stamp = todo.pop(0)
            kept[path] = (stamp, feature_compare.read_file(path))
        if todo:
            return {"left": len(todo), "total": len(entries), "families": {}}
        families: dict[str, dict[int, feature_compare.Read]] = {}
        for i, path, family in entries:
            _, read = kept.get(path, (None, None))
            if read is not None:
                families.setdefault(family, {})[i] = read
        found = {name: feature_compare.compare(fonts) for name, fonts in families.items()}
        return {
            "left": 0,
            "total": len(entries),
            "families": {name: list_ for name, list_ in found.items() if list_},
        }

    def features_apply(  # noqa: PLR0913 - the options of the command
        self,
        copies: list[Json],
        remove_old: bool,
        font_ids: list[int],
        output_dir: str | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Copy features to new tags in the fonts: each copy has the features (``old``), the tag
        (``new``) and the name to show (``name``).
        """
        copies = features.check_copies(copies)
        what = f"{len(copies)} copies"
        if len(copies) == 1:
            old = " and ".join(tag.strip() for tag in copies[0]["old"])
            what = f"{old} to {copies[0]['new'].strip()}"
        return self._features_run(
            what,
            lambda path, options: features.copy_features(path, copies, remove_old, options, stamp),
            font_ids,
            output_dir,
            reorder_tables,
        )

    def features_rename(
        self,
        families: list[Json],
        output_dir: str | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Set the names of the stylistic sets and of the character variants, family by family: ss01
        of one is not ss01 of another. Each has its ``names``, by tag, and its ``fonts``.
        """
        if not families:
            raise ValueError("Type the names to change.")
        ws = self._require()
        checked = [(features.check_names(f["names"]), f["fonts"]) for f in families]
        by_path = {
            ws.fonts[i].path: names for names, ids in checked for i in ids if 0 <= i < len(ws.fonts)
        }
        count = sum(len(names) for names, _ in checked)
        return self._features_run(
            f"name of {next(iter(checked[0][0]))}" if count == 1 else f"{count} names",
            lambda path, options: features.name_features(path, by_path[path], options, stamp),
            [i for _, ids in checked for i in ids],
            output_dir,
            reorder_tables,
        )

    def features_languages(
        self,
        keys: list[str],
        font_ids: list[int],
        output_dir: str | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """Give some languages ("latn/ESP") the features of their script they are without."""
        if not keys:
            raise ValueError("Choose the languages.")
        return self._features_run(
            f"{len(keys)} language{'s' if len(keys) > 1 else ''}",
            lambda path, options: features.add_to_languages(path, keys, options, stamp),
            font_ids,
            output_dir,
            reorder_tables,
        )

    def _features_run(
        self,
        what: str,
        change: Callable[[Path, SaveOptions], Json],
        font_ids: list[int],
        output_dir: str | None,
        reorder_tables: bool,
    ) -> Json:
        """Run a command of the tool on the fonts, in a thread (``_change_fonts``)."""
        with self._lock:

            def done(report: Json) -> bool:
                # Not of a folder closed meanwhile, or of a job another one took the place of.
                if self._features_job is not job:
                    return False
                self._features_report = report
                return True

            self._features_report = None
            job = self._features_job = self._change_fonts(
                f"Feature tags: {what}", change, font_ids, output_dir, reorder_tables, done
            )
            job.start()
            return self._features_state()

    def _change_fonts(
        self,
        what: str,
        change: Callable[[Path, SaveOptions], Json],
        font_ids: list[int],
        output_dir: str | None,
        reorder_tables: bool,
        reported: Callable[[Json], bool],
    ) -> Job:
        """
        The job, to start, that runs a command on some fonts and saves each one that changed: over
        the original (one step of Undo), or in ``output_dir``. ``reported`` gets how it went, and
        says whether the job is still the one of its tool.
        """
        ws = self._require()
        reason = self._writes_blocked()
        if reason:
            raise RuntimeError(reason)
        for check in (self._fix_job, self._outlines_job, self._metrics_job):
            if check is not None and not check.finished:
                raise RuntimeError("Wait for the running check to finish.")
        fonts = [(i, ws.fonts[i]) for i in sorted(set(font_ids)) if 0 <= i < len(ws.fonts)]

        def work(item: tuple[int, FontFile]) -> Json:
            font_id, entry = item
            out = Path(output_dir).expanduser() if output_dir else None
            if out is not None:
                out = out / Path(entry.file).parent
            options = SaveOptions(output_dir=out, overwrite=True, reorder_tables=reorder_tables)
            result = {"id": font_id, "file": entry.file, **change(entry.path, options)}
            with self._lock:
                if self._workspace is ws:
                    self._log_fixed(result)
            return result

        def done(job: Job) -> None:
            saved = [r for r in job.results if r["status"] == "saved"]
            failed = [r for r in job.results if r["status"] == "failed"]
            report = {
                "saved": len(saved),
                "unchanged": sum(r["status"] == "unchanged" for r in job.results),
                "failed": len(failed),
                "total": len(job.items),
                "cancelled": job.cancelled,
                "overwrite": not output_dir,
                "fonts": [{k: v for k, v in r.items() if k != "before"} for r in job.results],
            }
            with self._lock:
                if not reported(report):
                    return
                self._add_log(
                    "error" if failed else "info",
                    f"{what} done: {len(saved)} saved, {len(failed)} failed",
                )
                if output_dir or not saved or self._workspace is not ws:
                    return
                self._writes_record(ws, what, saved)
                self._fonts_rewritten(ws, {r["id"]: ws.fonts[r["id"]].path for r in saved})

        self._add_log("info", f"{what} on {len(fonts)} font(s)")
        return Job("apply", fonts, work, done, name=_file_of)

    def features_undo(self) -> Json:
        """Put back the fonts of the last write over the originals, as they were before."""
        with self._lock:
            self._writes_travel(back=True, tool="features")
            return self._features_state()

    def features_redo(self) -> Json:
        with self._lock:
            self._writes_travel(back=False, tool="features")
            return self._features_state()

    def features_pause(self, paused: bool = True) -> Json:
        with self._lock:
            if self._features_job is not None:
                self._features_job.pause(paused)
            return self._features_state()

    def features_cancel(self) -> Json:
        with self._lock:
            if self._features_job is not None:
                self._features_job.cancel()
            return self._features_state()

    def _features_writing(self) -> bool:
        return self._features_job is not None and not self._features_job.finished

    def _features_state(self) -> Json:
        ws = self._require()
        job = self._features_job
        fonts: Json = {}
        # Not while they are written: a file is read when it is whole.
        for i, entry in enumerate(ws.fonts):
            kept = self._features_read.get(entry.path)
            if not self._features_writing():
                stamp = _stamp(entry.path)
                if kept is None or kept[0] != stamp:
                    kept = (stamp, features.read_file(entry.path))
                    self._features_read[entry.path] = kept
            fonts[str(i)] = kept[1] if kept else features.EMPTY
        return {
            "fonts": fonts,
            "job": job.progress() if job is not None else None,
            "report": self._features_report,
            "undo": self._writes.undo_title,
            "redo": self._writes.redo_title,
            "waiting": self._edits_waiting(),
        }

    # Hinting ---------------------------------------------------------------------------------

    def hinting_state(self) -> Json:
        """
        The commands and their values, what tells their effect on each font, the running one, the
        report of the last one, Undo and Redo.
        """
        with self._lock:
            return self._hinting_state()

    def hinting_set_param(self, command_id: str, name: str, value: Any) -> Json:
        with self._lock:
            values = {**self._hinting_params[hinting.command(command_id).id], name: value}
            self._hinting_params = hinting.bind_params({**self._hinting_params, command_id: values})
            return self._hinting_state()

    def hinting_pixels(
        self, font_id: int, command_id: str, text: str, sizes: list[int]
    ) -> Json | None:
        """
        A text pixel by pixel, now and after a command, at each size; ``None`` when another
        preview was asked for meanwhile.
        """
        sizes = [size for size in sizes if size in pixels.SIZES]
        tried = self._hinting_try(
            font_id,
            command_id,
            text,
            lambda path, v: hinting.try_command(path, command_id, v, text),
        )
        if tried is None:
            return None
        return {
            "own": tried.own,
            "messages": tried.messages,
            "now": pixels.draw(tried.before, tried.glyphs, sizes),
            "after": pixels.draw(tried.after, tried.glyphs, sizes),
        }

    def hinting_zones(self, font_id: int) -> Json | None:
        """The zones and the stems of a font, now and measured; ``None`` as above."""
        found: Json | None = self._hinting_try(
            font_id, "hinting.zones", "", lambda path, v: hinting.zones(path, v["keep_zones"])
        )
        return found

    def _hinting_try(
        self, font_id: int, command_id: str, text: str, make: Callable[[Path, Json], Any]
    ) -> Any:
        """What ``make`` gives for a font, kept; only the last one asked for is made."""
        with self._lock:
            path = self._require().fonts[font_id].path
            values = dict(self._hinting_params[hinting.command(command_id).id])
            self._hinting_asked += 1
            asked = self._hinting_asked
        key = (path, _stamp(path), command_id, repr(sorted(values.items())), text)
        with self._hinting_lock:
            if key not in self._hinting_tried:
                if asked != self._hinting_asked:
                    return None
                tried = make(path, values)
                while len(self._hinting_tried) >= 8:
                    self._hinting_tried.pop(next(iter(self._hinting_tried)))
                self._hinting_tried[key] = tried
            return self._hinting_tried[key]

    def hinting_apply(
        self,
        command_id: str,
        font_ids: list[int],
        ignore_restrictions: bool = False,
        output_dir: str | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Run a command on the fonts, in a thread, and save each one that changed: over the original
        (one step of Undo), or in ``output_dir``. ``ignore_restrictions``: the user may modify the
        fonts whose license asks for a permission.
        """
        with self._lock:
            title = hinting.command(command_id).title
            values = dict(self._hinting_params[command_id])

            def change(path: Path, options: SaveOptions) -> Json:
                return hinting.apply_command(
                    path, command_id, values, options, stamp, ignore_restrictions
                )

            def done(report: Json) -> bool:
                if self._hinting_job is not job:
                    return False
                self._hinting_report = report
                return True

            self._hinting_report = None
            job = self._hinting_job = self._change_fonts(
                title, change, font_ids, output_dir, reorder_tables, done
            )
            job.start()
            return self._hinting_state()

    def hinting_undo(self) -> Json:
        """Put back the fonts of the last write over the originals, as they were before."""
        with self._lock:
            self._writes_travel(back=True, tool="hinting")
            return self._hinting_state()

    def hinting_redo(self) -> Json:
        with self._lock:
            self._writes_travel(back=False, tool="hinting")
            return self._hinting_state()

    def hinting_pause(self, paused: bool = True) -> Json:
        with self._lock:
            if self._hinting_job is not None:
                self._hinting_job.pause(paused)
            return self._hinting_state()

    def hinting_cancel(self) -> Json:
        with self._lock:
            if self._hinting_job is not None:
                self._hinting_job.cancel()
            return self._hinting_state()

    # Zones and stems --------------------------------------------------------------------------

    def stems_state(self, font_id: int, whole: bool = False, curves: bool = False) -> Json | None:
        """
        The stems and the heights measured on a static PostScript font (its letters and figures,
        or its ``whole`` glyph set; with ``curves`` the round strokes too), the values it has,
        those foundrytools-cli would choose and those chosen here; ``None`` when another font was
        asked for meanwhile.
        """
        with self._lock:
            entry = self._require().fonts[font_id]
            if entry.variable or entry.outlines != "PostScript":
                raise ValueError("Zones and stems are of the static PostScript fonts.")
            self._stems_asked += 1
            asked = self._stems_asked
        key = (entry.path, _stamp(entry.path), whole, curves)
        with self._hinting_lock:
            if key not in self._stems_measured:
                if asked != self._stems_asked:
                    return None
                measured = stems.measure(entry.path, whole, curves)
                while len(self._stems_measured) >= 6:
                    self._stems_measured.pop(next(iter(self._stems_measured)))
                self._stems_measured[key] = measured
            measured = self._stems_measured[key]
        with self._lock:
            return {**measured.json(), **self._stems_chosen(font_id, measured)}

    def stems_choose(
        self, font_id: int, choice: Json, whole: bool = False, curves: bool = False
    ) -> Json:
        """Choose the zones and the stems of a font: one step of Undo, that waits for Write."""
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            path = ws.fonts[font_id].path
            measured = self._stems_measured.get((path, _stamp(path), whole, curves))
            if measured is None:
                raise RuntimeError("The font has changed: it is measured again.")
            chosen = stems.choice_of(choice)
            before = dict(self._stems_edits)
            old = before[font_id].choice if font_id in before else measured.now
            if chosen == measured.now:
                self._stems_edits.pop(font_id, None)
            else:
                self._stems_edits[font_id] = stems.work_of(measured, chosen)
            if chosen != old or (font_id in before and chosen.hint != old.hint):
                name = ws.fonts[font_id].file
                title = f"{stems.step_title(old, chosen)} of {name}"
                self._stems_undo.append((title, self._step_made("stems"), before))
                del self._stems_undo[:-UNDO_LIMIT]
                self._stems_redo.clear()
            return self._stems_chosen(font_id, measured)

    def stems_pixels(self, font_id: int, text: str, sizes: list[int]) -> Json | None:
        """
        A text pixel by pixel, now and with what was chosen, at each size; ``None`` when another
        preview was asked for meanwhile, or nothing was chosen that can be written.
        """
        sizes = [size for size in sizes if size in pixels.SIZES]
        with self._lock:
            path = self._require().fonts[font_id].path
            work = self._stems_edits.get(font_id)
            if work is not None and any(p["stops"] for p in work.problems()):
                return None
            self._hinting_asked += 1
            asked = self._hinting_asked
        with self._hinting_lock:
            if asked != self._hinting_asked:
                return None
            tried = stems.try_choice(path, work, text)
        now = pixels.draw(tried.before, tried.glyphs, sizes)
        after = now if work is None else pixels.draw(tried.after, tried.glyphs, sizes)
        return {"own": tried.own, "messages": [], "now": now, "after": after}

    def _stems_chosen(self, font_id: int, measured: stems.Measured) -> Json:
        work = self._stems_edits.get(font_id)
        shown = work or stems.work_of(measured, measured.now)
        return {
            "choice": shown.choice.json(),
            "changed": work is not None,
            "problems": shown.problems(),
        }

    def _stems_wrong(self, ws: Workspace, works: dict[int, stems.Work]) -> list[Json]:
        """The fonts whose zones and stems can't be written, and why."""
        return [
            {"id": i, "text": f"{ws.fonts[i].file}: {p['text']}"}
            for i, work in sorted(works.items())
            if (p := next((p for p in work.problems() if p["stops"]), None))
        ]

    def _stems_by_path(self, ws: Workspace) -> dict[Path, stems.Work]:
        return {ws.fonts[i].path: work for i, work in self._stems_edits.items()}

    def _stems_fonts_changed(self, ws: Workspace, font_ids: Iterable[int]) -> None:
        """These fonts were written: what was chosen for them waits over the values of now."""
        for i in font_ids:
            work = self._stems_edits.get(i)
            if work is None:
                continue
            entry = ws.fonts[i]
            if entry.variable or entry.outlines != "PostScript":
                del self._stems_edits[i]
                continue
            now = stems.read_now(entry.path, work.fd_index)
            if now == work.choice:
                del self._stems_edits[i]
            else:
                self._stems_edits[i] = replace(work, now=now)

    def _stems_write_travelled(
        self,
        ws: Workspace,
        kept: "tuple[list[_StemsStep], dict[Path, stems.Work]]",
        written: set[int],
        back: bool,
    ) -> None:
        """A write was taken back: what it wrote waits again, under what was chosen since."""
        steps, works = kept
        by_path = {f.path: i for i, f in enumerate(ws.fonts)}
        if back:
            self._stems_undo = [] if self._stems_edits else list(steps)
            was = {by_path[p]: w for p, w in works.items() if p in by_path}
            self._stems_edits = {**was, **self._stems_edits}
        else:
            # Made again; what was chosen since the write was taken back waits over it.
            for path, work in works.items():
                i = by_path.get(path, -1)
                now = self._stems_edits.get(i)
                if i in written and now is not None and now.choice == work.choice:
                    del self._stems_edits[i]
            self._stems_undo = []
        self._stems_redo = []

    def _edits_waiting(self) -> int:
        """How many fonts have values or zones and stems that wait for Write."""
        return len({i for i, e in self._info_edits.items() if e} | set(self._stems_edits))

    def _hinting_writing(self) -> bool:
        return self._hinting_job is not None and not self._hinting_job.finished

    def _hinting_state(self) -> Json:
        ws = self._require()
        job = self._hinting_job
        fonts: Json = {}
        for i, entry in enumerate(ws.fonts):
            kept = self._hinting_read.get(entry.path)
            # Not while they are written: a file is read when it is whole.
            if not self._hinting_writing():
                stamp = _stamp(entry.path)
                if kept is None or kept[0] != stamp:
                    kept = (stamp, hinting.read_file(entry.path))
                    self._hinting_read[entry.path] = kept
            fonts[str(i)] = kept[1] if kept else hinting.EMPTY
        return {
            "catalog": hinting.catalog(),
            "params": self._hinting_params,
            "fonts": fonts,
            "job": job.progress() if job is not None else None,
            "report": self._hinting_report,
            "undo": self._writes.undo_title,
            "redo": self._writes.redo_title,
            "waiting": self._edits_waiting(),
        }

    # Rename and organize ---------------------------------------------------------------------

    def files_state(self) -> Json:
        """
        The options, where each font goes with them (``plan``, by font id), the dates each one
        gets (``dates``), why nothing can be moved now (``blocked``), Undo and Redo and the
        report of the last step. The fonts not read yet, or changed since, are read first.
        """
        with self._lock:
            return self._files_state()

    def files_set_option(self, name: str, value: Any) -> Json:
        with self._lock:
            self._files_options = files.bind_options(self._files_options, name, value)
            return self._files_state()

    def files_reset(self) -> Json:
        with self._lock:
            self._files_options = files.DEFAULT_OPTIONS
            return self._files_state()

    def files_apply(self, mode: str, font_ids: list[int]) -> Json:
        """
        Move the fonts (``mode`` "names": rename and organize with the options) or give them the
        dates of their head table (``mode`` "dates"): one step of Undo. The folder is read again.
        """
        if mode not in ("names", "dates"):
            raise ValueError(f"No mode {mode!r}.")
        with self._lock:
            ws = self._require()
            self._check_files_idle()
            info = self._files_info(ws)
            ids = sorted({i for i in font_ids if 0 <= i < len(ws.fonts)})
            if mode == "names":
                step = self._files_move(ws, info, ids)
            else:
                step = self._files_dates(ws, info, ids)
            if step is not None:
                self._files_undo.append(step)
                self._files_redo = []
            return self._files_state()

    def files_undo(self) -> Json:
        """Put back the files moved, or the dates changed, by the last step."""
        with self._lock:
            ws = self._require()
            self._check_files_idle()
            if not self._files_undo:
                return self._files_state()
            step = self._files_undo.pop()
            self._files_redo.append(self._files_replay(ws, step, back=True))
            return self._files_state()

    def files_redo(self) -> Json:
        with self._lock:
            ws = self._require()
            self._check_files_idle()
            if not self._files_redo:
                return self._files_state()
            step = self._files_redo.pop()
            self._files_undo.append(self._files_replay(ws, step, back=False))
            return self._files_state()

    def _files_blocked(self) -> str | None:
        """Why the files can't be moved now: a tool works on them, or Fonts has edits waiting."""
        unsaved = self._unsaved()
        if unsaved["fonts"]:
            n = unsaved["fonts"]
            return (
                f"Fonts has edits waiting for {n} font{'s' if n != 1 else ''}: "
                "write them or drop them first"
            )
        busy = (
            self._fix_job,
            self._info_job,
            self._convert_job,
            self._metrics_job,
            self._outlines_job,
            self._features_job,
            self._hinting_job,
        )
        if unsaved["writing"] or any(j is not None and not j.finished for j in busy):
            return "Another tool is working on the fonts: wait for it to finish"
        return None

    def _check_files_idle(self) -> None:
        reason = self._files_blocked()
        if reason:
            raise RuntimeError(reason)

    def _files_info(self, ws: Workspace) -> dict[int, files.FontNames]:
        """What :mod:`files` needs of each font, read again when its file changed."""
        found: dict[int, files.FontNames] = {}
        for i, entry in enumerate(ws.fonts):
            stamp = _stamp(entry.path)
            kept = self._files_read.get(entry.path)
            if kept is None or kept[0] != stamp:
                try:
                    kept = (stamp, files.read_font(entry.path, ws.folder))
                except Exception as e:  # noqa: BLE001 - shown in the log, the font is left out
                    self._add_log("warning", f"{entry.file}: not read: {e}")
                    continue
                self._files_read[entry.path] = kept
            found[i] = kept[1]
        return found

    def _files_state(self) -> Json:
        ws = self._workspace
        options = self._files_options
        state: Json = {
            "options": options.to_json(),
            "sources": [
                {"id": k, "title": v, "help": files.SOURCE_HELP[k]}
                for k, v in files.SOURCES.items()
            ],
            "command": options.command(),
            "windows": _WINDOWS,
            "plan": {},
            "dates": {},
            "blocked": self._files_blocked(),
            "undo": self._files_undo[-1]["title"] if self._files_undo else None,
            "redo": self._files_redo[-1]["title"] if self._files_redo else None,
            "report": self._files_report,
        }
        if ws is None:
            return state
        info = self._files_info(ws)
        fonts = [(i, ws.fonts[i].path) for i in info]
        state["plan"] = {str(k): v for k, v in files.plan(fonts, ws.folder, info, options).items()}
        state["dates"] = {str(i): files.dates(ws.fonts[i].path, info[i], _WINDOWS) for i in info}
        return state

    def _files_move(
        self, ws: Workspace, info: dict[int, files.FontNames], ids: list[int]
    ) -> Json | None:
        options = self._files_options
        chosen = [(i, ws.fonts[i].path) for i in ids if i in info]
        planned = files.plan(chosen, ws.folder, info, options)
        pairs = [
            (path, ws.folder / planned[i]["to"])
            for i, path in chosen
            if planned[i]["status"] == "move"
        ]
        done = files.move(pairs, ws.folder, options.delete_empty)
        what = (
            "Renamed and moved"
            if options.rename and options.folders
            else "Renamed"
            if options.rename
            else "Moved"
        )
        self._files_report = {
            "mode": "names",
            "changed": len(done.moves),
            "total": len(chosen),
            "failed": len(done.failed),
            "what": what.lower(),
        }
        for source, target in done.moves:
            self._add_log("info", f"{what}: {_rel(source, ws.folder)} -> {_rel(target, ws.folder)}")
        for folder in done.removed:
            self._add_log("info", f"Deleted the empty folder {_rel(folder, ws.folder)}")
        for source, reason in done.failed:
            self._add_log("error", f"{_rel(source, ws.folder)}: not moved: {reason}")
        if not done.moves:
            return None
        self._files_followed(ws, done.moves)
        n = len(done.moves)
        return {
            "title": f"{what} {n} font{'s' if n != 1 else ''}",
            "kind": "names",
            "moved": done,
        }

    def _files_dates(
        self, ws: Workspace, info: dict[int, files.FontNames], ids: list[int]
    ) -> Json | None:
        chosen = [i for i in ids if i in info]
        changing = [
            i
            for i in chosen
            if files.dates(ws.fonts[i].path, info[i], _WINDOWS)["status"] == "move"
        ]
        targets: files.Dates = {ws.fonts[i].path: info[i].head for i in changing}
        # Each folder of the fonts gets the oldest and the newest of all its fonts, as
        # sync-timestamps does.
        every = {ws.fonts[i].path: info[i].head for i in info}
        folders = {ws.fonts[i].path.parent for i in changing}
        targets.update({f: t for f, t in folder_timestamps(every).items() if f in folders})
        before, failed = files.set_dates(targets, _WINDOWS)
        self._files_report = {
            "mode": "dates",
            "changed": len(changing) - sum(1 for p, _ in failed if p.is_file()),
            "total": len(chosen),
            "failed": len(failed),
            "what": "given the dates of the font",
        }
        for path, reason in failed:
            self._add_log("error", f"{_rel(path, ws.folder)}: dates not set: {reason}")
        if changing:
            n = len(changing)
            self._add_log(
                "info", f"Gave {n} font{'s' if n != 1 else ''} the dates of their head table"
            )
        if not changing:
            return None
        n = len(changing)
        return {
            "title": f"Dates of {n} font{'s' if n != 1 else ''}",
            "kind": "dates",
            "after": targets,
            "before": before,
        }

    def _files_replay(self, ws: Workspace, step: Json, back: bool) -> Json:
        """Undo (``back``) or redo a step; returns the step for the other list."""
        if step["kind"] == "names":
            moved: files.Moved = step["moved"]
            if back:
                done = files.move_back(moved, ws.folder)
                self._files_followed(ws, done.moves)
            else:
                again = files.move(moved.moves, ws.folder, delete_empty=bool(moved.removed))
                self._files_followed(ws, again.moves)
                moved = again
            verb = "Undone" if back else "Redone"
            self._add_log("info", f"{verb}: {step['title']}")
            self._files_report = None
            return {**step, "moved": moved}
        dates = step["before"] if back else step["after"]
        files.set_dates(dates, _WINDOWS)
        self._add_log("info", f"{'Undone' if back else 'Redone'}: {step['title']}")
        self._files_report = None
        return step

    def _files_followed(self, ws: Workspace, moves: list[tuple[Path, Path]]) -> None:
        """After files moved: Naming's project follows them, and the folder is read again."""
        self._active.moved(moves)
        try:
            if files.follow_naming(ws.folder, moves):
                self._add_log("info", "The names project follows the new file names")
        except Exception as e:  # noqa: BLE001 - the project is Naming's: it can be rebuilt
            self._add_log("warning", f"The names project could not follow the files: {e}")
        try:
            vf_files.follow_moves(
                ws.folder,
                [
                    (_rel(s, ws.folder), _rel(t, ws.folder))
                    for s, t in moves
                    if t.is_relative_to(ws.folder)
                ],
            )
        except (vf_files.FileProblem, OSError) as e:
            self._add_log("warning", f"The variable fonts worked on alone are grouped again: {e}")
        # Fonts moved into subfolders stay in sight: the folder is read with its subfolders.
        recursive = ws.recursive or any(
            t.parent != ws.folder and t.is_relative_to(ws.folder) for _, t in moves
        )
        undo, redo, report = self._files_undo, self._files_redo, self._files_report
        workspace = open_workspace(ws.folder, recursive)
        self._reset_tools()
        self._files_undo, self._files_redo, self._files_report = undo, redo, report
        self._workspace = workspace
        self._vf_edits = self._vf_from_file(workspace)
        self._static_from_file(workspace)
        if recursive and not ws.recursive:
            self._add_log("info", "The folder is now read with its subfolders")

    # Vertical metrics --------------------------------------------------------------------------

    def metrics_state(self) -> Json:
        """
        The options, the values chosen by hand, the running job, the last report and, once every
        font is measured, the families and what writing gives each font (``plan``).
        """
        with self._lock:
            return self._metrics_state()

    def metrics_measure(self) -> Json:
        """
        Measure, in a thread, the fonts not measured yet or changed since: the others keep their
        measure. Nothing happens while fonts are measured or written.
        """
        with self._lock:
            ws = self._require()
            if self._metrics_job is not None and not self._metrics_job.finished:
                return self._metrics_state()
            todo = [(i, f) for i, f in enumerate(ws.fonts) if not self._metrics_valid(f.path)]
            if not todo:
                return self._metrics_state()

            def work(item: tuple[int, FontFile]) -> Json:
                font_id, entry = item
                stamp = _stamp(entry.path)
                jobs.step("Measuring the glyphs…")
                return {
                    "path": entry.path,
                    "stamp": stamp,
                    "measured": metrics.measure_font(entry.path),
                }

            def done(job: Job) -> None:
                with self._lock:
                    if job is not self._metrics_job or self._workspace is not ws:
                        return
                    for r in job.results:
                        self._metrics_measured[r["path"]] = (r["stamp"], r["measured"])

            self._metrics_job = Job("measure", todo, work, done, name=_file_of).start()
            return self._metrics_state()

    def metrics_set_option(self, name: str, value: Any) -> Json:
        """Set an option (``method``, ``min_line_height``, ``single_family``)."""
        with self._lock:
            before = self._metrics_now()
            self._metrics_options = metrics.bind_options(self._metrics_options, name, value)
            self._metrics_step(
                {
                    "method": "Method of the line height",
                    "min_line_height": "Minimum line height",
                }.get(name, "One family for all the fonts"),
                before,
            )
            return self._metrics_state()

    def metrics_set_manual(self, family: str, name: str, value: Any) -> Json:
        """
        Choose by hand the ``ascender``, ``descender`` or ``line_gap`` of a family (its key, as
        the plan names it); ``None`` gives the value back to the method.
        """
        with self._lock:
            checked = metrics.check_manual(name, value)
            before = self._metrics_now()
            manual = dict(self._metrics_manual.get(family, {}))
            if checked is None:
                manual.pop(name, None)
            else:
                manual[name] = checked
            if manual:
                self._metrics_manual[family] = manual
            else:
                self._metrics_manual.pop(family, None)
            words = name.replace("_", " ").capitalize()
            self._metrics_step(f"{words} of {family or 'all the fonts'}", before)
            return self._metrics_state()

    def metrics_reset(self) -> Json:
        """The options of ftcli again, and no value chosen by hand."""
        with self._lock:
            before = self._metrics_now()
            self._metrics_options = metrics.DEFAULT_OPTIONS
            self._metrics_manual = {}
            self._metrics_step("Line height: the options of ftcli again", before)
            return self._metrics_state()

    def metrics_write(
        self,
        font_ids: list[int],
        output_dir: str | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Write the metrics of their families into the fonts, in a thread, and save each font that
        changes: over the original, or in ``output_dir`` (keeping the subfolders).
        """
        with self._lock:
            ws = self._require()
            if self._metrics_job is not None and not self._metrics_job.finished:
                raise RuntimeError("Wait for the fonts to be measured or written.")
            if self._fix_job is not None and not self._fix_job.finished:
                raise RuntimeError("Wait for the running check or fix to finish.")
            self._check_info_idle()
            self._check_convert_idle()
            measured = self._metrics_current(ws)
            if measured is None:
                raise RuntimeError("Some fonts changed: they are measured again first.")
            options = self._metrics_options
            groups = metrics.families(measured, options.single_family)
            items = []
            for i in sorted(set(font_ids)):
                if not 0 <= i < len(ws.fonts) or measured[i].measure is None:
                    continue
                key = "" if options.single_family else measured[i].family
                manual = dict(self._metrics_manual.get(key, {}))
                items.append((i, ws.fonts[i], groups[key], manual))
            folder = ws.folder

            def work(item: tuple[int, FontFile, Any, dict[str, int | None]]) -> Json:
                font_id, entry, family, manual = item
                out = Path(output_dir).expanduser() if output_dir else None
                if out is not None:
                    out = out / Path(entry.file).parent
                save = SaveOptions(output_dir=out, overwrite=True, reorder_tables=reorder_tables)
                original = None if out else _bytes_of(entry.path)
                report = metrics.write_font(entry.path, family, options, manual, save, stamp)
                result = {"id": font_id, "file": entry.file, **report}
                if original is not None and report["status"] == "saved":
                    result["before"] = original
                with self._lock:
                    if self._workspace is ws:
                        self._log_fixed(result)
                return result

            def done(job: Job) -> None:
                self._metrics_written(job, folder, overwrite=not output_dir)

            self._metrics_report = None
            self._add_log(
                "info",
                f"Vertical metrics ({metrics.METHODS[options.method]}) on {len(items)} font(s)",
            )
            self._metrics_job = Job("write", items, work, done, name=_file_of).start()
            return self._metrics_state()

    def metrics_undo(self) -> Json:
        """Put back the fonts of the last write over the originals, as they were before."""
        with self._lock:
            self._writes_travel(back=True, tool="metrics")
            return self._metrics_state()

    def metrics_redo(self) -> Json:
        with self._lock:
            self._writes_travel(back=False, tool="metrics")
            return self._metrics_state()

    def metrics_glyphs(self, font_id: int) -> Json:
        """
        The glyphs the preview of a font draws: H, d, g and the glyphs of its family that gave the
        extremes, when the font has them.
        """
        with self._lock:
            ws = self._require()
            if not 0 <= font_id < len(ws.fonts):
                raise ValueError(f"No font {font_id} in the folder.")
            entry = ws.fonts[font_id]
            kept = self._metrics_measured.get(entry.path)
            names: list[str] = []
            if kept is not None and kept[1].measure is not None:
                measured = self._metrics_current(ws) or {}
                key = "" if self._metrics_options.single_family else kept[1].family
                family = metrics.families(measured, self._metrics_options.single_family).get(key)
                if family is not None:
                    sources = (
                        family.ascender_source,
                        family.descender_source,
                        family.y_max_source,
                        family.y_min_source,
                    )
                    names = [s.glyph for s in sources if s is not None]
        return metrics.preview_glyphs(entry.path, names)

    def metrics_pause(self, paused: bool = True) -> Json:
        with self._lock:
            if self._metrics_job is not None:
                self._metrics_job.pause(paused)
            return self._metrics_state()

    def metrics_cancel(self) -> Json:
        with self._lock:
            if self._metrics_job is not None:
                self._metrics_job.cancel()
            return self._metrics_state()

    def _metrics_valid(self, path: Path) -> bool:
        kept = self._metrics_measured.get(path)
        return kept is not None and kept[0] == _stamp(path)

    def _metrics_current(self, ws: Workspace) -> dict[int, metrics.Measured] | None:
        """The measure of every font, by id; ``None`` while some font is not measured as it is."""
        found: dict[int, metrics.Measured] = {}
        for i, entry in enumerate(ws.fonts):
            kept = self._metrics_measured.get(entry.path)
            if kept is None or kept[0] != _stamp(entry.path):
                return None
            found[i] = kept[1]
        return found

    def _metrics_writing(self) -> bool:
        job = self._metrics_job
        return job is not None and not job.finished and job.kind == "write"

    def _check_metrics_idle(self) -> None:
        if self._metrics_writing():
            raise RuntimeError("Wait for the vertical metrics to be written.")

    def _metrics_plan(self, ws: Workspace, measured: dict[int, metrics.Measured]) -> Json:
        options = self._metrics_options
        groups = metrics.families(measured, options.single_family)
        fonts: Json = {}
        members: dict[str, list[int]] = {}
        plans: dict[tuple[Any, ...], Json] = {}
        for i, entry in enumerate(ws.fonts):
            m = measured[i]
            if m.measure is None:
                fonts[str(i)] = {"status": "error", "error": m.error, "family": None}
                continue
            key = "" if options.single_family else m.family
            members.setdefault(key, []).append(i)
            manual = self._metrics_manual.get(key, {})
            memo = (
                entry.path,
                _stamp(entry.path),
                options,
                tuple(sorted(manual.items())),
                groups[key],
            )
            plan = self._metrics_plans.get(memo)
            if plan is None:
                plan = metrics.plan_font(entry.path, groups[key], options, dict(manual))
            plans[memo] = plan
            fonts[str(i)] = {**plan, "family": key}
        # Only what the plan shows now is kept: an old option is computed again if chosen again.
        self._metrics_plans = plans
        return {
            "families": [
                {
                    "key": key,
                    "name": key or "All the fonts",
                    "fonts": members[key],
                    "manual": self._metrics_manual.get(key, {}),
                    **metrics.family_json(groups[key], ws.folder),
                }
                for key in sorted(members, key=str.casefold)
            ],
            "fonts": fonts,
        }

    def _metrics_state(self) -> Json:
        ws = self._workspace
        job = self._metrics_job
        running = job is not None and not job.finished
        measured = self._metrics_current(ws) if ws is not None and not running else None
        options = self._metrics_options
        manual_all = self._metrics_manual
        return {
            "options": options.to_json(),
            "defaults": metrics.DEFAULT_OPTIONS.to_json(),
            "methods": [
                {"id": k, "title": v, "help": metrics.METHOD_HELP[k]}
                for k, v in metrics.METHODS.items()
            ],
            "measured": sum(self._metrics_valid(f.path) for f in ws.fonts) if ws else 0,
            "plan": self._metrics_plan(ws, measured) if ws is not None and measured else None,
            "commands": {
                key: metrics.command(options, manual) for key, manual in manual_all.items()
            }
            | {"*": metrics.command(options, {})},
            "job": job.progress() if job is not None else None,
            "report": self._metrics_report,
            "undo": self._writes.undo_title,
            "redo": self._writes.redo_title,
        }

    def _metrics_written(self, job: Job, folder: Path, overwrite: bool) -> None:
        saved = [r for r in job.results if r["status"] == "saved"]
        failed = [r for r in job.results if r["status"] == "failed"]
        with self._lock:
            if job is not self._metrics_job:
                return
            self._metrics_report = {
                "saved": len(saved),
                "unchanged": sum(r["status"] == "unchanged" for r in job.results),
                "failed": len(failed),
                "total": len(job.items),
                "cancelled": job.cancelled,
                "overwrite": overwrite,
                "fonts": [{k: v for k, v in r.items() if k != "before"} for r in job.results],
            }
            summary = f"Vertical metrics done: {len(saved)} saved, {len(failed)} failed"
            self._add_log("error" if failed else "info", summary)
            ws = self._workspace
            if not overwrite or not saved or ws is None or ws.folder != folder:
                return
            self._writes_record(ws, "Vertical metrics", saved)
            changed = {r["id"]: ws.fonts[r["id"]].path for r in saved}
        entries: dict[int, FontFile] = {}
        unreadable: list[str] = []
        for font_id, path in changed.items():
            try:
                entries[font_id] = read_font_file(path, folder)
            except (TTLibError, OSError, AssertionError, KeyError) as e:
                unreadable.append(f"Can't read {path.relative_to(folder).as_posix()} again: {e}")
        with self._lock:
            if self._metrics_job is not job or self._workspace is not ws:
                return
            for text in unreadable:
                self._add_log("error", text)
            for font_id, entry in entries.items():
                ws.fonts[font_id] = entry
            self._fix_fonts_changed(entries)
            if self._naming is not None:
                self._naming.fonts_changed()

    # Converter -------------------------------------------------------------------------------

    def convert_state(self) -> Json:
        """The conversions and their options, the running conversion and the last report."""
        with self._lock:
            return self._convert_state()

    def convert_set_option(self, target_id: str, name: str, value: Any) -> Json:
        """Set an option of a conversion; ``ValueError`` with the reason for a wrong value."""
        with self._lock:
            options = self._convert_options[converter.target(target_id).id]
            self._convert_options[target_id] = converter.bind_options(
                target_id, options | {name: value}
            )
            return self._convert_state()

    def convert_reset_options(self, target_id: str) -> Json:
        """The options of a conversion back to the defaults of ftcli."""
        with self._lock:
            self._convert_options[converter.target(target_id).id] = converter.bind_options(
                target_id, {}
            )
            return self._convert_state()

    def convert_plan(
        self, target_id: str, output_dir: str | None = None, overwrite: bool = True
    ) -> Json:
        """
        For each font of the folder, by id: why it can't be converted to the target, or the files
        it becomes with the options set (see :func:`converter.plan_font`). Nothing is read.
        """
        with self._lock:
            ws = self._require()
            fonts = self._convert_entries(ws)
            options = converter.resolve(target_id, self._convert_options)
        out = Path(output_dir).expanduser().resolve() if output_dir else None
        reasons = converter.why_not(fonts, target_id, options)
        return {
            str(i): {"status": "n/a", "reason": reasons[i]}
            if reasons[i] is not None
            else converter.plan_font(entry, target_id, out, overwrite, options)
            for i, entry in fonts.items()
        }

    @staticmethod
    def _convert_entries(ws: Workspace) -> dict[int, FontFile | CollectionFile]:
        """What the Converter takes, by id: the fonts, and the collections with ids below 0."""
        entries: dict[int, FontFile | CollectionFile] = dict(enumerate(ws.fonts))
        entries.update({-(i + 1): c for i, c in enumerate(ws.collections)})
        return entries

    def convert_run(
        self,
        target_id: str,
        font_ids: list[int],
        output_dir: str | None = None,
        overwrite: bool = True,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Convert the fonts, in a thread, one at a time: each new file goes next to its font, or in
        ``output_dir`` (keeping the subfolders). The originals are never changed. A file that is
        there already is overwritten, or with ``overwrite`` off the new one gets a number. The new
        fonts that land in the open folder are added to it. The files written over are kept: the
        conversion is then a step of Undo, which puts them back (the new files stay).
        """
        with self._lock:
            ws = self._require()
            if self._converting():
                raise RuntimeError("Wait for the running conversion to finish.")
            if self._unsaved()["writing"]:
                raise RuntimeError("Wait for the fonts to be written.")
            options = converter.resolve(target_id, self._convert_options)
            entries = self._convert_entries(ws)
            reasons = converter.why_not(entries, target_id, options)
            fonts = [
                (i, entries[i])
                for i in sorted(set(font_ids), key=lambda i: (i < 0, abs(i)))
                if i in entries and reasons[i] is None
            ]
            if not fonts:
                raise ValueError("None of these fonts can be converted to that format.")
            problem = converter.problem(target_id, options)
            if problem is not None:
                raise ValueError(problem)
            out = Path(output_dir).expanduser().resolve() if output_dir else None
            web_entries: list[WebFontEntry] = []
            #: The files that were there already, as they were before the conversion wrote them.
            replaced: dict[Path, bytes] = {}

            def work(item: tuple[int, FontFile | CollectionFile]) -> Json:
                font_id, entry = item
                if overwrite:
                    plan = converter.plan_font(entry, target_id, out, overwrite, options)
                    for taken in map(Path, plan.get("taken", [])):
                        data = None if taken in replaced else _bytes_of(taken)
                        if data is not None:
                            replaced[taken] = data
                result = converter.convert_font(
                    entry, target_id, options, out, overwrite, reorder_tables, stamp, web_entries
                )
                report = {"id": font_id, "file": entry.file, **result}
                # In the log at once, font by font, not at the end.
                with self._lock:
                    if self._workspace is ws:
                        self._log_converted(report)
                return report

            def done(job: Job) -> None:
                css: list[str] = []
                if options.get("css_kit") and web_entries:
                    jobs.step("Writing the CSS…")
                    try:
                        css = [str(p) for p in converter.write_css(web_entries, overwrite)]
                    except OSError as e:
                        with self._lock:
                            self._add_log("error", f"The CSS can't be written: {e}")
                self._converted(job, ws, target_id, css, replaced)

            title = converter.TARGETS[target_id].title
            self._convert_report = None
            self._add_log("info", f"Convert {len(fonts)} font(s) to {title}")
            self._convert_job = Job("convert", fonts, work, done, name=_file_of).start()
            return self._convert_state()

    def convert_pause(self, paused: bool = True) -> Json:
        """Pause the running conversion after the font it is working on, or resume it."""
        with self._lock:
            if self._convert_job is not None:
                self._convert_job.pause(paused)
            return self._convert_state()

    def convert_cancel(self) -> Json:
        """Stop the running conversion after the font it is working on."""
        with self._lock:
            if self._convert_job is not None:
                self._convert_job.cancel()
            return self._convert_state()

    def _converting(self) -> bool:
        return self._convert_job is not None and not self._convert_job.finished

    def _check_convert_idle(self) -> None:
        if self._converting():
            raise RuntimeError("Wait for the running conversion to finish.")

    def _convert_state(self) -> Json:
        job = self._convert_job
        # Not while it runs: they look at the files of the folder, and this is asked often.
        if not self._converting():
            ws = self._workspace
            entries = self._convert_entries(ws) if ws is not None else {}
            flags = {t: converter.changed_flags(t, o) for t, o in self._convert_options.items()}
            self._convert_commands = {
                t: converter.commands(
                    t, entries, converter.resolve(t, self._convert_options), flags
                )
                for t in converter.TARGETS
            }
        return {
            "targets": [t.json() for t in converter.TARGETS.values()],
            "options": self._convert_options,
            "problems": {t: converter.problem(t, o) for t, o in self._convert_options.items()},
            "commands": self._convert_commands,
            "job": job.progress() if job is not None and job.kind == "convert" else None,
            "report": self._convert_report,
            "undo": self._writes.undo_title,
            "redo": self._writes.redo_title,
        }

    def _log_converted(self, r: Json) -> None:
        if r["status"] == "converted":
            self._add_log("info", f"Converted {r['file']} to {', '.join(r['out_files'])}")
            for m in r["messages"]:
                if m.startswith("Warning: "):
                    self._add_log("warning", f"{r['file']}: {m.removeprefix('Warning: ')}")
        elif r["status"] == "failed":
            self._add_log("error", f"Not converted {r['file']}: {'; '.join(r['messages'][-1:])}")

    def convert_undo(self) -> Json:
        """Put back the files of the last write over the fonts, as they were before."""
        with self._lock:
            self._writes_travel(back=True, tool="convert")
            return self._convert_state()

    def convert_redo(self) -> Json:
        with self._lock:
            self._writes_travel(back=False, tool="convert")
            return self._convert_state()

    def _converted(
        self,
        job: Job,
        ws: Workspace,
        target_id: str,
        css: list[str] | None = None,
        before: dict[Path, bytes] | None = None,
    ) -> None:
        """
        The report of a conversion, or of an export of Variable fonts, in the log too; then the
        new fonts that are in the open folder are read and added to it, and a font written over
        is read again.
        """
        exported = job.kind in ("static", "limited")
        converted = [r for r in job.results if r["status"] == "converted"]
        failed = [r for r in job.results if r["status"] == "failed"]
        with self._lock:
            if job is not self._convert_job:
                return
            report: Json = {
                "target": target_id,
                "converted": len(converted),
                "failed": len(failed),
                "total": len(job.items),
                "cancelled": job.cancelled,
                "fonts": job.results,
                "css_files": css or [],
                "replaced": 0,
            }
            if exported:
                self._export_reports[job.kind] = report
            else:
                self._convert_report = report
            for css_path in css or []:
                self._add_log("info", f"CSS saved to {css_path}")
            stopped = " (stopped)" if job.cancelled else ""
            what = ("Export", "exported") if exported else ("Conversion", "converted")
            summary = f"{what[0]} done{stopped}: {len(converted)} of {len(job.items)} {what[1]}"
            self._add_log("error" if failed else "info", summary)
            if self._workspace is not ws:
                return
            folder, recursive = ws.folder, ws.recursive
            # The files it wrote over can be put back: one step of Undo.
            wrote = {Path(p) for r in converted for p in r["out_files"]} | set(map(Path, css or []))
            step = self._writes.record(
                lambda n: (
                    f"{'Variable fonts' if exported else 'Converter'}: "
                    f"{n} file{'s' if n != 1 else ''} replaced"
                ),
                {p: data for p, data in (before or {}).items() if p in wrote},
            )
            report["replaced"] = len(step.fonts) if step else 0
        # The new files that the folder lists, as opening it again would.
        paths = [Path(p) for r in converted for p in r["out_files"]]
        inside = [p for p in paths if p.parent == folder or (recursive and folder in p.parents)]
        entries: dict[Path, FontFile] = {}
        unreadable: list[str] = []
        for path in inside:
            try:
                entries[path] = read_font_file(path, folder)
            except (TTLibError, OSError, AssertionError, KeyError) as e:
                unreadable.append(f"Can't read {path.relative_to(folder).as_posix()}: {e}")
        with self._lock:
            if self._convert_job is not job or self._workspace is not ws:
                return
            for text in unreadable:
                self._add_log("error", text)
            by_path = {f.path: i for i, f in enumerate(ws.fonts)}
            replaced: list[int] = []
            added: list[int] = []
            for path, entry in entries.items():
                if path in by_path:
                    ws.fonts[by_path[path]] = entry
                    replaced.append(by_path[path])
                    self._info_changed(by_path[path])
                else:
                    ws.fonts.append(entry)
                    added.append(len(ws.fonts) - 1)
            if replaced or added:
                self._fix_fonts_changed(replaced + added)
            if replaced and self._naming is not None:
                self._naming.fonts_changed()
            if added and self._naming is not None:
                self._naming.fonts_added([ws.fonts[i].path for i in added])
            if added:
                self._add_log("info", f"Added to the folder: {len(added)} new font(s)")

    # Naming ----------------------------------------------------------------------------------

    def naming(self, method: str, args: list[Any] | None = None) -> Any:
        """
        Call the Naming tool: ``method(*args)`` of the project of the open folder (see
        :class:`~font_things.naming.api.NamingApi`), opened the first time it is needed.
        """
        if method not in NAMING_METHODS:
            raise ValueError(f"Unknown Naming action: {method}")
        args = list(args or [])
        naming = self._naming_project()
        if method == "write":
            result = self._naming_write(naming, *args)
            self._naming_steps(result["snapshot"])
            return result
        if method == "travel":
            # With no change of its own to take back, the last write over the fonts.
            back = bool(args[0]) if args else True
            write = False
            if not naming.steps()[0 if back else 1]:
                with self._lock:
                    write = bool(self._writes.undo if back else self._writes.redo)
                    if write:
                        self._writes_travel(back, tool="naming")
            if write:
                return self._naming_steps(naming.snapshot())
        if method == "progress":
            # Asked while a write holds the lock of the project: it must not wait for it.
            return naming.progress()
        last = naming.steps()[0][-1:]
        result = getattr(naming, method)(*args)
        made = naming.steps()[0][-1:]
        if made and made != last and method != "travel" and not made[0].at:
            # A new change: it has its place in the order of Undo of all the pages.
            with self._lock:
                made[0].at = self._step_made("names")
        return self._naming_steps(result)

    def _naming_steps(self, result: Any) -> Any:
        """
        The project of Naming as the page gets it: with no step of its own, Undo and Redo name
        the write over the fonts they take back.
        """
        if isinstance(result, dict) and "undo" in result and "redo" in result:
            with self._lock:
                result["undo"] = result["undo"] or self._writes.undo_title
                result["redo"] = result["redo"] or self._writes.redo_title
        return result

    def _naming_project(self) -> NamingApi:
        with self._lock:
            ws = self._require()
            key, reads = (ws.folder, ws.recursive), self._naming_reads
            if self._naming is not None and self._naming.opened == key:
                return self._naming
        # Opening reads every font: the other tools are not kept waiting meanwhile.
        naming = NamingApi(*key, reads)
        with self._lock:
            if self._workspace is not ws:
                raise RuntimeError("The folder changed: try again.")
            if self._naming is None or self._naming.opened != key:
                self._naming = naming
            return self._naming

    def _naming_write(
        self,
        naming: NamingApi,
        output_dir: str | None = None,
        ids: list[int] | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        with self._lock:
            ws = self._require()
            if self._fix_job is not None and not self._fix_job.finished:
                raise RuntimeError("Wait for the running check or fix to finish.")
            self._check_info_idle()
            self._check_convert_idle()
            self._check_metrics_idle()
        # Written over the fonts, it is a step of Undo: the files as they were, and the steps
        # of the changes made in Naming before (a write ends them).
        before: dict[Path, bytes] = {}

        def keep(file: Path) -> None:
            # The font before this one was left as it was: nothing to keep of it.
            for last in list(before)[-1:]:
                if _bytes_of(last) == before[last]:
                    del before[last]
            data = _bytes_of(file)
            if data is not None:
                before[file] = data

        steps = naming.steps()
        result = naming.write(output_dir, ids, reorder_tables, stamp, None if output_dir else keep)
        report = result["report"]
        saved = [f for f in report["fonts"] if f["status"] == "saved"]
        changed: dict[int, FontFile] = {}
        written: dict[Path, bytes] = {}
        if not output_dir:
            # The fonts were overwritten: the other tools read them again.
            index = {entry.path.resolve(): i for i, entry in enumerate(ws.fonts)}
            for font in saved:
                font_id = index.get(Path(font["out_file"]).resolve())
                if font_id is None:
                    continue
                if Path(font["out_file"]).resolve() in before:
                    written[ws.fonts[font_id].path] = before[Path(font["out_file"]).resolve()]
                try:
                    changed[font_id] = read_font_file(ws.fonts[font_id].path, ws.folder)
                except (TTLibError, OSError, AssertionError, KeyError):
                    continue
        with self._lock:
            # The report of the write is the log: the page only says how it went.
            for font in report["fonts"]:
                if font["status"] == "saved":
                    self._add_log("info", f"Saved {font['out_file']}")
                elif font["status"] == "failed":
                    self._add_log("error", f"Not saved {font['file']}: {font['error']}")
                for warning in font["warnings"]:
                    self._add_log("warning", f"{font['file']}: {warning}")
            for missing in report["missing"]:
                self._add_log("warning", f"Not found {missing}")
            summary = (
                f"Naming done: {report['written']} written, {report['unchanged']} unchanged, "
                f"{report['failed']} failed"
            )
            if report["missing"]:
                summary += f", {len(report['missing'])} not found"
            self._add_log("error" if report["failed"] else "info", summary)
            if self._workspace is ws and saved and not output_dir:
                for font_id, entry in changed.items():
                    ws.fonts[font_id] = entry
                # Names, flags and classes changed: the last check of these fonts no longer holds.
                self._fix_fonts_changed(changed)
                self._writes.record(
                    lambda n: f"Naming: names on {n} font{'s' if n != 1 else ''}",
                    written,
                    _NamingWrite(steps[0]),
                )
        return result

    # Font values -------------------------------------------------------------------------------

    def info_state(self, tab: str = "OS/2", focus: int | None = None, alone: bool = False) -> Json:
        """
        The values of a table (a tab) for every font, now and after the edits waiting to be
        written, and the running job. The values are read from the files the first time, and
        again when a file changed.

        In the name tab, a row has no values but its main names (``names``, by name ID) and the
        number of records its edits change, and ``records`` are those of the font ``focus``. With
        ``alone`` only that font is read and is in ``rows``: the panel asks for it at each font.

        ``built`` has the values that what waits in Line height and Build names changes, as they
        are after it and after the edits: the page shows what the font will have, wherever it was
        chosen; ``from_line`` are those of the line height. The names and the records have them
        already.
        """
        columns = _info_columns(tab)
        records = tab in info.RECORD_TABS
        all_waits = self._built_waiting()
        waits = {i: w for i, all_of in all_waits.items() if (w := all_of.of(tab))}
        with self._lock:
            ws = self._require()
            fonts = [(i, f) for i, f in enumerate(ws.fonts) if not alone or i == focus]
            edits = copy.deepcopy(self._info_edits)
            now, after = dict(self._info_now), dict(self._info_after)
            kept = dict(self._info_built)
            # The job as it was when the edits were copied: a job that finishes while the rows
            # are read still shows as running, so its results are never missed.
            job = self._info_job.progress() if self._info_job is not None else None
            report = self._info_report
            last_write = self._info_last_write
            # With no edit to take back, Undo takes back the last write over the fonts.
            undo = (
                _step_json(self._info_undo[-1]) if self._info_undo else self._write_step(back=True)
            )
            redo = (
                _step_json(self._info_redo[-1]) if self._info_redo else self._write_step(back=False)
            )
        # Read outside the lock: the other tools are not kept waiting.
        rows: list[Json] = []
        read_now: dict[tuple[int, str], tuple[Stamp, Json]] = {}
        read_after: dict[tuple[int, str], tuple[Stamp, Json]] = {}
        with_names: dict[int, Json] = {}
        for font_id, entry in fonts:
            key, stamp = (font_id, tab), _stamp(entry.path)
            values = now.get(key)
            if values is None or values[0] != stamp:
                values = read_now[key] = (stamp, _info_read(entry.path, tab))
            row = {"id": font_id, "file": entry.file, "family": entry.family, **values[1]}
            font_edits = edits.get(font_id)
            row["after"], row["messages"], row["modified"] = None, [], bool(font_edits)
            # The values with an edit of their own: the ones that can be taken back one by one.
            row["own"] = [c.key for c in columns if font_edits and info.own_edit(font_edits, c)]
            if font_edits and (columns or records):
                preview = after.get(key)
                if preview is None or preview[0] != stamp:
                    preview = read_after[key] = (stamp, _info_preview(entry.path, tab, font_edits))
                row["after"] = preview[1]["values"]
                row["messages"] = preview[1]["messages"]
                row["error"] = row["error"] or preview[1]["error"]
                row["modified"] = preview[1]["modified"]
            row["built"], row["from_line"] = {}, []
            wait = waits.get(font_id)
            if wait is not None and not row["error"] and (columns or records):
                known = kept.get(key)
                if known is None or known[:3] != (stamp, font_edits, wait):
                    known = (
                        stamp,
                        font_edits,
                        wait,
                        _info_with_built(entry.path, tab, row, wait, font_edits),
                    )
                    kept[key] = known
                with_names[font_id] = known[3]
                before = row["after"] or row["values"]
                if not records:
                    row["built"] = {k: v for k, v in known[3].items() if before.get(k) != v}
                    row["from_line"] = [k for k in row["built"] if wait.is_line(k)]
            rows.append(row)
        focused: list[Json] | None = None
        if records:
            for row in rows:
                after_all = with_names.get(row["id"], row["after"])
                if row["id"] == focus:
                    focused = name_records.records_json(row["values"], after_all)
                row["changes"] = name_records.changes(row["values"], row["after"])
                # The names the table shows for every font; the other records only for ``focus``.
                row["names"] = name_records.main_names(row["values"], after_all)
                if row["id"] in with_names:
                    edited = name_records.main_names(row["values"], row["after"])
                    row["built"] = {
                        f"name.{i}": n["after"]
                        for i, n in row["names"].items()
                        if n["after"] != edited[i]["after"]
                    }
                row["values"], row["after"] = {}, None
        with self._lock:
            if self._workspace is ws:
                self._info_now.update(read_now)
                self._info_built = {
                    k: v
                    for k, v in kept.items()
                    if k[0] in all_waits and v[2] == all_waits[k[0]].of(k[1])
                }
                for key, preview in read_after.items():
                    # Only if the edits did not change meanwhile.
                    if self._info_edits.get(key[0]) == edits.get(key[0]):
                        self._info_after[key] = preview
        return {
            "tab": tab,
            "tabs": [
                {"id": t, "built": bool(c) or t in info.RECORD_TABS, "command": info.COMMANDS[t]}
                for t, c in info.TABS.items()
            ],
            "groups": [info.group_json(g) for g in info.GROUPS[tab]],
            "columns": [info.column_json(c) for c in columns],
            # Not the caret alone: from a wrong angle it would only look right.
            "recalcs": [
                info.recalc_json(op_id)
                for op_id in (info.SLOPE, *info.RECALCS)
                if op_id != info.CARET and any(c.recalc == op_id for c in columns)
            ],
            "rows": rows,
            "focus": focus if records else None,
            "records": focused,
            "menus": info.menus_json(tab),
            # What Undo and Redo would do (for their tooltips), or ``None``.
            "undo": undo,
            "redo": redo,
            # The fonts that writing changes, and those with edits (for Reset): commands that
            # change nothing count only in ``pending``.
            "edited": sum(1 for row in rows if row["modified"]),
            "pending": sum(1 for e in edits.values() if e),
            "job": job,
            "report": report,
            # The last write of this folder (``report`` goes with the next job): its numbers,
            # the time it ended and the folder of the copies, or ``None``.
            "last_write": last_write,
        }

    def _built_waiting(self) -> dict[int, built.Waits]:
        """What waits in Line height and in Build names, by font id."""
        naming = self._naming
        rows = naming.waiting() if naming is not None else {}
        with self._lock:
            ws = self._require()
            # As for the names: what the method would give is not a choice until something is.
            line = self._line_waiting(ws) if self._metrics_undo else {}
            if not rows and not line:
                return {}
            waits = {
                i: built.Waits(rows.get(f.path.resolve()), line.get(i))
                for i, f in enumerate(ws.fonts)
            }
            return {i: w for i, w in waits.items() if w != built.Waits()}

    def info_edit(self, tab: str, font_ids: list[int], key: str, value: Any) -> Json:
        """
        Set a value in the fonts: an edit that waits to be written. A value equal to the one a
        font has removes its edit.

        With a style flag (Bold, Italic, Regular) the style name follows, as the flags follow
        it (:meth:`info_style`): one step of Undo; ``styles`` says in how many fonts.
        """
        if key not in info.STYLE_KEYS:
            return self._info_set_value(tab, font_ids, key, value)
        with self._info_one_step({"kind": "set", "key": key}):
            self._info_set_value(tab, font_ids, key, value)
            followed = self._info_style_follows(font_ids)
        return {**self.info_state(tab), "styles": followed}

    def _info_set_value(self, tab: str, font_ids: list[int], key: str, value: Any) -> Json:
        """:meth:`info_edit`, for that value alone."""
        column = next((c for c in _info_columns(tab) if c.key == key), None)
        if column is None:
            raise ValueError(f"No column {key} in {tab}.")
        if column.delete and (value is None or not str(value).strip()):
            # A value that can be deleted, emptied: deleted.
            return self.info_delete(tab, font_ids, key)
        value = info.check_value(column, value)
        if column.op in info.COMMAND_OPS:
            # A name of CFF: a command, after the ones given before.
            if not font_ids:
                raise ValueError("No font to edit.")
            return self.info_command(tab, font_ids, column.op, {column.param or "": value})
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            fonts = [(i, ws.fonts[i]) for i in sorted(set(font_ids)) if 0 <= i < len(ws.fonts)]
        # Over what waits in Line height and Build names: typed as the font has it, a value they
        # change is an edit all the same.
        waits = self._built_waiting()
        now = {}
        for i, entry in fonts:
            read = _info_read(entry.path, tab)["values"]
            now[i] = (built.values_after(tab, read, waits[i]) if i in waits else read).get(key)
        with self._lock:
            if self._workspace is not ws:
                raise RuntimeError("The folder changed: try again.")
            before = copy.deepcopy(self._info_edits)
            for i, _ in fonts:
                edits = self._info_edits.setdefault(i, FontEdits())
                info.set_value(edits, column, value, now[i])
                self._info_changed(i)
            self._info_step({"kind": "set", "key": key, "fonts": len(fonts)}, before)
        return self.info_state(tab)

    def info_delete(self, tab: str, font_ids: list[int], key: str) -> Json:
        """
        Delete a value from the fonts that have it, where a command does it (the names of CFF
        and its unique ID): a command that waits to be written.
        """
        column = next((c for c in _info_columns(tab) if c.key == key), None)
        if column is None:
            raise ValueError(f"No column {key} in {tab}.")
        if column.delete is None:
            raise ValueError(f"{column.name} can't be deleted.")
        if not font_ids:
            raise ValueError("No font to edit.")
        return self.info_command(tab, font_ids, column.delete[0], {column.delete[1]: True})

    def info_recalc(
        self, tab: str, font_ids: list[int], op_id: str, params: Json | None = None
    ) -> Json:
        """
        Recalculate a value in the fonts (all of them when ``font_ids`` is empty), in a thread,
        with the options of the operation (``params``): each result is an edit that waits to be
        written.
        """
        if op_id == info.SLOPE:
            return self._info_slope(tab, font_ids)
        if op_id not in info.RECALCS:
            raise ValueError(f"Unknown recalculation: {op_id}")
        options = info.check_params(op_id, params or {})
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            ids = sorted(set(font_ids)) if font_ids else range(len(ws.fonts))
            fonts = [(i, ws.fonts[i]) for i in ids if 0 <= i < len(ws.fonts)]
            edits = copy.deepcopy(self._info_edits)

            def work(item: tuple[int, FontFile]) -> Json:
                font_id, entry = item
                try:
                    before, after = info.recalc(
                        entry.path, op_id, edits.get(font_id, FontEdits()), options
                    )
                except Exception as e:  # noqa: BLE001 - reported in the log
                    return {"id": font_id, "file": entry.file, "error": str(e)}
                return {"id": font_id, "file": entry.file, "before": before, "after": after}

            def done(job: Job) -> None:
                self._info_recalculated(job, ws, op_id, options)

            self._info_report = None
            self._info_job = Job("recalc", fonts, work, done).start()
        return self.info_state(tab)

    def _info_slope(self, tab: str, font_ids: list[int], offset: bool = True) -> Json:
        """
        Recalculate the whole slope of the fonts, in one step of Undo: the italic angle measured
        on the glyphs (kept when it is right), the caret from it, and Italic turned on, with the
        style name, in a slanted font that is neither Italic nor Oblique. Italic is never turned
        off: an italic can be upright. ``outcome`` says how many fonts change, how many have no H
        to measure (``failed``) and how many are upright with Italic on (``upright``). Without
        ``offset`` the caret offset stays as it is.
        """
        for t in ("OS/2", "hhea", "post", "name"):
            self.info_state(t)
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            ids = sorted(set(font_ids)) if font_ids else range(len(ws.fonts))
            fonts = [(i, ws.fonts[i]) for i in ids if 0 <= i < len(ws.fonts)]
            now = {
                i: {**(self._info_values(i, "post") or {}), **(self._info_values(i, "OS/2") or {})}
                for i, _ in fonts
            }
            carets = {i: (self._info_values(i, "hhea") or {}).get("hhea.offset") for i, _ in fonts}
        caret = [c for c in info.COLUMNS.values() if c.recalc == info.CARET and c.op]
        failed = upright = 0
        slanted: list[int] = []
        with self._info_one_step({"kind": "recalc", "title": info.SLOPE_TITLE}) as before:
            for i, entry in fonts:
                has = now[i].get(info.ITALIC_ANGLE)
                try:
                    angle = info.slope(entry.path, has)
                except Exception as e:  # noqa: BLE001 - reported in the log
                    self._add_log("warning", f"Slope not recalculated in {entry.file}: {e}")
                    failed += 1
                    continue
                if angle != has:
                    self._info_set_value("post", [i], info.ITALIC_ANGLE, angle)
                with self._lock:
                    edits = self._info_edits.setdefault(i, FontEdits())
                    # The values of the caret set by hand give way.
                    for column in caret:
                        params = edits.params.get(column.op or "", {})
                        params.pop(column.param or "", None)
                        if not params:
                            edits.params.pop(column.op or "", None)
                    # With the angle edited the caret follows it already.
                    if info.CARET not in edits.recalcs:
                        old, new = info.recalc(entry.path, info.CARET, edits)
                        if new != old:
                            edits.set_recalc(info.CARET, new, {})
                    if not edits:
                        del self._info_edits[i]
                    self._info_changed(i)
                if not offset and i in self._info_edits:
                    self._info_set_value("hhea", [i], "hhea.offset", carets[i])
                italic = now[i].get("os2.italic")
                if angle and not (italic or now[i].get("os2.oblique")):
                    slanted.append(i)
                elif italic and not angle:
                    upright += 1
            if slanted:
                self._info_set_value("OS/2", slanted, "os2.italic", True)
                self._info_style_follows(slanted)
        with self._lock:
            changed = sum(
                (before.get(i) or FontEdits()) != (self._info_edits.get(i) or FontEdits())
                for i, _ in fonts
            )
            self._info_report = None
        outcome = {"changed": changed, "total": len(fonts), "failed": failed, "upright": upright}
        return {**self.info_state(tab), "outcome": outcome}

    def info_command(
        self, tab: str, font_ids: list[int], op_id: str, params: Json | None = None
    ) -> Json:
        """
        Give an ``ftcli name`` or ``ftcli cff`` command to the fonts (all of them when
        ``font_ids`` is empty), with its options: an edit that waits to be written, after the
        ones given before. The ``cff`` commands go only to the static PostScript fonts.

        A font that the command leaves as it is doesn't keep it: ``outcome`` says how many of
        the fonts it changes.
        """
        if op_id not in info.COMMAND_OPS:
            raise ValueError(f"Unknown command: {op_id}")
        options = info.check_params(op_id, params or {})
        op_tab = "CFF" if op_id in cff_names.OPERATIONS else "name"
        # The fonts as they are after the edits so far (read now, if they were not yet), to
        # tell what the command changes.
        self.info_state(op_tab)
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            ids = [
                i
                for i in (sorted(set(font_ids)) if font_ids else range(len(ws.fonts)))
                if 0 <= i < len(ws.fonts)
            ]
            if op_id in cff_names.OPERATIONS:
                ids = [i for i in ids if _has_cff_names(ws.fonts[i])]
                if not ids:
                    raise ValueError("No font with CFF names: only static .otf fonts have them.")
            edits_before = copy.deepcopy(self._info_edits)
            # A name set again takes the place of the one set before, as a value typed
            # twice is one edit: its fonts are read again without it.
            again = []
            for i in ids:
                queue = self._info_edits[i].commands if i in self._info_edits else []
                at = info.name_set_before(queue, op_id, options)
                if at is not None:
                    del queue[at]
                    self._info_changed(i)
                    again.append(i)
        if again:
            self.info_state(op_tab)
        with self._lock:
            if self._require() is not ws:
                raise ValueError("The folder changed: give the command again.")
            self._check_info_idle()
            before = {i: self._info_values(i, op_tab) for i in ids}
            self._info_action += 1
            action = self._info_action
            for i in ids:
                edits = self._info_edits.setdefault(i, FontEdits())
                edits.commands.append((action, op_id, options))
                self._info_changed(i)
        self.info_state(op_tab)
        with self._lock:
            after = {i: self._info_values(i, op_tab) for i in ids}
            # Where it changes nothing (and that is sure: both were read) the command is dropped.
            idle = [i for i in ids if before[i] is not None and before[i] == after[i]]
            for i in idle:
                if i in self._info_edits:
                    queue = self._info_edits[i].commands
                    queue[:] = [c for c in queue if c[0] != action]
                    self._info_changed(i)
            title = info.command_title(op_id, options)
            self._info_step(
                {"kind": "command", "title": title, "fonts": len(ids) - len(idle)}, edits_before
            )
        outcome = {"changed": len(ids) - len(idle), "total": len(ids)}
        return {**self.info_state(tab), "outcome": outcome}

    @contextmanager
    def _info_one_step(self, what: Json) -> Iterator[dict[int, FontEdits]]:
        """
        The edits made inside are one step of Undo, ``what``, with the number of the fonts they
        change: the steps of each one are taken away. Gives the edits as they were before.
        """
        with self._lock:
            self._require()
            self._check_info_idle()
            before = copy.deepcopy(self._info_edits)
            last = self._info_undo[-1] if self._info_undo else None
        yield before
        with self._lock:
            while self._info_undo and self._info_undo[-1] is not last:
                self._info_undo.pop()
            fonts = before.keys() | self._info_edits.keys()
            changed = sum(before.get(i) != self._info_edits.get(i) for i in fonts)
            self._info_step({**what, "fonts": changed}, before)

    def info_style(
        self, tab: str, font_ids: list[int], style: str, record: Json | None = None
    ) -> Json:
        """
        Give the fonts one of the four RIBBI styles: the name (name ID 2, in the
        ``record`` given or else where ftcli writes it) and, with it, the Bold, Italic and
        Regular flags of OS/2 and head, where they differ. One step of Undo; ``flags`` says in
        how many fonts the flags change too.
        """
        if style not in info.LINKED_STYLES:
            raise ValueError(f"RIBBI style: one of {', '.join(info.LINKED_STYLES)}.")
        if not font_ids:
            raise ValueError("No font to edit.")
        title = info.command_title("name.set-name", {"name_id": 2, "name_string": style})
        with self._info_one_step({"kind": "command", "title": title}) as before:
            self._info_set_style(font_ids, style, record)

        def flags(edits: dict[int, FontEdits], i: int) -> Json:
            return edits[i].params.get("os2.fsselection", {}) if i in edits else {}

        with self._lock:
            followed = [i for i in set(font_ids) if flags(before, i) != flags(self._info_edits, i)]
        return {**self.info_state(tab), "flags": len(followed)}

    def _info_set_style(self, font_ids: list[int], style: str, record: Json | None = None) -> None:
        """The name and the flags of a RIBBI style, as edits of their own."""
        if record is None:
            self._info_set_style_names(dict.fromkeys(font_ids, style))
        else:
            options = {**record, "name_id": 2, "name_string": style}
            self.info_command("name", font_ids, "name.set-name", options)
        bold, italic = info.LINKED_STYLES[style]
        if bold or italic:
            self._info_set_value("OS/2", font_ids, "os2.italic", italic)
            self._info_set_value("OS/2", font_ids, "os2.bold", bold)
        else:
            self._info_set_value("OS/2", font_ids, "os2.regular", True)

    def _info_set_style_names(self, styles: dict[int, str]) -> None:
        """Give each font its style name, in the record it is read from."""
        rows = self.info_state("name")["rows"]
        for font_id, style in styles.items():
            record = rows[font_id]["names"]["2"]["set"] or {"name_id": 2}
            self.info_command("name", [font_id], "name.set-name", {**record, "name_string": style})

    def _info_style_follows(self, font_ids: list[int]) -> int:
        """
        Set the style name as the Bold and Italic flags are after the edits, where they differ:
        in how many fonts. One that is not one of the four stays: it says something the flags
        don't, which would be lost.
        """
        names, flags = self.info_state("name")["rows"], self.info_state("OS/2")["rows"]
        styles: dict[int, str] = {}
        for i in sorted(set(font_ids)):
            if not 0 <= i < len(names):
                continue
            values = {**(flags[i]["after"] or flags[i]["values"] or {}), **flags[i]["built"]}
            bold, italic = values.get("os2.bold"), values.get("os2.italic")
            if bold is None or italic is None:
                continue
            now, style = names[i]["names"]["2"]["after"], problems.style_of(bold, italic)
            if now in info.LINKED_STYLES and now != style:
                styles[i] = style
        self._info_set_style_names(styles)
        return len(styles)

    def _info_problems(self, edits: bool = True) -> dict[int, tuple[Json, list[problems.Problem]]]:
        """
        The values the checks read, and what they find, for each font that could be read: after
        the edits that wait, or without ``edits`` as the files have them.
        """
        for tab in problems.TABS:
            self.info_state(tab)
        found: dict[int, tuple[Json, list[problems.Problem]]] = {}
        with self._lock:
            ws = self._require()
            for font_id in range(len(ws.fonts)):
                read = {t: self._info_values(font_id, t, edits) for t in problems.TABS}
                values = problems.merge({t: v for t, v in read.items() if v is not None})
                found[font_id] = (values, problems.find(values))
        return found

    def info_problems(self) -> Json:
        """
        What looks wrong in the fonts, by font id, told from their values as they are after the
        edits that wait (:mod:`font_things.problems`): each problem with the ``keys`` of the
        values it is about and the ``fixes`` of a click (:meth:`info_fix`). Only the fonts
        that have some.
        """
        return {
            str(font_id): [p.json() for p in found]
            for font_id, (_, found) in self._info_problems().items()
            if found
        }

    def info_fix(self, tab: str, font_ids: list[int], fix_id: str) -> Json:
        """
        Fix a problem (a fix of :meth:`info_problems`) in the fonts that have it, all of them
        when ``font_ids`` is empty: edits that wait to be written, one step of Undo. The fix of
        the style flags is a recalculation, and runs as one.
        """
        if fix_id not in problems.FIXES:
            raise ValueError(f"Unknown fix: {fix_id}")
        found = self._info_problems()
        ids = [
            i
            for i in (sorted(set(font_ids)) if font_ids else found)
            if any(fix_id in p.fixes for p in found.get(i, ({}, []))[1])
        ]
        if not ids:
            raise ValueError("No font with this problem.")
        # Read before the step: when nothing can be deleted there is no step.
        delete = self._info_names_to_delete(ids, found) if fix_id == "delete-names" else {}
        if fix_id in problems.RECALC_FIXES:
            if problems.RECALC_FIXES[fix_id] == info.SLOPE:
                # As the fix of Check: the caret offset stays.
                return self._info_slope(tab, ids, offset=False)
            return self.info_recalc(tab, ids, problems.RECALC_FIXES[fix_id])
        with self._info_one_step({"kind": "command", "title": problems.FIXES[fix_id]}):
            if fix_id == "strip-names":
                self.info_command("name", ids, "name.strip-names", {})
                ids = []
            if fix_id == "delete-names":
                for name_ids, fonts in delete.items():
                    self.info_command("name", fonts, "name.del-names", {"name_ids": [*name_ids]})
                ids = []
            for i in ids:
                values = found[i][0]
                if fix_id == "upgrade-os2":
                    self._info_set_value("OS/2", [i], "os2.version", info.NEW_OS2)
                    continue
                if fix_id == "cff-name":
                    self.info_command("CFF", [i], "cff.set-names", {"font_name": values["name.6"]})
                    continue
                style = (
                    values["name.2"]
                    if fix_id == "flags-from-style"
                    else problems.style_of(bool(values["os2.bold"]), bool(values["os2.italic"]))
                )
                self._info_set_style([i], style)
        return self.info_state(tab)

    def _info_names_to_delete(
        self, font_ids: list[int], found: dict[int, tuple[Json, list[problems.Problem]]]
    ) -> dict[tuple[int, ...], list[int]]:
        """
        The names with an ID that is not valid, with the fonts that have the same ones. A name
        that another table points to (a feature, an axis) stays: without it the font would lose it.
        """
        with self._lock:
            paths = {i: self._require().fonts[i].path for i in font_ids}
        fonts: dict[tuple[int, ...], list[int]] = {}
        for i in font_ids:
            font = Font(paths[i], lazy=True)
            try:
                used = name_records.used_name_ids(font)
            finally:
                font.close()
            if name_ids := tuple(sorted(problems.invalid_name_ids(found[i][0]).keys() - used)):
                fonts.setdefault(name_ids, []).append(i)
        if not fonts:
            raise ValueError(
                "Other tables of the font use these names (for a feature or an axis): they stay."
            )
        return fonts

    def info_reset_value(self, tab: str, font_ids: list[int], key: str) -> Json:
        """
        Drop the edit of one value in the fonts: the value set by hand, or else its
        recalculation. The other edits of the fonts stay; the style name goes back with a style
        flag, as it followed it.
        """
        # The RIBBI style is the Regular, Bold and Italic flags: all of them go back.
        keys = info.STYLE_KEYS if key == info.RIBBI else (key,)
        columns = [info.COLUMNS[k] for k in keys if k in info.COLUMNS]
        if not columns:
            raise ValueError(f"Unknown value: {key}")
        column = columns[0]
        if keys[0] not in info.STYLE_KEYS:
            return self._info_reset_value(tab, font_ids, column)
        names = self.info_state("name")["rows"]
        with self._info_one_step({"kind": "back", "key": key}):
            for column in columns:
                # A flag that no edit changes has nothing to take back.
                if len(columns) == 1 or self._info_own(font_ids, column):
                    self._info_reset_value(tab, font_ids, column)
            with self._lock:
                for i in font_ids:
                    edits = self._info_edits.get(i)
                    if edits and info.drop_style_name(edits, names[i]["names"]["2"]["set"]):
                        self._info_changed(i)
                left = [i for i in font_ids if info.has_style_flags(self._info_edits.get(i))]
            # Another style flag is still set: the style name is the one of the flags left.
            self._info_style_follows(left)
        return self.info_state(tab)

    def _info_own(self, font_ids: list[int], column: info.Column) -> bool:
        """Whether an edit of its own changes the value in one of the fonts."""
        with self._lock:
            edits = [copy.deepcopy(e) for i in font_ids if (e := self._info_edits.get(i))]
        return any(info.reset_value(e, column) for e in edits)

    def _info_reset_value(self, tab: str, font_ids: list[int], column: info.Column) -> Json:
        """:meth:`info_reset_value`, for that value alone."""
        with self._lock:
            self._require()
            self._check_info_idle()
            before = copy.deepcopy(self._info_edits)
            found = 0
            for i in font_ids:
                edits = self._info_edits.get(i)
                if edits is not None and info.reset_value(edits, column):
                    found += 1
                    self._info_changed(i)
            if not found:
                raise ValueError(
                    f"{column.name} changes because of another edit: take that one back."
                )
            self._info_step({"kind": "back", "key": column.key, "fonts": found}, before)
        return self.info_state(tab)

    def info_changes(self) -> list[Json]:
        """
        The edits that wait for Write, one line for each with the fonts that have it: the values
        set by hand (``set``), the recalculations (``recalc``) and the name and CFF commands
        (``command``), in the order they are written. :meth:`info_drop_change` takes one back.
        """
        with self._lock:
            self._require()
            return info.changes(self._info_edits)

    def info_drop_change(self, tab: str, change: str, font_ids: list[int] | None = None) -> Json:
        """
        Take back one of the edits that wait (the ``id`` of a line of :meth:`info_changes`) from
        the fonts, or from all the fonts that have it. The other edits stay.
        """
        with self._lock:
            self._require()
            self._check_info_idle()
            line = next((c for c in info.changes(self._info_edits) if c["id"] == change), None)
            if line is None:
                raise ValueError("This change is no longer there.")
            before = copy.deepcopy(self._info_edits)
            ids = [i for i in line["fonts"] if font_ids is None or i in font_ids]
            for i in ids:
                info.drop_change(self._info_edits[i], change)
                self._info_changed(i)
            what: Json = {"kind": "drop", "change": line["kind"], "title": line["title"]}
            if "key" in line:
                what["key"] = line["key"]
            what["fonts"] = len(ids)
            self._info_step(what, before)
        return self.info_state(tab)

    def _info_values(self, font_id: int, tab: str, edits: bool = True) -> Json | None:
        """
        The values of a table of a font with what waits for Write, the line height, the names of
        Build names and the edits (without, when ``edits`` is off), if they were read already
        (``None`` if not, or if the file changed since). Called with the lock held.
        """
        ws = self._require()
        known = self._info_built.get((font_id, tab)) if edits else None
        if known is not None and known[0] == _stamp(ws.fonts[font_id].path):
            return known[3]
        cache = self._info_after if edits and self._info_edits.get(font_id) else self._info_now
        cached = cache.get((font_id, tab))
        if cached is None or cached[0] != _stamp(ws.fonts[font_id].path):
            return None
        values: Json | None = cached[1]["values"]
        return values

    def info_name_ids(self, font_ids: list[int]) -> Json:
        """
        The name IDs from 256 on that the fonts have, now or after their edits (all the fonts
        when ``font_ids`` is empty), for the dialogs that take name IDs: each with a string.
        """
        with self._lock:
            ws = self._require()
            ids = sorted(set(font_ids)) if font_ids else range(len(ws.fonts))
            fonts = [(i, ws.fonts[i]) for i in ids if 0 <= i < len(ws.fonts)]
            edits = {
                i: copy.deepcopy(self._info_edits[i]) for i, _ in fonts if self._info_edits.get(i)
            }
        found: dict[int, str] = {}
        for i, entry in fonts:
            records = _info_read(entry.path, "name")["values"]
            if i in edits:
                records = _info_preview(entry.path, "name", edits[i])["values"] or records
            for name_id, text in name_records.font_name_ids(records).items():
                found.setdefault(name_id, text)
        return {str(k): v for k, v in sorted(found.items())}

    # What waits for Write ----------------------------------------------------------------------

    def _step_made(self, stack: str) -> int:
        """
        A change was made in ``stack`` (``info``, ``names``, ``line``; the lock is held): its
        number, one more than the last. The changes that could be made again are dropped, also
        those of the other pages: there is one order of Undo.
        """
        self._steps += 1
        if stack != "info":
            self._info_redo.clear()
        if stack != "line":
            self._metrics_redo.clear()
        if stack != "instances":
            self._vf_redo.clear()
        if stack != "stems":
            self._stems_redo.clear()
        if stack != "names" and self._naming is not None:
            self._naming.put_steps(self._naming.steps()[0])
        return self._steps

    def _last_step(self, back: bool) -> tuple[str, int, Json] | None:
        """The change Undo takes back (or Redo makes again): the stack, its number, its words."""
        found: list[tuple[str, int, Json]] = []
        steps = self._info_undo if back else self._info_redo
        if steps:
            what = steps[-1][0]
            column = info.COLUMNS.get(what.get("key") or "")
            found.append(("info", what.get("at", 0), {**what, "name": column and column.name}))
        if self._naming is not None and (names := self._naming.steps()[0 if back else 1]):
            found.append(("names", names[-1].at, {"kind": "names", "title": names[-1].title}))
        vf_steps = self._vf_undo if back else self._vf_redo
        if vf_steps:
            found.append(
                ("instances", vf_steps[-1][1], {"kind": "instances", "title": vf_steps[-1][0]})
            )
        stems_steps = self._stems_undo if back else self._stems_redo
        if stems_steps:
            found.append(
                ("stems", stems_steps[-1][1], {"kind": "stems", "title": stems_steps[-1][0]})
            )
        metrics_steps = self._metrics_undo if back else self._metrics_redo
        if metrics_steps:
            title, at, _, _ = metrics_steps[-1]
            found.append(("line", at, {"kind": "line", "title": title}))
        if not found:
            return None
        return (max if back else min)(found, key=lambda s: s[1])

    def _metrics_step(self, title: str, before: tuple[metrics.Options, Any]) -> None:
        if before == (self._metrics_options, self._metrics_manual):
            return
        self._metrics_undo.append((title, self._step_made("line"), *before))
        self._metrics_redo.clear()
        del self._metrics_undo[:-UNDO_LIMIT]

    def _metrics_now(self) -> tuple[metrics.Options, dict[str, dict[str, int | None]]]:
        return self._metrics_options, copy.deepcopy(self._metrics_manual)

    def _pending_line(self, ws: Workspace) -> dict[int, Json]:
        """The fonts whose line height a write would change, once they are all measured."""
        measured = self._metrics_current(ws) if self._metrics_measured else None
        return {} if measured is None else self._line_changes(ws, measured)

    def _line_changes(
        self, ws: Workspace, measured: dict[int, metrics.Measured]
    ) -> dict[int, Json]:
        plan = self._metrics_plan(ws, measured)["fonts"]
        return {int(i): p for i, p in plan.items() if p["status"] == "change"}

    def _line_waiting(self, ws: Workspace) -> dict[int, built.LineHeight]:
        """The line height of the fonts it changes, with what writes it."""
        # Once: a write that runs changes the files meanwhile, and then they are not measured.
        measured = self._metrics_current(ws) if self._metrics_measured else None
        plans = self._line_changes(ws, measured) if measured is not None else {}
        if measured is None or not plans:
            return {}
        options = self._metrics_options
        groups = metrics.families(measured, options.single_family)
        return {
            i: built.LineHeight(
                plan,
                (
                    groups[plan["family"]],
                    options,
                    dict(self._metrics_manual.get(plan["family"], {})),
                ),
            )
            for i, plan in plans.items()
        }

    # Variable fonts: the axis names and the named instances --------------------------------------

    def _vf_from_file(self, ws: Workspace) -> dict[str, vf_edits.FamilyEdits]:
        """
        The changes of ``axis_names.json`` (the lock is held): they start each group of
        families, and its groups chosen by hand are kept.
        """
        try:
            read = vf_files.read_axis_names(ws.folder)
        except vf_files.FileProblem as e:
            self._add_log("warning", str(e))
            return {}
        for problem in read.problems:
            self._add_log("warning", problem)
        fonts = [(i, vf, ws.fonts[i].file) for i, vf in self._vf_fonts(ws)]
        groups = [(g, of) for g in read.groups for of in vf_edits.resolved(g.families, fonts)]
        self._vf_chosen = [of for g, of in groups if g.chosen]
        keys = self._vf_keys(ws)
        out: dict[str, vf_edits.FamilyEdits] = {}
        for group, families in groups:
            for family in families:
                key = keys.get(family, family)
                if key not in out and group.axes:
                    out[key] = vf_edits.FamilyEdits(axes=copy.deepcopy(group.axes))
        return out

    def _vf_keys(self, ws: Workspace) -> dict[str, str]:
        """The group of each family of the variable fonts, by its first family (lock held)."""
        return vf_edits.group_keys(self._vf_fonts(ws), self._vf_chosen)

    def _vf_fonts(self, ws: Workspace) -> list[tuple[int, vf_names.VariableFont]]:
        """The variable fonts of the folder, read again when their file changed (lock held)."""
        found: list[tuple[int, vf_names.VariableFont]] = []
        writing = self._info_job is not None and not self._info_job.finished
        for i, entry in enumerate(ws.fonts):
            if not entry.variable:
                continue
            kept = self._vf_read.get(entry.path)
            if not writing:
                stamp = _stamp(entry.path)
                if kept is None or kept[0] != stamp:
                    try:
                        with TTFont(entry.path, lazy=True) as font:
                            kept = (stamp, vf_names.read(font))
                    except (TTLibError, OSError, AssertionError, KeyError):
                        continue
                    self._vf_read[entry.path] = kept
            if kept is not None:
                found.append((i, kept[1]))
        return vf_edits.told_apart([(i, vf, ws.fonts[i].file) for i, vf in found], self._vf_chosen)

    def _vf_waiting(self, ws: Workspace) -> dict[int, list[vf_edits.Change]]:
        """The variable fonts a write would change, with what it changes (lock held)."""
        found: dict[int, list[vf_edits.Change]] = {}
        keys = self._vf_keys(ws)
        for i, vf in self._vf_fonts(ws):
            edits = self._vf_edits.get(keys[vf.id])
            if edits is not None and (said := vf_edits.changes(vf, edits)):
                found[i] = said
        return found

    def _vf_edits_of(self, ws: Workspace, font_id: int) -> vf_edits.FamilyEdits | None:
        family = next((vf.id for i, vf in self._vf_fonts(ws) if i == font_id), None)
        edits = self._vf_edits.get(self._vf_keys(ws)[family]) if family is not None else None
        return copy.deepcopy(edits) if edits is not None else None

    def _vf_written(
        self, ws: Workspace, font_ids: set[int], again: list[tuple[str, str]] | None = None
    ) -> list[tuple[str, str]]:
        """
        A write put the changes into these fonts (lock held): of their families only what no
        table keeps stays (the roles, the classes), in ``axis_names.json`` too. A group whose name
        the write changed takes its new one there. The groups renamed, (old, new); ``again``:
        those of a write made again, whose fonts are read already.
        """
        renamed = again if again is not None else self._vf_renamed(ws, font_ids)
        for old, new in renamed:
            if old in self._vf_edits and new not in self._vf_edits:
                self._vf_edits[new] = self._vf_edits.pop(old)
            self._vf_chosen = [[new if f == old else f for f in g] for g in self._vf_chosen]
        keys = self._vf_keys(ws)
        families = {keys[vf.id] for i, vf in self._vf_fonts(ws) if i in font_ids}
        for family in families:
            if family in self._vf_edits:
                self._vf_edits[family] = vf_edits.kept_in_file(self._vf_edits[family])
        self._vf_save_file(ws, families, renamed)
        self._static_renamed(ws, renamed)
        return renamed

    def _vf_renamed(self, ws: Workspace, font_ids: set[int]) -> list[tuple[str, str]]:
        """
        Reads again the variable fonts written (lock held): the names of groups that changed with
        them, (old, new). Also of fonts not written: the axes leave the name of a group when the
        other fonts of its family took another one.
        """
        before = self._vf_fonts(ws)
        for i, _ in before:
            if i in font_ids:
                path = ws.fonts[i].path
                try:
                    with TTFont(path, lazy=True) as font:
                        self._vf_read[path] = (_stamp(path), vf_names.read(font))
                except (TTLibError, OSError, AssertionError, KeyError):
                    continue
        after = vf_edits.told_apart(
            [(i, self._vf_read[ws.fonts[i].path][1], ws.fonts[i].file) for i, _ in before]
        )
        names: dict[str, list[str]] = {}
        for (i, was), (_, now) in zip(before, after, strict=True):
            file = vf_edits.SEP + ws.fonts[i].file
            names.setdefault(was.id, []).append(now.id + (file if was.id.endswith(file) else ""))
        return [(old, new[0]) for old, new in names.items() if old not in new]

    def _vf_save_file(
        self,
        ws: Workspace,
        families: set[str],
        renamed: list[tuple[str, str]],
        chosen: bool = False,
    ) -> None:
        """
        ``axis_names.json`` with the roles and the classes of the groups written (``families``:
        their first families), and the groups chosen by hand when they changed (``chosen``).
        """
        folder = ws.folder
        try:
            read = vf_files.read_axis_names(folder)
        except vf_files.FileProblem as e:
            self._add_log("warning", f"{e}: the roles and classes of the axes were not saved")
            return
        for old, new in renamed:
            try:
                vf_files.rename_family(read.groups, old, new)
            except vf_files.FamilyConflict as e:
                self._add_log("warning", str(e))
        changed = bool(renamed) or chosen
        if chosen:
            _vf_put_chosen(read.groups, self._vf_chosen)
        keys = self._vf_keys(ws)
        for family in families:
            kept = self._vf_edits.get(family)
            axes = vf_edits.kept_in_file(kept).axes if kept is not None else {}
            members = [family] + [f for f, k in keys.items() if k == family and f != family]
            group = next((g for f in members if (g := vf_files.group_of(read.groups, f))), None)
            if group is None and axes:
                read.groups.append(vf_files.AxisNamesGroup(members, axes))
                changed = True
            elif group is not None and (group.axes != axes or set(members) - set(group.families)):
                for other in read.groups:
                    if other is not group:
                        other.families = [f for f in other.families if f not in members]
                read.groups = [g for g in read.groups if g.families]
                group.families = list(dict.fromkeys(group.families + members))
                group.axes = axes
                changed = True
        if changed:
            try:
                vf_files.write_axis_names(folder, read)
            except OSError as e:
                self._add_log("error", f"{vf_files.AXIS_NAMES} not saved: {e}")

    def variable_state(self) -> Json:
        """The variable fonts of the folder by family: the axes, their names, the instances."""
        with self._lock:
            ws = self._require()
            groups = vf_edits.families(self._vf_fonts(ws), self._vf_chosen)
            whole = self._vf_whole(ws)
            return {
                "families": [
                    {
                        **vf_edits.family_json(
                            fonts, self._vf_edits.get(family, vf_edits.FamilyEdits()), family
                        ),
                        "design": whole[fonts[0][1].id][0],
                    }
                    for family, fonts in groups.items()
                ],
            }

    def variable_edit(self, family: str, change: Json) -> Json:
        """
        Change what waits for a family (one step of Undo): ``change`` has a ``kind``

        * ``name`` (``tag``, ``value``, ``name``): the name of a value;
        * ``names`` (``names``: a list of ``tag``, ``value`` and ``name``, ``cls`` or both): of
          several, in one step;
        * ``elidable`` and ``removed`` (``tag``, ``value``, ``on``);
        * ``class`` (``tag``, ``value``, ``cls``): of a custom weight or width axis;
        * ``role`` (``tag``, ``role``) and ``move`` (``tag``, ``by``: -1 or 1, its word in the
          names);
        * ``add`` (``at``: a list of locations): new named instances;
        * ``instance`` (``at``, ``fvar``: ``remove``, ``rename`` or None, which takes back an
          instance added), and ``rename`` (``at``: a list of locations), several in one step.
        """
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            groups = vf_edits.families(self._vf_fonts(ws), self._vf_chosen)
            if family not in groups:
                raise ValueError(f"No variable font of the family {family}.")
            first = vf_edits.upright_first(groups[family], family)[0][1]
            before = self._vf_now()
            edits = self._vf_edits.setdefault(family, vf_edits.FamilyEdits())
            title = _vf_change(first, edits, change)
            if edits.empty():
                del self._vf_edits[family]
            self._vf_step(f"{title} ({family})", before)
        return self.variable_state()

    # Variable fonts: the static fonts ------------------------------------------------------------

    def _static_from_file(self, ws: Workspace) -> None:
        """
        What ``instances.json`` keeps of the folder (the lock is held), with the names its groups
        have now.
        """
        try:
            self._static = vf_files.read_instances(ws.folder)
        except vf_files.FileProblem as e:
            self._static_locked = True
            self._add_log("warning", str(e))
            return
        for problem in self._static.problems:
            self._add_log("warning", problem)
        read = self._vf_fonts(ws)
        fonts = [(i, vf, ws.fonts[i].file) for i, vf in read]
        tags = {vf.id: set(vf_edits.tags_of(vf)) for _, vf in read}
        groups = []
        for g in self._static.groups:
            named = vf_edits.resolved(g.families, fonts)
            for families in named:
                own = copy.deepcopy(g)
                own.families = families
                if len(named) > 1:
                    # Each group takes what is about its own axes.
                    axes = tags.get(families[0], set())
                    own.instances = [e for e in own.instances if set(e.at) == axes]
                    own.limits = {t: v for t, v in own.limits.items() if t in axes}
                groups.append(own)
        self._static.groups = groups

    def _static_save(self, ws: Workspace) -> None:
        if self._static_locked:
            return
        try:
            vf_files.write_instances(ws.folder, self._static)
        except OSError as e:
            self._add_log("error", f"{vf_files.INSTANCES} not saved: {e}")

    def _static_renamed(self, ws: Workspace, renamed: list[tuple[str, str]]) -> None:
        """The variable fonts of a family have another one now: their instances follow it."""
        changed = False
        for old, new in renamed:
            try:
                changed |= vf_files.rename_family(self._static.groups, old, new)
            except vf_files.FamilyConflict as e:
                self._add_log("warning", str(e))
        if changed:
            self._static_save(ws)

    def _static_group(self, families: list[str]) -> vf_files.InstancesGroup:
        """What is exported of a group of families (lock held); a new one is not added."""
        for family in families:
            group = vf_files.group_of(self._static.groups, family)
            if group is not None:
                return group
        return vf_files.InstancesGroup(families=list(families))

    def _static_groups(
        self, ws: Workspace
    ) -> dict[
        str,
        tuple[
            list[tuple[int, vf_names.VariableFont]],
            vf_edits.FamilyEdits,
            vf_files.InstancesGroup,
        ],
    ]:
        """The groups of variable fonts with what names them and what is exported (lock held)."""
        found = {}
        for key, fonts in vf_edits.families(self._vf_fonts(ws), self._vf_chosen).items():
            members = list(dict.fromkeys([key] + [vf.id for _, vf in fonts]))
            edits = self._vf_edits.get(key, vf_edits.FamilyEdits())
            found[key] = (vf_edits.upright_first(fonts, key), edits, self._static_group(members))
        return found

    def instancer_state(self, output_dir: str | None = None, overwrite: bool = True) -> Json:
        """
        The groups of variable fonts of the folder with their instances and the static fonts each
        one becomes: their names, their files in ``output_dir`` (``static`` in the open folder)
        and what keeps them from being exported.
        """
        with self._lock:
            ws = self._require()
            out = Path(output_dir).expanduser().resolve() if output_dir else ws.folder / "static"
            groups = []
            whole = self._vf_whole(ws)
            # The groups are exported one at a time: two of them can have files of the same name.
            files: dict[tuple[str, str], list[Json]] = {}
            for key, (fonts, edits, group) in self._static_groups(ws).items():
                shown = static_fonts.group_json(fonts, edits, group, key)
                for i in shown["instances"]:
                    for o in i["outputs"]:
                        path = static_fonts.out_path(
                            o["file"], ws.fonts[o["id"]].outlines, out, overwrite
                        )
                        o["path"], o["exists"], o["clash"] = str(path), path.exists(), False
                        if i["export"] and not i["missing"]:
                            files.setdefault((key, str(path).lower()), []).append(o)
                groups.append(
                    {
                        **vf_edits.family_json(fonts, edits, key),
                        "design": whole[fonts[0][1].id][0],
                        "static": shown,
                    }
                )
            for same in files.values():
                for o in same if len(same) > 1 else ():
                    o["clash"] = True
            return {
                "groups": groups,
                "options": static_fonts.options_of(self._static.options),
                **self._instancer_job(),
            }

    def _instancer_job(self, kind: str = "static") -> Json:
        job = self._convert_job
        return {
            "job": job.progress() if job is not None and job.kind == kind else None,
            "report": self._export_reports.get(kind),
            "undo": self._writes.undo_title,
            "redo": self._writes.redo_title,
        }

    def instancer_job(self) -> Json:
        """How far the export is, and its report: asked often while it runs."""
        with self._lock:
            return self._instancer_job()

    def instancer_edit(self, family: str, change: Json) -> None:
        """
        Change what is exported of a group of families (see :func:`static.change` and
        :func:`limited.change`): one step of Undo, with those of the named instances.
        """
        with self._lock:
            ws = self._require()
            self._check_convert_idle()
            groups = self._static_groups(ws)
            if family not in groups:
                raise ValueError(f"No variable font of the family {family}.")
            before = self._vf_now()
            fonts, edits, group = groups[family]
            if change["kind"] in ("limit", "limited_name"):
                title = limited_fonts.change(group, fonts[0][1], change)
            else:
                listed = static_fonts.instances(fonts, edits, group)
                title = static_fonts.change(group, listed, change)
            self._static_keep(ws, group, [vf.id for _, vf in fonts])
            self._vf_step(f"{title} ({family})", before)

    def variable_put(
        self, family: str, at: list[dict[str, float]], on: bool, listed: bool = True
    ) -> None:
        """
        Puts instances in the variable fonts of a group at the next Write, or takes them out (one
        step of Undo): out of the fonts they are still in the list, to be exported, unless not
        ``listed``.
        """
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            self._check_convert_idle()
            groups = self._static_groups(ws)
            if family not in groups:
                raise ValueError(f"No variable font of the family {family}.")
            before = self._vf_now()
            fonts, _, group = groups[family]
            edits = self._vf_edits.setdefault(family, vf_edits.FamilyEdits())
            for raw in at:
                title = static_fonts.put(fonts, edits, group, raw, on, listed)
            if edits.empty():
                del self._vf_edits[family]
            self._static_keep(ws, group, [vf.id for _, vf in fonts])
            if len(at) > 1:
                title = title.replace("an instance", f"{len(at)} instances")
            self._vf_step(f"{title} ({family})", before)

    def _static_keep(
        self, ws: Workspace, group: vf_files.InstancesGroup, members: list[str]
    ) -> None:
        """Keeps what is exported of a group, the only one of its families (lock held)."""
        if not any(g is group for g in self._static.groups):
            self._static.groups.append(group)
        group.families = list(dict.fromkeys(group.families + members))
        for other in self._static.groups:
            if other is not group:
                other.families = [f for f in other.families if f not in members]
        self._static.groups = [g for g in self._static.groups if g.families]
        self._static_save(ws)

    def instancer_set_option(self, name: str, value: Any) -> None:
        """An option of the export (``overlaps``: ``keep`` or ``remove``)."""
        with self._lock:
            ws = self._require()
            if name != "overlaps" or value not in static_fonts.OVERLAPS:
                raise ValueError(f"Unknown option: {name} {value}")
            self._static.options[name] = value
            self._static_save(ws)

    def instancer_run(
        self,
        output_dir: str | None = None,
        overwrite: bool = True,
        reorder_tables: bool = True,
        stamp: bool = False,
        families: list[str] | None = None,
        only: Json | None = None,
    ) -> Json:
        """
        Make the static fonts of the instances chosen (of ``families``, or of all), one at a
        time, as new files in ``output_dir``. The variable fonts are never changed; the files
        written over are one step of Undo, as those of the Converter.
        """
        with self._lock:
            ws = self._require()
            self._check_convert_idle()
            if self._unsaved()["writing"]:
                raise RuntimeError("Wait for the fonts to be written.")
            out = Path(output_dir).expanduser().resolve() if output_dir else ws.folder / "static"
            options = static_fonts.options_of(self._static.options)
            wanted: list[tuple[FontFile, static_fonts.Output]] = []
            for key, (fonts, edits, group) in self._static_groups(ws).items():
                if families is not None and key not in families:
                    continue
                for i in static_fonts.instances(fonts, edits, group):
                    if i.export if only is None else static_fonts.same_location(i.at, only):
                        wanted += [
                            (ws.fonts[o.font_id], o)
                            for o in static_fonts.outputs(fonts, edits, group, key, i.at)
                        ]
            if not wanted:
                raise ValueError("No instance chosen.")
            waits = next((o for _, o in wanted if not o.names.complete), None)
            if waits is not None:
                raise ValueError(
                    "; ".join(waits.names.problems) or "An instance has a value without a name."
                )

            def make(data: bytes, output: static_fonts.Output) -> Font:
                return static_fonts.make(data, output, options, stamp)

            self._export(ws, "static", wanted, out, overwrite, reorder_tables, make)
            return self._instancer_job()

    def _export[O: (static_fonts.Output, limited_fonts.Output)](
        self,
        ws: Workspace,
        kind: Literal["static", "limited"],
        wanted: list[tuple[FontFile, O]],
        out: Path,
        overwrite: bool,
        reorder_tables: bool,
        make: Callable[[bytes, O], Font],
    ) -> None:
        """
        Make new fonts from the variable ones, one at a time, in a job (lock held): the static
        fonts and the limited variable ones.
        """
        what = "static font" if kind == "static" else "variable font"
        paths = [
            static_fonts.out_path(o.file, entry.outlines, out, overwrite) for entry, o in wanted
        ]
        names_made = [str(path).lower() for path in paths]
        twin = next(
            (p for p, n in zip(paths, names_made, strict=True) if names_made.count(n) > 1), None
        )
        if twin is not None:
            raise ValueError(f"Two {what}s would have the same name: {twin.name}")
        # A limited font made before can be written over, but never one they are made from.
        sources = ws.fonts if kind == "static" else [entry for entry, _ in wanted]
        taken = {f.path.resolve() for f in sources if f.variable}
        for path in paths:
            if path.resolve() in taken:
                raise ValueError(
                    f"{path.name} is a variable font of the folder: choose another folder."
                )
        # One variable font after the other: its file is read once.
        wanted.sort(key=lambda w: w[1].font_id)
        read: dict[Path, bytes] = {}
        replaced: dict[Path, bytes] = {}

        def work(item: tuple[FontFile, O]) -> Json:
            entry, output = item
            result: Json = {"id": output.font_id, "file": output.file, "messages": []}
            try:
                if entry.path not in read:
                    read.clear()
                    read[entry.path] = entry.path.read_bytes()
                font = make(read[entry.path], output)
                jobs.step("Saving…")
                path = static_fonts.out_path(output.file, entry.outlines, out, overwrite)
                path.parent.mkdir(parents=True, exist_ok=True)
                before = _bytes_of(path) if path.exists() else None
                font.save(path, reorder_tables=reorder_tables)
                if before is not None:
                    replaced[path] = before
                result |= {
                    "status": "converted",
                    "out_files": [str(path)],
                    "sizes": [len(read[entry.path]), path.stat().st_size],
                }
            except Exception as e:  # noqa: BLE001 - reported for the font
                result |= {"status": "failed", "messages": [f"{e or type(e).__name__}"]}
            with self._lock:
                if self._workspace is ws:
                    if result["status"] == "converted":
                        self._add_log("info", f"Exported {result['out_files'][0]}")
                    else:
                        self._add_log(
                            "error", f"Not exported {output.file}: {result['messages'][0]}"
                        )
            return result

        def done(job: Job) -> None:
            read.clear()
            self._converted(job, ws, kind, None, replaced)

        self._export_reports.pop(kind, None)
        self._add_log("info", f"Export {len(wanted)} {what}(s) to {out}")
        self._convert_job = Job(kind, wanted, work, done, name=lambda w: w[1].title).start()

    def limited_state(self, output_dir: str | None = None, overwrite: bool = True) -> Json:
        """
        The groups of variable fonts of the folder with what the limited ones keep of their axes,
        and what each font becomes in ``output_dir`` (``variable`` in the open folder).
        """
        with self._lock:
            ws = self._require()
            out = Path(output_dir).expanduser().resolve() if output_dir else ws.folder / "variable"
            groups = []
            for key, (fonts, edits, group) in self._static_groups(ws).items():
                shown = limited_fonts.group_json(fonts, edits, group, key)
                for o in shown["outputs"]:
                    path = static_fonts.out_path(
                        o["file"], ws.fonts[o["id"]].outlines, out, overwrite
                    )
                    o["path"], o["exists"] = str(path), path.exists()
                groups.append(
                    {
                        **vf_edits.family_json(fonts, edits, key),
                        "design": self._vf_whole(ws)[fonts[0][1].id][0],
                        "limited": shown,
                    }
                )
            return {"groups": groups, **self._instancer_job("limited")}

    def limited_job(self) -> Json:
        """How far the export of the limited variable fonts is, and its report."""
        with self._lock:
            return self._instancer_job("limited")

    def limited_run(
        self,
        font_ids: list[int],
        output_dir: str | None = None,
        overwrite: bool = True,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Make the limited variable fonts of ``font_ids``, those of which something changes, as new
        files in ``output_dir``; the variable fonts are never changed.
        """
        with self._lock:
            ws = self._require()
            self._check_convert_idle()
            if self._unsaved()["writing"]:
                raise RuntimeError("Wait for the fonts to be written.")
            out = Path(output_dir).expanduser().resolve() if output_dir else ws.folder / "variable"
            wanted: list[tuple[FontFile, limited_fonts.Output]] = []
            edits_of: dict[int, vf_edits.FamilyEdits] = {}
            for key, (fonts, edits, group) in self._static_groups(ws).items():
                for o in limited_fonts.outputs(fonts, edits, group, key):
                    if o.font_id in font_ids and o.limits:
                        wanted.append((ws.fonts[o.font_id], o))
                        edits_of[o.font_id] = copy.deepcopy(edits)
            if not wanted:
                raise ValueError("Nothing changes in these fonts: limit an axis first.")
            for _, o in wanted:
                if o.missing or o.problems:
                    raise ValueError("; ".join(o.problems) or "The new default has no name.")

            def make(data: bytes, output: limited_fonts.Output) -> Font:
                return limited_fonts.make(data, output, edits_of[output.font_id], stamp)

            self._export(ws, "limited", wanted, out, overwrite, reorder_tables, make)
            return self._instancer_job("limited")

    def instancer_travel(self, back: bool) -> Json:
        """Undo or Redo of the last write over the fonts: here, the files an export replaced."""
        with self._lock:
            self._writes_travel(back=back, tool="convert")
            return self._instancer_job()

    def variable_join(self, family: str, other: str) -> Json:
        """
        Puts the families of ``other`` in the group of ``family`` (one step of Undo, kept in
        ``axis_names.json``): their fonts take the same named instances and axis names. The two
        need the same axes, and the changes of only one of them can wait.
        """
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            groups = vf_edits.families(self._vf_fonts(ws), self._vf_chosen)
            if family not in groups or other not in groups or family == other:
                raise ValueError(f"No other group of variable fonts named {other}.")
            first, second = groups[family][0][1], groups[other][0][1]
            if vf_edits.tags_of(first) != vf_edits.tags_of(second):
                raise ValueError(
                    f"{other} has other axes ({', '.join(vf_edits.tags_of(second))}):"
                    " only fonts with the same axes can share their named instances."
                )
            mine, theirs = self._vf_edits.get(family), self._vf_edits.get(other)
            if mine is not None and theirs is not None and mine != theirs:
                raise ValueError(
                    f"Both {family} and {other} have changes that wait: write them, or take back"
                    " those of one, before joining them."
                )
            before = self._vf_now()
            members = _vf_members(groups, family) + _vf_members(groups, other)
            self._vf_chosen = [g for g in self._vf_chosen if not set(g) & set(members)]
            self._vf_chosen.append(members)
            joined = mine if mine is not None else theirs
            self._vf_edits.pop(other, None)
            if joined is not None:
                self._vf_edits[family] = joined
            self._vf_step(f"Join {other} with {family}", before)
        return self.variable_state()

    def variable_separate(self, family: str) -> Json:
        """
        Each family of a group in a group of its own (one step of Undo, kept in
        ``axis_names.json``), with a copy of the changes that wait.
        """
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            groups = vf_edits.families(self._vf_fonts(ws), self._vf_chosen)
            members = _vf_members(groups, family) if family in groups else []
            if len(members) < 2:
                raise ValueError(f"{family} is a family alone.")
            before = self._vf_now()
            self._vf_chosen = [g for g in self._vf_chosen if not set(g) & set(members)]
            self._vf_chosen += [[f] for f in members]
            edits = self._vf_edits.get(family)
            if edits is not None:
                for f in members[1:]:
                    self._vf_edits[f] = copy.deepcopy(edits)
            self._vf_step(f"Separate {', '.join(members)}", before)
        return self.variable_state()

    def _vf_whole(self, ws: Workspace) -> dict[str, tuple[str, str]]:
        """
        Of each variable font, by its name here: the group it is in when no file is worked on
        alone, and its name there (lock held).
        """
        fonts = self._vf_fonts(ws)
        alone = self._vf_alone(ws)
        kept = [g for g in self._vf_chosen if not set(g) & alone]
        whole = vf_edits.told_apart([(i, vf, ws.fonts[i].file) for i, vf in fonts], kept)
        keys = vf_edits.group_keys(whole, kept)
        return {
            vf.id: (keys[new.id], new.id) for (_, vf), (_, new) in zip(fonts, whole, strict=True)
        }

    def _vf_alone(self, ws: Workspace) -> set[str]:
        """The variable fonts worked on alone, by their names (lock held)."""
        return {
            vf.id for i, vf in self._vf_fonts(ws) if vf.id.endswith(vf_edits.SEP + ws.fonts[i].file)
        }

    def variable_alone(self, family: str) -> Json:
        """
        Each file of a group in a group of its own, with a copy of the changes that wait and of
        what is exported. It changes nothing of the fonts: no step of Undo.
        """
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            groups = self._static_groups(ws)
            if family not in groups or len(groups[family][0]) < 2:
                raise ValueError(f"{family} has one font.")
            fonts, edits, group = groups[family]
            members = {vf.id for _, vf in fonts}
            alone = [f"{vf.id}{vf_edits.SEP}{ws.fonts[i].file}" for i, vf in fonts]
            self._vf_chosen = [g for g in self._vf_chosen if not set(g) & members]
            self._vf_chosen += [[f] for f in alone]
            self._vf_edits.pop(family, None)
            for name in alone:
                if not edits.empty():
                    self._vf_edits[name] = copy.deepcopy(edits)
                own = copy.deepcopy(group)
                own.families = [name]
                self._static.groups.append(own)
            self._static_save(ws)
            self._vf_save_file(ws, set(), [], chosen=True)
        return self.variable_state()

    def variable_together(self, family: str) -> Json:
        """
        The files of a group worked on alone, in one group again (no step of Undo): only when
        what waits is the same in all of them.
        """
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            groups = self._static_groups(ws)
            now = self._vf_whole(ws)
            alone = self._vf_alone(ws)
            if family not in now:
                raise ValueError(f"No variable font named {family}.")
            key = now[family][0]
            members = [f for f in now if now[f][0] == key and f in alone]
            edits = [self._vf_edits.get(f, vf_edits.FamilyEdits()) for f in members]
            if any(e != edits[0] for e in edits[1:]):
                raise ValueError(
                    "The files have different changes that wait: write them, or take back those of"
                    " one, before working on them together."
                )
            group = copy.deepcopy(groups[family][2])
            self._vf_chosen = [g for g in self._vf_chosen if not set(g) & set(members)]
            for f in members:
                self._vf_edits.pop(f, None)
            if not edits[0].empty():
                self._vf_edits[key] = edits[0]
            self._static.groups = [
                g for g in self._static.groups if not set(g.families) & {*members, key}
            ]
            group.families = list(dict.fromkeys(now[f][1] for f in members))
            self._static.groups.append(group)
            self._static_save(ws)
            self._vf_save_file(ws, set(), [], chosen=True)
        return self.variable_state()

    def _vf_now(self) -> "_VariableState":
        return (
            copy.deepcopy(self._vf_edits),
            copy.deepcopy(self._vf_chosen),
            copy.deepcopy(self._static.groups),
        )

    def _vf_step(self, title: str, before: "_VariableState") -> None:
        """
        A change of Variable fonts, of the fonts or of what is exported, made (lock held): one
        step of Undo, if it changed something.
        """
        if self._vf_now() == before:
            return
        self._vf_undo.append((title, self._step_made("instances"), before))
        del self._vf_undo[:-UNDO_LIMIT]
        self._vf_redo.clear()
        if self._vf_chosen != before[1] and self._workspace is not None:
            self._vf_save_file(self._workspace, set(), [], chosen=True)

    def pending(self) -> Json:
        """
        What a write would do, by part: ``edits`` (the values changed by hand), ``names`` (the
        names built, once Names was opened) and ``line`` (the line height, once the families are
        measured), each with its fonts and whether something was changed in it (``touched``); what
        Undo and Redo do next, and how far the write that runs is.
        """
        naming = self._naming
        rows = naming.changing() if naming is not None else {}
        collisions = naming.collisions() if naming is not None else []
        waits = self._built_waiting()
        similar = naming.similar() if naming is not None else []
        with self._lock:
            ws = self._require()
            by_path = {f.path.resolve(): i for i, f in enumerate(ws.fonts)}
            names = sorted(by_path[p] for p in rows if p in by_path)
            edits = [
                i
                for i, e in sorted(self._info_edits.items())
                if e
                and i < len(ws.fonts)
                # Over a value built, one typed as the font has it changes something.
                and (i in waits or not self._info_unchanged(i, ws.fonts[i].path))
            ]
            line = sorted(self._pending_line(ws))
            variable = sorted(self._vf_waiting(ws))
            undo, redo = self._last_step(True), self._last_step(False)
            job = self._info_job
            return {
                "parts": {
                    "edits": {"fonts": edits, "touched": bool(edits)},
                    "names": {
                        "fonts": names,
                        "touched": bool(naming is not None and naming.steps()[0]),
                    },
                    "line": {"fonts": line, "touched": bool(self._metrics_undo)},
                    "instances": {"fonts": variable, "touched": bool(self._vf_undo)},
                    "stems": {
                        "fonts": sorted(self._stems_edits),
                        "touched": bool(self._stems_edits),
                    },
                },
                "stems_wrong": self._stems_wrong(ws, self._stems_edits),
                "collisions": collisions,
                "similar": similar,
                "measured": self._metrics_current(ws) is not None,
                "undo": undo[2] if undo else self._write_step(back=True),
                "redo": redo[2] if redo else self._write_step(back=False),
                "job": job.progress() if job is not None else None,
                "report": self._info_report,
                "last_write": self._info_last_write,
            }

    def pending_travel(self, back: bool = True) -> Json:
        """
        Undo or Redo the last change, whatever page it was made in; with none left, the last
        write over the fonts.
        """
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            step = self._last_step(back)
            naming = self._naming
            if step is None:
                self._writes_travel(back, tool="info")
            elif step[0] == "line":
                source, target = self._metrics_undo, self._metrics_redo
                if not back:
                    source, target = target, source
                title, at, options, manual = source.pop()
                target.append((title, at, *self._metrics_now()))
                self._metrics_options, self._metrics_manual = options, manual
            elif step[0] == "instances":
                vf_source, vf_target = self._vf_undo, self._vf_redo
                if not back:
                    vf_source, vf_target = vf_target, vf_source
                title, at, (edits, chosen, exported) = vf_source.pop()
                vf_target.append((title, at, self._vf_now()))
                self._vf_edits = edits
                if chosen != self._vf_chosen:
                    self._vf_chosen = chosen
                    self._vf_save_file(ws, set(), [], chosen=True)
                if exported != self._static.groups:
                    self._static.groups = exported
                    self._static_save(ws)
            elif step[0] == "stems":
                stems_source, stems_target = self._stems_undo, self._stems_redo
                if not back:
                    stems_source, stems_target = stems_target, stems_source
                title, at, chosen_stems = stems_source.pop()
                stems_target.append((title, at, dict(self._stems_edits)))
                self._stems_edits = chosen_stems
        if step is not None and step[0] == "info":
            source_info = (self._info_undo, self._info_redo)
            self._info_travel("OS/2", *(source_info if back else source_info[::-1]), "Nothing.")
        elif step is not None and step[0] == "names" and naming is not None:
            naming.travel(back)
        return self.pending()

    def pending_review(self) -> list[Json]:
        """What each font gets from a write: a line for each value, by part, now and after."""
        for tab in info.TABS:
            self.info_state(tab)
        naming = self._naming
        rows = naming.changing() if naming is not None else {}
        commands = [c for c in self.info_changes() if c["kind"] == "command" and not c.get("keys")]
        found: list[Json] = []
        with self._lock:
            ws = self._require()
            line = self._pending_line(ws)
            variable = self._vf_waiting(ws)
            for i, entry in enumerate(ws.fonts):
                lines: list[Json] = []

                def add(part: str, label: str, old: Any, new: Any, lines: Any = lines) -> None:
                    lines.append({"part": part, "label": label, "old": old, "new": new})

                if i in line:
                    now, after = line[i]["current"], line[i]["metrics"]
                    for key, label in LINE_LABELS.items():
                        if now[key] != after[key]:
                            add("line", label, now[key], after[key])
                    if not line[i]["use_typo_metrics"]:
                        add("line", "Use typo metrics", False, True)
                if i in variable:
                    for what, now, after in variable[i]:
                        add("instances", what, now, after)
                row = rows.get(entry.path.resolve())
                if row is not None:
                    if row["old"] != row["new"]:
                        add("names", "Full name", row["old"], row["new"])
                    for change in row["changes"]:
                        add("names", change, None, None)
                if self._info_edits.get(i):
                    for tab, columns in info.TABS.items():
                        kept, seen = self._info_now.get((i, tab)), self._info_after.get((i, tab))
                        if kept is None or seen is None or not seen[1]["values"]:
                            continue
                        old, new = kept[1]["values"], seen[1]["values"]
                        if tab in info.RECORD_TABS:
                            for name_id, n in name_records.main_names(old, new).items():
                                if n["string"] != n["after"]:
                                    label = name_records.NAME_IDS.get(int(name_id), "Name")
                                    add("edits", f"{label} (ID {name_id})", n["string"], n["after"])
                            continue
                        for column in columns:
                            if old.get(column.key) != new.get(column.key):
                                add("edits", column.name, old.get(column.key), new.get(column.key))
                    for c in commands:
                        if i in c["fonts"]:
                            add("edits", c["title"], None, None)
                if (work := self._stems_edits.get(i)) is not None:
                    for label, now, after in work.lines():
                        add("stems", label, now, after)
                    if work.choice.hint:
                        add("stems", "Glyphs hinted again", None, None)
                if lines:
                    found.append({"id": i, "file": entry.file, "lines": lines})
        return found

    def pending_write(
        self,
        parts: list[str],
        font_ids: list[int] | None = None,
        output_dir: str | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Write the parts chosen (:data:`waiting.PARTS`) into the fonts, all of them or only
        ``font_ids``, in a thread: each font is saved once, over the original or in
        ``output_dir``, and the write is one step of Undo. A part that is left out keeps waiting.
        """
        if not parts or set(parts) - set(waiting.PARTS):
            raise ValueError("Choose what to write.")
        naming = self._naming
        rows: dict[Path, tuple[Any, Any]] = {}
        if "names" in parts and naming is not None:
            if collisions := naming.collisions():
                raise ValueError("Nothing was written: " + "; ".join(collisions))
            naming.save()
            rows = naming.rows_to_write()
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            if self._fix_job is not None and not self._fix_job.finished:
                raise RuntimeError("Wait for the running check or fix to finish.")
            self._check_convert_idle()
            self._check_metrics_idle()
            line = self._line_waiting(ws) if "line" in parts else {}
            variable = self._vf_waiting(ws) if "instances" in parts else {}
            chosen = range(len(ws.fonts)) if font_ids is None else sorted(set(font_ids))
            items: list[tuple[int, FontFile, waiting.FontWork]] = []
            for i in chosen:
                if not 0 <= i < len(ws.fonts):
                    continue
                work = waiting.FontWork()
                if i in line:
                    work.line = line[i].work
                work.names = rows.get(ws.fonts[i].path.resolve())
                if i in variable:
                    work.instances = self._vf_edits_of(ws, i)
                if "edits" in parts and self._info_edits.get(i):
                    work.edits = copy.deepcopy(self._info_edits[i])
                if "stems" in parts:
                    work.stems = self._stems_edits.get(i)
                if work != waiting.FontWork():
                    items.append((i, ws.fonts[i], work))
            if not items:
                raise ValueError("Nothing to write: no font changes.")
            wrong = self._stems_wrong(ws, {i: w.stems for i, _, w in items if w.stems})
            if wrong:
                raise ValueError("Nothing was written: " + "; ".join(w["text"] for w in wrong))
            folder = ws.folder
            before = _PendingWrite(
                info=_InfoWrite(
                    before=self._info_by_path(ws),
                    undo=copy.deepcopy(self._info_undo),
                    last_write=self._info_last_write,
                ),
                names=naming.steps()[0] if naming is not None and "names" in parts else None,
                line=list(self._metrics_undo) if "line" in parts else None,
                instances=(list(self._vf_undo), self._vf_now()) if "instances" in parts else None,
                stems=(list(self._stems_undo), self._stems_by_path(ws))
                if "stems" in parts
                else None,
            )

            def do(item: tuple[int, FontFile, waiting.FontWork]) -> Json:
                font_id, entry, work = item
                out = Path(output_dir).expanduser() if output_dir else None
                if out is not None:
                    out = out / Path(entry.file).parent
                save = SaveOptions(output_dir=out, overwrite=True, reorder_tables=reorder_tables)
                original = None if out else _bytes_of(entry.path)
                result = {
                    "id": font_id,
                    "file": entry.file,
                    "edits": work.edits is not None,
                    "stems": work.stems is not None,
                    **waiting.write_font(entry.path, work, save, stamp),
                }
                if original is not None and result["status"] == "saved":
                    result["before"] = original
                return result

            def done(job: Job) -> None:
                self._pending_written(job, folder, output_dir or None, before)

            self._info_report = None
            self._add_log("info", f"Writing {len(items)} font(s)")
            self._info_job = Job("write", items, do, done, name=_file_of).start()
        return self.pending()

    def _pending_written(
        self, job: Job, folder: Path, output_dir: str | None, before: "_PendingWrite"
    ) -> None:
        by_status = {
            s: [r for r in job.results if r["status"] == s]
            for s in ("saved", "unchanged", "failed")
        }
        saved, failed = by_status["saved"], by_status["failed"]
        with self._lock:
            if job is not self._info_job:
                return
            self._info_report = {
                **{status: len(found) for status, found in by_status.items()},
                "cancelled": job.cancelled,
                "overwrite": output_dir is None,
            }
            last = {**self._info_report, "at": time.time(), "copies": output_dir}
            self._info_last_write = last
            for r in saved:
                self._add_log("info", f"Saved {r['out_file']}")
            for r in failed:
                self._add_log("error", f"Not saved {r['file']}: {'; '.join(r['messages'][-1:])}")
            self._add_log(
                "error" if failed else "info",
                f"Fonts written: {len(saved)} saved, {len(by_status['unchanged'])} unchanged, "
                f"{len(failed)} failed" + (", stopped" if job.cancelled else ""),
            )
            ws = self._workspace
            if output_dir is not None or ws is None or ws.folder != folder:
                return
            if not saved and not by_status["unchanged"]:
                return
            # Written: the changes are done, and Undo can't go back to them one by one.
            for r in saved + by_status["unchanged"]:
                if r["edits"]:
                    self._info_edits.pop(r["id"], None)
                    self._info_changed(r["id"])
                if r["stems"]:
                    self._stems_edits.pop(r["id"], None)
            self._info_undo, self._info_redo = [], []
            if before.stems is not None:
                self._stems_undo, self._stems_redo = [], []
            if before.line is not None:
                self._metrics_undo, self._metrics_redo = [], []
            if before.names is not None and self._naming is not None:
                self._naming.put_steps([])
            if before.instances is not None:
                self._vf_undo, self._vf_redo = [], []
                before.vf_renamed = self._vf_written(
                    ws, {r["id"] for r in saved + by_status["unchanged"]}
                )
            before.info.after = self._info_by_path(ws)
            before.info.written = last
            self._writes_record(ws, "Write", saved, before)
            self._fonts_rewritten(ws, {r["id"]: ws.fonts[r["id"]].path for r in saved})

    def info_undo(self, tab: str) -> Json:
        """
        Take back the last edit, whatever it was: a value, a recalculation, a command, Reset.
        With no edit to take back, the last write over the fonts (of any tool) is taken back: the
        edits a write of Fonts wrote wait again.
        """
        with self._lock:
            write = not self._info_undo and bool(self._writes.undo)
            if write:
                self._check_info_idle()
                self._writes_travel(back=True, tool="info")
        if write:
            return self.info_state(tab)
        return self._info_travel(tab, self._info_undo, self._info_redo, "Nothing to undo.")

    def info_redo(self, tab: str) -> Json:
        """Make again the edit, or the write, that Undo took back."""
        with self._lock:
            write = not self._info_redo and bool(self._writes.redo)
            if write:
                self._check_info_idle()
                self._writes_travel(back=False, tool="info")
        if write:
            return self.info_state(tab)
        return self._info_travel(tab, self._info_redo, self._info_undo, "Nothing to redo.")

    def _write_step(self, back: bool) -> Json | None:
        """The write that Undo (or Redo) of Fonts takes back when no edit is left to."""
        steps = self._writes.undo if back else self._writes.redo
        if not steps:
            return None
        return {"kind": "write", "title": steps[-1].title, "fonts": len(steps[-1].fonts)}

    def _info_travel(
        self,
        tab: str,
        source: list[tuple[Json, dict[int, FontEdits]]],
        target: list[tuple[Json, dict[int, FontEdits]]],
        nothing: str,
    ) -> Json:
        with self._lock:
            self._require()
            self._check_info_idle()
            if not source:
                raise ValueError(nothing)
            what, edits = source.pop()
            target.append((what, copy.deepcopy(self._info_edits)))
            for i in set(self._info_edits) | set(edits):
                if self._info_edits.get(i) != edits.get(i):
                    if i in edits:
                        self._info_edits[i] = edits[i]
                    else:
                        del self._info_edits[i]
                    self._info_changed(i)
        return self.info_state(tab)

    def _info_step(self, what: Json, before: dict[int, FontEdits]) -> None:
        """
        An edit was made (``what``; the lock is held): Undo goes back to the edits ``before``
        it. An edit that left everything as it was is not a step.
        """
        if before == self._info_edits:
            return
        self._info_undo.append(({**what, "at": self._step_made("info")}, before))
        del self._info_undo[:-UNDO_LIMIT]
        self._info_redo.clear()

    def info_reset(self, tab: str, font_ids: list[int] | None = None) -> Json:
        """Drop the edits of the fonts (all of them when ``font_ids`` is empty)."""
        with self._lock:
            self._require()
            self._check_info_idle()
            before = copy.deepcopy(self._info_edits)
            ids = [i for i in (font_ids or list(self._info_edits)) if i in self._info_edits]
            for i in ids:
                del self._info_edits[i]
                self._info_changed(i)
            self._info_step({"kind": "reset", "fonts": len(ids)}, before)
        return self.info_state(tab)

    def info_write(
        self,
        tab: str,
        output_dir: str | None = None,
        reorder_tables: bool = True,
        stamp: bool = False,
    ) -> Json:
        """
        Write the edits to the fonts, in a thread: over the originals, or in ``output_dir``
        (keeping the subfolders). A font that the edits would not change is not saved. With
        ``reorder_tables``, the tables are saved in the order the OpenType specification
        recommends; with ``stamp``, the saved fonts get the current time as ``head.modified``.
        """
        with self._lock:
            ws = self._require()
            self._check_info_idle()
            if self._fix_job is not None and not self._fix_job.finished:
                raise RuntimeError("Wait for the running check or fix to finish.")
            if self._naming is not None and self._naming.progress()["progress"] is not None:
                raise RuntimeError("Wait for the names to be written.")
            self._check_convert_idle()
            self._check_metrics_idle()
            fonts: list[tuple[int, FontFile, FontEdits]] = []
            skipped: list[int] = []
            for i, e in sorted(self._info_edits.items()):
                if not e or i >= len(ws.fonts):
                    continue
                if self._info_unchanged(i, ws.fonts[i].path):
                    skipped.append(i)
                else:
                    fonts.append((i, ws.fonts[i], copy.deepcopy(e)))
            if not fonts:
                raise ValueError("Nothing to write: the edits change no font.")
            folder = ws.folder

            def work(item: tuple[int, FontFile, FontEdits]) -> Json:
                font_id, entry, edits = item
                out = Path(output_dir).expanduser() if output_dir else None
                if out is not None:
                    out = out / Path(entry.file).parent
                options = SaveOptions(output_dir=out, overwrite=True, reorder_tables=reorder_tables)
                original = None if out else _bytes_of(entry.path)
                result = {
                    "id": font_id,
                    "file": entry.file,
                    **info.write_font(entry.path, edits, options, stamp),
                }
                if original is not None and result["status"] == "saved":
                    result["before"] = original
                return result

            # What Undo of this write goes back to: the edits that wait, and their own steps.
            edits_before = _InfoWrite(
                before=self._info_by_path(ws),
                undo=copy.deepcopy(self._info_undo),
                last_write=self._info_last_write,
            )

            def done(job: Job) -> None:
                self._info_written(job, folder, output_dir or None, skipped, edits_before)

            self._info_report = None
            self._add_log("info", f"Fonts: writing {len(fonts)} font(s)")
            self._info_job = Job("write", fonts, work, done).start()
        return self.info_state(tab)

    def info_cancel(self, tab: str = "OS/2") -> Json:
        """Stop the running recalculation or write after the font it is working on."""
        with self._lock:
            if self._info_job is not None:
                self._info_job.cancel()
        return self.info_state(tab)

    def _check_info_idle(self) -> None:
        if self._features_writing():
            raise RuntimeError("Wait for the features to be changed.")
        if self._info_job is not None and not self._info_job.finished:
            raise RuntimeError("Wait for the fonts to be written or recalculated.")

    def _info_unchanged(self, font_id: int, path: Path) -> bool:
        """
        Whether a preview shows that writing leaves the font as it is: commands that undo each
        other, or that find nothing to do. Such a font is not written.
        """
        stamp = _stamp(path)
        return any(
            not preview["modified"]
            for key, (when, preview) in self._info_after.items()
            if key[0] == font_id and when == stamp
        )

    def _info_changed(self, font_id: int) -> None:
        """The edits of a font changed: its previews are made again."""
        for key in [k for k in self._info_after if k[0] == font_id]:
            del self._info_after[key]
        if font_id in self._info_edits and not self._info_edits[font_id]:
            del self._info_edits[font_id]

    def _info_recalculated(self, job: Job, ws: Workspace, op_id: str, options: Json) -> None:
        # A value set by hand gives way to the recalculation.
        by_hand = [c for c in info.COLUMNS.values() if c.recalc == op_id and c.op]
        with self._lock:
            if job is not self._info_job or self._workspace is not ws or job.cancelled:
                return
            changed = 0
            before = copy.deepcopy(self._info_edits)
            for r in job.results:
                if "error" in r:
                    self._add_log("warning", f"Not recalculated in {r['file']}: {r['error']}")
                    continue
                edits = self._info_edits.setdefault(r["id"], FontEdits())
                for column in by_hand:
                    params = edits.params.get(column.op or "", {})
                    params.pop(column.param or "", None)
                    if not params:
                        edits.params.pop(column.op or "", None)
                if r["after"] == r["before"]:
                    edits.drop_recalc(op_id)
                else:
                    edits.set_recalc(op_id, r["after"], options)
                    changed += 1
                self._info_changed(r["id"])
            title = info.RECALCS[op_id].title
            self._info_step({"kind": "recalc", "title": title, "fonts": changed}, before)
            if options:
                flags = {p["name"]: p["flag"] for p in info.recalc_json(op_id)["params"]}
                title += " (" + " ".join(f"{flags[k]} {v}" for k, v in options.items()) + ")"
            self._add_log(
                "info", f"Recalculated {title}: changes in {changed} of {len(job.results)} fonts"
            )
            self._info_report = {
                "title": info.RECALCS[op_id].title,
                "changed": changed,
                "total": len(job.results),
                "failed": sum(1 for r in job.results if "error" in r),
            }

    def _info_by_path(self, ws: Workspace) -> dict[Path, FontEdits]:
        """A copy of the edits that wait, by the file of their font."""
        return {
            ws.fonts[i].path: copy.deepcopy(e)
            for i, e in self._info_edits.items()
            if e and i < len(ws.fonts)
        }

    def _info_write_travelled(self, ws: Workspace, write: "_InfoWrite", back: bool) -> None:
        """
        A write of Fonts was taken back, or made again (the lock is held): the edits it wrote
        wait again, with their steps of Undo, or are done again. Edits made since stay: then
        only the fonts without any get theirs back, and the steps of the edits start over.
        """
        by_path = {f.path: i for i, f in enumerate(ws.fonts)}
        now = self._info_by_path(ws)
        source, target = (write.after, write.before) if back else (write.before, write.after)
        if now == source:
            edits = {by_path[p]: copy.deepcopy(e) for p, e in target.items() if p in by_path}
            self._info_undo = copy.deepcopy(write.undo) if back else []
        elif back:
            edits = dict(self._info_edits)
            for path, e in write.before.items():
                if path in by_path and not edits.get(by_path[path]):
                    edits[by_path[path]] = copy.deepcopy(e)
            self._info_undo = []
        else:
            # Edits made since the write was taken back: they wait, over the fonts written.
            return
        self._info_redo = []
        differ = [
            i for i in set(self._info_edits) | set(edits) if self._info_edits.get(i) != edits.get(i)
        ]
        self._info_edits = edits
        for i in differ:
            self._info_changed(i)
        self._info_last_write = write.last_write if back else write.written
        self._info_report = None

    def _info_written(
        self,
        job: Job,
        folder: Path,
        output_dir: str | None,
        skipped: list[int],
        wait: "_InfoWrite",
    ) -> None:
        overwrite = output_dir is None
        saved = [r for r in job.results if r["status"] == "saved"]
        failed = [r for r in job.results if r["status"] == "failed"]
        unchanged = [r["id"] for r in job.results if r["status"] == "unchanged"]
        if not job.cancelled:
            # Not written because their edits change nothing.
            unchanged += skipped
        with self._lock:
            if job is not self._info_job:
                return
            self._info_report = {
                "saved": len(saved),
                "unchanged": len(unchanged),
                "failed": len(failed),
                "cancelled": job.cancelled,
                "overwrite": overwrite,
            }
            self._info_last_write = {**self._info_report, "at": time.time(), "copies": output_dir}
            for r in saved:
                self._add_log("info", f"Saved {r['out_file']}")
            for r in failed:
                self._add_log("error", f"Not saved {r['file']}: {'; '.join(r['messages'][-1:])}")
            summary = (
                f"Fonts written: {len(saved)} saved, {self._info_report['unchanged']} unchanged, "
                f"{len(failed)} failed" + (", stopped" if job.cancelled else "")
            )
            self._add_log("error" if failed else "info", summary)
            ws = self._workspace
            if not overwrite or ws is None or ws.folder != folder:
                return
            # Written (or nothing to write): the edits are done, and Undo can't go back to them.
            for font_id in [r["id"] for r in saved] + unchanged:
                self._info_edits.pop(font_id, None)
                self._info_changed(font_id)
            self._info_undo, self._info_redo = [], []
            changed = {r["id"]: ws.fonts[r["id"]].path for r in saved}
            wait.after = self._info_by_path(ws)
            wait.written = self._info_last_write
            self._writes_record(ws, "Fonts: edits", saved, wait)
            # Read again even if the time and size of the file look the same (a write within the
            # tick of the file clock that keeps the size).
            for key in [k for k in self._info_now if k[0] in changed]:
                del self._info_now[key]
        # The fonts changed: the other tools read them again.
        entries: dict[int, FontFile] = {}
        for font_id, path in changed.items():
            try:
                entries[font_id] = read_font_file(path, folder)
            except (TTLibError, OSError, AssertionError, KeyError):
                continue
        with self._lock:
            if self._workspace is not ws:
                return
            for font_id, entry in entries.items():
                ws.fonts[font_id] = entry
            if changed:
                self._fix_fonts_changed(changed)
                if self._naming is not None:
                    self._naming.fonts_changed()

    # Specimen --------------------------------------------------------------------------------

    def specimen_state(self) -> Json:
        """The families of the folder, where Export saves, and what the specimens can have."""
        with self._lock:
            ws = self._require()
            return {
                "families": specimen.families(ws),
                "sections": list(specimen.SECTIONS),
                "folder": str(ws.folder / specimen.EXPORT_DIR),
                "pdf": specimen.typst_available(),
                "languages": specimen.hyperglot_available(),
                "exporting": self._specimen_exporting,
            }

    def _specimen_fonts(self, family: str, font_ids: list[int] | None = None) -> list[FontFile]:
        ws = self._require()
        group = next((g for g in specimen.families(ws) if g["name"] == family), None)
        if group is None:
            raise ValueError(f"No family {family} in the folder")
        ids = [i for i in group["fonts"] if font_ids is None or i in font_ids]
        return [ws.fonts[i] for i in ids]

    def specimen_preview(self, family: str, build: bool = True) -> Json:
        """
        The address of the preview of a family (all its fonts): the page Export saves, built
        the first time and again when its fonts change. With ``build`` off, only a page built
        before and still current (``url`` None otherwise): the page builds it when asked.
        """
        with self._lock:
            fonts = self._specimen_fonts(family)
            if self._specimen is None:
                self._specimen = specimen.Previews()
            previews = self._specimen
        # Built outside the lock: the other tools stay free meanwhile.
        return {"url": previews.page(family, fonts, build)}

    def open_link(self, url: str) -> Json:
        """Open a page of the documentation (the Help menu) in the browser of the system."""
        if not url.startswith(HELP_LINKS):
            raise ValueError("Not a page of the documentation")
        import webbrowser

        webbrowser.open(url)
        return {"ok": True}

    def specimen_open(self, url: str) -> Json:
        """Open the preview in the browser of the system."""
        if not url.startswith("http://127.0.0.1:"):
            raise ValueError("Not a page of the preview")
        import webbrowser

        webbrowser.open(url)
        return {"ok": True}

    def specimen_export(self, family: str, font_ids: list[int], folder: str, options: Json) -> Json:
        """
        Save the specimen of the chosen fonts of a family in ``folder``/<family>, or one per font
        in ``folder``/<file name>: the web page, the PDF or both (and a ZIP). Says what it saved
        in the log.
        """
        with self._lock:
            if self._specimen_exporting:
                raise RuntimeError("An export is running")
            fonts = self._specimen_fonts(family, font_ids)
            self._specimen_exporting = True
        out = Path(folder).expanduser()
        export_options = specimen.ExportOptions.of(options)
        logs: list[tuple[str, str]] = []
        try:
            saved = specimen.export(
                family,
                fonts,
                out,
                export_options,
                lambda level, text: logs.append((level, text)),
            )
        except Exception as e:
            with self._lock:
                self._specimen_exporting = False
                self._add_log("error", f"Specimen of {family} not saved: {e}")
            raise
        with self._lock:
            self._specimen_exporting = False
            for path in saved:
                self._add_log("info", f"Saved {path}")
            for level, text in logs:
                if level.upper() == "WARNING":
                    self._add_log("warning", text)
            return {
                "saved": [str(p) for p in saved],
                "folder": str(out if export_options.per_font else out / specimen.safe_name(family)),
            }

    def specimen_exported(self, folder: str) -> Json:
        """
        The specimens exported in ``folder`` from fonts of the open folder, each with whether its
        fonts changed since (``outdated``): Update makes those again.
        """
        with self._lock:
            ws = self._require()
            items = specimen.exported(ws, Path(folder).expanduser())
            return {
                "folder": folder,
                "specimens": [
                    {
                        "name": item.name,
                        "family": item.family,
                        "per_font": item.per_font,
                        "fonts": item.fonts,
                        "outdated": item.outdated,
                    }
                    for item in items
                ],
            }

    def specimen_update(self, folder: str, names: list[str] | None = None) -> Json:
        """
        Make again the specimens of ``folder`` whose fonts changed (all, or those named), with
        the options each was exported with. Says what it saved in the log.
        """
        with self._lock:
            if self._specimen_exporting:
                raise RuntimeError("An export is running")
            ws = self._require()
            self._specimen_exporting = True
        out = Path(folder).expanduser()
        logs: list[tuple[str, str]] = []
        try:
            done, saved = specimen.update(
                ws, out, names, lambda level, text: logs.append((level, text))
            )
        except Exception as e:
            with self._lock:
                self._specimen_exporting = False
                self._add_log("error", f"Specimens of {out} not updated: {e}")
            raise
        with self._lock:
            self._specimen_exporting = False
            for path in saved:
                self._add_log("info", f"Saved {path}")
            for level, text in logs:
                if level.upper() == "WARNING":
                    self._add_log("warning", text)
            outcome = (
                f"{len(done)} specimen{'' if len(done) == 1 else 's'} updated"
                if done
                else "Nothing to update"
            )
            return {"updated": done, "saved": [str(p) for p in saved], "outcome": outcome}

    # Log -------------------------------------------------------------------------------------

    def log(self) -> list[Json]:
        """The log alone: the page reads it while a job runs, so that it grows font by font."""
        with self._lock:
            return list(self._log)

    def clear_log(self) -> Json:
        with self._lock:
            self._log.clear()
            return self._snapshot()

    # Snapshot --------------------------------------------------------------------------------

    def snapshot(self) -> Json:
        with self._lock:
            return self._snapshot()

    def _snapshot(self) -> Json:
        ws = self._workspace
        return {
            "version": __version__,
            "folder": None
            if ws is None
            else {
                "path": str(ws.folder),
                "name": ws.folder.name or str(ws.folder),
                "recursive": ws.recursive,
                "fonts": [
                    {
                        "id": i,
                        "file": f.file,
                        "outlines": f.outlines,
                        "flavor": f.flavor,
                        "variable": f.variable,
                        "format": f.format,
                        "family": f.family,
                        "style": f.style,
                        "weight": f.weight,
                        "width": f.width,
                        "version": f.version,
                        "glyphs": f.glyphs,
                        "upm": f.upm,
                        "hinting": f.hinting,
                    }
                    for i, f in enumerate(ws.fonts)
                ],
                "collections": [
                    {
                        "id": -(i + 1),
                        "file": c.file,
                        "format": c.format,
                        "family": c.family,
                        "styles": list(c.styles),
                        "count": len(c.ps_names),
                        "glyphs": c.glyphs,
                        "upm": c.upm,
                    }
                    for i, c in enumerate(ws.collections)
                ],
                "families": len({f.family for f in ws.fonts}),
                "fixes_needed": self._fixes_needed(),
                "errors": list(ws.errors),
            },
            "log": list(self._log),
        }

    def _fixes_needed(self) -> int | None:
        """How many problems the last check found in at least one font."""
        if self._fix_results is None:
            return None
        needed = {
            op_id
            for report in self._fix_results.values()
            for op_id, r in report.items()
            if r["status"] in ("needed", "hand")
        }
        return len(needed)

    def _require(self) -> Workspace:
        if self._workspace is None:
            raise RuntimeError("No folder is open.")
        return self._workspace

    def _add_log(self, level: Level, text: str) -> None:
        self._log.append(
            {"time": datetime.now().strftime("%H:%M:%S"), "level": level, "text": text}
        )
        del self._log[:-LOG_LIMIT]


def _vf_change(vf: vf_names.VariableFont, edits: vf_edits.FamilyEdits, change: Json) -> str:
    """Make a change of :meth:`Api.variable_edit` in ``edits``; what it did, in words."""
    kind = change.get("kind")
    tag = str(change.get("tag", ""))
    axis = vf.axis(tag) if tag else None
    if kind in ("name", "elidable", "removed", "class"):
        if axis is None:
            raise ValueError(f"The fonts have no axis {tag}.")
        value = float(change["value"])
        axis_edit = edits.axes.setdefault(tag, vf_names.AxisEdit())
        old = next((e for e in axis_edit.values if vf_names.same(e.value, value)), None)
        new = old or vf_names.ValueEdit(value)
        if kind == "name":
            name = str(change.get("name") or "").strip()
            if not name:
                raise ValueError("A name can't be empty.")
            stat = axis.named(value)
            new = replace(new, name=None if stat is not None and stat.name == name else name)
            new = replace(new, removed=False)
            title = f"Name {axis.name} {value:g}: {name}"
        elif kind == "elidable":
            on = bool(change.get("on"))
            stat = axis.named(value)
            new = replace(new, elidable=None if stat is not None and stat.elidable == on else on)
            title = f"{'Leave out' if on else 'Keep'} {axis.name} {value:g} in the names"
        elif kind == "removed":
            on = bool(change.get("on"))
            new = replace(new, removed=on)
            title = f"{'Remove' if on else 'Keep'} the name of {axis.name} {value:g}"
        else:
            cls = change.get("cls")
            if cls is not None and not (isinstance(cls, int) and 1 <= cls <= 1000):
                raise ValueError("A class is a whole number from 1 to 1000.")
            new = replace(new, cls=cls)
            title = f"Class of {axis.name} {value:g}: {cls}"
        axis_edit.values = [e for e in axis_edit.values if e is not old]
        keeps = new.removed or new.name or new.elidable is not None or new.cls or new.linked
        if keeps:
            axis_edit.values.append(new)
        return title
    if kind == "names":
        # Several values at once, typed in one table: one step.
        named = [dict(n) for n in change.get("names", [])]
        if not named:
            raise ValueError("No name was typed.")
        titles = []
        for typed in named:
            if typed.get("name"):
                titles.append(_vf_change(vf, edits, {**typed, "kind": "name"}))
            if typed.get("cls") is not None:
                title = _vf_change(vf, edits, {**typed, "kind": "class"})
                if not typed.get("name"):
                    titles.append(title)
        if len(titles) == 1:
            return titles[0]
        what = "Name" if any(typed.get("name") for typed in named) else "Classes of"
        return f"{what} {len(named)} values"
    if kind == "role":
        if axis is None:
            raise ValueError(f"The fonts have no axis {tag}.")
        role = change.get("role")
        if role not in vf_names.ROLES:
            raise ValueError(f"{role!r} is no role.")
        axis_edit = edits.axes.setdefault(tag, vf_names.AxisEdit())
        axis_edit.role = None if role == axis.role else role
        return f"{axis.name} in the names as {role}"
    if kind == "move":
        if axis is None:
            raise ValueError(f"The fonts have no axis {tag}.")
        merged = vf_names.with_edits(vf, edits.axes)
        order = [a.tag for a in sorted(merged, key=vf_edits._rank)]
        k = order.index(tag)
        j = k + (1 if int(change.get("by", 1)) > 0 else -1)
        if not 0 <= j < len(order):
            raise ValueError("The word is already at that end.")
        order[k], order[j] = order[j], order[k]
        for n, t in enumerate(order):
            stat_axis = vf.axis(t)
            axis_edit = edits.axes.setdefault(t, vf_names.AxisEdit())
            axis_edit.order = None if stat_axis is not None and stat_axis.order == n else n
        return f"Move the word of {axis.name}"
    if kind == "add":
        # The names typed in the same dialog, for values that had none: one step with the instances.
        for named in change.get("names", []):
            _vf_change(vf, edits, {"kind": "name", **dict(named)})
        added = 0
        for raw in change.get("at", []):
            at = vf.location({str(t): float(v) for t, v in dict(raw).items()})
            for a in vf.axes:
                if not a.minimum <= at[a.tag] <= a.maximum:
                    raise ValueError(
                        f"{a.name} {at[a.tag]:g} is out of {a.minimum:g}–{a.maximum:g}."
                    )
            has = any(vf_edits.same_location(vf.location(i.at), at) for i in vf.instances)
            if has or edits.entry(at) is not None:
                continue
            edits.instances.append(vf_files.InstanceEntry(at=at, fvar="add"))
            added += 1
        if not added:
            raise ValueError("The fonts already have these named instances.")
        return f"Add {added} named instance{'s' if added > 1 else ''}"
    if kind == "place":
        # An added named instance moved, in the table: one that waits, never one of the fonts.
        at = vf.location({str(t): float(v) for t, v in dict(change["at"]).items()})
        to = vf.location({str(t): float(v) for t, v in dict(change["to"]).items()})
        entry = edits.entry(at)
        if entry is None or entry.fvar != "add":
            raise ValueError("Only a named instance added here can be moved.")
        for a in vf.axes:
            if not a.minimum <= to[a.tag] <= a.maximum:
                raise ValueError(f"{a.name} {to[a.tag]:g} is out of {a.minimum:g}–{a.maximum:g}.")
        other = edits.entry(to)
        has = any(vf_edits.same_location(vf.location(i.at), to) for i in vf.instances)
        if has or (other is not None and other is not entry):
            raise ValueError("There is a named instance there already.")
        entry.at = to
        return "Move the named instance to " + ", ".join(f"{t} {v:g}" for t, v in to.items())
    if kind == "instance":
        at = vf.location({str(t): float(v) for t, v in dict(change["at"]).items()})
        fvar = change.get("fvar")
        if fvar not in (None, "remove", "rename"):
            raise ValueError(f"{fvar!r} is no change of a named instance.")
        entry = edits.entry(at)
        has = any(vf_edits.same_location(vf.location(i.at), at) for i in vf.instances)
        if entry is not None:
            edits.instances.remove(entry)
        if fvar is not None and has:
            edits.instances.append(vf_files.InstanceEntry(at=at, fvar=fvar))
        where = ", ".join(f"{t} {v:g}" for t, v in at.items())
        if fvar == "remove":
            return f"Remove the named instance at {where}"
        if fvar == "rename":
            return f"Rename the named instance at {where} from the axis names"
        return f"Take back the change of the named instance at {where}"
    if kind == "rename":
        places = [dict(at) for at in change.get("at", [])]
        for at in places:
            _vf_change(vf, edits, {"kind": "instance", "at": at, "fvar": "rename"})
        return f"Rename {len(places)} named instance{'s' if len(places) != 1 else ''}"
    raise ValueError(f"{kind!r} is no change.")


def _file_of(item: tuple[Any, ...]) -> str:
    """How the progress of a job names its item, ``(font_id, entry, ...)``: the font's file."""
    entry: FontFile | CollectionFile = item[1]
    return Path(entry.file).name


@dataclass
class _InfoWrite:
    """What a write of Fonts keeps with its step of Undo: the edits before it and after it."""

    #: The edits that waited, by the file of their font, and their own steps of Undo.
    before: dict[Path, FontEdits]
    undo: list[tuple[Json, dict[int, FontEdits]]]
    #: The footer's last write, before this one.
    last_write: Json | None
    #: The edits left when the write ended (the fonts that failed), and the footer's line.
    after: dict[Path, FontEdits] = field(default_factory=dict)
    written: Json | None = None


#: A change of the line height: what it did, its number, the options and the values by hand before.
_MetricsStep = tuple[str, int, metrics.Options, dict[str, dict[str, int | None]]]


#: What waits in Variable fonts: the changes of every group, the groups chosen by hand; and what
#: is exported of each.
_VariableState = tuple[
    dict[str, vf_edits.FamilyEdits], list[list[str]], list[vf_files.InstancesGroup]
]
#: A change of Variable fonts: what it did, its number, what waited before.
_VariableStep = tuple[str, int, _VariableState]

#: A step of Zones and stems: its words, its number and what was chosen before it.
_StemsStep = tuple[str, int, dict[int, stems.Work]]


def _vf_members(groups: Mapping[str, Sequence[tuple[int, Any]]], key: str) -> list[str]:
    """The families of a group, its first one first."""
    return list(dict.fromkeys([key] + [vf.id for _, vf in groups[key]]))


def _vf_put_chosen(groups: list[vf_files.AxisNamesGroup], chosen: list[list[str]]) -> None:
    """
    The groups of ``axis_names.json`` made as ``chosen`` says: the families of a group chosen
    leave the others, with the axes of the group they were in; those no longer chosen stay with
    their axes.
    """
    axes_of = {f: g.axes for g in groups for f in g.families}
    inside = {f for g in chosen for f in g}
    kept: list[vf_files.AxisNamesGroup] = []
    for g in groups:
        if g.chosen:
            kept += [vf_files.AxisNamesGroup([f], g.axes) for f in g.families if f not in inside]
            continue
        g.families = [f for f in g.families if f not in inside]
        if g.families:
            kept.append(g)
    for c in chosen:
        axes = next((axes_of[f] for f in c if axes_of.get(f)), {})
        kept.append(vf_files.AxisNamesGroup(list(c), copy.deepcopy(axes), chosen=True))
    groups[:] = kept


@dataclass
class _PendingWrite:
    """What a write of the changes of all the pages keeps with its step of Undo."""

    info: _InfoWrite
    #: The steps of Names and of the line height before it; ``None`` when they were not written.
    names: list[Any] | None
    line: list[_MetricsStep] | None
    #: The steps of Variable fonts and what waited there before it.
    instances: "tuple[list[_VariableStep], _VariableState] | None" = None
    #: The families the write renamed, (old, new): Undo gives the axis names their old name.
    vf_renamed: list[tuple[str, str]] = field(default_factory=list)
    #: The steps of Zones and stems and what was chosen before it, by file.
    stems: "tuple[list[_StemsStep], dict[Path, stems.Work]] | None" = None


@dataclass
class _NamingWrite:
    """What a write of Naming keeps with its step of Undo: the steps of the changes before it."""

    undo: list[Any]


def _step_json(step: tuple[Json, dict[int, FontEdits]]) -> Json:
    """What a step of the edits did, for the page (its number is only for the order of Undo)."""
    return {k: v for k, v in step[0].items() if k != "at"}


def _bytes_of(path: Path) -> bytes | None:
    """The file of a font before a tool writes over it, for Undo; ``None`` when it can't be read."""
    try:
        return path.read_bytes()
    except OSError:
        return None


def _stamp(path: Path) -> Stamp:
    try:
        st = path.stat()
    except OSError:
        return (0, -1)
    return (st.st_mtime_ns, st.st_size)


def _has_cff_names(entry: FontFile) -> bool:
    """A static PostScript font: its CFF table has names (CFF2, of variable fonts, has none)."""
    return entry.outlines == "PostScript" and not entry.variable


def _info_columns(tab: str) -> tuple[info.Column, ...]:
    if tab not in info.TABS:
        raise ValueError(f"Unknown tab: {tab}")
    return info.TABS[tab]


def _info_values_of(font: Font, tab: str) -> Json:
    """As :func:`_info_read`, of a font that is open."""
    try:
        return {"values": info.values_of(font, tab), "error": ""}
    except Exception as e:  # noqa: BLE001 - shown on the row of the font
        return {"values": {}, "error": f"The font can't be read: {e}"}


def _info_read(path: Path, tab: str) -> Json:
    try:
        return {"values": info.read_values(path, tab), "error": ""}
    except Exception as e:  # noqa: BLE001 - shown on the row of the font
        return {"values": {}, "error": f"The font can't be read: {e}"}


def _info_preview(path: Path, tab: str, edits: FontEdits) -> Json:
    try:
        after = info.preview(path, tab, edits)
    except Exception as e:  # noqa: BLE001 - shown on the row of the font
        # Writing shows the error: the font counts as one to write.
        return {"values": None, "messages": [], "error": str(e), "modified": True}
    return {
        "values": after.values,
        "messages": after.messages,
        "error": "",
        "modified": after.modified,
    }


def _info_with_built(
    path: Path, tab: str, row: Json, waits: built.Waits, edits: FontEdits | None
) -> Json:
    """The values of a tab after what waits in Line height and Build names, and after the edits."""
    if edits or built.needs_font(waits):
        values = built.preview(path, tab, waits, edits or FontEdits())
        if values is not None:
            return values
    return built.values_after(tab, row["after"] or row["values"], waits)


def _count(n: int) -> str:
    return f"{n} font{'' if n == 1 else 's'}"


def _fonts(workspace: Workspace) -> str:
    return _count(len(workspace.fonts))


def _source(font: FontFile) -> active_fonts.Source:
    return active_fonts.Source(font.path, font.family, font.style, font.format)


def _doubles(sources: list[active_fonts.Source]) -> Json | None:
    """
    What to choose from where some fonts are in several files: ``formats``, with how many of
    the fonts have each, and ``folders``, for each format, where a font has it in more than one.
    ``None``: nothing to choose, a font has at most two files alike in a folder.
    """
    formats: dict[str, int] = {}
    folders: dict[str, dict[str, int]] = {}
    count = 0
    for same in active_fonts.doubles(sources):
        places: dict[str, set[str]] = {}
        for s in same:
            places.setdefault(s.format, set()).add(str(s.path.parent))
        several = {form: p for form, p in places.items() if len(p) > 1}
        if len(places) == 1 and not several:
            continue
        count += 1
        for form in places:
            formats[form] = formats.get(form, 0) + 1
        for form, paths in several.items():
            for path in paths:
                here = folders.setdefault(form, {})
                here[path] = here.get(path, 0) + 1
    if not count:
        return None

    def most(counts: dict[str, int]) -> list[Json]:
        return [
            {"value": v, "count": n}
            for v, n in sorted(counts.items(), key=lambda x: (-x[1], len(x[0]), x[0]))
        ]

    return {
        "count": count,
        "formats": most(formats),
        "folders": {form: most(paths) for form, paths in folders.items()},
    }


def _full_names(font: active_fonts.Source) -> set[str]:
    """How the system can name the font in its list of the installed ones, in lower case."""
    family, style = font.family.lower(), font.style.lower()
    return {f"{family} {style}", family} if style == "regular" else {f"{family} {style}"}


def _rel(path: Path, folder: Path) -> str:
    """A path relative to the open folder, with forward slashes (as the table shows it)."""
    try:
        return path.relative_to(folder).as_posix()
    except ValueError:
        return str(path)
