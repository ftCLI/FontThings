"""Zones and stems chosen by hand: what is measured, what can be written, the shared Write."""

import time
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont

from font_things import stems
from font_things.api import Api
from font_things.stems import Choice, Zone

REGULAR, ITALIC = "SourceSans3-Regular.otf", "SourceSans3-It.otf"
BASE, X, CAPS = Zone(-12, 0, "baseline"), Zone(486, 498, "top"), Zone(656, 668, "top")
GOOD = Choice(71, (65, 71), 82, (82,), (BASE, X, CAPS))


def _private(path: Path) -> Any:
    return TTFont(path)["CFF "].cff.topDictIndex[0].Private


def _said(choice: Choice) -> list[tuple[str, bool]]:
    return [(p["text"], p["stops"]) for p in stems.problems(choice, 0.039625, 1)]


def test_measure(fonts_folder: Path) -> None:
    found = stems.measure(fonts_folder / REGULAR, whole=False)
    assert len(found.glyphs) == len(stems.LETTERS)
    assert found.now.std_v == _private(fonts_folder / REGULAR).StdVW
    assert found.now.values()["BlueValues"] == _private(fonts_folder / REGULAR).BlueValues
    assert found.found is not None
    assert not stems.problems(found.found, found.blue_scale, found.blue_fuzz)
    letter = next(g for g in found.glyphs if g["code"] == ord("H"))
    assert (letter["low"], letter["high"]) == (0, 656)
    assert [high - low for low, high in letter["v"]] == [83, 84]
    assert len(stems.measure(fonts_folder / REGULAR, whole=True).glyphs) > 500


def test_the_curved_stems_are_measured_when_asked(fonts_folder: Path) -> None:
    def stems_of_o(curves: bool) -> list[Any]:
        found = stems.measure(fonts_folder / REGULAR, whole=False, curves=curves)
        return next(g["v"] for g in found.glyphs if g["code"] == ord("o"))

    assert not stems_of_o(curves=False)
    assert len(stems_of_o(curves=True)) == 2


def test_the_stems_of_an_italic_are_measured_upright(fonts_folder: Path) -> None:
    found = stems.measure(fonts_folder / ITALIC, whole=False)
    assert found.angle == -11
    letter = next(g for g in found.glyphs if g["code"] == ord("H"))
    assert letter["v"]
    assert all(70 <= high - low <= 85 for low, high in letter["v"])


@pytest.mark.parametrize(
    ("choice", "text", "stops"),
    [
        (Choice(None, (), 82, (82,), (BASE, X)), "Choose the standard width of the hori", True),
        (Choice(71, (68, 71), 82, (82,), (BASE, X)), "68 and 71 are less than 5", False),
        (Choice(71, tuple(range(71, 149, 6)), 82, (82,), (BASE, X)), "At most 12 widths", True),
        (Choice(71, (71,), 82, (82,), (X, CAPS)), "The zone of the baseline is missing", True),
        (Choice(71, (71,), 82, (82,), (BASE, Zone(480, 510, "top"))), "480 to 510 is tal", True),
        (Choice(71, (71,), 82, (82,), (BASE, X, Zone(500, 510, "top"))), "498 and 500", True),
        (Choice(71, (71,), 82, (82,), (BASE,)), "To hint the glyphs again", True),
    ],
)
def test_problems(choice: Choice, text: str, stops: bool) -> None:
    (problem,) = _said(choice)
    assert problem[0].startswith(text)
    assert problem[1] is stops


def test_choice_of_the_page() -> None:
    assert stems.choice_of(GOOD.json()) == GOOD
    # The standard width is always one of the widths, and a zone goes from the lower height.
    data = {"std_h": 71, "snap_h": [65], "zones": [{"low": 0, "high": -12, "kind": "baseline"}]}
    assert stems.choice_of(data) == Choice(71, (65, 71), zones=(BASE,))
    for wrong in ({"std_h": 0}, {"std_v": 7.5}, {"zones": [{"low": 0, "high": 1, "kind": "x"}]}):
        with pytest.raises(ValueError):
            stems.choice_of(wrong)


def _open(folder: Path) -> tuple[Api, int]:
    api = Api()
    snap = api.open(str(folder))
    font = next(f["id"] for f in snap["folder"]["fonts"] if f["file"] == REGULAR)
    assert api.stems_state(font)
    return api, font


def _write(api: Api, **more: Any) -> dict[str, Any]:
    api.pending_write(["stems"], **more)
    for _ in range(1200):
        if not api.pending()["job"]["running"]:
            return api.pending()
        time.sleep(0.05)
    raise AssertionError("Still running")


@pytest.mark.parametrize("hint", [True, False])
def test_write_undo_redo(fonts_folder: Path, hint: bool) -> None:
    api, font = _open(fonts_folder)
    path = fonts_folder / REGULAR
    before = path.read_bytes()
    api.stems_choose(font, {**GOOD.json(), "hint": hint})
    assert api.pending()["parts"]["stems"] == {"fonts": [font], "touched": True}
    assert api.unsaved()["fonts"] == 1
    lines = [line["label"] for f in api.pending_review() for line in f["lines"]]
    assert "Standard horizontal stem" in lines
    assert ("Glyphs hinted again" in lines) is hint
    state = _write(api)
    assert state["report"]["saved"] == 1, api.log()
    private = _private(path)
    assert (private.StdHW, private.StemSnapH) == (71, [65, 71])
    assert private.BlueValues == [-12, 0, 486, 498, 656, 668]
    assert not private.rawDict.get("OtherBlues")
    assert not state["parts"]["stems"]["fonts"]
    after = path.read_bytes()

    api.pending_travel()
    assert path.read_bytes() == before
    # It waits again, with its step.
    assert api.pending()["parts"]["stems"]["fonts"] == [font]
    assert api.pending()["undo"]["kind"] == "stems"
    api.pending_travel(False)
    assert path.read_bytes() == after
    assert not api.pending()["parts"]["stems"]["fonts"]


def test_steps_and_what_cannot_be_written(fonts_folder: Path) -> None:
    api, font = _open(fonts_folder)
    now = api.stems_state(font)["now"]
    assert not api.stems_choose(font, now)["changed"]
    assert api.pending()["undo"] is None
    state = api.stems_choose(font, {**now, "std_h": None, "snap_h": []})
    assert state["changed"]
    assert api.pending()["undo"]["title"] == f"Horizontal stems of {REGULAR}"
    assert api.pending()["stems_wrong"][0]["id"] == font
    with pytest.raises(ValueError, match="standard width"):
        api.pending_write(["stems"])
    assert api.stems_pixels(font, "Hx", [12]) is None
    api.stems_choose(font, now)
    assert not api.pending()["parts"]["stems"]["fonts"]
    api.pending_travel()
    assert api.stems_state(font)["choice"]["std_h"] is None
    api.pending_travel()
    assert api.stems_state(font)["choice"] == now


def test_preview(fonts_folder: Path) -> None:
    api, font = _open(fonts_folder)
    same = api.stems_pixels(font, "Hamburg", [14])
    assert same is not None
    assert same["now"] == same["after"]
    api.stems_choose(font, GOOD.json())
    other = api.stems_pixels(font, "Hamburg", [14])
    assert other is not None
    assert other["now"] == same["now"]
    assert other["after"] != other["now"]


def test_a_font_written_by_another_tool(fonts_folder: Path) -> None:
    """What was chosen waits over the values the font has now."""
    api, font = _open(fonts_folder)
    api.stems_choose(font, GOOD.json())
    api.hinting_apply("hinting.zones", [font])
    for _ in range(1200):
        if not api.hinting_state()["job"]["running"]:
            break
        time.sleep(0.05)
    state = api.stems_state(font)
    assert state["changed"]
    assert state["choice"]["zones"] == GOOD.json()["zones"]
    (review,) = api.pending_review()
    line = next(x for x in review["lines"] if x["label"] == "Zones from the baseline up")
    assert line["old"] == " ".join(map(str, _private(fonts_folder / REGULAR).BlueValues))
