"""
The Python side of the interface: every public method of :class:`Api` can be called from the
page (``window.pywebview.api.<name>(...)`` in the app window, ``POST /api/<name>`` in browser
mode) and returns plain JSON data.

The page keeps no state of the folder: after each change it gets a new :meth:`Api.snapshot`.
"""

import threading
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

from fontTools.ttLib import TTLibError
from foundrytools_cli.lib.batch import SaveOptions

from font_things import __version__
from font_things.details import font_details
from font_things.fix import Params, apply_fixes, bind_params, check_font, fix_catalog
from font_things.jobs import Job
from font_things.naming.api import NamingApi
from font_things.workspace import FontFile, Workspace, open_workspace, read_font_file

Json = dict[str, Any]
Level = Literal["info", "warning", "error"]

#: The entries the log keeps; the oldest go first.
LOG_LIMIT = 500

#: What the page of the Naming tool can call on :class:`~font_things.naming.api.NamingApi`.
NAMING_METHODS = frozenset(
    {
        "snapshot",
        "set_checked",
        "edit",
        "preview",
        "details",
        "recalc",
        "rebuild",
        "revert",
        "set_mapping",
        "reset_mapping",
        "set_options",
        "reset_options",
        "apply_family_names",
        "accept_family_proposal",
        "dismiss_family_names",
        "write",
        "progress",
    }
)


class Api:
    """The folder open in the window, the log, and the actions on them."""

    def __init__(
        self,
        folder: str | None = None,
        recursive: bool = False,
        folder_dialog: Callable[[], str | None] | None = None,
    ) -> None:
        self._initial = folder
        self._recursive = recursive
        self._folder_dialog = folder_dialog
        self._workspace: Workspace | None = None
        self._log: list[Json] = []
        self._lock = threading.Lock()
        # Fix tool: the parameters of the fixes, the last check (by font id), the running job and
        # the report of the last apply.
        self._fix_params: Params = bind_params({})
        self._fix_results: dict[int, dict[str, Json]] | None = None
        self._fix_stale = False
        self._fix_job: Job | None = None
        self._fix_report: Json | None = None
        # Naming tool: Font Naming Assistant on the open folder, opened when the tool is first used.
        self._naming: NamingApi | None = None

    # Folder ----------------------------------------------------------------------------------

    def initial(self) -> Json:
        """The folder given on the command line, if any, opened; else the start screen."""
        if self._initial:
            folder, self._initial = self._initial, None
            return self.open(folder, self._recursive)
        return self.snapshot()

    def pick_folder(self, recursive: bool = False) -> Json | None:
        """Ask for a fonts folder and open it; ``None`` when the dialog is cancelled."""
        folder = self._folder_dialog() if self._folder_dialog is not None else None
        return self.open(folder, recursive) if folder else None

    def open(self, folder: str, recursive: bool = False) -> Json:
        """Open a fonts folder: every tool works on its fonts. Nothing is written."""
        workspace = open_workspace(folder, recursive)
        with self._lock:
            self._reset_tools()
            self._workspace = workspace
            where = " and subfolders" if recursive else ""
            self._add_log("info", f"Opened {workspace.folder}{where}: {_fonts(workspace)}")
            for error in workspace.errors:
                self._add_log("warning", f"Not read: {error}")
            return self._snapshot()

    def reload(self) -> Json:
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
            self._fix_stale = self._fix_results is not None
            return self._fix_state()

    def fix_reset_params(self) -> Json:
        with self._lock:
            self._fix_params = bind_params({})
            self._fix_stale = self._fix_results is not None
            return self._fix_state()

    def fix_check(self) -> Json:
        """Check every font of the folder with every fix, in a thread (see :meth:`fix_state`)."""
        with self._lock:
            job = self._fix_job
            if job is not None and job.kind == "apply" and not job.finished:
                raise RuntimeError("Wait for the fix to finish.")
            self._start_check()
            return self._fix_state()

    def fix_apply(
        self,
        fixes: list[str],
        font_ids: list[int],
        output_dir: str | None = None,
        reorder_tables: bool = True,
    ) -> Json:
        """
        Run the fixes on the fonts, in a thread, and save each font that changed: over the
        original, or in ``output_dir`` (keeping the subfolders). The fonts that were overwritten
        are read and checked again; the results of the other fonts are kept.
        """
        with self._lock:
            ws = self._require()
            if self._fix_job is not None and not self._fix_job.finished:
                raise RuntimeError("Wait for the running check or fix to finish.")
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
                report = apply_fixes(entry.path, fixes, params, options)
                return {"id": font_id, "file": entry.file, **report}

            def done(job: Job) -> None:
                self._fix_applied(job, folder, overwrite=not output_dir)

            self._fix_report = None
            names = ", ".join(f.removeprefix("fix.") for f in fixes)
            self._add_log("info", f"Fix {names} on {len(fonts)} font(s)")
            self._fix_job = Job("apply", fonts, work, done).start()
            return self._fix_state()

    def fix_cancel(self) -> Json:
        """Stop the running check or fix after the font it is working on."""
        with self._lock:
            if self._fix_job is not None:
                self._fix_job.cancel()
            return self._fix_state()

    def pick_output_folder(self) -> str | None:
        return self._folder_dialog() if self._folder_dialog is not None else None

    def _start_check(self, font_ids: list[int] | None = None) -> None:
        """
        Check every font, or only ``font_ids`` when the last check is still valid for the others
        (same parameters): their results are kept.
        """
        ws = self._require()
        if self._fix_job is not None and self._fix_job.kind == "check":
            self._fix_job.cancel()
        params = self._fix_params
        partial = font_ids is not None and self._fix_results is not None and not self._fix_stale
        kept = dict(self._fix_results or {}) if partial else {}
        ids = font_ids if partial and font_ids is not None else range(len(ws.fonts))
        fonts = [(i, ws.fonts[i]) for i in ids]

        def work(item: tuple[int, FontFile]) -> Json:
            return {"id": item[0], "report": check_font(item[1].path, params)}

        def done(job: Job) -> None:
            with self._lock:
                if job is not self._fix_job or job.cancelled:
                    return
                self._fix_results = kept | {r["id"]: r["report"] for r in job.results}
                self._fix_stale = False

        self._fix_job = Job("check", fonts, work, done).start()

    def _fix_applied(self, job: Job, folder: Path, overwrite: bool) -> None:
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
                "fonts": job.results,
            }
            for r in saved:
                self._add_log("info", f"Saved {r['out_file']}")
            for r in failed:
                self._add_log("error", f"Not saved {r['file']}: {'; '.join(r['messages'][-1:])}")
            summary = f"Fix done: {len(saved)} saved, {len(failed)} failed"
            self._add_log("error" if failed else "info", summary)
            ws = self._workspace
            if not overwrite or not saved or ws is None or ws.folder != folder:
                return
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
            self._start_check(sorted(changed))

    def _reset_tools(self) -> None:
        self._naming = None
        if self._fix_job is not None:
            self._fix_job.cancel()
        self._fix_job = None
        self._fix_results = None
        self._fix_stale = False
        self._fix_report = None

    def _fix_state(self) -> Json:
        job = self._fix_job
        return {
            "catalog": fix_catalog(),
            "params": self._fix_params,
            "results": None
            if self._fix_results is None
            else {str(k): v for k, v in self._fix_results.items()},
            "stale": self._fix_stale,
            "job": job.progress() if job is not None else None,
            "report": self._fix_report,
        }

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
            return self._naming_write(naming, *args)
        return getattr(naming, method)(*args)

    def _naming_project(self) -> NamingApi:
        with self._lock:
            ws = self._require()
            key = (ws.folder, ws.recursive)
            if self._naming is not None and self._naming.opened == key:
                return self._naming
        # Opening reads every font: the other tools are not kept waiting meanwhile.
        naming = NamingApi(*key)
        with self._lock:
            if self._workspace is not ws:
                raise RuntimeError("The folder changed: try again.")
            if self._naming is None or self._naming.opened != key:
                self._naming = naming
            return self._naming

    def _naming_write(
        self, naming: NamingApi, output_dir: str | None = None, ids: list[int] | None = None
    ) -> Json:
        with self._lock:
            ws = self._require()
            if self._fix_job is not None and not self._fix_job.finished:
                raise RuntimeError("Wait for the running check or fix to finish.")
        result = naming.write(output_dir, ids)
        report = result["report"]
        saved = [f for f in report["fonts"] if f["status"] == "saved"]
        changed: dict[int, FontFile] = {}
        if not output_dir:
            # The fonts were overwritten: the other tools read them again.
            index = {entry.path.resolve(): i for i, entry in enumerate(ws.fonts)}
            for font in saved:
                font_id = index.get(Path(font["out_file"]).resolve())
                if font_id is None:
                    continue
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
                # Names, flags and classes changed: the last check of Fix no longer holds.
                self._fix_results = None
                self._fix_stale = False
                self._fix_report = None
        return result

    # Log -------------------------------------------------------------------------------------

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
                "families": len({f.family for f in ws.fonts}),
                "fixes_needed": self._fixes_needed(),
                "errors": list(ws.errors),
            },
            "log": list(self._log),
        }

    def _fixes_needed(self) -> int | None:
        """How many fixes the last check found needed for at least one font."""
        if self._fix_results is None:
            return None
        needed = {
            op_id
            for report in self._fix_results.values()
            for op_id, r in report.items()
            if r["status"] == "needed"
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


def _fonts(workspace: Workspace) -> str:
    n = len(workspace.fonts)
    return f"{n} font{'' if n == 1 else 's'}"
