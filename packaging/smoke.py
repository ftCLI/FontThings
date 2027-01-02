"""
Smoke test of a bundle: ``smoke FONTS_FOLDER``.

Built only by CI (``FT_BUNDLE_SMOKE=1``), with the same exclusions and data as the app, to
check that the bundle can still read and write fonts: an excluded module that is needed, or a
data file left out, fails here instead of in the hands of a user.
"""

import multiprocessing
import os
import shutil
import sys
import tempfile
from dataclasses import replace
from pathlib import Path

from foundrytools_cli.lib.batch import FontStatus, SaveOptions
from foundrytools_cli.lib.core.font import Font

from font_things import apart, hinting, pixels, stems
from font_things.api import Api
from font_things.fix import bind_params, check_font
from font_things.naming.apply import apply_rows
from font_things.naming.details import font_details
from font_things.naming.state import open_project
from font_things.server import WEB
from font_things.specimen import ExportOptions, export, families
from font_things.workspace import open_workspace


def run(source: Path) -> None:
    assert (WEB / "index.html").is_file(), "the interface is missing"
    folder = Path(tempfile.mkdtemp()) / "fonts"
    shutil.copytree(source, folder)
    Api(str(folder), False)
    # Fix: every fix runs on every font. A fix may fail on a font (TestVF has no "H" for the
    # italic angle), but never because a module or a data file is missing from the bundle.
    params = bind_params({})
    missing = ("ModuleNotFoundError", "ImportError", "FileNotFoundError")
    for file in sorted(folder.glob("*.[ot]tf")):
        report = check_font(file, params)
        for op, result in report.items():
            text = " ".join(map(str, result["messages"]))
            assert not any(name in text for name in missing), (file.name, op, text)
    # Hinting: both programs (ttfautohint runs from the bundle) and the preview (FreeType).
    truetype, postscript = folder / "IBMPlexSans-Bold.ttf", folder / "SourceSans3-Regular.otf"
    tried = hinting.try_command(truetype, "hinting.hint", "Hamburg")
    assert pixels.draw(tried.after, tried.glyphs, [14])[0]["w"]
    report = hinting.apply_command(truetype, "hinting.hint", SaveOptions(overwrite=True))
    assert report["status"] == "saved", report
    work = stems.read_work(postscript)
    work = replace(work, choice=replace(work.choice, hints="new"))
    tried = stems.try_choice(postscript, work, "Hamburg")
    assert pixels.draw(tried.after, tried.glyphs, [14])[0]["w"]
    with Font(postscript) as font:
        messages: list[str] = []
        stems.apply(font, work, messages)
        font.save(postscript)
    # The long work goes in a process of its own, which starts the bundle again.
    assert apart.run(os.getpid) != os.getpid(), "the work is not done in another process"
    report = apart.run(check_font, truetype, params)
    assert report == check_font(truetype, params), report
    # Naming: read, change and write every font.
    state = open_project(folder)
    for row in state.rows:
        row.family_name = "Smoke Family"
    font_details(state, state.rows[0])
    report = apply_rows(state, SaveOptions(overwrite=True))
    assert report.count(FontStatus.SAVED) == len(state.rows), report
    for row in state.rows:
        with Font(folder / row.file_name) as font:
            assert font.t_name.get_debug_name(1) == "Smoke Family", row.file_name
    # Specimen: the web page (WOFF2: brotli), its languages (Hyperglot and its data) and the PDF
    # (Typst, the Mona Sans of the lib).
    ws = open_workspace(str(folder))
    family = next(f for f in families(ws) if len(f["fonts"]) > 1)
    out = Path(tempfile.mkdtemp())
    fonts = [ws.fonts[i] for i in family["fonts"]]
    saved = export(family["name"], fonts, out, ExportOptions(pdf=True))
    page = next(p for p in saved if p.name == "index.html")
    assert list((page.parent / "fonts").glob("*.woff2")), "no WOFF2 in the specimen"
    assert '"languages":{}' not in page.read_text("utf-8"), "no languages: Hyperglot failed"
    pdf = next(p for p in saved if p.suffix == ".pdf")
    assert pdf.read_bytes()[:5] == b"%PDF-", "the PDF is not one"
    print(
        f"Smoke test passed: fixes checked, fonts hinted, {len(state.rows)} fonts written "
        f"and read back, specimen of {family['name']} saved (web, languages, PDF)."
    )


if __name__ == "__main__":
    multiprocessing.freeze_support()
    run(Path(sys.argv[1]))
