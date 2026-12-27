import copy
import shutil
import time
from pathlib import Path

import pytest
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables
from foundrytools_cli.lib.batch import SaveOptions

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


def _to(new: str, *old: str, name: str = "") -> dict:
    return {"old": list(old), "new": new, "name": name}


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
    api.features_apply(
        [_to("ss07", "smcp", "c2sc", name=" Small caps ")], False, list(ids.values())
    )
    state = _wait(api)
    assert state["report"]["saved"] == 1 and state["report"]["unchanged"] == 2
    assert state["undo"] == "Feature tags: smcp and c2sc to ss07 on 1 font"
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
    api.features_apply([_to("ss07", "smcp")], True, [ids[REGULAR]], str(out))
    state = _wait(api)
    # Copies are no step of Undo, and the font of the folder stays as it was.
    assert state["undo"] is None and "smcp" in _tags(state, ids[REGULAR])
    tags = {f["tag"] for f in features.read_file(out / REGULAR)["features"]}
    assert "ss07" in tags and "smcp" not in tags


def test_a_tag_of_the_font_is_not_written_over(fonts_folder: Path) -> None:
    api, ids = _open(fonts_folder)
    original = (fonts_folder / REGULAR).read_bytes()
    api.features_apply([_to("ss01", "smcp")], True, [ids[REGULAR]])
    assert _wait(api)["report"]["unchanged"] == 1
    assert (fonts_folder / REGULAR).read_bytes() == original


@pytest.mark.parametrize(
    ("old", "new"), [([], "ss07"), (["smcp"], ""), (["smcp"], "è"), (["smcp"], "smcp")]
)
def test_a_wrong_choice_is_refused(fonts_folder: Path, old: list[str], new: str) -> None:
    api, ids = _open(fonts_folder)
    with pytest.raises(ValueError):
        api.features_apply([_to(new, *old)], False, [ids[REGULAR]])


def test_a_name_goes_in_a_font_with_an_id_that_is_not_valid(fonts_folder: Path) -> None:
    path = fonts_folder / REGULAR
    with TTFont(path) as font:
        last = max(record.nameID for record in font["name"].names)
        font["name"].setName("Font Squirrel", 55555, 3, 1, 0x409)
        font.save(path)
    api, ids = _open(fonts_folder)
    api.features_apply([_to("ss07", "smcp", name="Small caps")], False, [ids[REGULAR]])
    assert _wait(api)["report"]["saved"] == 1
    names = TTFont(path)["name"]
    assert names.getDebugName(last + 1) == "Small caps"
    assert names.getDebugName(55555) == "Font Squirrel"


def _shaped(path: Path, text: str, tag: str, system: tuple[str, str] | None = None) -> list[str]:
    font = GlyphFont(path)
    hb_font = hb.Font(font.hb_face)
    buffer = features._shape(hb_font, text, [tag], True, system)
    return [hb_font.glyph_to_string(info.codepoint) for info in buffer.glyph_infos]


@pytest.mark.parametrize("remove", [False, True])
def test_several_sets_at_once(fonts_folder: Path, remove: bool) -> None:
    api, ids = _open(fonts_folder)
    path = fonts_folder / REGULAR
    original = path.read_bytes()
    before = {tag: _shaped(path, "Ab1(0)", tag) for tag in ("onum", "zero", "ss01")}
    copies = [
        _to("ss07", "c2sc", "smcp", name="All small caps"),
        _to("ss08", "smcp", name="Small caps"),
        _to("cv50", "case", "lnum"),
    ]
    api.features_apply(copies, remove, [ids[REGULAR]])
    state = _wait(api)
    assert state["undo"] == "Feature tags: 3 copies on 1 font"
    # One feature in two sets is removed after the last of them.
    left = {"c2sc", "smcp", "case"} & set(_tags(state, ids[REGULAR]))
    assert left == (set() if remove else {"c2sc", "smcp", "case"})
    names = {f["tag"]: f["name"] for f in state["fonts"][str(ids[REGULAR])]["features"]}
    assert (names["ss07"], names["ss08"]) == ("All small caps", "Small caps")
    assert _shaped(path, "Ab", "ss07") == ["A.s", "B.s"]
    assert _shaped(path, "Ab", "ss08") == ["A", "B.s"]
    assert _shaped(path, "1", "cv50") == ["one.c"]
    # The other features are still the ones they were.
    assert {tag: _shaped(path, "Ab1(0)", tag) for tag in before} == before
    api.features_undo()
    assert path.read_bytes() == original


def test_a_font_without_half_of_a_set_doesnt_get_it(tmp_path: Path) -> None:
    path = Path(shutil.copy(FIXTURES / "SourceSans3-It.otf", tmp_path))
    tags = {f["tag"] for f in features.read_file(path)["features"]}
    assert "case" in tags and "smcp" not in tags
    options = SaveOptions(overwrite=True)
    half = _to("ss07", "case", "smcp")
    assert (
        features.copy_features(
            path, features.check_copies([{**half, "needs": ["smcp"]}]), False, options
        )["status"]
        == "unchanged"
    )
    # The features chosen by hand are copied where they are.
    copied = features.copy_features(path, features.check_copies([half]), False, options)
    assert copied["status"] == "saved"


def test_two_copies_cant_have_a_tag(fonts_folder: Path) -> None:
    api, ids = _open(fonts_folder)
    for copies in (
        [_to("ss07", "smcp"), _to("ss07", "c2sc")],
        [_to("c2sc", "smcp"), _to("ss07", "c2sc")],
    ):
        with pytest.raises(ValueError):
            api.features_apply(copies, False, [ids[REGULAR]])


def test_names_of_the_sets(fonts_folder: Path) -> None:
    api, ids = _open(fonts_folder)
    path = fonts_folder / REGULAR

    def names() -> dict[str, str]:
        read = api.features_state()["fonts"][str(ids[REGULAR])]["features"]
        return {f["tag"]: f["name"] for f in read}

    before = names()
    with TTFont(path) as font:
        records = {(n.nameID, n.platformID, str(n)) for n in font["name"].names}
    named = {"ss01": " Mine ", "ss02": "", "ss19": "No such set"}
    api.features_rename([{"names": named, "fonts": list(ids.values())}])
    state = _wait(api)
    # The other fonts with a set ss01 are changed too, the ones without it are not.
    assert state["report"]["failed"] == 0 and state["report"]["saved"] >= 1
    assert names() == {**before, "ss01": "Mine", "ss02": ""}
    with TTFont(path) as font:
        after = {(n.nameID, n.platformID, str(n)) for n in font["name"].names}
    # The name keeps its ID, the one of ss02 is gone, and nothing else changed.
    assert {i for i, _, _ in records - after} >= {i for i, _, _ in after - records}
    assert len({i for i, _, _ in records - after}) == 2
    assert {text for _, _, text in after - records} == {"Mine"}
    # Once more, nothing changes.
    api.features_rename([{"names": {"ss01": "Mine", "ss02": ""}, "fonts": [ids[REGULAR]]}])
    assert _wait(api)["report"]["unchanged"] == 1
    # A set without a name gets one again.
    api.features_rename([{"names": {"ss02": "Again"}, "fonts": [ids[REGULAR]]}])
    _wait(api)
    assert names()["ss02"] == "Again" and names()["ss03"] == before["ss03"]


def test_each_family_has_its_own_names(fonts_folder: Path) -> None:
    api, ids = _open(fonts_folder)
    others = [n for n in ids if n != REGULAR and "ss01" in _set_names(api, ids[n])]
    assert others
    families = [
        {"names": {"ss01": "One"}, "fonts": [ids[REGULAR]]},
        {"names": {"ss01": "Two"}, "fonts": [ids[others[0]]]},
    ]
    api.features_rename(families)
    # One write, and one step of Undo for both.
    assert _wait(api)["report"]["saved"] == 2
    assert _set_names(api, ids[REGULAR])["ss01"] == "One"
    assert _set_names(api, ids[others[0]])["ss01"] == "Two"
    assert api.features_state()["undo"].startswith("Feature tags: 2 names")
    with pytest.raises(ValueError):
        api.features_rename([])


def _set_names(api: Api, font_id: int) -> dict[str, str]:
    """The names of the features of a font, by tag."""
    read = api.features_state()["fonts"][str(font_id)]["features"]
    return {f["tag"]: f["name"] for f in read}


def test_a_name_two_sets_share_is_not_changed_for_both(tmp_path: Path) -> None:
    path = Path(shutil.copy(FIXTURES / REGULAR, tmp_path))
    with TTFont(path) as font:
        params = {
            r.FeatureTag: r.Feature.FeatureParams
            for r in font["GSUB"].table.FeatureList.FeatureRecord
            if r.Feature.FeatureParams
        }
        for record in font["GSUB"].table.FeatureList.FeatureRecord:
            if record.FeatureTag == "ss02":
                record.Feature.FeatureParams = params["ss01"]
        font.save(path)
    shared = {f["tag"]: f["name"] for f in features.read_file(path)["features"]}
    assert shared["ss01"] == shared["ss02"]
    features.name_features(path, {"ss02": "Two"}, SaveOptions(overwrite=True))
    names = {f["tag"]: f["name"] for f in features.read_file(path)["features"]}
    assert (names["ss01"], names["ss02"]) == (shared["ss01"], "Two")


def test_only_the_sets_have_a_name(fonts_folder: Path) -> None:
    api, ids = _open(fonts_folder)
    for names in ({}, {"smcp": "Small caps"}):
        with pytest.raises(ValueError):
            api.features_rename([{"names": names, "fonts": [ids[REGULAR]]}])


def _without(path: Path, script: str, language: str, tags: set[str]) -> None:
    """A language of its own that has all the features of its script but some."""
    with TTFont(path) as font:
        table = font["GSUB"].table
        records = table.FeatureList.FeatureRecord
        for record in table.ScriptList.ScriptRecord:
            if record.ScriptTag != script:
                continue
            system = copy.deepcopy(record.Script.DefaultLangSys)
            system.FeatureIndex = [
                i for i in system.FeatureIndex if records[i].FeatureTag not in tags
            ]
            new = otTables.LangSysRecord()
            new.LangSysTag, new.LangSys = language.ljust(4), system
            kept = [r for r in record.Script.LangSysRecord if r.LangSysTag != new.LangSysTag]
            record.Script.LangSysRecord = sorted([*kept, new], key=lambda r: r.LangSysTag)
        font.save(path)


def test_the_features_missing_in_a_language(fonts_folder: Path) -> None:
    path = fonts_folder / REGULAR
    _without(path, "latn", "ESP", {"liga", "smcp"})
    # The ligatures of Turkish are left out on purpose.
    _without(path, "latn", "TRK", {"liga"})
    spanish = ("latn", "ESP ")
    assert _shaped(path, "ff", "liga", spanish) == ["f", "f"]
    original = path.read_bytes()
    api, ids = _open(fonts_folder)
    read = api.features_state()["fonts"][str(ids[REGULAR])]["languages"]
    found = {language["key"]: language for language in read}
    assert found["latn/ESP"] == {
        "key": "latn/ESP",
        "script": "Latn",
        "code": "es",
        "missing": ["liga", "smcp"],
    }
    assert "liga" not in found.get("latn/TRK", {"missing": []})["missing"]

    preview = api.features_draw_language(ids[REGULAR], "", "latn/ESP")
    assert preview["count"] > 0
    assert all(line["before"]["ids"] != line["after"]["ids"] for line in preview["lines"])

    api.features_languages(["latn/ESP"], [ids[REGULAR]])
    state = _wait(api)
    assert state["undo"] == "Feature tags: 1 language on 1 font"
    left = {language["key"] for language in state["fonts"][str(ids[REGULAR])]["languages"]}
    assert left == set(found) - {"latn/ESP"}
    assert len(_shaped(path, "ff", "liga", spanish)) == 1
    assert _shaped(path, "b", "smcp", spanish) == ["B.s"]
    assert len(_shaped(path, "ff", "liga", ("latn", "TRK "))) == 2
    api.features_undo()
    assert path.read_bytes() == original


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
