"""
What waits for Write, whatever page it was made in: the values changed by hand (edits), the names
built from the rules of the family, the line height of the families, the axes and the named
instances of the variable fonts, the zones and the stems of the PostScript ones. One write puts
what is chosen into each font and saves it once: the line height first, then the names built, the
axes and the named instances, then the edits, so that a value typed by hand wins over a built one.
The zones and the stems come last: hinting the glyphs again reads the font again.
"""

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from foundrytools_cli.lib.assistant.session import commit_row
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font

from font_things import info, jobs, metrics
from font_things.instancer.edits import FamilyEdits
from font_things.instancer.edits import apply as apply_variable
from font_things.saving import save_font
from font_things.stems import Work as StemsWork
from font_things.stems import apply as apply_stems

Json = dict[str, Any]
#: The parts of a write, in the order they are written.
PARTS = ("line", "names", "instances", "edits", "stems")


@dataclass
class FontWork:
    """What a write puts into a font: the parts chosen that change it."""

    #: The family measured, the options and the values chosen by hand (:func:`metrics.set_metrics`).
    line: tuple[Any, metrics.Options, dict[str, int | None]] | None = None
    #: The row of Names and the naming options.
    names: tuple[Any, Any] | None = None
    #: The changes of the axes and the named instances of its family (a variable font).
    instances: FamilyEdits | None = None
    edits: info.FontEdits | None = None
    #: The zones and the stems chosen (a static PostScript font).
    stems: StemsWork | None = None


def write_font(path: Path, work: FontWork, options: SaveOptions, stamp: bool = False) -> Json:
    """Put the work into a font and save it once, if it changed; one that fails is not saved."""
    messages: list[str] = []
    try:
        font = Font(path, recalc_timestamp=stamp)
    except Exception as e:  # noqa: BLE001 - reported, the other fonts go on
        return {"status": "failed", "messages": [f"The font can't be read: {e}"], "out_file": ""}
    try:
        changed = False
        if work.line is not None:
            jobs.step("Setting the line height…")
            changed = metrics.set_metrics(font, *work.line, messages)
        if work.names is not None:
            jobs.step("Writing the names…")
            result = commit_row(font, *work.names)
            messages += result.warnings
            changed = changed or result.modified
        if work.instances is not None:
            jobs.step("Writing the axes and the named instances…")
            changed = apply_variable(font.ttfont, work.instances, messages) or changed
        if work.edits is not None:
            jobs.step("Writing the values…")
            changed = info.run_edits(font, work.edits, messages) or changed
        if work.stems is not None:
            jobs.step("Writing the zones and the stems…")
            changed = apply_stems(font, work.stems, messages) or changed
        if not changed:
            return {"status": "unchanged", "messages": messages, "out_file": ""}
        jobs.step("Saving…")
        return {"status": "saved", "messages": messages, "out_file": str(save_font(font, options))}
    except Exception as e:  # noqa: BLE001 - reported, the other fonts go on
        messages.append(f"{type(e).__name__}: {e}")
        return {"status": "failed", "messages": messages, "out_file": ""}
    finally:
        font.close()
