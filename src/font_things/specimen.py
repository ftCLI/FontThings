"""
The Specimen tool: the web specimen of a family (``ftcli utils build-specimen``), shown in the app
as it will be published, and exported as a web page, a PDF or both.

The preview is the page that Export saves, built once per family in a folder of its own and
served on 127.0.0.1 (:class:`PreviewServer`): the fonts, the sample text, the sections and the
theme chosen in the panel change it through its address, without building it again.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import shutil
import tempfile
import threading
import zipfile
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from foundrytools_cli.lib.specimen import (
    DEFAULT_SAMPLE_TEXT,
    PdfSpecimenOptions,
    WebSpecimenOptions,
    build_pdf_specimen,
    build_web_specimen,
    hyperglot_available,
    typst_available,
)
from foundrytools_cli.lib.specimen.web import safe_name

from font_things.workspace import FontFile, Workspace

Json = dict[str, Any]
LogCallback = Callable[[str, str], None]

#: The sections of the web page, in its order (the ids its ``sections`` setting takes).
SECTIONS = ("tester", "styles", "waterfall", "text", "glyphs", "features", "languages", "info")
#: Where Export saves, in the open folder: the folder of ``ftcli utils build-specimen``.
EXPORT_DIR = Path("specimen")
_SETTINGS_KEY = '"settings":{'
#: What Export leaves in the folder of a specimen: its fonts and options, for Update.
RECORD = "specimen.json"


def families(ws: Workspace) -> list[Json]:
    """The families of the folder, in the order of their name, each with the ids of its fonts."""
    groups: dict[str, list[int]] = {}
    for i, font in enumerate(ws.fonts):
        groups.setdefault(font.family or Path(font.file).stem, []).append(i)
    return [{"name": name, "fonts": ids} for name, ids in sorted(groups.items())]


def _stamp(fonts: Sequence[FontFile]) -> str:
    """What a page depends on: the files, their size and when they changed."""
    digest = hashlib.sha256()
    for font in fonts:
        stat = font.path.stat()
        digest.update(f"{font.path}\0{stat.st_size}\0{stat.st_mtime_ns}\n".encode())
    return digest.hexdigest()[:16]


def _source(font: FontFile) -> str:
    """A font of a record: a hash of its path in the folder, so that the record names no file."""
    return hashlib.sha256(font.file.encode()).hexdigest()[:16]


def _record_stamp(fonts: Sequence[FontFile]) -> str:
    """As ``_stamp``, on the paths in the folder: the same wherever the folder is."""
    digest = hashlib.sha256()
    for font in sorted(fonts, key=lambda f: f.file):
        stat = font.path.stat()
        digest.update(f"{font.file}\0{stat.st_size}\0{stat.st_mtime_ns}\n".encode())
    return digest.hexdigest()[:16]


def write_record(out: Path, family: str, fonts: Sequence[FontFile], options: ExportOptions) -> None:
    """
    Leave in the folder of a specimen what it was made from: the fonts (hashes of their paths
    and one of their sizes and dates) and the options, so that ``exported`` can tell when the
    fonts changed and ``update`` can make it again. It names no font file and stays out of the
    ZIP.
    """
    record = {
        "version": 1,
        "family": family,
        "per_font": options.per_font,
        "sources": [_source(f) for f in fonts],
        "stamp": _record_stamp(fonts),
        "options": {
            "web": options.web,
            "pdf": options.pdf,
            "sections": list(options.sections),
            "sample_text": options.sample_text,
            "theme": options.theme,
            "glyph_view": options.glyph_view,
            "subset": options.subset,
            "obfuscate_names": options.obfuscate_names,
            "zip": options.zip,
        },
    }
    (out / RECORD).write_text(json.dumps(record, indent=1), encoding="utf-8")


@dataclass
class Exported:
    """A specimen Export left in a folder, and the fonts of the open folder it was made from."""

    name: str
    family: str
    per_font: bool
    fonts: list[int]
    outdated: bool
    options: Json


def exported(ws: Workspace, folder: Path) -> list[Exported]:
    """
    The specimens exported in ``folder`` from fonts of the open folder (their ``specimen.json``),
    each with whether its fonts changed since. A specimen whose fonts are no longer in the
    folder (renamed, moved) is made again from the fonts its family has now; one whose family
    is gone is left out.
    """
    out: list[Exported] = []
    if not folder.is_dir():
        return out
    groups = {g["name"]: g["fonts"] for g in families(ws)}
    for path in sorted(folder.glob(f"*/{RECORD}")):
        try:
            record = json.loads(path.read_text(encoding="utf-8"))
            family, sources = str(record["family"]), set(record["sources"])
            stamp, options = str(record["stamp"]), dict(record["options"])
            per_font = bool(record.get("per_font"))
        except (OSError, ValueError, KeyError, TypeError):
            continue
        ids = [i for i in groups.get(family, []) if _source(ws.fonts[i]) in sources]
        if not ids and not per_font:
            ids = list(groups.get(family, []))
        if not ids:
            continue
        try:
            outdated = _record_stamp([ws.fonts[i] for i in ids]) != stamp
        except OSError:
            continue
        out.append(Exported(path.parent.name, family, per_font, ids, outdated, options))
    return out


def update(
    ws: Workspace, folder: Path, names: Sequence[str] | None, on_log: LogCallback | None = None
) -> tuple[list[str], list[Path]]:
    """
    Make again, with the options they were exported with, the specimens of ``folder`` whose
    fonts changed: all of them, or those named.

    :return: The names of the specimens made again, and what was saved.
    """
    done: list[str] = []
    saved: list[Path] = []
    languages = hyperglot_available()
    for item in exported(ws, folder):
        if not item.outdated or (names is not None and item.name not in names):
            continue
        options = ExportOptions.of({**item.options, "per_font": item.per_font})
        if options.pdf and not typst_available():
            raise RuntimeError("The PDF needs Typst: install foundrytools-cli[specimen]")
        fonts = [ws.fonts[i] for i in item.fonts]
        saved += _export_one(item.name, item.family, fonts, folder, options, languages, on_log)
        done.append(item.name)
    return done, saved


def with_sections(page: str, sections: Sequence[str]) -> str:
    """
    The page, opening with only ``sections`` (in its order). The data of the page is JSON whose
    only ``"settings"`` key is the top one (a quote inside a string is escaped), so the sections
    go first in it.
    """
    chosen = [s for s in SECTIONS if s in sections]
    if list(chosen) == list(SECTIONS):
        return page
    if page.count(_SETTINGS_KEY) != 1:
        raise ValueError("The page has no settings to choose its sections")
    value = ",".join(f'"{s}"' for s in chosen)
    return page.replace(_SETTINGS_KEY, f'{_SETTINGS_KEY}"sections":[{value}],', 1)


# --------------------------------------------------------------------------- preview


class _Handler(SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        pass

    def end_headers(self) -> None:
        # The preview changes when the fonts do: never from the cache of the web view.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class PreviewServer:
    """
    The pages of the preview, in a temporary folder served on 127.0.0.1 (a port the system
    chooses), started with the first page. The folder goes when the app closes.
    """

    def __init__(self) -> None:
        self.root = Path(tempfile.mkdtemp(prefix="fontthings-specimen-"))
        self._server: ThreadingHTTPServer | None = None
        self._lock = threading.Lock()

    def url(self, page: Path) -> str:
        with self._lock:
            if self._server is None:
                root = str(self.root)

                def handler(*args: Any) -> _Handler:
                    return _Handler(*args, directory=root)

                self._server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
                threading.Thread(target=self._server.serve_forever, daemon=True).start()
            port = self._server.server_address[1]
        return f"http://127.0.0.1:{port}/{page.relative_to(self.root).as_posix()}"

    def close(self) -> None:
        with self._lock:
            if self._server is not None:
                self._server.shutdown()
                self._server.server_close()
                self._server = None
        shutil.rmtree(self.root, ignore_errors=True)


@dataclass
class Previews:
    """The pages built so far, by family and stamp of its fonts."""

    server: PreviewServer = field(default_factory=PreviewServer)
    pages: dict[tuple[str, str], Path] = field(default_factory=dict)
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def page(self, family: str, fonts: Sequence[FontFile], build: bool = True) -> str | None:
        """
        The address of the page of a family: built now, unless its fonts didn't change. With
        ``build`` off, only a page built before and still current, else ``None``: building takes
        a while, so it waits until it is asked for.
        """
        key = (family, _stamp(fonts))
        with self._lock:
            page = self.pages.get(key)
        if page is None or not page.is_file():
            if not build:
                return None
            folder = self.server.root / key[1]
            shutil.rmtree(folder, ignore_errors=True)
            page = build_web_specimen(
                [f.path for f in fonts],
                folder,
                WebSpecimenOptions(languages=hyperglot_available()),
            )
            with self._lock:
                self.pages[key] = page
        return self.server.url(page)

    def close(self) -> None:
        self.server.close()


# --------------------------------------------------------------------------- export


@dataclass
class ExportOptions:
    """
    What Export saves.

    :param web: The web page (``index.html`` and the fonts in WOFF2).
    :param pdf: The PDF.
    :param sections: The sections of the web page.
    :param sample_text: The sentence of the tester, the styles and the waterfall.
    :param theme: The theme the web page opens with.
    :param glyph_view: The outlines of the glyphs, for the glyph view of the web page.
    :param subset: Only the characters the web page shows, in its fonts.
    :param obfuscate_names: The names that identify the web fonts removed.
    :param zip: The folder also as a ZIP, next to it.
    :param per_font: One specimen per font (``--per-font``), each in a folder named after its
        file, instead of one for the family.
    """

    web: bool = True
    pdf: bool = False
    sections: Sequence[str] = SECTIONS
    sample_text: str = DEFAULT_SAMPLE_TEXT
    theme: str = "light"
    glyph_view: bool = True
    subset: bool = False
    obfuscate_names: bool = False
    zip: bool = False
    per_font: bool = False

    @classmethod
    def of(cls, values: Json) -> ExportOptions:
        known = {k: v for k, v in values.items() if k in cls.__dataclass_fields__}
        options = cls(**known)
        options.sample_text = options.sample_text.strip() or DEFAULT_SAMPLE_TEXT
        options.theme = "dark" if options.theme == "dark" else "light"
        return options


def export_groups(
    family: str, fonts: Sequence[FontFile], per_font: bool
) -> list[tuple[str, list[FontFile]]]:
    """The specimens Export makes: one for the family, or one per font named after its file."""
    if not per_font:
        return [(safe_name(family), list(fonts))]
    used: dict[str, int] = {}
    out = []
    for font in fonts:
        name = safe_name(Path(font.file).stem)
        count = used.get(name.lower(), 0)
        used[name.lower()] = count + 1
        out.append((f"{name}-{count + 1}" if count else name, [font]))
    return out


def _export_one(
    name: str,
    family: str,
    fonts: Sequence[FontFile],
    folder: Path,
    options: ExportOptions,
    languages: bool,
    on_log: LogCallback | None,
) -> list[Path]:
    out = folder / name
    files = [f.path for f in fonts]
    saved: list[Path] = []
    if options.web:
        page = build_web_specimen(
            files,
            out,
            WebSpecimenOptions(
                sample_text=options.sample_text,
                glyph_view=options.glyph_view,
                subset=options.subset,
                obfuscate_names=options.obfuscate_names,
                languages=languages,
                theme=options.theme,
            ),
            on_log,
        )
        page.write_text(with_sections(page.read_text(encoding="utf-8"), options.sections), "utf-8")
        saved.append(page)
    if options.pdf:
        pdf = PdfSpecimenOptions(sample_text=options.sample_text, languages=languages)
        saved.append(build_pdf_specimen(files, out / f"{name}.pdf", pdf, on_log))
    if options.zip:
        archive = folder / f"{name}.zip"
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
            for path in sorted(out.rglob("*")):
                if path.is_file() and path.name != RECORD:
                    z.write(path, Path(name) / path.relative_to(out))
        saved.append(archive)
    write_record(out, family, fonts, options)
    return saved


def export(
    family: str,
    fonts: Sequence[FontFile],
    folder: Path,
    options: ExportOptions,
    on_log: LogCallback | None = None,
) -> list[Path]:
    """
    Save the specimen of ``fonts`` in ``folder``/<family> (or one per font, in
    ``folder``/<file name>): the web page, the PDF, or both, and the ZIP of each folder when
    asked. The font files are not changed.

    :return: What was saved: the page, the PDF, the ZIP.
    """
    if not fonts:
        raise ValueError("A specimen needs at least one font")
    if not options.web and not options.pdf:
        raise ValueError("Choose the web page, the PDF or both")
    if options.pdf and not typst_available():
        raise RuntimeError("The PDF needs Typst: install foundrytools-cli[specimen]")
    languages = hyperglot_available()
    saved: list[Path] = []
    for name, members in export_groups(family, fonts, options.per_font):
        saved += _export_one(name, family, members, folder, options, languages, on_log)
    return saved


def shutdown(previews: Previews | None) -> None:
    if previews is not None:
        with contextlib.suppress(Exception):
            previews.close()
