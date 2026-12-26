from foundrytools_cli.lib.assistant.fonts_data import FontRow
from foundrytools_cli.lib.assistant.styles_mapping import StylesMapping

from font_things.naming.family_names import accept_proposal, analyze, apply_change

MAPPING = StylesMapping()


def row(
    family: str, weight: int = 400, width: int = 5, italic: bool = False, optical: str = ""
) -> FontRow:
    r = FontRow(
        file_name=f"{family}-{weight}-{width}-{italic}.ttf",
        family_name=family,
        is_bold=False,
        is_italic=italic,
        is_oblique=False,
        us_width_class=width,
        wdt="",
        width="",
        us_weight_class=weight,
        wgt="",
        weight="",
        slp="",
        slope="",
    )
    r.wgt, r.weight = MAPPING.weight_words(weight)
    r.wdt, r.width = MAPPING.width_words(width)
    r.set_italic(italic, MAPPING)
    r.set_optical(optical, MAPPING)
    return r


def families(rows: list[FontRow], ps: list[str], mapping: StylesMapping = MAPPING) -> list[str]:
    analysis = analyze(rows, ps, mapping)
    for i, change in analysis.changes.items():
        apply_change(rows[i], change, mapping)
    return [r.family_name for r in rows]


def test_weight_and_width_of_the_row_are_removed() -> None:
    rows = [
        row("Barlow"),
        row("Barlow ExtraBold", 800),
        row("Barlow ExtraBold", 800, italic=True),
        row("Barlow Condensed", 700, 3),
        row("Barlow Semi Condensed ExtraBold", 800, 4, italic=True),
    ]
    ps = [
        "Barlow-Regular",
        "Barlow-ExtraBold",
        "Barlow-ExtraBoldItalic",
        "BarlowCondensed-Bold",
        "",
    ]
    analysis = analyze(rows, ps, MAPPING)
    assert [(s.old, s.new, len(s.rows)) for s in analysis.suggestions] == [
        ("Barlow ExtraBold", "Barlow", 2),
        ("Barlow Condensed", "Barlow", 1),
        ("Barlow Semi Condensed ExtraBold", "Barlow", 1),
    ]
    assert rows[1].family_name == "Barlow ExtraBold"  # nothing changes before applying
    assert families(rows, ps) == ["Barlow"] * 5


def test_real_family_names_are_kept() -> None:
    rows = [
        row("Bold Sans", 700),
        row("Roboto Mono", 700),
        row("Big Shoulders Display", 700),
        row("Ultra", 400),
        row("Black", 900),
        row("Black Ops One"),
    ]
    ps = [
        "BoldSans-Bold",
        "RobotoMono-Bold",
        "BigShouldersDisplay-Bold",
        "Ultra-Regular",
        "Black-Regular",
        "",
    ]
    assert analyze(rows, ps, MAPPING).suggestions == []


def test_mapping_word_in_the_postscript_name_is_given_to_the_row() -> None:
    rows = [row("Barlow"), row("Barlow Poster")]
    assert families(rows, ["Barlow-Regular", "Barlow-Poster"]) == ["Barlow", "Barlow"]
    assert rows[1].optical == "Poster"


def test_mapping_word_against_the_class_is_kept() -> None:
    rows = [row("Barlow"), row("Barlow Bold", 400)]
    analysis = analyze(rows, ["Barlow-Regular", "Barlow-Bold"], MAPPING)
    assert analysis.suggestions == []
    assert analysis.kept and "Bold" in analysis.kept[0]


def test_unknown_words_become_mapping_proposals() -> None:
    mapping = StylesMapping()
    rows = [
        row("Barlow"),
        row("Barlow", 700),
        row("Barlow Hairline", 100),
        row("Barlow Hairline", 100, italic=True),
        row("Barlow Compressed", 400, 2),
        row("Barlow Backslant"),
        row("Brand Hairline", 100),
    ]
    ps = [
        "Barlow-Regular",
        "Barlow-Bold",
        "Barlow-Hairline",
        "Barlow-HairlineItalic",
        "BarlowCompressed-Regular",
        "Barlow-Backslant",
        "Brand-Regular",
    ]
    analysis = analyze(rows, ps, mapping)
    assert analysis.suggestions == []
    assert [(p.word, p.kind, p.value, p.replaces, len(p.rows)) for p in analysis.proposals] == [
        ("Hairline", "weight", 100, "", 2),
        ("Compressed", "width", 2, "ExtraCondensed", 1),
    ]
    assert any("Backslant" in k for k in analysis.kept)
    for proposal in analysis.proposals:
        accept_proposal(proposal, rows, mapping)
    assert rows[2].weight == "Hairline" and rows[4].width == "Compressed"
    # Once Hairline is the word of weight 100, it is the row's own weight in "Brand" too.
    assert families(rows, ps, mapping) == [
        "Barlow",
        "Barlow",
        "Barlow",
        "Barlow",
        "Barlow",
        "Barlow Backslant",
        "Brand",
    ]


def test_optical_sizes_of_a_family_are_given_to_the_rows() -> None:
    names = ["Acme Caption", "Acme Text", "Acme Display", "Acme Display ExtraBold", "Other Text"]
    rows = [row(n, 800 if "Extra" in n else 500) for n in names]
    analysis = analyze(rows, [""] * 5, MAPPING)
    assert analysis.suggestions[0].reasons == [
        "“Caption” is one of the optical sizes of this family: optical size set to Caption"
    ]
    # One optical size alone may be the name of the family ("Other Text").
    assert families(rows, [""] * 5) == ["Acme"] * 4 + ["Other Text"]
    assert [r.optical for r in rows] == ["Caption", "Text", "Display", "Display", ""]


def test_unknown_optical_sizes_become_mapping_proposals() -> None:
    mapping = StylesMapping()
    names = ["Acme Caption", "Acme Display", "Acme Micro", "Acme Sm Text"]
    rows = [row(n, w) for n in names for w in (400, 700)]
    # "Text" of "Sm Text" is not taken alone, even if the PostScript name has it.
    ps = [f"Acme-{r.family_name[5:].replace(' ', '')}{r.weight}" for r in rows]
    analysis = analyze(rows, ps, mapping)
    assert [(p.word, p.kind, p.value, len(p.rows)) for p in analysis.proposals] == [
        ("Micro", "optical", 0, 2),
        ("Sm Text", "optical", 0, 2),
    ]
    for proposal in analysis.proposals:
        accept_proposal(proposal, rows, mapping)
    assert families(rows, ps, mapping) == ["Acme"] * 8
    assert [r.optical for r in rows[4:]] == ["Micro", "Micro", "Sm Text", "Sm Text"]


def test_optical_sizes_in_points() -> None:
    mapping = StylesMapping()
    rows = [row("Acme 9pt"), row("Acme 72pt")]
    proposals = analyze(rows, ["", ""], mapping).proposals
    assert [(p.word, p.kind) for p in proposals] == [("9pt", "optical"), ("72pt", "optical")]
    for proposal in proposals:
        accept_proposal(proposal, rows, mapping)
    assert families(rows, ["", ""], mapping) == ["Acme", "Acme"]


def test_a_class_next_to_optical_sizes_is_still_a_class() -> None:
    rows = [row("Acme Caption"), row("Acme Display"), row("Acme Hairline", 100)]
    proposals = analyze(rows, [""] * 3, StylesMapping()).proposals
    assert [(p.word, p.kind, p.value) for p in proposals] == [("Hairline", "weight", 100)]


def test_optical_sizes_as_numbers() -> None:
    mapping = StylesMapping()
    sizes = [str(n) for n in range(100, 501, 50)]
    rows = [row(f"Acme {n}", w) for n in sizes for w in (400, 700)]
    ps = [f"{r.family_name.replace(' ', '')}-{r.weight}" for r in rows]
    proposals = analyze(rows, ps, mapping).proposals
    assert [(p.word, p.kind, len(p.rows)) for p in proposals] == [(n, "optical", 2) for n in sizes]
    for proposal in proposals:
        accept_proposal(proposal, rows, mapping)
    assert families(rows, ps, mapping) == ["Acme"] * 18
    assert [r.optical for r in rows[::2]] == sizes


def test_an_optical_size_of_the_font_that_is_a_number_is_removed() -> None:
    rows = [row("Acme 100", optical="100"), row("Acme 150", optical="150")]
    assert families(rows, ["", ""]) == ["Acme", "Acme"]


def test_numbers_that_tell_the_weight_are_not_optical_sizes() -> None:
    rows = [
        row("Univers 45", 300),
        row("Univers 46", 300, italic=True),
        row("Univers 55", 400),
        row("Univers 57", 400, 3),
        row("Univers 65", 700),
        row("Studio 54"),
    ]
    analysis = analyze(rows, [""] * 6, StylesMapping())
    assert analysis.suggestions == []
    assert all(p.kind != "optical" for p in analysis.proposals)
