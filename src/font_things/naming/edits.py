"""Changes to the rows, as the assistant's text editor makes them (no Qt)."""

from foundrytools_cli.lib.assistant.fonts_data import FontRow
from foundrytools_cli.lib.assistant.styles_mapping import StylesMapping, StyleWords

MAX_WIDTH, MAX_WEIGHT = 9, 1000
UPRIGHT, ITALIC, OBLIQUE = "upright", "italic", "oblique"
SLOPES = {UPRIGHT: "Upright", ITALIC: "Italic", OBLIQUE: "Oblique"}


def slope_of(row: FontRow) -> str:
    """The slope of a row; the oblique flag wins, as in the slope words."""
    if row.is_oblique:
        return OBLIQUE
    return ITALIC if row.is_italic else UPRIGHT


def set_family(row: FontRow, family_name: str) -> None:
    row.family_name = family_name.strip()


def set_width(row: FontRow, width_class: int, mapping: StylesMapping) -> None:
    """Set usWidthClass and the words of the styles mapping for it."""
    row.us_width_class = width_class
    row.wdt, row.width = mapping.width_words(width_class)


def set_weight(row: FontRow, weight_class: int, mapping: StylesMapping) -> None:
    """Set usWeightClass and the words of the styles mapping for it."""
    row.us_weight_class = weight_class
    row.wgt, row.weight = mapping.weight_words(weight_class)


def set_slope(row: FontRow, slope: str, mapping: StylesMapping) -> None:
    """Set the italic and oblique flags and the slope words."""
    if slope not in SLOPES:
        raise ValueError(f"Unknown slope: {slope}")
    row.is_oblique = slope == OBLIQUE
    row.set_italic(slope == ITALIC, mapping)


def set_optical(row: FontRow, word: str, mapping: StylesMapping) -> None:
    """Set the optical size words from a short or long word; an empty word clears them."""
    row.set_optical(word, mapping)


def set_words(row: FontRow, field: str, words: StyleWords, value: int | str | None) -> None:
    """
    Set words the styles mapping doesn't have, for this row only: with a class (width, weight) or
    a slope (italic, oblique). The optical sizes have only the words.
    """
    if field == "width":
        row.us_width_class = _in_range(value, MAX_WIDTH)
        row.wdt, row.width = words
    elif field == "weight":
        row.us_weight_class = _in_range(value, MAX_WEIGHT)
        row.wgt, row.weight = words
    elif field == "slope":
        if value not in (ITALIC, OBLIQUE):
            raise ValueError(f"No words for the slope: {value}")
        row.is_italic, row.is_oblique = value == ITALIC, value == OBLIQUE
        row.slp, row.slope = words
    elif field == "optical":
        row.opt, row.optical = words
    else:
        raise ValueError(f"Unknown field: {field}")


def _in_range(value: int | str | None, highest: int) -> int:
    if not isinstance(value, int) or not 1 <= value <= highest:
        raise ValueError(f"The class {value} is not between 1 and {highest}.")
    return value


def fields_with_own_words(row: FontRow, mapping: StylesMapping) -> list[str]:
    """The fields of a row whose value is not one of the styles mapping."""
    slopes = {UPRIGHT: ("", ""), ITALIC: mapping.italic, OBLIQUE: mapping.oblique}
    known = {
        "width": mapping.widths.get(row.us_width_class) == (row.wdt, row.width),
        "weight": mapping.weights.get(row.us_weight_class) == (row.wgt, row.weight),
        "slope": slopes[slope_of(row)] == (row.slp, row.slope),
        "optical": (row.opt, row.optical) in [("", ""), *mapping.optical_sizes],
    }
    return [field for field, is_known in known.items() if not is_known]
