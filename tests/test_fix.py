from pathlib import Path

import pytest
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.operations import OperationError

from font_things.fix import _paragraphs, apply_fixes, bind_params, check_font, fix_catalog


def test_catalog() -> None:
    catalog = fix_catalog()
    ids = [f["id"] for f in catalog]
    assert len(ids) == len(set(ids)) >= 18
    assert ids[0] == "fix.fs-selection"
    by_id = {f["id"]: f for f in catalog}
    overlaps = by_id["fix.overlaps-bit"]
    assert overlaps["title"] == "Overlap flags" and overlaps["scope"] == ["TrueType"]
    assert overlaps["params"][0]["choices"] == ["both", "set", "clear"]
    assert overlaps["params"][0]["flag"] == "--mode"
    assert overlaps["summary"].endswith(".") and "``" not in overlaps["summary"]
    assert any(d.startswith("• ") for d in overlaps["description"])
    mode = by_id["fix.italic-angle"]["params"][1]
    assert "\x08" not in mode["help"] and "1: Only set the italic bits." in mode["help"]
    assert mode["choice_labels"] == {
        "1": "Only set the italic bits",
        "2": "Only set the oblique bit",
        "3": "Set the italic and oblique bits",
    }
    assert overlaps["params"][0]["choice_labels"] == {}


def test_paragraphs() -> None:
    text = "First line.\n\nFixing procedure:\n\n* One\n  more.\n* Two"
    assert _paragraphs(text) == ["First line.", "Fixing procedure:", "• One more.", "• Two"]


def test_bind_params() -> None:
    params = bind_params({"fix.overlaps-bit": {"mode": "set"}})
    assert params["fix.overlaps-bit"] == {"mode": "set"}
    assert params["fix.italic-angle"] == {"min_slant": 2.0, "mode": 1, "caret_offset": False}
    with pytest.raises(OperationError):
        bind_params({"fix.nothing": {}})
    with pytest.raises(OperationError):
        bind_params({"fix.overlaps-bit": {"mode": "never"}})


def test_check_font(variable_folder: Path) -> None:
    params = bind_params({})
    report = check_font(variable_folder / "TestVF.ttf", params)
    # A problem of the values that nothing puts right is there too, with no parameters.
    assert set(report) - set(params) == {"value.postscript-name"}
    assert report["value.postscript-name"]["status"] == "hand"
    assert report["fix.fs-selection"]["status"] == "needed"
    assert report["fix.fs-selection"]["messages"]
    assert report["fix.transformed-components"] == {
        "status": "n/a",
        "reason": "static fonts only",
        "messages": [],
    }
    # No "H": the italic angle can't be measured, and the font is left as it is, with the reason.
    assert report["fix.italic-angle"]["status"] == "ok"
    assert "no glyph for 'H'" in report["fix.italic-angle"]["messages"][0]
    plex = check_font(variable_folder / "IBMPlexSans-Bold.ttf", params)
    assert plex["fix.fs-selection"]["status"] == "ok"
    assert check_font(variable_folder / "missing.ttf", params)["fix.fs-selection"]["status"] == (
        "error"
    )


def test_check_web_font(fonts_folder: Path) -> None:
    from fontTools.ttLib import TTFont

    font = TTFont(fonts_folder / "SourceSans3-Regular.otf")
    font.flavor = "woff2"
    font.save(fonts_folder / "SourceSans3-Regular.woff2")
    report = check_font(fonts_folder / "SourceSans3-Regular.woff2", bind_params({}))
    assert report["fix.fs-selection"]["status"] == "ok"


def test_apply_fixes(variable_folder: Path, tmp_path: Path) -> None:
    params = bind_params({})
    fixes = ["fix.fs-selection", "fix.transformed-components"]
    font = variable_folder / "TestVF.ttf"
    out = tmp_path / "out"
    copy = apply_fixes(font, fixes, params, SaveOptions(output_dir=out, overwrite=True))
    assert copy["status"] == "saved" and Path(copy["out_file"]) == out / "TestVF.ttf"
    assert any(m.startswith("fs-selection: ") for m in copy["messages"])
    assert check_font(out / "TestVF.ttf", params)["fix.fs-selection"]["status"] == "ok"
    # The original is untouched; overwritten, it is fixed.
    assert check_font(font, params)["fix.fs-selection"]["status"] == "needed"
    saved = apply_fixes(font, fixes, params, SaveOptions(overwrite=True))
    assert saved["status"] == "saved" and Path(saved["out_file"]) == font
    again = apply_fixes(font, fixes, params, SaveOptions(overwrite=True))
    assert again["status"] == "unchanged"


def test_apply_fixes_updates_the_modified_date_on_request(variable_folder: Path) -> None:
    params = bind_params({})
    font = variable_folder / "TestVF.ttf"
    before = TTFont(font)["head"].modified
    saved = apply_fixes(font, ["fix.fs-selection"], params, SaveOptions(overwrite=True), True)
    assert saved["status"] == "saved"
    assert TTFont(font)["head"].modified > before


def test_apply_failures(variable_folder: Path) -> None:
    params = bind_params({})
    font = variable_folder / "TestVF.ttf"
    # No "H": nothing to fix, said in the messages; not a failure.
    skipped = apply_fixes(font, ["fix.italic-angle"], params, SaveOptions(overwrite=True))
    assert skipped["status"] == "unchanged"
    assert any("no glyph for 'H'" in m for m in skipped["messages"])
    missing = apply_fixes(variable_folder / "nope.ttf", ["fix.fs-selection"], params, SaveOptions())
    assert missing["status"] == "failed"


def test_the_slope_fix(fonts_folder: Path) -> None:
    path = fonts_folder / "SourceSans3-It.otf"
    fix = "fix.italic-angle"
    # The angle declared (-11) is right within half a degree of the one measured: it stays.
    assert check_font(path, bind_params({}))[fix]["status"] == "ok"
    # A slanted font that says it is upright and Regular.
    font = TTFont(path)
    font["post"].italicAngle = 0
    font["hhea"].caretSlopeRise, font["hhea"].caretSlopeRun, font["hhea"].caretOffset = 1, 0, 0
    font["OS/2"].fsSelection, font["head"].macStyle = 0x40, 0
    for record in font["name"].names:
        if record.nameID == 2:
            record.string = "Regular"
    font.save(path)
    before = path.read_bytes()

    report = check_font(path, bind_params({}))[fix]
    assert report["status"] == "needed"
    # The caret offset is an option, off.
    said = " ".join(report["messages"])
    assert "italic_angle" in said and "caret_offset" not in said
    for offset in (False, True):
        path.write_bytes(before)
        params = bind_params({fix: {"caret_offset": offset}})
        apply_fixes(path, [fix], params, SaveOptions(overwrite=True))
        font = TTFont(path)
        assert font["post"].italicAngle == pytest.approx(-11.3, abs=0.01)
        assert font["hhea"].caretSlopeRun > 0
        assert (font["hhea"].caretOffset < 0) is offset
        assert font["OS/2"].fsSelection & 0x41 == 1 and font["head"].macStyle & 2
        assert font["name"].getDebugName(2) == "Italic"
        assert check_font(path, params)[fix]["status"] == "ok"


def test_the_slope_fix_never_turns_italic_off(fonts_folder: Path) -> None:
    path = fonts_folder / "SourceSans3-Regular.otf"
    font = TTFont(path)
    font["OS/2"].fsSelection, font["head"].macStyle = 0x01, 2
    font.save(path)
    # The fix leaves it as it is, and the check still says it.
    assert check_font(path, bind_params({}))["fix.italic-angle"]["status"] == "hand"
