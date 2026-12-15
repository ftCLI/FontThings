"""
Style words already in the family name (experimental).

Fonts without a typographic family (nameID 16) give the assistant their nameID 1, where the
style words that do not fit in Regular / Italic / Bold / Bold Italic are part of the family:
"Barlow ExtraBold", "Barlow Condensed". The assistant then adds the weight or width again
("Barlow ExtraBold ExtraBold") and every weight becomes a family of its own.

:func:`analyze` finds these words and suggests a cleaner family; nothing is changed until a
suggestion is applied. Only words at the end of the family name are considered, never the
whole name:

1. A word of the row's own width, weight, slope or optical size (styles mapping words, short or
   long, spaces and case ignored) is removed: the assistant adds it back where it belongs.
2. A word of the styles mapping that the row's classes do not explain is removed only when the
   PostScript name has it after the dash and the row can take it (no optical size or slope yet,
   or a weight or width class without words in the mapping). The row gets the value. Otherwise
   the family is kept and the conflict reported.
3. A word that is not in the styles mapping, after a family that other fonts of the folder have
   ("Barlow Hairline" next to "Barlow"), with a weight or width class that differs from all of
   those fonts, gives a proposal: add the word to the styles mapping for that class (or use it
   instead of the class's words). Once the mapping has it, rule 1 removes it.
"""

import re
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field

from foundrytools_cli.lib.assistant.fonts_data import FontRow
from foundrytools_cli.lib.assistant.styles_mapping import StylesMapping

from font_things.naming import edits

WEIGHT, WIDTH, SLOPE, OPTICAL = "weight", "width", "slope", "optical"
ITALIC, OBLIQUE = "italic", "oblique"
#: Longest run of words taken as one style word ("Semi Condensed", "Extra Light").
MAX_WORDS = 3

_SEPARATORS = re.compile(r"[\s\-_.]+")


def normalized(text: str) -> str:
    return _SEPARATORS.sub("", text).casefold()


@dataclass
class RowChange:
    """How one row changes when its suggestion is applied."""

    family: str
    weight: int | None = None
    width: int | None = None
    slope: str | None = None
    optical: str | None = None


@dataclass
class Suggestion:
    """A cleaner family for the rows that have the same family now and get the same one."""

    old: str
    new: str
    rows: list[int]
    #: Why, one line per removed word.
    reasons: list[str]

    @property
    def key(self) -> str:
        return f"{self.old}\n{self.new}"


@dataclass
class Proposal:
    """A word to add to the styles mapping (or to use instead of the words of a class)."""

    word: str
    kind: str  # WEIGHT or WIDTH
    value: int
    #: The long word the class has now; empty when the class has no words.
    replaces: str
    families: list[str]
    rows: list[int]

    @property
    def key(self) -> str:
        return f"{self.kind}:{self.value}:{self.word}"


@dataclass
class Analysis:
    suggestions: list[Suggestion] = field(default_factory=list)
    proposals: list[Proposal] = field(default_factory=list)
    #: Words that look like styles but are left in the family, and why.
    kept: list[str] = field(default_factory=list)
    #: The change of each row with a suggestion, by row index.
    changes: dict[int, RowChange] = field(default_factory=dict)


def _vocabulary(mapping: StylesMapping) -> dict[str, tuple[str, int | str]]:
    """Every word of the styles mapping, normalized: (kind, value)."""
    words: dict[str, tuple[str, int | str]] = {}

    def add(word: str, kind: str, value: int | str) -> None:
        key = normalized(word)
        if key and not key.isdigit():
            words.setdefault(key, (kind, value))

    for value, pair in mapping.weights.items():
        for word in pair:
            add(word, WEIGHT, value)
    for value, pair in mapping.widths.items():
        for word in pair:
            add(word, WIDTH, value)
    for word in mapping.italic:
        add(word, SLOPE, ITALIC)
    for word in mapping.oblique:
        add(word, SLOPE, OBLIQUE)
    for short, long in mapping.optical_sizes:
        add(short, OPTICAL, long)
        add(long, OPTICAL, long)
    return words


def _own_words(row: FontRow) -> dict[str, str]:
    """The words of the row's own classes, normalized: kind."""
    own: dict[str, str] = {}
    for kind, pair in (
        (WEIGHT, (row.wgt, row.weight)),
        (WIDTH, (row.wdt, row.width)),
        (SLOPE, (row.slp, row.slope)),
        (OPTICAL, (row.opt, row.optical)),
    ):
        for word in pair:
            key = normalized(word)
            if key and not key.isdigit():
                own[key] = kind
    return own


def _style_part(postscript_name: str) -> str:
    """The normalized part of a PostScript name after the dash ("bolditalic")."""
    return normalized(postscript_name.split("-", 1)[1]) if "-" in postscript_name else ""


def _can_take(change: RowChange, row: FontRow, mapping: StylesMapping, kind: str) -> bool:
    """Whether the row has no value of its own for a kind, so that a word can give it one."""
    if kind == WEIGHT:
        return change.weight is None and row.us_weight_class not in mapping.weights
    if kind == WIDTH:
        return change.width is None and row.us_width_class not in mapping.widths
    if kind == SLOPE:
        return change.slope is None and not (row.is_italic or row.is_oblique)
    if kind == OPTICAL:
        return change.optical is None and not row.optical
    return False


def _clean(
    row: FontRow, postscript_name: str, mapping: StylesMapping, vocabulary: dict, kept: list[str]
) -> tuple[RowChange, list[str]]:
    """Rules 1 and 2 for one row: the words removed from the end of its family, and why."""
    change = RowChange(family=row.family_name)
    reasons: list[str] = []
    own = _own_words(row)
    style = _style_part(postscript_name)
    tokens = row.family_name.split()
    done: set[str] = set()
    while len(tokens) > 1:
        for n in range(min(MAX_WORDS, len(tokens) - 1), 0, -1):
            text = " ".join(tokens[-n:])
            key = normalized(text)
            kind = own.get(key)
            if kind and kind not in done:
                done.add(kind)
                reasons.append(f"“{text}” is the {kind} of the font")
                tokens = tokens[:-n]
                break
            if key in vocabulary and key in style:
                kind, value = vocabulary[key]
                if kind in done:
                    continue
                if not _can_take(change, row, mapping, kind):
                    kept.append(
                        f"{row.family_name}: “{text}” is a {kind} in the styles mapping, "
                        f"but the font has another {kind}"
                    )
                    continue
                done.add(kind)
                setattr(change, kind, value)
                reasons.append(f"“{text}” is in the PostScript name: {kind} set to {text}")
                tokens = tokens[:-n]
                break
        else:
            break
    change.family = " ".join(tokens)
    return change, reasons


def analyze(
    rows: Sequence[FontRow], postscript_names: Sequence[str], mapping: StylesMapping
) -> Analysis:
    """
    The suggestions for the rows (see the module), without changing them.

    :param postscript_names: The current PostScript name of each row's font ("" if unknown).
    """
    analysis = Analysis()
    vocabulary = _vocabulary(mapping)
    cleaned: list[tuple[RowChange, list[str]]] = [
        _clean(row, ps, mapping, vocabulary, analysis.kept)
        for row, ps in zip(rows, postscript_names, strict=True)
    ]

    groups: dict[tuple[str, str], Suggestion] = {}
    for i, (row, (change, reasons)) in enumerate(zip(rows, cleaned, strict=True)):
        if change.family == row.family_name:
            continue
        analysis.changes[i] = change
        key = (row.family_name, change.family)
        if key not in groups:
            groups[key] = Suggestion(row.family_name, change.family, [], [])
        group = groups[key]
        group.rows.append(i)
        group.reasons.extend(r for r in reasons if r not in group.reasons)
    analysis.suggestions = list(groups.values())

    # Rule 3: unknown words after a family that other fonts have.
    by_family: dict[str, list[int]] = defaultdict(list)
    for i, (change, _) in enumerate(cleaned):
        by_family[normalized(change.family)].append(i)
    proposals: dict[tuple[str, int, str], Proposal] = {}
    for i, (row, (change, _)) in enumerate(zip(rows, cleaned, strict=True)):
        tokens = change.family.split()
        if len(tokens) < 2:
            continue
        word, stem = tokens[-1], " ".join(tokens[:-1])
        if normalized(word) in vocabulary:
            continue
        mates = [j for j in by_family.get(normalized(stem), []) if j != i]
        if not mates:
            continue
        differs = []
        if all(rows[j].us_weight_class != row.us_weight_class for j in mates):
            differs.append(WEIGHT)
        if all(rows[j].us_width_class != row.us_width_class for j in mates):
            differs.append(WIDTH)
        if len(differs) != 1:
            if normalized(word) in _style_part(postscript_names[i]):
                note = (
                    f"{change.family}: “{word}” is in the PostScript name, but no weight or "
                    f"width tells what it is"
                )
                if note not in analysis.kept:
                    analysis.kept.append(note)
            continue
        kind = differs[0]
        value = row.us_weight_class if kind == WEIGHT else row.us_width_class
        table = mapping.weights if kind == WEIGHT else mapping.widths
        replaces = table[value][1] if value in table else ""
        key3 = (kind, value, normalized(word))
        if key3 not in proposals:
            proposals[key3] = Proposal(word, kind, value, replaces, [], [])
        proposal = proposals[key3]
        proposal.rows.append(i)
        if change.family not in proposal.families:
            proposal.families.append(change.family)
    analysis.proposals = list(proposals.values())
    return analysis


def apply_change(row: FontRow, change: RowChange, mapping: StylesMapping) -> None:
    """Give a row its cleaner family and the values its removed words gave."""
    edits.set_family(row, change.family)
    if change.weight is not None:
        edits.set_weight(row, change.weight, mapping)
    if change.width is not None:
        edits.set_width(row, change.width, mapping)
    if change.slope is not None:
        edits.set_slope(row, change.slope, mapping)
    if change.optical is not None:
        edits.set_optical(row, change.optical, mapping)


def accept_proposal(proposal: Proposal, rows: Sequence[FontRow], mapping: StylesMapping) -> None:
    """
    Put the word in the styles mapping for its class (as both the short and the long word), and
    give the new words to every row of that class.
    """
    table = mapping.weights if proposal.kind == WEIGHT else mapping.widths
    table[proposal.value] = (proposal.word, proposal.word)
    for row in rows:
        if proposal.kind == WEIGHT and row.us_weight_class == proposal.value:
            edits.set_weight(row, proposal.value, mapping)
        elif proposal.kind == WIDTH and row.us_width_class == proposal.value:
            edits.set_width(row, proposal.value, mapping)
