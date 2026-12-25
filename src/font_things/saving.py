"""How the tools save the fonts they change."""

from pathlib import Path

from foundrytools_cli.lib import batch
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font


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
