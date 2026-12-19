import shutil
import time
from pathlib import Path

import pytest
from fontTools.ttLib import TTFont
from foundrytools_cli.lib import convert
from foundrytools_cli.lib.core.font import Font

from font_things import converter
from font_things.api import Api
from font_things.workspace import open_workspace

FIXTURES = Path(__file__).parent / "fixtures" / "fonts"


def _wait(api: Api) -> dict:
    deadline = time.monotonic() + 120
    state = api.convert_state()
    while state["job"] and state["job"]["running"]:
        assert time.monotonic() < deadline, "the conversion did not finish"
        time.sleep(0.05)
        state = api.convert_state()
    return state


def test_targets_and_options() -> None:
    assert list(converter.TARGETS) == ["otf", "ttf"]
    otf = converter.bind_options("otf", {})
    assert otf == {
        "mode": "qu2cu",
        "tolerance": 1.0,
        "simplify": 0,
        "target_upm": None,
        "correct_contours": True,
        "check_outlines": False,
        "subroutinize": True,
        "recalc_hinting_data": False,
    }
    # otf2ttf doesn't autohint unless asked.
    assert converter.bind_options("ttf", {})["autohint"] is False
    assert converter.bind_options("ttf", {"tolerance": 1.234})["tolerance"] == 1.23
    assert converter.bind_options("otf", {"target_upm": ""})["target_upm"] is None
    for wrong in ({"tolerance": 4}, {"simplify": 1.5}, {"mode": "fast"}, {"subroutinize": 1}):
        with pytest.raises(ValueError):
            converter.bind_options("otf", wrong)
    with pytest.raises(ValueError, match="Unknown options"):
        converter.bind_options("ttf", {"mode": "tx"})
    with pytest.raises(ValueError, match="Unknown conversion"):
        converter.bind_options("eot", {})


def test_changed_flags() -> None:
    options = converter.bind_options(
        "otf", {"tolerance": 0.5, "subroutinize": False, "target_upm": 1000}
    )
    assert converter.changed_flags("otf", options) == [
        "--tolerance 0.5",
        "--target-upm 1000",
        "--no-subroutinize",
    ]
    # The tolerance counts only for qu2cu.
    tx = options | {"mode": "tx"}
    assert converter.changed_flags("otf", tx) == [
        "--mode tx",
        "--target-upm 1000",
        "--no-subroutinize",
    ]


def test_output_file_is_the_one_of_the_lib(tmp_path: Path) -> None:
    shutil.copy(FIXTURES / "IBMPlexSans-Bold.ttf", tmp_path / "IBMPlexSans-Bold.ttf")
    for flavor in ("woff", "woff2"):
        web = TTFont(FIXTURES / "IBMPlexSans-Bold.ttf")
        web.flavor = flavor
        web.save(tmp_path / f"IBMPlexSans-Bold.{flavor}")
    ws = open_workspace(tmp_path)
    out = tmp_path / "out"
    for entry in ws.fonts:
        font = Font(entry.path)
        for overwrite in (True, False):
            for output_dir in (None, out):
                expected = convert.converted_file_path(
                    font,
                    ".otf",
                    output_dir=converter.output_folder(entry, output_dir),
                    overwrite=overwrite,
                )
                assert converter.output_file(entry, "otf", output_dir, overwrite) == expected
        font.close()
    names = {e.file: converter.output_file(e, "otf", None, True).name for e in ws.fonts}
    assert names == {
        "IBMPlexSans-Bold.ttf": "IBMPlexSans-Bold.otf",
        "IBMPlexSans-Bold.woff": "IBMPlexSans-Bold.otf.woff",
        "IBMPlexSans-Bold.woff2": "IBMPlexSans-Bold.otf.woff2",
    }


def test_plan(variable_folder: Path) -> None:
    ws = open_workspace(variable_folder)
    plans = {e.file: converter.plan_font(e, "otf", None, False) for e in ws.fonts}
    assert plans["SourceSans3-Regular.otf"] == {"status": "n/a", "reason": "Already PostScript"}
    assert plans["TestVF.ttf"] == {"status": "n/a", "reason": "A variable font"}
    bold = plans["IBMPlexSans-Bold.ttf"]
    assert bold["status"] == "ok" and bold["exists"] is False
    assert Path(bold["out_file"]).name == "IBMPlexSans-Bold.otf"
    # A name that is taken: overwritten, or a number is added.
    (variable_folder / "IBMPlexSans-Bold.otf").write_bytes(b"")
    taken = ws.fonts[0]
    assert converter.plan_font(taken, "otf", None, True)["exists"] is True
    numbered = converter.plan_font(taken, "otf", None, False)
    assert Path(numbered["out_file"]).name == "IBMPlexSans-Bold#1.otf"
    assert numbered["exists"] is False
    ttf = {e.file: converter.plan_font(e, "ttf", None, True) for e in ws.fonts}
    assert ttf["IBMPlexSans-Bold.ttf"]["reason"] == "Already TrueType"
    assert ttf["SourceSans3VF-Upright.otf"]["reason"] == "A variable font"
    assert Path(ttf["SourceSans3-It.otf"]["out_file"]).name == "SourceSans3-It.ttf"


def test_convert_font_to_otf_and_back(fonts_folder: Path, tmp_path: Path) -> None:
    ws = open_workspace(fonts_folder)
    bold = next(e for e in ws.fonts if e.file == "IBMPlexSans-Bold.ttf")
    out = tmp_path / "out"
    result = converter.convert_font(bold, "otf", converter.bind_options("otf", {}), out)
    assert result["status"] == "converted", result
    otf = Path(result["out_file"])
    assert otf == out / "IBMPlexSans-Bold.otf"
    assert "CFF " in TTFont(otf) and "glyf" not in TTFont(otf)
    assert (fonts_folder / "IBMPlexSans-Bold.ttf").read_bytes() == (
        FIXTURES / "IBMPlexSans-Bold.ttf"
    ).read_bytes()

    it = next(e for e in ws.fonts if e.file == "SourceSans3-It.otf")
    result = converter.convert_font(
        it, "ttf", converter.bind_options("ttf", {"target_upm": 2048}), out
    )
    assert result["status"] == "converted", result
    ttf = TTFont(result["out_file"])
    assert "glyf" in ttf and ttf["head"].unitsPerEm == 2048
    # Not autohinted by default.
    assert "fpgm" not in ttf

    skipped = converter.convert_font(it, "otf", converter.bind_options("otf", {}), out)
    assert skipped == {"status": "skipped", "messages": ["Already PostScript"], "out_file": ""}


def test_convert_font_tx(fonts_folder: Path, tmp_path: Path) -> None:
    ws = open_workspace(fonts_folder)
    bold = next(e for e in ws.fonts if e.file == "IBMPlexSans-Bold.ttf")
    options = converter.bind_options("otf", {"mode": "tx", "subroutinize": False})
    result = converter.convert_font(bold, "otf", options, tmp_path)
    assert result["status"] == "converted", result
    assert "CFF " in TTFont(result["out_file"])


def test_convert_font_that_fails(fonts_folder: Path, tmp_path: Path) -> None:
    ws = open_workspace(fonts_folder)
    bold = next(e for e in ws.fonts if e.file == "IBMPlexSans-Bold.ttf")
    (fonts_folder / "IBMPlexSans-Bold.ttf").write_bytes(b"broken")
    result = converter.convert_font(bold, "otf", converter.bind_options("otf", {}), tmp_path)
    assert result["status"] == "failed" and result["messages"][0].startswith("The font can't")
    assert not list(tmp_path.glob("*.otf"))


def test_api_convert_adds_the_new_fonts(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    state = api.convert_state()
    assert [t["id"] for t in state["targets"]] == ["otf", "ttf"]
    assert state["flags"] == {"otf": [], "ttf": []}
    state = api.convert_set_option("ttf", "tolerance", 0.5)
    assert state["options"]["ttf"]["tolerance"] == 0.5 and state["flags"]["ttf"] == [
        "--tolerance 0.5"
    ]
    with pytest.raises(ValueError):
        api.convert_set_option("ttf", "tolerance", 9)
    assert api.convert_reset_options("ttf")["options"]["ttf"]["tolerance"] == 1.0

    plan = api.convert_plan("ttf")
    assert [plan[i]["status"] for i in ("0", "1", "2")] == ["n/a", "ok", "ok"]
    with pytest.raises(ValueError, match="None of these fonts"):
        api.convert_run("ttf", [0])

    api.convert_run("ttf", [0, 1, 2])
    state = _wait(api)
    report = state["report"]
    assert report["converted"] == 2 and report["failed"] == 0 and report["total"] == 2
    files = [f["file"] for f in api.snapshot()["folder"]["fonts"]]
    # The new fonts are in the folder, after the others: the ids of the others stay.
    assert files == [
        "IBMPlexSans-Bold.ttf",
        "SourceSans3-It.otf",
        "SourceSans3-Regular.otf",
        "SourceSans3-It.ttf",
        "SourceSans3-Regular.ttf",
    ]
    log = [e["text"] for e in api.snapshot()["log"]]
    assert "Conversion done: 2 of 2 converted" in log
    assert "Added to the folder: 2 new font(s)" in log

    # Again, overwriting: the fonts are read again, not added twice.
    api.convert_run("ttf", [1, 2])
    _wait(api)
    assert len(api.snapshot()["folder"]["fonts"]) == 5


def test_api_convert_elsewhere(fonts_folder: Path, tmp_path: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    out = tmp_path / "converted"
    plan = api.convert_plan("otf", str(out), True)
    assert plan["0"]["out_file"] == str(out / "IBMPlexSans-Bold.otf")
    api.convert_run("otf", [0], str(out))
    state = _wait(api)
    assert state["report"]["converted"] == 1
    assert (out / "IBMPlexSans-Bold.otf").is_file()
    # Outside the folder: the folder stays as it is.
    assert len(api.snapshot()["folder"]["fonts"]) == 3
    # Closing the folder forgets the report.
    api.close()
    assert api.convert_state()["report"] is None


def test_check_outlines_output_is_in_the_messages(fonts_folder: Path, tmp_path: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    api.convert_set_option("otf", "check_outlines", True)
    api.convert_run("otf", [0], str(tmp_path))
    state = _wait(api)
    messages = state["report"]["fonts"][0]["messages"]
    at = messages.index("Checking outlines...")
    # What checkoutlinesufo printed comes after its step, not in the console.
    assert messages[at + 1].startswith("Check outlines: no contours in ")
    assert "uni00AD" in messages[at + 1]
    assert not any("Done with font" in m for m in messages)
    log = [e["text"] for e in api.snapshot()["log"]]
    assert any(t.startswith("IBMPlexSans-Bold.ttf: Check outlines: no contours") for t in log)


def test_tool_lines() -> None:
    text = (
        "Converting to temp UFO font...\n.null has no contours\nFixed glyph a\n\n"
        "uni00AD has no contours\nDone with font\n"
    )
    assert converter.tool_lines(text) == [
        "Check outlines: no contours in .null, uni00AD",
        "Check outlines: Fixed glyph a",
    ]
