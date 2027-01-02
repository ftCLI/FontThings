"""
TTF hinting: the commands of foundrytools-cli that hint a TrueType font or take its hints away
(``ttf autohint``, ``ttf dehint``). Those of the PostScript fonts are in OTF hinting
(:mod:`font_things.stemhist`).

Only for static fonts: ttfautohint hints the default style alone of a variable font.

What a command does to a font is told from what was read of it with the folder (``read``), without
running it. A preview runs it on a copy in memory: the pixels of a text before and after.
"""

from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import Any

from fontTools.ttLib import TTFont
from foundrytools_cli.lib.app.ttf_autohint import run as ttf_autohint
from foundrytools_cli.lib.app.ttf_dehint import run as ttf_dehint
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import Operation, OperationError, OperationResult

from font_things import pixels
from font_things.fix import _paragraphs, _scope, _summary
from font_things.outlines import _sfnt
from font_things.saving import change_font

Json = dict[str, Any]

#: OS/2.fsType of a font that must not be modified without the permission of its owner.
RESTRICTED = 2
#: What is told of a font that can't be read.
EMPTY: Json = {"restricted": False}


def read(ttfont: TTFont) -> Json:
    """What the commands need to know of a font, next to how it is hinted (``FontFile``)."""
    os2 = ttfont.get("OS/2")
    return {"restricted": os2 is not None and os2.fsType & 0xF == RESTRICTED}


def read_file(path: Path) -> Json:
    try:
        font = TTFont(path, lazy=True)
        try:
            return read(font)
        finally:
            font.close()
    except Exception:  # noqa: BLE001 - a broken font is only not told of
        return EMPTY


# The commands ----------------------------------------------------------------------------------


def _hint(font: Font, ignore_restrictions: bool = False) -> OperationResult:
    """
    New hints for every glyph, in the place of those the font has. The outlines stay as they are.

    The fonts are hinted with ttfautohint.
    """
    result = OperationResult()
    ttf_autohint(font, ignore_restrictions=ignore_restrictions)
    result.info("Hinted with ttfautohint")
    result.modified = True
    return result


def _remove(font: Font) -> OperationResult:
    """
    Smaller files, for screens that don't use the hints.

    The gasp table then asks for smooth letters at every size.
    """
    result = OperationResult()
    result.modified = ttf_dehint(font)
    if result.modified:
        result.info("Hints removed")
    return result


@dataclass(frozen=True)
class Command:
    """A command of the tool: its operation, its name in the page and the command of ftcli."""

    operation: Operation
    title: str
    cli: str

    @property
    def id(self) -> str:
        return self.operation.id


#: The commands, in the order of the list.
COMMANDS: tuple[Command, ...] = (
    Command(
        Operation(id="hinting.hint", run=_hint, truetype_only=True, static_only=True),
        "Hint automatically",
        "ttf autohint",
    ),
    Command(
        Operation(id="hinting.remove", run=_remove, truetype_only=True, static_only=True),
        "Remove hinting",
        "ttf dehint",
    ),
)
_BY_ID = {c.id: c for c in COMMANDS}


def command(command_id: str) -> Command:
    try:
        return _BY_ID[command_id]
    except KeyError:
        raise OperationError(f"Unknown command {command_id}") from None


def catalog() -> list[Json]:
    """What the page shows about each command."""
    return [
        {
            "id": c.id,
            "title": c.title,
            "cli": c.cli,
            "summary": _summary(c.operation),
            "description": _paragraphs(c.operation.description),
            "scope": _scope(c.operation),
            "params": [],
        }
        for c in COMMANDS
    ]


def apply_command(
    path: Path,
    command_id: str,
    options: SaveOptions,
    stamp: bool = False,
    ignore_restrictions: bool = False,
) -> Json:
    """
    Run a command on a font and save it. A font it is not for, or that its license keeps from being
    modified (``ignore_restrictions``: the user has the permission), stays as it is.
    """
    c = command(command_id)

    def change(font: Font) -> list[str]:
        if c.operation.not_applicable_reason(font) is not None:
            return []
        if c.id == "hinting.hint":
            if read(font.ttfont)["restricted"] and not ignore_restrictions:
                return []
            result = _hint(font, ignore_restrictions)
        else:
            result = c.operation.run(font)
        return [str(m) for m in result.messages] if result.modified else []

    return change_font(path, change, options, stamp)


def try_command(path: Path, command_id: str, text: str) -> pixels.Tried:
    """What a command makes of a font, tried on a copy in memory."""
    before = _sfnt(path)[0]
    font = Font(TTFont(BytesIO(before), lazy=False))
    try:
        ids, own = pixels.glyphs_of(font.ttfont, text)
        # Only a drawing: what the license asks for is asked before writing.
        hint = command(command_id).id == "hinting.hint"
        result = _hint(font, ignore_restrictions=True) if hint else _remove(font)
        return pixels.Tried(
            before, pixels.data_of(font), ids, own, [str(m) for m in result.messages]
        )
    finally:
        font.close()
