"""How the tools save the fonts they change."""

from collections.abc import Callable
from pathlib import Path
from typing import Any

from foundrytools_cli.lib import batch
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font

from font_things import jobs

Json = dict[str, Any]


def save_font(font: Font, options: SaveOptions) -> Path:
    """
    Save a font with ``options`` and return its file. A font written over itself keeps its file,
    whatever its extension: ``save_font`` of the lib gives the file the extension of the
    outlines, so a CFF font in a ``.ttf`` file would be saved as a new ``.otf`` and the file of
    the user would stay as it was.
    """
    if font.file is None or options.output_dir is not None or not options.overwrite:
        return batch.save_font(font, options)
    font.save(font.file, reorder_tables=options.reorder_tables)
    return font.file


def change_font(
    path: Path, change: Callable[[Font], list[str]], options: SaveOptions, stamp: bool
) -> Json:
    """
    Change a font and save it; one where ``change`` did nothing stays as it is. ``before`` holds
    the bytes of the file before (for Undo) when the font is saved over it.
    """

    def failed(text: str) -> Json:
        return {"status": "failed", "messages": [text], "out_file": ""}

    try:
        original = path.read_bytes()
        font = Font(path, recalc_timestamp=stamp)
    except Exception as e:  # noqa: BLE001 - reported for the font
        return failed(f"The font can't be read: {e}")
    try:
        done = change(font)
        if not done:
            return {"status": "unchanged", "messages": [], "out_file": ""}
        jobs.step("Saving…")
        out_file = save_font(font, options)
    except Exception as e:  # noqa: BLE001 - as above
        return failed(str(e))
    finally:
        font.close()
    report: Json = {"status": "saved", "messages": done, "out_file": str(out_file)}
    if Path(out_file).resolve() == path.resolve():
        report["before"] = original
    return report
