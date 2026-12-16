"""
Smoke test of a bundle: ``smoke FONTS_FOLDER``.

Built only by CI (``FT_BUNDLE_SMOKE=1``), with the same exclusions and data as the app, to
check that the bundle can still read and write fonts: an excluded module that is needed, or a
data file left out, fails here instead of in the hands of a user.
"""

import shutil
import sys
import tempfile
from pathlib import Path

from foundrytools_cli.lib.batch import FontStatus, SaveOptions
from foundrytools_cli.lib.core.font import Font

from font_things.api import Api
from font_things.fix import bind_params, check_font
from font_things.naming.apply import apply_rows
from font_things.naming.details import font_details
from font_things.naming.state import open_project
from font_things.server import WEB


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
    print(f"Smoke test passed: fixes checked, {len(state.rows)} fonts written and read back.")


if __name__ == "__main__":
    run(Path(sys.argv[1]))
