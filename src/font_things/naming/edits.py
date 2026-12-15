"""Changes to the rows, as the assistant's text editor makes them (no Qt)."""

from foundrytools_cli.lib.assistant.fonts_data import FontRow
from foundrytools_cli.lib.assistant.styles_mapping import StylesMapping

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
