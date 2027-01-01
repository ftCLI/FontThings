"""OTF Stemhist: what is measured, what can be written, its Write and Undo, and FontThings."""

import shutil
import time
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont

from font_things import stems
from font_things.api import Api
from font_things.stemhist import StemhistApi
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


def _open(folder: Path, **more: Any) -> tuple[StemhistApi, int]:
    api = StemhistApi([folder], **more)
    state = api.initial()
    font = next(f["id"] for f in state["fonts"] if f["file"] == REGULAR)
    assert api.stems_state(font)
    return api, font


def _write(api: StemhistApi, *args: Any) -> dict[str, Any]:
    api.write(*args)
    assert api._job is not None
    api._job.wait(60)
    state = api.state()
    assert not state["job"]["running"]
    return state


def test_only_static_postscript_fonts_are_opened(fonts_folder: Path, tmp_path: Path) -> None:
    (fonts_folder / "broken.otf").write_bytes(b"OTTO")
    state = StemhistApi().open([str(fonts_folder)])
    assert [f["file"] for f in state["fonts"]] == sorted((ITALIC, REGULAR), key=str.lower)
    assert "broken.otf" in state["skipped"]
    api = StemhistApi([fonts_folder / REGULAR])
    assert [f["file"] for f in api.initial()["fonts"]] == [REGULAR]
    # With nothing to open what was open stays, and at start the reason is said.
    empty = tmp_path / "empty"
    empty.mkdir()
    with pytest.raises(ValueError, match="No static PostScript font"):
        api.open([str(empty)])
    assert len(api.state()["fonts"]) == 1
    assert "No static" in StemhistApi([empty]).initial()["notice"]


@pytest.mark.parametrize("hint", [True, False])
def test_write_undo_redo(fonts_folder: Path, hint: bool) -> None:
    told: list[list[Path]] = []
    api, font = _open(fonts_folder, on_written=told.append)
    path = fonts_folder / REGULAR
    before = path.read_bytes()
    api.stems_choose(font, {**GOOD.json(), "hint": hint})
    assert api.state()["changed"] == [font]
    assert api.unsaved() == {"fonts": 1, "writing": False}
    (review,) = api.review()
    lines = [line["label"] for line in review["lines"]]
    assert "Standard horizontal stem" in lines
    assert ("Glyphs hinted again" in lines) is hint
    state = _write(api)
    assert state["report"] == {"saved": 1, "failed": [], "cancelled": False, "overwrite": True}
    private = _private(path)
    assert (private.StdHW, private.StemSnapH) == (71, [65, 71])
    assert private.BlueValues == [-12, 0, 486, 498, 656, 668]
    assert not private.rawDict.get("OtherBlues")
    assert not state["changed"]
    after = path.read_bytes()

    state = api.travel()
    assert path.read_bytes() == before
    # It waits again, with its step.
    assert state["changed"] == [font]
    assert state["undo"] == f"Zones and stems of {REGULAR}"
    state = api.travel(False)
    assert path.read_bytes() == after
    assert not state["changed"]
    assert told == [[path.resolve()]] * 3


def test_copies_leave_the_fonts_as_they_are(fonts_folder: Path, tmp_path: Path) -> None:
    api, font = _open(fonts_folder)
    before = (fonts_folder / REGULAR).read_bytes()
    api.stems_choose(font, {**GOOD.json(), "hint": False})
    state = _write(api, None, str(tmp_path / "copies"))
    assert state["report"]["saved"] == 1
    assert (fonts_folder / REGULAR).read_bytes() == before
    assert _private(tmp_path / "copies" / REGULAR).StdHW == 71
    # The fonts didn't change: what was chosen still waits.
    assert state["changed"] == [font]


def test_steps_and_what_cannot_be_written(fonts_folder: Path) -> None:
    api, font = _open(fonts_folder)
    measured = api.stems_state(font)
    assert measured is not None
    now = measured["now"]
    assert not api.stems_choose(font, now)["changed"]
    assert api.state()["undo"] is None
    with pytest.raises(ValueError, match="Nothing to write"):
        api.write()
    assert api.stems_choose(font, {**now, "std_h": None, "snap_h": []})["changed"]
    state = api.state()
    assert state["undo"] == f"Horizontal stems of {REGULAR}"
    assert state["wrong"][0]["id"] == font
    with pytest.raises(ValueError, match="standard width"):
        api.write()
    assert api.stems_pixels(font, "Hx", [12]) is None
    api.stems_choose(font, now)
    assert not api.state()["changed"]
    api.travel()
    assert api.stems_state(font)["choice"]["std_h"] is None  # type: ignore[index]
    api.travel()
    assert api.stems_state(font)["choice"] == now  # type: ignore[index]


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


def test_closing_the_window_asks_first(fonts_folder: Path) -> None:
    api, font = _open(fonts_folder)
    assert api._may_close_window()
    api.stems_choose(font, GOOD.json())
    assert not api._may_close_window()
    assert api.quit_asked()["fonts"] == 1
    closed: list[bool] = []
    api._close_window = lambda: closed.append(True)
    api.quit()
    assert closed and api._may_close_window()


def _from_fontthings(folder: Path, name: str) -> tuple[Api, StemhistApi, int]:
    """FontThings opens OTF Stemhist with this font shown: its font there."""
    api = Api()
    fonts = api.open(str(folder))["folder"]["fonts"]
    here = next(f["id"] for f in fonts if f["file"] == name)
    api.tool_open("stemhist", here)
    stemhist = api._own["stemhist"]
    assert isinstance(stemhist, StemhistApi)
    state = stemhist.initial()
    assert next(f["file"] for f in state["fonts"] if f["id"] == state["show"]) == name
    assert stemhist.stems_state(state["show"])
    return api, stemhist, state["show"]


def test_fontthings_reads_again_what_was_written(fonts_folder: Path) -> None:
    api, stemhist, font = _from_fontthings(fonts_folder, REGULAR)
    assert len(stemhist.state()["fonts"]) == 2
    stemhist.stems_choose(font, {**GOOD.json(), "hint": False})
    assert _write(stemhist)["report"]["saved"] == 1
    assert "OTF Stemhist: 1 font written" in [e["text"] for e in api.log()]
    stemhist.travel()
    said = [e["text"] for e in api.log() if "OTF Stemhist" in e["text"]]
    assert said == ["OTF Stemhist: 1 font written"] * 2


def test_fontthings_asks_again(fonts_folder: Path, tmp_path: Path) -> None:
    api, stemhist, font = _from_fontthings(fonts_folder, REGULAR)
    stemhist.stems_choose(font, GOOD.json())
    # The same fonts: only another one is shown, and what was chosen waits.
    fonts = api.snapshot()["folder"]["fonts"]
    api.tool_open("stemhist", next(f["id"] for f in fonts if f["file"] == ITALIC))
    state = stemhist.initial()
    assert state["fonts"][state["show"]]["file"] == ITALIC
    assert state["changed"] == [font]
    # A font is added to the folder: it is there when nothing waits for Write.
    shutil.copy(fonts_folder / REGULAR, fonts_folder / "Another.otf")
    api.reload()
    assert api._own["stemhist"] is stemhist and api.snapshot()["waiting"] == {"stemhist": 1}
    api.tool_open("stemhist")
    state = stemhist.initial()
    assert "Fonts were added" in state["notice"] and len(state["fonts"]) == 2
    stemhist.travel()
    api.tool_open("stemhist")
    state = stemhist.initial()
    assert state["notice"] is None and len(state["fonts"]) == 3


def test_the_fonts_are_those_of_the_folder(fonts_folder: Path, tmp_path: Path) -> None:
    api, stemhist, font = _from_fontthings(fonts_folder, REGULAR)
    made = api.tool_open("stemhist")["made"]
    stemhist.stems_choose(font, GOOD.json())
    # Leaving the folder leaves them too: it is asked about first.
    asked = {"fonts": 1, "writing": False, "where": [{"title": "OTF Stemhist", "fonts": 1}]}
    assert api.unsaved() == asked
    assert "OTF Stemhist has changes waiting for 1 font" in (api._files_blocked() or "")
    other = tmp_path / "other"
    other.mkdir()
    shutil.copy(fonts_folder / "IBMPlexSans-Bold.ttf", other / "IBMPlexSans-Bold.ttf")
    api.open(str(other))
    assert api.snapshot()["waiting"] == {} and api.unsaved()["fonts"] == 0
    # None for it there: it opens with none.
    given = api.tool_open("stemhist", 0)
    assert given == {"made": made + 1, "folder": {"name": "other", "fonts": 1}}
    state = api.tool_call("stemhist", "initial", [])
    assert state["fonts"] == [] and state["notice"] is None
    api.close()
    with pytest.raises(Exception, match="No folder is open"):
        api.tool_open("stemhist")


def test_nothing_is_written_while_fontthings_writes(
    fonts_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    api, stemhist, font = _from_fontthings(fonts_folder, REGULAR)
    stemhist.stems_choose(font, GOOD.json())
    monkeypatch.setattr(api, "_writes_blocked", lambda: "Wait.")
    with pytest.raises(RuntimeError, match="FontThings is writing the fonts"):
        stemhist.write()


def test_a_font_written_by_another_tool(fonts_folder: Path) -> None:
    """What was chosen waits over the values the font has now."""
    api, stemhist, font = _from_fontthings(fonts_folder, REGULAR)
    stemhist.stems_choose(font, GOOD.json())
    fonts = api.snapshot()["folder"]["fonts"]
    api.hinting_apply("hinting.zones", [f["id"] for f in fonts if f["file"] == REGULAR])
    for _ in range(1200):
        if not api.hinting_state()["job"]["running"]:
            break
        time.sleep(0.05)
    state = stemhist.stems_state(font)
    assert state is not None and state["changed"]
    assert state["choice"]["zones"] == GOOD.json()["zones"]
    (review,) = stemhist.review()
    line = next(x for x in review["lines"] if x["label"] == "Zones from the baseline up")
    assert line["old"] == " ".join(map(str, _private(fonts_folder / REGULAR).BlueValues))
