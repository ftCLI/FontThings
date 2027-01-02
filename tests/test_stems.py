"""OTF hinting: what is measured, what can be written, its Write and Undo, and FontThings."""

import shutil
import threading
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont
from foundrytools_cli.__main__ import cli
from foundrytools_cli.lib.core.font import Font

from font_things import apart, pixels, stems, stems_recalc
from font_things.api import Api
from font_things.stemhist import StemhistApi
from font_things.stems import Choice, Zone
from font_things.workspace import read_font_file

REGULAR, ITALIC = "SourceSans3-Regular.otf", "SourceSans3-It.otf"
BASE, X, CAPS = Zone(-12, 0, "baseline"), Zone(486, 498, "top"), Zone(656, 668, "top")
STEMS = ["-all", "--max-h-stems", "4", "--max-v-stems", "3"]
GOOD = Choice(71, (65, 71), 82, (82,), (BASE, X, CAPS))
TEXT = "Hamburgefonstiv"


def _private(path: Path) -> Any:
    return TTFont(path)["CFF "].cff.topDictIndex[0].Private


def _said(choice: Choice) -> list[tuple[str, bool]]:
    return [(p["text"], p["stops"]) for p in stems.problems(choice, 0.039625, 1, new_hints=True)]


def test_measure(fonts_folder: Path) -> None:
    found = stems.measure(fonts_folder / REGULAR, whole=False)
    assert len(found.glyphs) == len(stems.LETTERS)
    assert found.now.std_v == _private(fonts_folder / REGULAR).StdVW
    assert found.now.values()["BlueValues"] == _private(fonts_folder / REGULAR).BlueValues
    assert found.found is not None
    assert not stems.problems(found.found, found.blue_scale, found.blue_fuzz, True)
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
        (Choice(71, (71,), 82, (82,), (BASE,)), "New hints need one more zone", True),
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


@pytest.mark.parametrize("hints", ["", "keep"])
def test_write_undo_redo(fonts_folder: Path, hints: str) -> None:
    told: list[list[Path]] = []
    api, font = _open(fonts_folder, on_written=told.append)
    path = fonts_folder / REGULAR
    before = path.read_bytes()
    api.stems_choose(font, {**GOOD.json(), "hints": hints})
    assert api.state()["changed"] == [font]
    assert api.unsaved() == {"fonts": 1, "writing": False}
    (review,) = api.review()
    lines = [line["label"] for line in review["lines"]]
    assert "Standard horizontal stem" in lines
    # The hints were made for the old values: they are made again, unless they are to stay.
    assert ("Hints" in lines) is (hints == "")
    state = _write(api)
    assert state["report"] == {
        "kind": "write",
        "saved": 1,
        "unchanged": 0,
        "failed": [],
        "cancelled": False,
        "overwrite": True,
    }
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
    api.stems_choose(font, {**GOOD.json(), "hints": "keep"})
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


def _bare(path: Path, drop: bool = True) -> None:
    """As a font converted from TrueType: no hints and, with ``drop``, no zones nor stems."""
    with Font(path) as font:
        font.t_cff_.remove_hinting(drop_hinting_data=drop)
        font.save(path)


def _hinted(path: Path) -> bool:
    return bool(read_font_file(path, path.parent).hinting)


def _hint(api: StemhistApi, ids: list[int] | None, *args: Any) -> dict[str, Any]:
    api.change_hints(ids, *args)
    assert api._job is not None
    api._job.wait(60)
    return api.state()


def test_the_hints_alone_are_a_change(fonts_folder: Path) -> None:
    api, font = _open(fonts_folder)
    path = fonts_folder / REGULAR
    before = path.read_bytes()
    now = api.stems_state(font)["choice"]  # type: ignore[index]
    # As they are is no change, and no step.
    assert not api.stems_choose(font, {**now, "hints": "keep"})["changed"]
    assert api.state()["undo"] is None
    assert api.stems_choose(font, {**now, "hints": "new"})["hints"] == "new"
    assert api.state()["undo"] == f"New hints of {REGULAR}"
    assert api.stems_choose(font, {**now, "hints": "remove"})["changed"]
    assert api.state()["undo"] == f"No hints of {REGULAR}"
    assert [line["label"] for line in api.review()[0]["lines"]] == ["Hints"]
    assert _write(api)["report"]["saved"] == 1
    assert not _hinted(path) and _private(path).BlueValues
    assert not next(f for f in api.state()["fonts"] if f["id"] == font)["hinted"]
    state = api.travel()
    assert path.read_bytes() == before and state["changed"] == [font]


def test_the_stems_fixed_alone(fonts_folder: Path) -> None:
    api, font = _open(fonts_folder)
    path = fonts_folder / REGULAR
    now = api.stems_state(font)["choice"]  # type: ignore[index]
    with pytest.raises(ValueError, match="tolerance"):
        api.stems_choose(font, {**now, "hints": "fix", "tolerance": 101})
    api.stems_choose(font, {**now, "hints": "fix"})
    before = stems.read_work(path).now
    _write(api)
    assert _hinted(path)
    after = stems.read_work(path).now
    assert (after.zones, after.snap_h, after.snap_v) == (before.zones, before.snap_h, before.snap_v)
    # Done already: there is nothing to write, and nothing waits any more.
    now = api.stems_state(font)["choice"]  # type: ignore[index]
    api.stems_choose(font, {**now, "hints": "fix"})
    again = path.read_bytes()
    state = _write(api)
    assert (state["report"]["saved"], state["report"]["unchanged"]) == (0, 1)
    assert path.read_bytes() == again and not state["changed"]


def test_removed_with_the_zones(fonts_folder: Path) -> None:
    api, font = _open(fonts_folder)
    state = _hint(api, [font], "remove", True, 10, True)
    assert state["changed"] == [font] and not state["wrong"]
    assert state["undo"] == "Removed the hints of 1 font"
    _write(api)
    private = _private(fonts_folder / REGULAR).rawDict
    assert not _hinted(fonts_folder / REGULAR)
    assert not {"BlueValues", "StdHW", "StdVW", "BlueScale"} & private.keys()


def test_new_hints_measure_the_zones_that_are_missing(fonts_folder: Path) -> None:
    _bare(fonts_folder / REGULAR)
    _bare(fonts_folder / ITALIC, drop=False)
    api, font = _open(fonts_folder)
    other = next(f["id"] for f in api.state()["fonts"] if f["id"] != font)
    kept = _values(api.state(), ITALIC)
    state = _hint(api, None, "new")
    assert sorted(state["changed"]) == sorted([font, other])
    assert state["undo"] == "New hints for 2 fonts"
    assert _values(state, REGULAR)["zones"]
    # Those a font has stay as they are.
    assert _values(state, ITALIC)["zones"] == kept["zones"]
    assert _write(api)["report"]["saved"] == 2
    assert all(_hinted(fonts_folder / name) for name in (REGULAR, ITALIC))
    assert api._writes.undo_title == "Write on 2 fonts"


def test_new_hints_without_letters(fonts_folder: Path) -> None:
    """With no letters the zones can't be measured: the glyphs are hinted without them."""
    path = fonts_folder / REGULAR
    _bare(path)
    with Font(path) as font:
        for table in font.ttfont["cmap"].tables:
            table.cmap = {0xE000 + i: name for i, name in enumerate(table.cmap.values())}
        font.save(path)
    api = StemhistApi([path])
    api.initial()
    state = _hint(api, None, "new")
    assert state["changed"] == [0] and not state["wrong"]
    assert _write(api)["report"] == {
        "kind": "write",
        "saved": 1,
        "unchanged": 0,
        "failed": [],
        "cancelled": False,
        "overwrite": True,
    }
    assert _hinted(path)


def test_fixing_and_removing_need_hints(fonts_folder: Path) -> None:
    _bare(fonts_folder / REGULAR, drop=False)
    api, font = _open(fonts_folder)
    now = api.stems_state(font)["choice"]  # type: ignore[index]
    for hints in ("fix", "remove", "keep"):
        assert not api.stems_choose(font, {**now, "hints": hints})["changed"]
    # Without hints a font whose zones change stays without them.
    chosen = api.stems_choose(font, GOOD.json())
    assert chosen["changed"] and chosen["hints"] == "keep"
    _write(api)
    assert not _hinted(fonts_folder / REGULAR)
    with pytest.raises(ValueError):
        api.change_hints(None, "other")


def test_the_preview_is_as_the_font_written(fonts_folder: Path) -> None:
    """Only the glyphs of the text are hinted for a preview: they come out as in the font."""
    path = fonts_folder / REGULAR
    work = stems.read_work(path)
    for hints in ("new", "fix", "remove"):
        asked = replace(work, choice=replace(work.choice, hints=hints))
        tried = stems.try_choice(path, asked, TEXT)
        with Font(path) as font:
            stems.apply(font, asked, [])
            written = pixels.data_of(font)
        sizes = list(pixels.SIZES)
        drawn = pixels.draw(tried.after, tried.glyphs, sizes)
        assert drawn == pixels.draw(written, tried.glyphs, sizes), hints


def _recalculate(api: StemhistApi, ids: list[int] | None, **options: Any) -> dict[str, Any]:
    api.recalculate(ids, options)
    assert api._job is not None
    api._job.wait(60)
    return api.state()


def _values(state: dict[str, Any], name: str) -> dict[str, Any]:
    return next(f["values"] for f in state["fonts"] if f["file"] == name)  # type: ignore[no-any-return]


@pytest.mark.parametrize(
    ("options", "zones", "stem_args"),
    [
        ({}, [], []),
        ({"keep": False, "stems": False}, ["--replace"], None),
        ({"zones": False, "curves": True, "max_h": 4, "max_v": 3}, None, STEMS),
        (
            {"family": True, "by_hand": {"x-height": [480, 490]}, "angle": 0, "distance": 2},
            ["--family", "-z", "x-height=480,490"],
            ["--italic-angle", "0", "--max-distance", "2"],
        ),
        ({"zones": False, "letters": {"std_h": "E F H T"}}, None, ["--std-h-sample", "EFHT"]),
        ({"zones": False, "samples": False}, None, ["--all-glyphs"]),
    ],
)
def test_recalculate_as_ftcli(
    fonts_folder: Path, tmp_path: Path, options: Any, zones: Any, stem_args: Any
) -> None:
    """The same options give the values that the two commands write."""
    copies = tmp_path / "copies"
    copies.mkdir()
    for name in (REGULAR, ITALIC):
        shutil.copy(fonts_folder / name, copies / name)
    for command, args in (("recalc-zones", zones), ("recalc-stems", stem_args)):
        if args is not None:
            cli.main(["otf", command, str(copies), *args], standalone_mode=False)
    state = _recalculate(_open(fonts_folder)[0], None, **options)
    assert not state["report"]["failed"]
    for name in (REGULAR, ITALIC):
        with TTFont(copies / name) as ttfont:
            wanted = stems.read_now(ttfont).json()
        found = _values(state, name)
        assert found == wanted


def test_recalculate_waits_as_one_step(fonts_folder: Path) -> None:
    api, font = _open(fonts_folder)
    other = next(f["id"] for f in api.state()["fonts"] if f["file"] == ITALIC)
    before = {p.name: p.read_bytes() for p in fonts_folder.glob("*.otf")}
    api.stems_choose(font, {**GOOD.json(), "std_v": 90, "snap_v": [90]})
    # Only the zones of one font: its stems stay as they were chosen, the other font as it was.
    state = _recalculate(api, [font], stems=False, keep=False)
    assert _values(state, REGULAR)["std_v"] == 90
    assert state["changed"] == [font]
    state = _recalculate(api, None)
    assert state["changed"] == [font, other] or state["changed"] == [other, font]
    assert state["undo"] == "Recalculated zones and stems of 2 fonts"
    assert state["report"]["changed"] == state["report"]["total"] == 2
    # A font shown has what was recalculated, and hints its glyphs again as it did.
    shown = api.stems_state(other)
    assert shown is not None and shown["changed"]
    assert shown["choice"]["std_v"] == _values(state, ITALIC)["std_v"]
    # Again: nothing to change, and no step.
    again = _recalculate(api, None)
    assert again["report"]["changed"] == 0 and again["undo"] == state["undo"]
    state = api.travel()
    assert state["changed"] == [font] and _values(state, REGULAR)["std_v"] == 90
    assert before == {p.name: p.read_bytes() for p in fonts_folder.glob("*.otf")}
    api.travel(False)
    written = _write(api)
    assert written["report"]["saved"] == 2 and not written["changed"]
    assert _private(fonts_folder / ITALIC).StdVW == _values(written, ITALIC)["std_v"]


def test_recalculate_stopped_or_wrong(fonts_folder: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    api, font = _open(fonts_folder)
    for wrong in (
        {"zones": False, "stems": False},
        {"max_h": 13},
        {"angle": 90},
        {"by_hand": {"waist": [1, 2]}},
    ):
        with pytest.raises(ValueError):
            api.recalculate(None, wrong)
    real = stems_recalc.recalculate

    def first_fails(path: Path, *args: Any) -> Any:
        if path.name == REGULAR:
            raise ValueError("No horizontal stems found")
        return real(path, *args)

    # A function of the test can't go to another process; one font at a time, to stop in between.
    monkeypatch.setattr(apart, "run", lambda work, *args: work(*args))
    monkeypatch.setattr(apart, "TOGETHER", 1)
    monkeypatch.setattr(stems_recalc, "recalculate", first_fails)
    state = _recalculate(api, None)
    assert state["report"]["failed"] == [f"{REGULAR}: No horizontal stems found"]
    assert state["report"]["changed"] == 1
    api.travel()

    def stops(path: Path, *args: Any) -> Any:
        api.cancel()
        return real(path, *args)

    monkeypatch.setattr(stems_recalc, "recalculate", stops)
    state = _recalculate(api, None)
    assert state["report"]["cancelled"] and not state["changed"] and state["undo"] is None


def test_recalculate_paused(fonts_folder: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    api, _ = _open(fonts_folder)
    real = stems_recalc.recalculate

    paused = threading.Event()

    def waits(path: Path, *args: Any) -> Any:
        paused.wait(20)
        return real(path, *args)

    monkeypatch.setattr(apart, "run", lambda work, *args: work(*args))
    monkeypatch.setattr(apart, "TOGETHER", 1)
    monkeypatch.setattr(stems_recalc, "recalculate", waits)
    api.recalculate(None, {})
    api.pause(True)
    paused.set()
    job = api._job
    assert job is not None
    # After the first font nothing goes on, however long it waits.
    job.wait(1)
    assert job.progress()["paused"] and job.progress()["done"] <= 1
    assert not api.state()["changed"]
    api.pause(False)
    job.wait(60)
    assert job.finished and len(api.state()["changed"]) == 2


def test_values_and_edges_of_every_font(fonts_folder: Path) -> None:
    api, font = _open(fonts_folder)
    state = api.state()
    assert _values(state, REGULAR)["std_v"] == _private(fonts_folder / REGULAR).StdVW
    edges = api.edges([f["id"] for f in state["fonts"]])
    assert edges[str(font)]["ends"]["H"] == [0, 656]
    assert set(edges[str(font)]["ends"]) == set(stems.NAMING)


def _from_fontthings(folder: Path, name: str) -> tuple[Api, StemhistApi, int]:
    """FontThings opens OTF hinting with this font shown: its font there."""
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
    stemhist.stems_choose(font, {**GOOD.json(), "hints": "keep"})
    assert _write(stemhist)["report"]["saved"] == 1
    assert "OTF hinting: 1 font written" in [e["text"] for e in api.log()]
    stemhist.travel()
    said = [e["text"] for e in api.log() if "OTF hinting" in e["text"]]
    assert said == ["OTF hinting: 1 font written"] * 2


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
    asked = {"fonts": 1, "writing": False, "where": [{"title": "OTF hinting", "fonts": 1}]}
    assert api.unsaved() == asked
    assert "OTF hinting has changes waiting for 1 font" in (api._files_blocked() or "")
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
    path = str(fonts_folder / REGULAR)
    cli.main(["otf", "recalc-zones", path, "--replace"], standalone_mode=False)
    state = stemhist.stems_state(font)
    assert state is not None and state["changed"]
    assert state["choice"]["zones"] == GOOD.json()["zones"]
    (review,) = stemhist.review()
    line = next(x for x in review["lines"] if x["label"] == "Zones from the baseline up")
    assert line["old"] == " ".join(map(str, _private(fonts_folder / REGULAR).BlueValues))
