import time
from pathlib import Path

import pytest
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.batch import SaveOptions
from foundrytools_cli.lib.operations import OperationError

from font_things import outlines, subroutines
from font_things.api import Api


def test_catalog() -> None:
    catalog = outlines.catalog()
    assert [c["id"] for c in catalog] == [c.id for c in outlines.COMMANDS]
    by_id = {c["id"]: c for c in catalog}
    remove = by_id["font.remove-glyphs"]
    assert [p["name"] for p in remove["params"]] == ["glyph_names", "unreachable_only"]
    assert remove["params"][0]["multiple"] and remove["params"][0]["label"] == "Names"
    assert by_id["font.correct-contours"]["cli"] == "font correct-contours"
    assert by_id["otf.check-outlines"]["scope"] == ["PostScript", "Static"]


def test_bind_params() -> None:
    params = outlines.bind_params({})
    assert params["ttf.scale-upm"]["target_upm"] == 1000
    assert params["font.remove-glyphs"]["unreachable_only"] is True
    params = outlines.bind_params({"font.sort-glyphs": {"sort_by": "alphabetical"}})
    assert params["font.sort-glyphs"] == {"sort_by": "alphabetical"}
    with pytest.raises(OperationError):
        outlines.bind_params({"font.nothing": {}})
    with pytest.raises(OperationError):
        outlines.bind_params({"font.sort-glyphs": {"sort_by": "size"}})


def test_check_font(fonts_folder: Path) -> None:
    params = outlines.bind_params({"otf.check-outlines": {}})
    report = outlines.check_font(fonts_folder / "SourceSans3-Regular.otf", params)
    assert report["ttf.decompose"] == {
        "status": "n/a",
        "reason": "TrueType fonts only",
        "messages": [],
        "items": [],
    }
    extremes = report["font.add-extremes"]
    assert extremes["status"] == "needed" and "question" in extremes["items"]
    assert report["cmap.rebuild"]["status"] == "needed"
    assert all(" → U+" in item for item in report["cmap.rebuild"]["items"])
    assert report["font.sort-glyphs"]["items"][0].endswith("glyphs move")
    # No names and not only the unreachable glyphs: the command says what it needs.
    params = outlines.bind_params({"font.remove-glyphs": {"unreachable_only": False}})
    report = outlines.check_font(fonts_folder / "SourceSans3-Regular.otf", params)
    assert report["font.remove-glyphs"]["status"] == "missing"


def test_glyph_drawings(fonts_folder: Path) -> None:
    before, after = outlines.run_on_copy(
        fonts_folder / "SourceSans3-Regular.otf",
        "font.add-extremes",
        outlines.bind_params({})["font.add-extremes"],
    )
    drawings = outlines.glyph_drawings(before, after, "question")
    assert drawings["upm"] == 1000
    assert len(drawings["after"]["pts"]) > len(drawings["before"]["pts"])
    assert drawings["before"]["d"].startswith("M")


def _wait(api: Api) -> dict:
    deadline = time.monotonic() + 120
    state = api.outlines_state()
    while state["job"] and state["job"]["running"]:
        assert time.monotonic() < deadline, "the job did not finish"
        time.sleep(0.05)
        state = api.outlines_state()
    return state


def test_apply_undo_redo(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    font_id = ids["SourceSans3-Regular.otf"]
    api.outlines_check(["font.add-extremes"], [font_id])
    state = _wait(api)
    path = fonts_folder / "SourceSans3-Regular.otf"
    original = path.read_bytes()
    assert state["results"][str(font_id)]["font.add-extremes"]["status"] == "needed"

    api.outlines_apply(["font.add-extremes"], [font_id])
    state = _wait(api)
    assert state["report"]["saved"] == 1 and state["report"]["overwrite"]
    assert state["undo"] == "Add extremes on 1 font"
    changed = path.read_bytes()
    assert changed != original
    # The font is checked again after the write: nothing left to add.
    state = _wait(api)
    assert state["results"][str(font_id)]["font.add-extremes"]["status"] == "ok"

    state = api.outlines_undo()
    assert path.read_bytes() == original
    assert state["undo"] is None and state["redo"] == "Add extremes on 1 font"
    state = _wait(api)
    assert state["results"][str(font_id)]["font.add-extremes"]["status"] == "needed"
    api.outlines_redo()
    assert path.read_bytes() == changed
    _wait(api)

    # A font changed by another program can't be put back.
    path.write_bytes(original)
    with pytest.raises(RuntimeError, match="changed after this step"):
        api.outlines_undo()


def test_apply_copies_has_no_undo(fonts_folder: Path, tmp_path: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    out = tmp_path / "out"
    api.outlines_apply(["cmap.rebuild"], [ids["SourceSans3-Regular.otf"]], str(out))
    state = _wait(api)
    assert state["report"]["saved"] == 1 and not state["report"]["overwrite"]
    assert (out / "SourceSans3-Regular.otf").is_file()
    assert state["undo"] is None


def test_outlines_glyph(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    drawings = api.outlines_glyph(ids["SourceSans3-Regular.otf"], "font.add-extremes", "question")
    assert drawings["glyph"] == "question" and drawings["after"] is not None


def test_check_only_what_is_asked(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    regular, it = ids["SourceSans3-Regular.otf"], ids["SourceSans3-It.otf"]
    api.outlines_check(["font.add-extremes"], [regular])
    state = _wait(api)
    assert list(state["results"]) == [str(regular)]
    assert list(state["results"][str(regular)]) == ["font.add-extremes"]

    # Another command, another font: only what was not checked runs; the first check stays.
    api.outlines_check(["font.add-extremes", "cmap.drop-mac"], [regular, it])
    assert api.outlines_state()["job"]["total"] == 2
    state = _wait(api)
    assert set(state["results"][str(regular)]) == {"font.add-extremes", "cmap.drop-mac"}
    assert set(state["results"][str(it)]) == {"font.add-extremes", "cmap.drop-mac"}
    # Nothing left to check: no job.
    before = api.outlines_state()["job"]
    assert api.outlines_check(["cmap.drop-mac"], [regular])["job"] == before

    # A parameter changed: only that command loses its check.
    state = api.outlines_set_param("font.add-extremes", "tolerance", 2)
    assert state["changed"] == ["font.add-extremes"]
    assert set(state["results"][str(regular)]) == {"cmap.drop-mac"}
    api.outlines_check(["font.add-extremes"], [regular])
    state = _wait(api)
    assert state["changed"] == []
    assert "font.add-extremes" in state["results"][str(regular)]
    with pytest.raises(ValueError, match="Check the box"):
        api.outlines_check([], [regular])


def test_the_character_ranges_are_named(fonts_folder: Path) -> None:
    path = fonts_folder / "SourceSans3-Regular.otf"
    font = TTFont(path)
    # Thai, which the font has no letter of, and no Latin 1.
    font["OS/2"].setUnicodeRanges(font["OS/2"].getUnicodeRanges() | {24})
    font["OS/2"].setCodePageRanges(font["OS/2"].getCodePageRanges() - {0})
    font.save(path)
    ids = ["os2.recalc-unicode-ranges", "os2.recalc-codepage-ranges"]
    params = outlines.bind_params({})
    report = outlines.check_font(path, params, ids)
    assert "Remove Thai" in report[ids[0]]["items"]
    assert "Add Latin 1" in report[ids[1]]["items"]
    assert (
        outlines.apply_commands(path, ids, params, SaveOptions(overwrite=True))["status"] == "saved"
    )
    again = outlines.check_font(path, params, ids)
    assert [again[i]["status"] for i in ids] == ["ok", "ok"]


def _scaled(path: Path) -> None:
    """Three composite glyphs: scaled, one that places it, and one that is only flipped."""
    font = TTFont(path)
    glyf = font["glyf"]
    for name, base, transform in (
        ("test.scaled", "o", (0.7, 0, 0, 0.7, 10, 0)),
        ("test.placed", "test.scaled", (1, 0, 0, 1, 25, 5)),
        ("test.flipped", "o", (-1, 0, 0, -1, 600, 500)),
    ):
        pen = TTGlyphPen(dict.fromkeys(font.getGlyphOrder()))
        pen.addComponent(base, transform)
        glyf[name] = pen.glyph()
        glyf[name].recalcBounds(glyf)
        font["hmtx"][name] = (600, glyf[name].xMin)
    font.save(path)


def test_round_coordinates_of_truetype(fonts_folder: Path) -> None:
    path = fonts_folder / "IBMPlexSans-Bold.ttf"
    params = outlines.bind_params({})
    op_id = "otf.round-coordinates"
    # The points of a TrueType font are whole, but where a component is scaled.
    assert outlines.check_font(path, params, [op_id])[op_id]["status"] == "ok"
    _scaled(path)
    assert outlines.check_font(path, params, [op_id])[op_id]["items"] == ["test.scaled"]

    before = TTFont(path)
    exact = before["glyf"]["test.scaled"].getCoordinates(before["glyf"])
    result = outlines.apply_commands(path, [op_id], params, SaveOptions(overwrite=True))
    assert result["status"] == "saved"
    after = TTFont(path)
    glyf = after["glyf"]
    glyph = glyf["test.scaled"]
    assert not glyph.isComposite()
    assert glyph.endPtsOfContours == list(exact[1])
    assert all(
        abs(a - b) <= 0.5
        for new, old in zip(glyph.coordinates, exact[0], strict=True)
        for a, b in zip(new, old, strict=True)
    )
    assert after["hmtx"]["test.scaled"] == (600, glyph.xMin)
    # Whole once the glyph it places is; whole from the start.
    assert glyf["test.placed"].isComposite()
    assert glyf["test.flipped"].isComposite()
    assert outlines.check_font(path, params, [op_id])[op_id]["status"] == "ok"


def test_round_coordinates_is_for_static_fonts(variable_folder: Path) -> None:
    op_id = "otf.round-coordinates"
    report = outlines.check_font(variable_folder / "TestVF.ttf", outlines.bind_params({}), [op_id])
    assert report[op_id]["reason"] == "static fonts only"


def test_the_commands_on_the_outlines_go_one_at_a_time(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    font_id = ids["SourceSans3-Regular.otf"]
    before = (fonts_folder / "SourceSans3-Regular.otf").read_bytes()
    for other in ("font.simplify-contours", "cmap.drop-mac"):
        with pytest.raises(ValueError, match="one at a time"):
            api.outlines_apply(["font.add-extremes", other], [font_id])
    assert (fonts_folder / "SourceSans3-Regular.otf").read_bytes() == before


def test_the_other_commands_are_checked_again_on_the_new_outlines(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    font_id = ids["SourceSans3-Regular.otf"]
    both = ["font.simplify-contours", "font.add-extremes"]
    api.outlines_check(both, [font_id])
    first = _wait(api)["results"][str(font_id)]
    assert {first[op]["status"] for op in both} == {"needed"}
    api.outlines_apply(both[:1], [font_id])
    # The Apply starts a check of what was checked on the font: both, on what it wrote.
    _wait(api)
    after = _wait(api)["results"][str(font_id)]
    assert set(after) == set(both)
    assert after["font.add-extremes"]["status"] == "ok"


def _outlines_and_hints(path: Path) -> list[object]:
    """What each glyph draws, and the operators and the masks of its hints."""
    font = TTFont(path)
    drawn = outlines._outlines(font)
    font["CFF "].cff.desubroutinize()
    strings = font["CFF "].cff.topDictIndex[0].CharStrings
    charstrings = {name: strings[name] for name in font.getGlyphOrder()}
    for charstring in charstrings.values():
        charstring.decompile()
    # The numbers are left out: the first one is a width, written from another start.
    hints = {
        n: [t for t in c.program if isinstance(t, (str, bytes))] for n, c in charstrings.items()
    }
    return [drawn, hints]


def test_subroutines_removed_and_added(fonts_folder: Path) -> None:
    path = fonts_folder / "SourceSans3-Regular.otf"
    params = outlines.bind_params({})
    drawn = _outlines_and_hints(path)
    options = SaveOptions(overwrite=True)

    def check() -> dict[str, dict[str, object]]:
        return outlines.check_font(path, params, [subroutines.ADD, subroutines.REMOVE])

    assert outlines.apply_commands(path, [subroutines.REMOVE], params, options)["status"] == "saved"
    whole = path.stat().st_size
    assert not subroutines.has_subroutines(TTFont(path))
    assert _outlines_and_hints(path) == drawn
    found = check()
    assert found[subroutines.REMOVE]["status"] == "ok"
    assert found[subroutines.REMOVE]["messages"] == ["It has no subroutines"]
    assert found[subroutines.ADD]["status"] == "needed"
    assert str(found[subroutines.ADD]["items"]).endswith("% smaller']")

    assert outlines.apply_commands(path, [subroutines.ADD], params, options)["status"] == "saved"
    assert path.stat().st_size < whole
    assert _outlines_and_hints(path) == drawn
    found = check()
    # Added already: writing the font again would be of no use.
    assert found[subroutines.ADD]["status"] == "ok"
    assert found[subroutines.ADD]["messages"] == ["Subroutines would not make it smaller"]
    assert found[subroutines.REMOVE]["status"] == "needed"
    assert outlines.apply_commands(path, [subroutines.ADD], params, options)["status"] == (
        "unchanged"
    )


def test_subroutines_are_not_for_every_font(fonts_folder: Path, variable_folder: Path) -> None:
    params = outlines.bind_params({})
    both = [subroutines.ADD, subroutines.REMOVE]
    truetype = outlines.check_font(fonts_folder / "IBMPlexSans-Bold.ttf", params, both)
    assert {r["reason"] for r in truetype.values()} == {"PostScript fonts only"}
    assert all(outlines.operation(op).static_only for op in both)

    # The compression of WOFF2 does better without them.
    font = TTFont(fonts_folder / "SourceSans3-Regular.otf")
    font["CFF "].cff.desubroutinize()
    font.flavor = "woff2"
    web = fonts_folder / "Web.woff2"
    font.save(web)
    found = outlines.check_font(web, params, both)
    assert found[subroutines.ADD]["reason"] == "a WOFF2 is smaller without subroutines"
    result = outlines.apply_commands(web, [subroutines.ADD], params, SaveOptions(overwrite=True))
    assert result["status"] == "unchanged"
