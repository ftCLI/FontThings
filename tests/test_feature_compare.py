import shutil
from pathlib import Path

import pytest
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables

from font_things import api as api_module
from font_things import feature_compare, features
from font_things.api import Api

FIXTURES = Path(__file__).parent / "fixtures" / "fonts"
REGULAR = "SourceSans3-Regular.otf"
ITALIC = "SourceSans3-It.otf"


def _by_id(differences: list[dict]) -> dict[str, dict]:
    return {d["id"]: d for d in differences}


def _regular() -> TTFont:
    return TTFont(FIXTURES / REGULAR)


def _without(font: TTFont, tag: str) -> None:
    """Take a feature from every language of a font."""
    table = font["GSUB"].table
    gone = {i for i, r in enumerate(table.FeatureList.FeatureRecord) if r.FeatureTag == tag}
    for i in gone:
        table.FeatureList.FeatureRecord[i].FeatureTag = "zzzz"


def test_the_same_font_twice_has_no_difference() -> None:
    read = feature_compare.read(_regular())
    assert feature_compare.compare({0: read, 1: read}) == []
    assert feature_compare.compare({0: read}) == []


def test_upright_and_italic() -> None:
    found = _by_id(
        feature_compare.compare(
            {i: feature_compare.read(TTFont(FIXTURES / f)) for i, f in enumerate((REGULAR, ITALIC))}
        )
    )
    assert [f["id"] for f in found["feature:smcp:slope"]["fonts"]] == [1]
    # The i of the italic has a form that the upright one doesn't have.
    assert found["characters:ss01:slope"]["fonts"] == [{"id": 0, "texts": ["i"], "name": ""}]
    assert all(d["slope"] for d in found.values())


def test_a_feature_missing_in_one_style_and_one_only_one_style_has() -> None:
    whole, other = _regular(), _regular()
    _without(other, "smcp")
    a, b = feature_compare.read(whole), feature_compare.read(other)
    found = _by_id(feature_compare.compare({0: a, 1: a, 2: b}))
    assert found["feature:smcp"]["fonts"] == [{"id": 2, "texts": [], "name": ""}]
    assert not found["feature:smcp"]["only"] and not found["feature:smcp"]["slope"]
    # Three without it: the one that has it is the one that differs.
    found = _by_id(feature_compare.compare({0: a, 1: b, 2: b, 3: b}))
    assert found["feature:smcp"]["only"]
    assert [f["id"] for f in found["feature:smcp"]["fonts"]] == [0]


def test_characters_a_feature_leaves_as_they_are() -> None:
    other = _regular()
    cmap = other.getBestCmap()
    for record in features.records(other, "GSUB"):
        if record.FeatureTag == "smcp":
            for index in record.Feature.LookupListIndex:
                for subtable in features.subtables(other["GSUB"].table.LookupList.Lookup[index]):
                    subtable.mapping.pop(cmap[ord("b")], None)
                    subtable.mapping.pop(cmap[ord("ß")], None)
    # A character the font doesn't have is no difference of the feature.
    for table in other["cmap"].tables:
        table.cmap.pop(ord("ß"), None)
    reads = {0: feature_compare.read(_regular()), 1: feature_compare.read(other)}
    found = _by_id(feature_compare.compare(reads))
    assert found["characters:smcp"]["fonts"] == [{"id": 1, "texts": ["b"], "name": ""}]


def test_another_name_of_a_set() -> None:
    other = _regular()
    for record in features.records(other, "GSUB"):
        if record.FeatureTag == "ss01":
            record.Feature.FeatureParams = otTables.FeatureParamsStylisticSet()
            record.Feature.FeatureParams.Version = 0
            record.Feature.FeatureParams.UINameID = 2
    a, b = feature_compare.read(_regular()), feature_compare.read(other)
    named = _by_id(feature_compare.compare({0: a, 1: a, 2: b}))["name:ss01"]
    assert named["usual"].startswith("Serifed I")
    assert named["fonts"] == [{"id": 2, "texts": [], "name": "Regular"}]
    # One and one: none is the usual name.
    named = _by_id(feature_compare.compare({0: a, 1: b}))["name:ss01"]
    assert named["usual"] == "" and [f["id"] for f in named["fonts"]] == [0, 1]


def test_the_folder_is_read_a_few_fonts_at_a_time(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for file in (REGULAR, ITALIC):
        shutil.copy(FIXTURES / file, tmp_path)
    (tmp_path / "broken.otf").write_bytes(b"OTTO")
    api = Api(str(tmp_path))
    api.initial()
    monkeypatch.setattr(api_module, "COMPARE_SECONDS", 0)
    assert api.features_compare() == {"left": 2, "total": 2, "families": {}}
    monkeypatch.setattr(api_module, "COMPARE_SECONDS", 60)
    state = api.features_compare()
    assert state["left"] == 0 and list(state["families"]) == ["Source Sans 3"]

    def again(path: Path) -> None:
        raise AssertionError(f"{path} read again")

    monkeypatch.setattr(feature_compare, "read_file", again)
    assert api.features_compare() == state


def test_a_font_that_cant_be_read_is_left_out(tmp_path: Path) -> None:
    path = tmp_path / "broken.otf"
    path.write_bytes(b"OTTO")
    assert feature_compare.read_file(path) is None
