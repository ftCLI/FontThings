"""
The problems the values alone tell (:mod:`font_things.problems`), in the list of Check next to the
fixes of ftcli. A fix here changes the font at once, as those do; the pages of the values offer the
same ones as edits that wait (``Api.info_fix``).

A problem whose right value can't be told from the others is by hand: Check lists it, with the way
to the page where it is typed.
"""

from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import Operation, OperationResult, Param, get_operation

from font_things import name_records, problems
from font_things.info import LINKED_STYLES, NEW_OS2

GROUP = "value"
NAME, FLAGS = "The style name", "The flags"

#: The problems each fix puts right, by id: a problem is in the list of Check once.
PROBLEMS: dict[str, tuple[str, ...]] = {
    "value.os2-version": ("os2-version",),
    "fix.fs-selection": ("no-style-flag", "regular-with-style", "mac-style"),
    "fix.italic-angle": ("slanted-not-italic", "italic-not-slanted", "caret-and-angle"),
    "value.style-and-flags": ("style-and-flags",),
    "value.style-name": ("style-name",),
    "value.postscript-name": ("no-postscript-name", "postscript-name"),
    "value.cff-name": ("cff-name",),
    "value.name-spaces": ("name-spaces",),
    "value.name-ids": ("name-ids",),
}
TITLES = {
    "value.os2-version": "Old OS/2 table",
    "value.style-and-flags": "Style name and flags differ",
    "value.style-name": "Style name not one of the four",
    "value.postscript-name": "PostScript name not valid",
    "value.cff-name": "PostScript and CFF names differ",
    "value.name-spaces": "Names with spaces at the ends",
    "value.name-ids": "Name IDs not valid",
}
#: The ones that only a value typed puts right.
BY_HAND = ("value.style-name", "value.postscript-name")


def _has(values: problems.Json, fix_id: str) -> bool:
    return any(p.id in PROBLEMS[fix_id] for p in problems.find(values))


def _style_and_flags(font: Font, keep: str) -> OperationResult:
    """
    Makes the style name (name ID 2) and the Bold and Italic flags say the same.

    The one that is right stays, and the other one is changed.
    """
    result = OperationResult()
    values = problems.values_of(font)
    if not _has(values, "value.style-and-flags"):
        return result
    name = values["name.2"]
    flags = problems.style_of(bool(values["os2.bold"]), bool(values["os2.italic"]))
    if keep == NAME:
        bold, italic = LINKED_STYLES[name]
        font.flags.is_bold = bold
        font.flags.is_italic = italic
        result.info("style_flags", old=flags, new=name)
    else:
        for record in font.t_name.table.names:
            if record.nameID == 2 and record.toUnicode() == name:
                record.string = flags
        result.info("style_name", old=name, new=flags)
    result.modified = True
    return result


def _cff_name(font: Font) -> OperationResult:
    """
    Sets the PostScript name of the CFF table as the one of the name table.
    """
    result = OperationResult()
    values = problems.values_of(font)
    if _has(values, "value.cff-name"):
        font.t_cff_.set_names(fontNames=values["name.6"])
        result.info("cff_font_name", old=values["cff.font-name"], new=values["name.6"])
        result.modified = True
    return result


def _name_spaces(font: Font) -> OperationResult:
    """
    Strips the spaces at the ends of the names.
    """
    if not _has(problems.values_of(font), "value.name-spaces"):
        return OperationResult()
    return get_operation("name.strip-names")(font)


def _name_ids(font: Font) -> OperationResult:
    """
    Deletes the names with an ID that the format doesn't allow: from 26 to 255, or over 32767.

    A name that a feature, an axis or a palette uses stays.
    """
    result = OperationResult()
    found = problems.invalid_name_ids(problems.values_of(font))
    if not found:
        return result
    used = found.keys() & name_records.used_name_ids(font)
    if used:
        ids = ", ".join(map(str, sorted(used)))
        result.warning(f"Another table of the font uses these names: {ids}. They stay.")
    if delete := sorted(found.keys() - used):
        get_operation("name.del-names")(font, name_ids=delete)
        result.info(f"Names deleted: {', '.join(f'{i} “{found[i]}”' for i in delete)}")
        result.modified = True
    return result


def _os2_version(font: Font) -> OperationResult:
    """
    Upgrades an OS/2 table of version 0 or 1, which has no x-height, cap height and max context.

    The new values are measured on the glyphs and the features.
    """
    result = OperationResult()
    if _has(problems.values_of(font), "value.os2-version"):
        old = font.t_os_2.version
        font.t_os_2.upgrade(NEW_OS2)
        result.info("os2_version", old=str(old), new=str(NEW_OS2))
        result.modified = True
    return result


def _style_name(_font: Font) -> OperationResult:
    """
    The style name (name ID 2) can only be Regular, Italic, Bold or Bold Italic.

    The right one can't be told from the other values: choose it in All names. Any other
    style goes in the OT style name.
    """
    return OperationResult()


def _postscript_name(_font: Font) -> OperationResult:
    """
    The PostScript name is missing, or has characters it can't have.

    Type it in All names.
    """
    return OperationResult()


def operations() -> list[Operation]:
    """The fixes of the values, and the problems by hand, which nothing runs."""
    keep = Param(
        "keep",
        str,
        default=NAME,
        choices=(NAME, FLAGS),
        help="The other one is changed to say the same.",
    )
    return [
        Operation(id="value.os2-version", run=_os2_version),
        Operation(id="value.style-and-flags", run=_style_and_flags, params=(keep,)),
        Operation(id="value.style-name", run=_style_name),
        Operation(id="value.postscript-name", run=_postscript_name),
        Operation(id="value.cff-name", run=_cff_name, cff_only=True),
        Operation(id="value.name-spaces", run=_name_spaces),
        Operation(id="value.name-ids", run=_name_ids),
    ]


def by_fix(found: list[problems.Problem]) -> dict[str, problems.Json]:
    """The problems of a font by the fix that puts them right: what is wrong, and its values."""
    fixes: dict[str, problems.Json] = {}
    for fix_id, ids in PROBLEMS.items():
        mine = [p for p in found if p.id in ids]
        if mine:
            fixes[fix_id] = {
                "messages": [p.text for p in mine],
                "keys": [k for p in mine for k in p.keys],
            }
    return fixes
