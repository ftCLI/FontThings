"""Fonts › Features: what each feature changes, and a text with some of them on."""

from pathlib import Path

import pytest
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

from font_things import feature_view
from font_things.api import Api
from font_things.glyphs import GlyphFont

FIXTURES = Path(__file__).parent / "fixtures" / "fonts"
REGULAR = "SourceSans3-Regular.otf"
VARIABLE = "SourceSans3VF-Upright.otf"


def _open(folder: Path) -> tuple[Api, dict[str, int]]:
    api = Api()
    snap = api.open(str(folder))
    assert snap is not None
    return api, {f["file"]: f["id"] for f in snap["folder"]["fonts"]}


def _built(path: Path, codes: dict[int, str], others: list[str], code: str) -> GlyphFont:
    """A font of squares, each of its own width, with these features."""
    order = [".notdef", *codes.values(), *others]
    glyphs = {}
    for i, name in enumerate(order):
        pen = TTGlyphPen(None)
        pen.moveTo((0, 0))
        pen.lineTo((0, 500))
        pen.lineTo((100 + i * 10, 500))
        pen.closePath()
        glyphs[name] = pen.glyph()
    builder = FontBuilder(1000, isTTF=True)
    builder.setupGlyphOrder(order)
    builder.setupCharacterMap(codes)
    builder.setupGlyf(glyphs)
    builder.setupHorizontalMetrics({n: (300 + i, 0) for i, n in enumerate(order)})
    builder.setupHorizontalHeader(ascent=800, descent=-200)
    builder.setupNameTable({"familyName": "Squares", "styleName": "Regular"})
    builder.setupOS2()
    builder.setupPost()
    addOpenTypeFeaturesFromString(builder.font, code)
    builder.save(path)
    return GlyphFont(path)


def test_the_features_are_all_there(fonts_folder: Path) -> None:
    api, ids = _open(fonts_folder)
    found = {f["tag"]: f for f in api.feature_view(ids[REGULAR])["features"]}
    font = TTFont(fonts_folder / REGULAR)
    tags = {r.FeatureTag for t in ("GSUB", "GPOS") for r in font[t].table.FeatureList.FeatureRecord}
    assert set(found) == tags
    assert found["smcp"] == {"tag": "smcp", "name": "", "tables": ["GSUB"], "auto": False}
    assert found["kern"]["tables"] == ["GPOS"] and found["kern"]["auto"]
    assert found["ss01"]["name"].startswith("Serifed I")


def test_a_font_without_features(tmp_path: Path) -> None:
    f = _built(tmp_path / "plain.ttf", {97: "a"}, [], "")
    assert feature_view.listing(f) == {"features": [], "languages": []}
    assert feature_view.text(f, "a", [], "", {})["changes"] == {}


def test_an_example_is_a_text_that_changes(fonts_folder: Path) -> None:
    api, ids = _open(fonts_folder)
    order = TTFont(fonts_folder / REGULAR).getGlyphOrder()
    small, kern = api.feature_examples(ids[REGULAR], ["smcp", "kern"], {}, 5)
    first = small["items"][0]
    assert (small["count"], len(small["items"]), first["text"]) == (72, 5, "a")
    assert [order[i] for x in ("before", "after") for i in first[x]["ids"]] == ["a", "A.s"]
    # The pairs of letters come first, the strongest before; only the space changes.
    widths = [x["wider"] for x in kern["items"]]
    assert all(x["text"].isalpha() for x in kern["items"])
    assert widths == sorted(widths, key=abs, reverse=True) and widths[0] < 0
    pair = kern["items"][0]
    assert pair["before"]["ids"] == pair["after"]["ids"]
    assert pair["after"]["width"] - pair["before"]["width"] == pair["wider"]


def test_marks_and_forms_of_a_language(tmp_path: Path) -> None:
    f = _built(
        tmp_path / "marks.ttf",
        {97: "a", 105: "i", 0x301: "acute"},
        ["i.tr"],
        """
        languagesystem DFLT dflt; languagesystem latn dflt; languagesystem latn TRK;
        markClass acute <anchor 50 400> @TOP;
        feature locl { script latn; language TRK; sub i by i.tr; } locl;
        feature mark { pos base a <anchor 200 700> mark @TOP; } mark;
        """,
    )
    assert [x["key"] for x in feature_view.listing(f)["languages"]] == ["latn/TRK"]
    mark = feature_view.examples(f, "mark", {}, 5)
    assert [x["text"] for x in mark["items"]] == ["a\u0301"]
    locl = feature_view.examples(f, "locl", {}, 5)
    assert [(x["text"], x["language"]["code"]) for x in locl["items"]] == [("i", "tr")]
    assert feature_view.text(f, "i", ["locl", "mark"], "", {})["names"] == ["i"]
    assert feature_view.text(f, "i", ["locl", "mark"], "latn/TRK", {})["names"] == ["i.tr"]


def test_a_text_with_features_on(fonts_folder: Path) -> None:
    api, ids = _open(fonts_folder)
    usual = [f["tag"] for f in api.feature_view(ids[REGULAR])["features"] if f["auto"]]
    plain = api.feature_text(ids[REGULAR], "ff 1", usual, "", {})
    assert "smcp" in plain["changes"] and "liga" in plain["changes"]
    assert "dlig" not in plain["changes"]
    small = api.feature_text(ids[REGULAR], "ff 1", [*usual, "smcp"], "", {})
    assert small["names"][0] == "F.s"
    # The one that is on shows the text with it, as when it was off.
    assert small["changes"]["smcp"]["after"] == small["drawn"]
    assert small["changes"]["smcp"]["before"] == plain["drawn"]


def test_the_forms_of_arabic_stay_in_their_place(tmp_path: Path) -> None:
    """A feature HarfBuzz applies by itself is not asked for: it would go on every letter."""
    f = _built(
        tmp_path / "arabic.ttf",
        {0x628: "beh"},
        ["beh.init", "beh.medi", "beh.fina"],
        """
        languagesystem DFLT dflt; languagesystem arab dflt;
        feature init { sub beh by beh.init; } init;
        feature medi { sub beh by beh.medi; } medi;
        feature fina { sub beh by beh.fina; } fina;
        """,
    )
    forms = ["init", "medi", "fina"]
    word = feature_view.text(f, "\u0628" * 3, forms, "", {})
    assert word["names"] == ["beh.fina", "beh.medi", "beh.init"]
    assert set(word["changes"]) == set(forms)
    off = feature_view.text(f, "\u0628" * 3, ["medi", "fina"], "", {})
    assert off["names"] == ["beh.fina", "beh.medi", "beh"]
    for tag in forms:
        assert feature_view.examples(f, tag, {}, 5)["count"] == 1


@pytest.mark.parametrize("weight", [200, 900])
def test_the_axes_move_the_examples(weight: int) -> None:
    f = GlyphFont(FIXTURES / VARIABLE)
    default, moved = (
        feature_view.examples(f, "smcp", at, 1)["items"][0]["after"]
        for at in ({}, {"wght": weight})
    )
    assert (default["glyphs"] == moved["glyphs"]) is (weight == 200)
