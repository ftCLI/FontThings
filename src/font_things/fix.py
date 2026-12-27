"""
Check: the ``fix`` operations of the foundrytools-cli catalog (``ftcli fix …``) and those of the
problems of the values (:mod:`font_things.value_fixes`), in one list.

A check runs every fix on a copy of each font in memory: a fix that would change the font is
needed for it. Applying runs the chosen fixes in sequence on each font and saves it once, only if
one of them changed it.
"""

import re
from io import BytesIO
from pathlib import Path
from typing import Any

from fontTools.ttLib import TTFont
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.core.font import Font
from foundrytools_cli.lib.operations import (
    Operation,
    OperationError,
    OperationResult,
    all_operations,
)

from font_things import jobs, problems, slope, value_fixes
from font_things.info import OLDEST_OS2
from font_things.saving import save_font

Json = dict[str, Any]
#: Parameter values of the fixes, by operation id.
Params = dict[str, dict[str, Any]]

#: What Check looks for by itself, next to the fixes of ftcli.
MAX_CONTEXT = "check.max-context"

#: The name of each fix in the window, in the order of the list.
TITLES = {
    "fix.fs-selection": "Style flags",
    **value_fixes.TITLES,
    "fix.italic-angle": "Slope",
    "fix.weight-class": "Weight class of variable fonts",
    "fix.monospace": "Monospaced fonts",
    "fix.invalid-values": "Out-of-range values",
    MAX_CONTEXT: "Max context too low",
    "fix.unwanted-tables": "Unwanted tables",
    "fix.control-chars": "Control characters",
    "fix.empty-notdef": "Empty .notdef",
    "fix.nbsp-missing": "Missing non-breaking space",
    "fix.nbsp-width": "Non-breaking space width",
    "fix.kern-table": "kern table",
    "fix.legacy-accents": "Legacy accents",
    "fix.overlaps-bit": "Overlap flags",
    "fix.nested-components": "Nested components",
    "fix.duplicate-components": "Duplicate components",
    "fix.transformed-components": "Transformed components",
    "fix.integer-ppem-if-hinted": "Integer ppem of hinted fonts",
    "fix.unhinted-gasp": "gasp of unhinted fonts",
}


#: The options whose name is not plain enough as a label.
LABELS = {"min_slant": "Smallest slant of an italic", "mode": "Flags to turn on"}


def title(op: Operation) -> str:
    """The name of a fix as the UI shows it ("Style flags")."""
    return TITLES.get(op.id, op.name.replace("-", " ").capitalize())


def _max_context(font: Font) -> OperationResult:
    """
    Corrects a max context (OS/2.usMaxContext) lower than the features of the font need.

    It says how many glyphs a feature looks at, at most: with a lower value an app that trusts it
    may leave a substitution or a kerning out. A higher value does no harm, and stays.
    """
    result = OperationResult()
    os2 = font.t_os_2
    # A version without the value is a problem of its own.
    if os2.version < OLDEST_OS2:
        return result
    declared = os2.max_context or 0
    os2.recalc_max_context()
    needed = os2.max_context or 0
    if needed > declared:
        result.info(f"Max context is {declared}, the features need {needed}")
        result.modified = True
    else:
        os2.max_context = declared
    return result


def fix_operations() -> list[Operation]:
    """The fixes that run on a font, in the order they are applied."""
    return [op for op in _listed() if op.id not in value_fixes.BY_HAND]


def _listed() -> list[Operation]:
    """
    What the list shows: the fixes of the catalog and of the values, in the order of
    :data:`TITLES`, then the new ones by id.
    """
    ops = [slope.operation() if op.id == slope.ID else op for op in all_operations("fix")]
    ops += [*value_fixes.operations(), Operation(id=MAX_CONTEXT, run=_max_context)]
    order = list(TITLES)
    return sorted(ops, key=lambda op: (order.index(op.id) if op.id in order else len(order), op.id))


def _plain(text: str) -> str:
    """A docstring as plain text: no reStructuredText literals, one space between words."""
    # Click's "\b" (no rewrapping) is a backspace character in a non-raw docstring.
    text = text.replace("\x08", " ").replace("\\b", " ")
    return " ".join(re.sub(r"``(.+?)``", r"\1", text).split())


def _paragraphs(text: str) -> list[str]:
    """
    A docstring as paragraphs of plain text; each item of a bulleted list is a paragraph that
    starts with "• ".
    """
    paragraphs: list[str] = []
    for block in re.split(r"\n\s*\n", text.strip()):
        items = re.split(r"\n\s*\* ", "\n" + block.strip()) if "\n" in block else [block]
        for i, item in enumerate(items):
            if not item.strip():
                continue
            starts_list = i > 0 or block.strip().startswith("* ")
            item = item.strip().removeprefix("* ")
            paragraphs.append(("• " if starts_list else "") + _plain(item))
    return paragraphs


def _summary(op: Operation) -> str:
    first = _plain(op.description.strip().split("\n\n")[0])
    return first.split(". ")[0].rstrip(".") + "."


def _scope(op: Operation) -> list[str]:
    scope = []
    if op.truetype_only:
        scope.append("TrueType")
    if op.cff_only:
        scope.append("PostScript")
    if op.static_only:
        scope.append("Static")
    if op.variable_only:
        scope.append("Variable")
    return scope


def _choice_labels(param: Any) -> dict[str, str]:
    """
    What each value of a small integer range means, from its help ("1: Only set the italic
    bits. 2: …"), for the menu of the page.
    """
    if param.type is not int or param.min is None or param.max is None:
        return {}
    found = dict(re.findall(r"(?:^|\s)(\d+): ([^.]+)\.", _plain(param.help)))
    values = [str(v) for v in range(int(param.min), int(param.max) + 1)]
    return {v: found[v] for v in values} if all(v in found for v in values) else {}


def _param_json(param: Any) -> Json:
    return {
        "choice_labels": _choice_labels(param),
        "name": param.name,
        "label": LABELS.get(param.name, ""),
        "type": param.type.__name__,
        "default": param.default,
        "choices": list(param.choices) if param.choices is not None else None,
        "min": param.min,
        "max": param.max,
        "help": _plain(param.help),
        "flag": param.cli_flags[-1],
        "multiple": param.multiple,
        # The arrow keys of a number field: by 0.1 or by 1, or to the usual values (`steps`).
        "steps": [],
        "increment": _increment(param),
    }


def _increment(param: Any) -> float | None:
    if param.choices is not None or param.multiple:
        return None
    return {float: 0.1, int: 1}.get(param.type)


def fix_catalog() -> list[Json]:
    """What the page shows about each fix."""
    return [
        {
            "id": op.id,
            "name": op.name,
            "title": title(op),
            "summary": _summary(op),
            "description": _paragraphs(op.description),
            "scope": _scope(op),
            "params": [_param_json(p) for p in op.params],
            # Only the values tell it: known before the check.
            "values": op.group == value_fixes.GROUP,
            # Listed, with the way to the page where the value is typed; it has nothing to run.
            "by_hand": op.id in value_fixes.BY_HAND,
        }
        for op in _listed()
    ]


def bind_params(params: Params) -> Params:
    """
    Every fix with all its parameters: the given values, the defaults of the others.

    :raises OperationError: For an unknown fix or parameter, or an invalid value.
    """
    known = {op.id: op for op in fix_operations()}
    unknown = set(params) - set(known)
    if unknown:
        raise OperationError(f"Unknown fix(es): {', '.join(sorted(unknown))}")
    return {op_id: op.bind(**params.get(op_id, {})) for op_id, op in known.items()}


def _messages(result: Any) -> list[str]:
    return [str(m) for m in result.messages]


def _sfnt_bytes(path: Path) -> bytes:
    """The font as plain sfnt data, so that a WOFF2 font is decoded once, not once per fix."""
    data = path.read_bytes()
    font = TTFont(BytesIO(data), lazy=True)
    try:
        if font.flavor is None:
            return data
        font.flavor = None
        buffer = BytesIO()
        font.save(buffer, reorderTables=False)
        return buffer.getvalue()
    finally:
        font.close()


def check_font(path: Path, params: Params) -> dict[str, Json]:
    """
    Whether each fix is needed for a font: ``status`` is ``needed``, ``ok``, ``n/a`` (with
    ``reason``), ``error`` or ``hand`` (a problem of the values that no fix puts right in this
    font), with the messages of the fix.
    """
    try:
        data = _sfnt_bytes(path)
    except Exception as e:  # noqa: BLE001 - shown on every fix of the font
        return {op_id: {"status": "error", "messages": [str(e)]} for op_id in params}
    report: dict[str, Json] = {}
    for op in fix_operations():
        font = Font(TTFont(BytesIO(data), lazy=True))
        try:
            reason = op.not_applicable_reason(font)
            if reason is not None:
                report[op.id] = {"status": "n/a", "reason": reason, "messages": []}
                continue
            result = op.run(font, **params[op.id])
            status = "error" if result.failed else "needed" if result.modified else "ok"
            report[op.id] = {"status": status, "messages": _messages(result)}
        except Exception as e:  # noqa: BLE001 - a fix that fails on a font is reported
            report[op.id] = {"status": "error", "messages": [f"{type(e).__name__}: {e}"]}
        finally:
            font.close()
    return report | _left_by_hand(data, report)


def _left_by_hand(data: bytes, report: dict[str, Json]) -> dict[str, Json]:
    """The problems of the values that the fixes would leave as they are."""
    font = Font(TTFont(BytesIO(data), lazy=True))
    try:
        found = value_fixes.by_fix(problems.find(problems.values_of(font)))
    except Exception:  # noqa: BLE001 - what can't be read is an error of its fix already
        return {}
    finally:
        font.close()
    left = {}
    for op_id, problem in found.items():
        checked = report.get(op_id, {"status": "ok", "messages": []})
        if checked["status"] in ("ok", "n/a"):
            messages = [*problem["messages"], *checked["messages"]]
            left[op_id] = {"status": "hand", "messages": messages}
    return left


def apply_fixes(
    path: Path, fixes: list[str], params: Params, options: SaveOptions, stamp: bool = False
) -> Json:
    """
    Run the fixes in order on a font and save it once, if one of them changed it. A fix that does
    not apply to the font is skipped; a fix that fails leaves the font unsaved. With ``stamp``, the
    saved font gets the current time as ``head.modified`` (``ftcli -rts``).
    """
    ops = {op.id: op for op in fix_operations()}
    messages: list[str] = []
    try:
        font = Font(path, recalc_timestamp=stamp)
    except Exception as e:  # noqa: BLE001
        return {"status": "failed", "messages": [f"The font can't be read: {e}"], "out_file": ""}
    try:
        changed = False
        for op_id in fixes:
            op = ops[op_id]
            if op.not_applicable_reason(font) is not None:
                continue
            jobs.step(f"{title(op)}…")
            try:
                result = op.run(font, **params[op_id])
            except Exception as e:  # noqa: BLE001
                messages.append(f"{op.name}: {type(e).__name__}: {e}")
                return {"status": "failed", "messages": messages, "out_file": ""}
            messages.extend(f"{op.name}: {m}" for m in _messages(result))
            if result.failed:
                return {"status": "failed", "messages": messages, "out_file": ""}
            changed = changed or result.modified
        if not changed:
            return {"status": "unchanged", "messages": messages, "out_file": ""}
        jobs.step("Saving…")
        out_file = save_font(font, options)
        return {"status": "saved", "messages": messages, "out_file": str(out_file)}
    except Exception as e:  # noqa: BLE001 - the save itself
        messages.append(f"The font can't be saved: {e}")
        return {"status": "failed", "messages": messages, "out_file": ""}
    finally:
        font.close()
