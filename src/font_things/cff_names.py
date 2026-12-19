"""
The ``ftcli cff`` commands as operations: ``set-names``, ``del-names`` and ``find-replace``.

The foundrytools-cli catalog has no ``cff`` group: these operations call the methods of its
``CFF`` table (``font.t_cff_``) as the commands do, with the same options, and warn as they do
when the PostScript name (``name`` ID 6) and the CFF ``FontName`` differ. They are not added to
the catalog: only the Fonts tool knows them.
"""

from typing import Any

from foundrytools_cli.lib.constants import MAX_UNIQUE_ID
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import Operation, OperationResult, Param, get_operation

#: The names of ``topDictIndex[0]`` that the commands set and delete, by option
#: (``--full-name``: ``full_name``), in the order of the tab.
TOP_DICT = {
    "full_name": "FullName",
    "family_name": "FamilyName",
    "weight": "Weight",
    "version": "version",
    "notice": "Notice",
    "copyright": "Copyright",
}
#: The plain names of the values, for the menus.
TITLES = {
    "font_name": "PostScript name",
    "full_name": "Full name",
    "family_name": "Family name",
    "weight": "Weight",
    "version": "Version",
    "notice": "Notice",
    "copyright": "Copyright",
    "unique_id": "Unique ID",
}


def postscript_name_error(value: str) -> str | None:
    """Why a PostScript name is not valid, as ``ftcli cff set-names --font-name`` checks it."""
    forbidden = set("[](){}<>/%")
    if not 1 <= len(value) <= 63 or any(not 33 <= ord(c) <= 126 or c in forbidden for c in value):
        return (
            "a PostScript name has 1 to 63 printable ASCII characters, without spaces and "
            "without [](){}<>/%"
        )
    return None


def _warn_mismatch(font: Font, result: OperationResult) -> None:
    mismatch = font.postscript_name_mismatch() if result.modified else None
    if mismatch is not None:
        result.warning(
            f"The PostScript name ({mismatch[0]}) and the CFF FontName ({mismatch[1]}) differ: "
            "build the PostScript name, or set the CFF one"
        )


def _set_names(
    font: Font, font_name: str | None = None, unique_id: int | None = None, **names: str | None
) -> OperationResult:
    """Sets the ``cff.fontNames[0]`` and/or ``topDictIndex[0]`` values."""
    values: dict[str, str | int | None] = {TOP_DICT[k]: v for k, v in names.items()}
    values["UniqueID"] = unique_id
    result = OperationResult(modified=font.t_cff_.set_names(fontNames=font_name, **values))
    _warn_mismatch(font, result)
    return result


def _del_names(font: Font, unique_id: bool | None = None, **names: bool | None) -> OperationResult:
    """Deletes attributes from ``topDictIndex[0]``."""
    values: dict[str, bool | None] = {TOP_DICT[k]: v or None for k, v in names.items()}
    values["UniqueID"] = unique_id or None
    return OperationResult(modified=font.t_cff_.del_names(**values))


def _find_replace(font: Font, old_string: str, new_string: str) -> OperationResult:
    """
    Finds and replaces a string in ``cff.fontNames[0]`` and in the version, FullName,
    FamilyName, Weight, Copyright and Notice of ``topDictIndex[0]``.
    """
    result = OperationResult(modified=font.t_cff_.find_replace(old_string, new_string))
    _warn_mismatch(font, result)
    return result


def _top_dict_params(kind: type, verb: str) -> tuple[Param, ...]:
    return tuple(
        Param(
            option,
            kind,
            help=f"{verb} the ``{attr}`` value",
            flags=("--" + option.replace("_", "-"),),
        )
        for option, attr in TOP_DICT.items()
    )


SET_NAMES = Operation(
    "cff.set-names",
    _set_names,
    params=(
        Param(
            "font_name",
            str,
            help="Sets the ``cff.fontNames`` value (the PostScript name).",
            flags=("--font-name",),
            validate=postscript_name_error,
        ),
        *_top_dict_params(str, "Sets"),
        Param(
            "unique_id",
            int,
            min=0,
            max=MAX_UNIQUE_ID,
            help="Sets the ``UniqueID`` value. Fonts no longer need one.",
            flags=("--unique-id",),
        ),
    ),
    cff_only=True,
    # Variable PostScript fonts have a CFF2 table, which has no names.
    static_only=True,
    requires_any=True,
)
DEL_NAMES = Operation(
    "cff.del-names",
    _del_names,
    params=(
        *_top_dict_params(bool, "Deletes"),
        Param("unique_id", bool, help="Deletes the ``UniqueID`` value", flags=("--unique-id",)),
    ),
    cff_only=True,
    static_only=True,
    requires_any=True,
)
FIND_REPLACE = Operation(
    "cff.find-replace",
    _find_replace,
    params=(
        Param(
            "old_string",
            str,
            required=True,
            help="The string to be replaced in the CFF TopDictIndex[0] fields.",
            flags=("-os", "--old-string"),
        ),
        Param(
            "new_string",
            str,
            required=True,
            help="The string to replace the old string with in the CFF TopDictIndex[0] fields.",
            flags=("-ns", "--new-string"),
        ),
    ),
    cff_only=True,
    static_only=True,
)

OPERATIONS = {op.id: op for op in (SET_NAMES, DEL_NAMES, FIND_REPLACE)}
#: The operations that change the CFF names: the ones above, and the PostScript name built in
#: the ``name`` table, which goes to ``cff.fontNames`` too.
CHANGE_NAMES = (*OPERATIONS, "name.build-postscript-name")
#: The Delete menu of the CFF tab: what ``del-names`` deletes.
DELETE_MENU = tuple(p.name for p in DEL_NAMES.params)


def operation(op_id: str) -> Operation:
    """An operation of the catalog, or one of the ``cff`` ones above."""
    return OPERATIONS.get(op_id) or get_operation(op_id)


def value(font: Font, option: str) -> Any:
    """
    A name of a font, by option: ``font_name``, a ``topDictIndex[0]`` name (``full_name``), or
    ``unique_id``; ``None`` where the font has none.
    """
    cff = font.ttfont["CFF "].cff
    if option == "font_name":
        return cff.fontNames[0] if cff.fontNames else None
    return getattr(cff.topDictIndex[0], TOP_DICT.get(option, "UniqueID"), None)


def read(font: Font) -> tuple[Any, ...]:
    """All the names of a font, to tell whether commands changed them."""
    return tuple(value(font, option) for option in TITLES)
