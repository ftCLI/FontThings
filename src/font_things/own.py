"""
The tools with a screen of their own, each with its fonts, its Write and its Undo: FontThings shows
them in its window in the place of its own page, or a command starts one alone.
"""

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from font_things import stemhist
from font_things.stemhist import StemhistApi
from font_things.variable import window as variable
from font_things.variable.kept import default_path
from font_things.variable.window import VariableApi
from font_things.workspace import FontFile

OwnApi = StemhistApi | VariableApi
#: Called with the fonts a tool wrote.
OnWritten = Callable[[list[Path]], None]
#: Why a tool can't write now, when another one is writing.
Blocked = Callable[[], str | None]


@dataclass(frozen=True)
class OwnTool:
    title: str
    #: Its page and its command, when it is started alone, and what the command says of it.
    page: str
    command: str
    about: str
    #: What the dialog that opens fonts lists.
    files: str
    #: Its fonts, of those of a folder.
    takes: Callable[[FontFile], bool]
    #: For FontThings.
    make: Callable[[OnWritten, Blocked], OwnApi]
    #: For its command, on these fonts.
    alone: Callable[[list[Path]], OwnApi]


#: By the name the page calls them with.
OWN_TOOLS = {
    "stemhist": OwnTool(
        "OTF Stemhist",
        "stemhist.html",
        "otf-stemhist",
        "The zones and the stem widths of PostScript fonts, chosen with a click.",
        stemhist.FILES,
        lambda font: font.outlines == "PostScript" and not font.variable,
        lambda on_written, blocked: StemhistApi((), on_written, blocked),
        StemhistApi,
    ),
    "variable": OwnTool(
        "Variable fonts",
        "variable.html",
        "variable-fonts",
        "The instances and the axis names of variable fonts, and the fonts made from them.",
        variable.FILES,
        lambda font: font.variable,
        lambda on_written, blocked: VariableApi((), on_written, blocked, default_path()),
        lambda fonts: VariableApi(fonts, kept=default_path()),
    ),
}
