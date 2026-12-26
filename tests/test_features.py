import shutil
import time
from pathlib import Path

import pytest
from fontTools.ttLib import TTFont

from font_things import features
from font_things.api import Api
from font_things.glyphs import GlyphFont

FIXTURES = Path(__file__).parent / "fixtures" / "fonts"
REGULAR = "SourceSans3-Regular.otf"


def _open(folder: Path) -> tuple[Api, dict[str, int]]:
    api = Api(str(folder))
    api.initial()
    return api, {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}


def _wait(api: Api) -> dict:
    deadline = time.monotonic() + 60
    state = api.features_state()
    while state["job"] and state["job"]["running"]:
        assert time.monotonic() < deadline, "the job did not finish"
        time.sleep(0.02)
        state = api.features_state()
    return state


def _tags(state: dict, font_id: int) -> list[str]:
    return [f["tag"] for f in state["fonts"][str(font_id)]["features"]]


def test_the_features_are_read_with_the_folder(
    fonts_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    api, ids = _open(fonts_folder)

    def opened(path: Path) -> None:
        raise AssertionError(f"{path} read again")

    monkeypatch.setattr(features, "read_file", opened)
    state = api.features_state()
    assert {"smcp", "c2sc", "ss01"} <= set(_tags(state, ids[REGULAR]))
    names = {f["tag"]: f["name"] for f in state["fonts"][str(ids[REGULAR])]["features"]}
    assert names["ss01"].startswith("Serifed I") and names["smcp"] == ""


def test_read_says_why_a_font_cant_be_read(tmp_path: Path) -> None:
    path = tmp_path / "broken.ttf"
    path.write_bytes(b"nothing")
    read = features.read_file(path)
    assert read["features"] == [] and read["error"]


def test_apply_undo_redo(fonts_folder: Path) -> None:
    api, ids = _open(fonts_folder)
    path = fonts_folder / REGULAR
    others = {p: p.read_bytes() for p in fonts_folder.glob("*.?tf") if p != path}
    original = path.read_bytes()
    before = _tags(api.features_state(), ids[REGULAR])

    # Every font is asked for: only the one with small caps changes.
    api.features_apply(["smcp", "c2sc"], "ss07", " Small caps ", False, list(ids.values()))
    state = _wait(api)
    assert state["report"]["saved"] == 1 and state["report"]["unchanged"] == 2
    assert state["undo"] == "Features: smcp and c2sc to ss07 on 1 font"
    assert _tags(state, ids[REGULAR]) == sorted([*before, "ss07"])
    names = {f["tag"]: f["name"] for f in state["fonts"][str(ids[REGULAR])]["features"]}
    assert names["ss07"] == "Small caps"
    assert {p: p.read_bytes() for p in others} == others
    changed = path.read_bytes()

    state = api.features_undo()
    assert path.read_bytes() == original
    assert _tags(state, ids[REGULAR]) == before
    state = api.features_redo()
    assert path.read_bytes() == changed and "ss07" in _tags(state, ids[REGULAR])


def test_remove_the_original_features(fonts_folder: Path, tmp_path: Path) -> None:
    api, ids = _open(fonts_folder)
    out = tmp_path / "out"
    api.features_apply(["smcp"], "ss07", "", True, [ids[REGULAR]], str(out))
    state = _wait(api)
    # Copies are no step of Undo, and the font of the folder stays as it was.
    assert state["undo"] is None and "smcp" in _tags(state, ids[REGULAR])
    tags = {f["tag"] for f in features.read_file(out / REGULAR)["features"]}
    assert "ss07" in tags and "smcp" not in tags


def test_a_tag_of_the_font_is_not_written_over(fonts_folder: Path) -> None:
    api, ids = _open(fonts_folder)
    original = (fonts_folder / REGULAR).read_bytes()
    api.features_apply(["smcp"], "ss01", "", True, [ids[REGULAR]])
    assert _wait(api)["report"]["unchanged"] == 1
    assert (fonts_folder / REGULAR).read_bytes() == original


@pytest.mark.parametrize(
    ("old", "new"), [([], "ss07"), (["smcp"], ""), (["smcp"], "è"), (["smcp"], "smcp")]
)
def test_a_wrong_choice_is_refused(fonts_folder: Path, old: list[str], new: str) -> None:
    api, ids = _open(fonts_folder)
    with pytest.raises(ValueError):
        api.features_apply(old, new, "", False, [ids[REGULAR]])


def test_a_name_that_cant_be_added_says_what_to_do(fonts_folder: Path) -> None:
    path = fonts_folder / REGULAR
    with TTFont(path) as font:
        font["name"].setName("Font Squirrel", 55555, 3, 1, 0x409)
        font.save(path)
    api, ids = _open(fonts_folder)
    original = path.read_bytes()
    api.features_apply(["smcp"], "ss07", "Small caps", False, [ids[REGULAR]])
    report = _wait(api)["report"]
    if report["failed"]:  # foundrytools-cli 3.11.0; a later one adds the name
        assert "Check › Problems" in report["fonts"][0]["messages"][0]
        assert path.read_bytes() == original
    else:
        assert report["saved"] == 1


def _preview(name: str, tags: list[str], text: str = "") -> dict:
    font = GlyphFont(FIXTURES / name)
    return features.preview(font.font, font.hb_face, font.codes, text, tags)


@pytest.mark.parametrize("tag", ["smcp", "c2sc", "liga", "frac", "ss04", "zero", "onum", "dlig"])
def test_the_preview_shows_what_a_feature_changes(tag: str) -> None:
    preview = _preview(REGULAR, [tag])
    assert preview["count"] > 0 and len(preview["lines"]) <= features.LINES
    assert all(line["before"]["ids"] != line["after"]["ids"] for line in preview["lines"])


def test_the_preview_shows_only_that() -> None:
    # The alternate g of ss04 is one glyph: nothing else is drawn.
    preview = _preview(REGULAR, ["ss04"])
    assert preview["count"] == 1 and len(preview["lines"][0]["before"]["ids"]) == 1
    # Localized forms are in the line of their language.
    languages = [line["language"] for line in _preview("IBMPlexSans-Bold.ttf", ["locl"])["lines"]]
    assert all(languages)


def test_the_preview_of_a_text_typed(fonts_folder: Path) -> None:
    api, ids = _open(fonts_folder)
    (line,) = api.features_draw(ids[REGULAR], "Ab", ["smcp"])["lines"]
    assert line["before"]["ids"][0] == line["after"]["ids"][0]
    assert line["before"]["ids"][1] != line["after"]["ids"][1]
    assert line["after"]["glyphs"][1][0].startswith("M") and line["after"]["width"] > 0
    # A font without the feature has nothing to show.
    assert api.features_draw(ids["IBMPlexSans-Bold.ttf"], "", ["smcp"])["lines"] == []


def test_sets_of_gpos_are_not_free(fonts_folder: Path, tmp_path: Path) -> None:
    path = shutil.copy(fonts_folder / REGULAR, tmp_path)
    with TTFont(path) as font:
        font["GPOS"].table.FeatureList.FeatureRecord[0].FeatureTag = "ss08"
        assert features.read(font)["taken"] == ["ss08"]
