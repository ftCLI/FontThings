import pytest
from foundrytools_cli.lib.assistant.fonts_data import FontRow
from foundrytools_cli.lib.assistant.styles_mapping import StylesMapping

from font_things.naming import edits

MAPPING = StylesMapping()


def _row() -> FontRow:
    return FontRow(
        "A.otf", "A", False, False, False, 5, "Nor", "Normal", 400, "Rg", "Regular", "", ""
    )


def test_width_and_weight_take_the_mapping_words() -> None:
    row = _row()
    edits.set_width(row, 3, MAPPING)
    edits.set_weight(row, 700, MAPPING)
    assert (row.us_width_class, row.wdt, row.width) == (3, "Cn", "Condensed")
    assert (row.us_weight_class, row.wgt, row.weight) == (700, "Bd", "Bold")
    edits.set_weight(row, 450, MAPPING)
    assert (row.wgt, row.weight) == ("450", "450")


def test_slopes() -> None:
    row = _row()
    edits.set_slope(row, edits.ITALIC, MAPPING)
    assert (row.is_italic, row.is_oblique, row.slope) == (True, False, "Italic")
    assert edits.slope_of(row) == edits.ITALIC
    edits.set_slope(row, edits.OBLIQUE, MAPPING)
    assert (row.is_italic, row.is_oblique, row.slope) == (False, True, "Oblique")
    edits.set_slope(row, edits.UPRIGHT, MAPPING)
    assert (row.is_italic, row.is_oblique, row.slp, row.slope) == (False, False, "", "")
    with pytest.raises(ValueError):
        edits.set_slope(row, "bent", MAPPING)


def test_family_and_optical() -> None:
    row = _row()
    edits.set_family(row, "  New  ")
    assert row.family_name == "New"
    edits.set_optical(row, "capt", MAPPING)
    assert (row.opt, row.optical) == ("Capt", "Caption")
    edits.set_optical(row, "", MAPPING)
    assert (row.opt, row.optical) == ("", "")
