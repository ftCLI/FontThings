"""The problems of the values, fixed in the files from Check."""

import time
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.batch import SaveOptions

from font_things import fix, info, problems, value_fixes
from font_things.api import Api

SOURCE_IT, SOURCE_REGULAR = 1, 2


def _open(folder: Path) -> Api:
    app = Api(str(folder))
    app.initial()
    return app


def _wait(app: Api) -> dict[str, Any]:
    deadline = time.monotonic() + 60
    while (state := app.fix_state())["job"] and state["job"]["running"]:
        assert time.monotonic() < deadline, "the job did not finish"
        time.sleep(0.02)
    return state


def _fix(app: Api, fix: str) -> dict[str, Any]:
    app.fix_apply([fix], [int(i) for i, found in app.fix_problems().items() if fix in found])
    report: dict[str, Any] = _wait(app)["report"]
    return report


def _change(path: Path, names: dict[int, str], used: int | None = None) -> None:
    """Names of the font set to these; ``used``: the one that a stylistic set points to."""
    font = TTFont(path)
    for name_id, text in names.items():
        font["name"].setName(text, name_id, 3, 1, 0x409)
    if used is not None:
        records = font["GSUB"].table.FeatureList.FeatureRecord
        next(r for r in records if r.FeatureTag == "ss01").Feature.FeatureParams.UINameID = used
    font.save(path)


def _name(path: Path, name_id: int) -> str | None:
    text: str | None = TTFont(path)["name"].getDebugName(name_id)
    return text


@pytest.fixture
def italic(fonts_folder: Path) -> Path:
    return sorted(fonts_folder.iterdir())[SOURCE_IT]


def test_every_problem_has_one_place_in_the_list() -> None:
    ids = [p for found in value_fixes.PROBLEMS.values() for p in found]
    assert sorted(ids) == sorted(problems.TITLES)


def test_nothing_is_found_in_good_fonts(fonts_folder: Path) -> None:
    assert _open(fonts_folder).fix_problems() == {}


@pytest.mark.parametrize(
    ("keep", "style", "flags"),
    [
        (value_fixes.NAME, "Bold Italic", problems.style_of(True, True)),
        (value_fixes.FLAGS, "Italic", problems.style_of(False, True)),
    ],
)
def test_the_style_name_and_the_flags(
    fonts_folder: Path, italic: Path, keep: str, style: str, flags: str
) -> None:
    _change(italic, {2: "Bold Italic"})
    before = italic.read_bytes()
    app = _open(fonts_folder)
    assert list(app.fix_problems()) == [str(SOURCE_IT)]
    app.fix_set_param("value.style-and-flags", "keep", keep)
    assert _fix(app, "value.style-and-flags")["saved"] == 1
    font = TTFont(italic)
    selection, mac = font["OS/2"].fsSelection, font["head"].macStyle
    assert _name(italic, 2) == style
    assert problems.style_of(bool(selection & 1 << 5), bool(selection & 1)) == flags
    assert problems.style_of(bool(mac & 1), bool(mac & 2)) == flags
    # Nothing was checked: the fix doesn't start a check of the folder.
    assert app.fix_state()["results"] is None and app.fix_problems() == {}
    app.fix_undo()
    assert italic.read_bytes() == before and str(SOURCE_IT) in app.fix_problems()


def test_the_cff_name(fonts_folder: Path, italic: Path) -> None:
    _change(italic, {6: "SourceSans3-Slanted"})
    app = _open(fonts_folder)
    assert _fix(app, "value.cff-name")["saved"] == 1
    assert TTFont(italic)["CFF "].cff.fontNames == ["SourceSans3-Slanted"]
    assert app.fix_problems() == {}


def test_the_spaces_of_the_names(fonts_folder: Path, italic: Path) -> None:
    _change(italic, {1: "Source Sans 3 "})
    app = _open(fonts_folder)
    assert _fix(app, "value.name-spaces")["saved"] == 1
    assert _name(italic, 1) == "Source Sans 3" and app.fix_problems() == {}


def test_a_name_id_in_use_stays(fonts_folder: Path, italic: Path) -> None:
    names = {200: "Webfont 1.0", 55555: "Font Squirrel"}
    regular = sorted(fonts_folder.iterdir())[SOURCE_REGULAR]
    _change(italic, names)
    _change(regular, names, used=200)
    app = _open(fonts_folder)
    assert _fix(app, "value.name-ids")["saved"] == 2
    assert _name(italic, 200) is None and _name(italic, 55555) is None
    assert _name(regular, 200) == "Webfont 1.0" and _name(regular, 55555) is None
    # The one that stays is still said, and the check tells that no fix changes it.
    assert list(app.fix_problems()) == [str(SOURCE_REGULAR)]
    app.fix_check()
    checked = _wait(app)["results"][str(SOURCE_REGULAR)]["value.name-ids"]
    assert checked["status"] == "hand" and "They stay." in checked["messages"][-1]
    assert app.initial()["folder"]["fixes_needed"] >= 1


def test_a_problem_by_hand_is_listed_and_not_run(fonts_folder: Path, italic: Path) -> None:
    _change(italic, {2: "Slanted"})
    app = _open(fonts_folder)
    (found,) = app.fix_problems().values()
    assert found["value.style-name"]["keys"] == ["name.2"]
    state = app.fix_state()
    assert [f["id"] for f in state["catalog"] if f["by_hand"]] == list(value_fixes.BY_HAND)
    assert "value.style-name" not in state["params"]
    with pytest.raises(ValueError, match="Unknown or no fixes"):
        app.fix_apply(["value.style-name"], [SOURCE_IT])


def test_an_edit_that_waits_goes_on_top_of_a_fix(fonts_folder: Path, italic: Path) -> None:
    _change(italic, {1: "Source Sans 3 "})
    app = _open(fonts_folder)
    app.info_command(
        "name", [SOURCE_IT], "name.set-name", {"name_id": 16, "name_string": "Another"}
    )
    # A problem of the edits is not one of the files.
    app.info_command(
        "name", [SOURCE_REGULAR], "name.set-name", {"name_id": 6, "name_string": "Typed-Regular"}
    )
    assert str(SOURCE_REGULAR) in app.info_problems()
    assert list(app.fix_problems()) == [str(SOURCE_IT)]
    assert app.fix_state()["waiting"] == 2
    assert _fix(app, "value.name-spaces")["saved"] == 1
    names = app.info_state("name")["rows"][SOURCE_IT]["names"]
    assert names["1"]["string"] == "Source Sans 3" and names["16"]["after"] == "Another"
    assert app.fix_state()["waiting"] == 2


def test_an_old_os2_table_is_upgraded(fonts_folder: Path, italic: Path) -> None:
    font = TTFont(italic)
    x_height = font["OS/2"].sxHeight
    font["OS/2"].version = 1
    font.save(italic)
    app = _open(fonts_folder)
    assert app.fix_problems().keys() == {str(SOURCE_IT)}
    # The same fix as an edit that waits, in the pages of the values.
    after = app.info_fix("OS/2", [], "upgrade-os2")["rows"][SOURCE_IT]["after"]
    assert after["os2.version"] == info.NEW_OS2
    app.info_reset("OS/2")
    assert _fix(app, "value.os2-version")["saved"] == 1
    os2 = TTFont(italic)["OS/2"]
    assert (os2.version, os2.sxHeight) == (info.NEW_OS2, x_height)
    assert app.fix_problems() == {}


@pytest.mark.parametrize(("declared", "needed"), [(0, True), (999, False)])
def test_only_a_max_context_too_low_is_corrected(italic: Path, declared: int, needed: bool) -> None:
    font = TTFont(italic)
    right = font["OS/2"].usMaxContext
    assert right > 0
    font["OS/2"].usMaxContext = declared
    font.save(italic)
    params = fix.bind_params({})
    found = fix.check_font(italic, params)[fix.MAX_CONTEXT]
    assert found["status"] == ("needed" if needed else "ok")
    fix.apply_fixes(italic, [fix.MAX_CONTEXT], params, SaveOptions(overwrite=True))
    assert TTFont(italic)["OS/2"].usMaxContext == (right if needed else declared)
