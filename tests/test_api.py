import time
from pathlib import Path

import pytest
from foundrytools_cli.lib.operations import OperationError

from font_things.api import LOG_LIMIT, Api


def test_start_screen_without_folder() -> None:
    snap = Api().initial()
    assert snap["folder"] is None and snap["log"] == []


def test_initial_opens_the_folder_once(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder), recursive=True)
    snap = api.initial()
    assert snap["folder"]["recursive"] is True
    assert snap["folder"]["name"] == "fonts"
    assert [f["id"] for f in snap["folder"]["fonts"]] == [0, 1, 2]
    api.close()
    # A reload of the page does not open the folder again.
    assert api.initial()["folder"] is None


def test_pick_folder(fonts_folder: Path) -> None:
    assert Api().pick_folder() is None
    assert Api(folder_dialog=lambda: None).pick_folder() is None
    snap = Api(folder_dialog=lambda: str(fonts_folder)).pick_folder()
    assert snap is not None and len(snap["folder"]["fonts"]) == 3


def test_log(fonts_folder: Path) -> None:
    (fonts_folder / "broken.ttf").write_bytes(b"nope")
    api = Api()
    snap = api.open(str(fonts_folder))
    texts = [e["text"] for e in snap["log"]]
    assert texts[0].startswith("Opened ") and texts[0].endswith(": 3 fonts")
    assert texts[1].startswith("Not read: broken.ttf")
    assert snap["log"][1]["level"] == "warning"
    snap = api.close()
    assert snap["log"][-1]["text"].startswith("Closed ")
    assert api.clear_log()["log"] == []


def test_log_is_bounded(fonts_folder: Path) -> None:
    api = Api()
    for _ in range(LOG_LIMIT):
        api.open(str(fonts_folder))
    assert len(api.snapshot()["log"]) == LOG_LIMIT


def test_fonts_and_details(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    snap = api.initial()
    fonts = snap["folder"]["fonts"]
    assert snap["folder"]["families"] == 2
    assert fonts[0]["format"] == "TTF" and fonts[0]["family"] == "IBM Plex Sans"
    assert api.details(2)["file"] == "SourceSans3-Regular.otf"
    with pytest.raises(ValueError):
        api.details(3)


def test_reload(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    (fonts_folder / "SourceSans3-It.otf").unlink()
    assert len(api.reload()["folder"]["fonts"]) == 2
    api.close()
    with pytest.raises(RuntimeError):
        api.reload()
    with pytest.raises(RuntimeError):
        api.details(0)


def _wait(api: Api) -> dict:
    deadline = time.monotonic() + 60
    state = api.fix_state()
    while state["job"] and state["job"]["running"]:
        assert time.monotonic() < deadline, "the job did not finish"
        time.sleep(0.05)
        state = api.fix_state()
    return state


def test_fix_check_and_apply(variable_folder: Path, tmp_path: Path) -> None:
    api = Api(str(variable_folder))
    api.initial()
    state = api.fix_state()
    assert state["results"] is None and state["job"] is None and len(state["catalog"]) >= 18
    assert api.snapshot()["folder"]["fixes_needed"] is None
    api.fix_check()
    state = _wait(api)
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    vf = str(ids["TestVF.ttf"])
    assert state["results"][vf]["fix.fs-selection"]["status"] == "needed"
    assert api.snapshot()["folder"]["fixes_needed"] > 0

    # Copies: the folder is not checked again.
    out = tmp_path / "out"
    api.fix_apply(["fix.fs-selection"], [int(vf)], str(out), True)
    state = _wait(api)
    assert state["report"]["saved"] == 1 and (out / "TestVF.ttf").is_file()
    assert state["results"][vf]["fix.fs-selection"]["status"] == "needed"

    # Overwritten: only the saved font is read and checked again, the other results are kept.
    others = {k: v for k, v in state["results"].items() if k != vf}
    api.fix_apply(["fix.fs-selection"], [int(vf)])
    state = _wait(api)
    assert state["job"]["kind"] == "check" and state["job"]["total"] == 1
    assert state["report"]["saved"] == 1
    assert state["results"][vf]["fix.fs-selection"]["status"] == "ok"
    assert {k: v for k, v in state["results"].items() if k != vf} == others
    texts = [e["text"] for e in api.snapshot()["log"]]
    assert any(t.startswith("Fix done: 1 saved") for t in texts)

    # Nothing saved: nothing is checked again.
    api.fix_apply(["fix.fs-selection"], [int(vf)])
    state = _wait(api)
    assert state["job"]["kind"] == "apply" and state["report"]["unchanged"] == 1


def test_fix_apply_undo_redo(variable_folder: Path, tmp_path: Path) -> None:
    api = Api(str(variable_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    vf = ids["TestVF.ttf"]
    path = variable_folder / "TestVF.ttf"
    original = path.read_bytes()
    api.fix_check()
    _wait(api)

    # Copies are no step.
    api.fix_apply(["fix.fs-selection"], [vf], str(tmp_path / "out"))
    state = _wait(api)
    assert state["report"]["overwrite"] is False and state["undo"] is None

    api.fix_apply(["fix.fs-selection"], [vf])
    state = _wait(api)
    assert state["report"]["overwrite"] is True and "before" not in state["report"]["fonts"][0]
    assert state["undo"] == "Check: Style flags on 1 font" and state["redo"] is None
    fixed = path.read_bytes()
    assert fixed != original
    assert state["results"][str(vf)]["fix.fs-selection"]["status"] == "ok"

    # Undo puts the file back, and the font is checked again: it needs the fix again.
    state = api.fix_undo()
    assert path.read_bytes() == original
    assert state["undo"] is None and state["redo"] == "Check: Style flags on 1 font"
    state = _wait(api)
    assert state["results"][str(vf)]["fix.fs-selection"]["status"] == "needed"
    # The other tools take back the same step: the steps are the folder's.
    assert api.outlines_state()["redo"] == "Check: Style flags on 1 font"
    assert api.metrics_redo()["undo"] == "Check: Style flags on 1 font"
    assert path.read_bytes() == fixed
    _wait(api)

    # A font changed since can't be put back, and nothing is written.
    path.write_bytes(original + b" ")
    with pytest.raises(RuntimeError, match="changed after this step"):
        api.fix_undo()
    assert path.read_bytes() == original + b" "


def test_undo_while_the_fonts_are_checked(variable_folder: Path) -> None:
    api = Api(str(variable_folder))
    api.initial()
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    vf = ids["TestVF.ttf"]
    path = variable_folder / "TestVF.ttf"
    original = path.read_bytes()
    api.fix_check()
    _wait(api)
    api.fix_apply(["fix.fs-selection"], [vf])
    _wait(api)

    # A check that reads the fonts doesn't keep a write from being taken back: it starts again.
    api.fix_check()
    api.outlines_check(["font.sort-glyphs"], list(ids.values()))
    state = api.metrics_undo()
    assert path.read_bytes() == original and state["redo"] == "Check: Style flags on 1 font"
    state = _wait(api)
    assert state["unchecked"] == []
    assert state["results"][str(vf)]["fix.fs-selection"]["status"] == "needed"
    for _ in range(600):
        outlines = api.outlines_state()
        if not outlines["job"]["running"]:
            break
        time.sleep(0.05)
    assert all("font.sort-glyphs" in outlines["results"][str(i)] for i in ids.values())


def test_fix_apply_after_changing_params_checks_every_font(variable_folder: Path) -> None:
    api = Api(str(variable_folder))
    api.initial()
    api.fix_check()
    state = _wait(api)
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    api.fix_set_param("fix.italic-angle", "min_slant", 3)
    api.fix_apply(["fix.fs-selection"], [ids["TestVF.ttf"]])
    state = _wait(api)
    assert state["job"]["kind"] == "check" and state["job"]["total"] == len(ids)
    assert state["stale"] is False


def test_fix_params(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    state = api.fix_set_param("fix.overlaps-bit", "mode", "set")
    assert state["params"]["fix.overlaps-bit"] == {"mode": "set"} and state["stale"] is False
    api.fix_check()
    _wait(api)
    assert api.fix_set_param("fix.italic-angle", "min_slant", 3)["stale"] is True
    assert api.fix_state()["params"]["fix.italic-angle"]["min_slant"] == 3.0
    state = api.fix_reset_params()
    assert state["params"]["fix.overlaps-bit"] == {"mode": "both"}
    with pytest.raises(OperationError):
        api.fix_set_param("fix.overlaps-bit", "mode", "never")
    with pytest.raises(ValueError):
        api.fix_apply([], [0])


def test_fix_results_cleared_on_open(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    api.fix_check()
    _wait(api)
    api.reload()
    assert api.fix_state()["results"] is None
    api.fix_check()
    api.fix_cancel()
    api.close()
    assert api.fix_state()["job"] is None
    assert api.pick_output_folder() is None


def test_the_edits_that_wait_are_told_before_the_folder_goes(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    assert api.unsaved() == {"fonts": 0, "writing": False, "where": []}
    api.info_edit("OS/2", [0, 1], "os2.weight", 300)
    where = [{"title": "FontThings", "fonts": 2}]
    assert api.unsaved() == {"fonts": 2, "writing": False, "where": where}
    api.info_reset("OS/2", [0])
    assert api.unsaved()["fonts"] == 1
    assert api.info_waiting() == [api._require().fonts[1].file]
    api.close()
    assert api.unsaved() == {"fonts": 0, "writing": False, "where": []}
    assert api.info_waiting() == []


def test_the_window_closes_at_once_only_when_nothing_is_lost(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    assert api._may_close_window() is True
    api.info_edit("OS/2", [0], "os2.weight", 300)
    # The page is asked, and says that it shows its question: closing again asks again.
    assert api._may_close_window() is False
    where = [{"title": "FontThings", "fonts": 1}]
    assert api.quit_asked() == {"fonts": 1, "writing": False, "where": where}
    assert api._may_close_window() is False
    # A page that doesn't answer can't keep the window open.
    assert api._may_close_window() is True

    closed: list[bool] = []
    api._close_window = lambda: closed.append(api._may_close_window())
    api.quit_asked()
    api.quit()
    assert closed == [True]


def test_the_window_asks_when_it_cannot_tell_what_is_lost(
    fonts_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    api = Api(str(fonts_folder))
    api.initial()

    def broken() -> None:
        raise RuntimeError("broken")

    monkeypatch.setattr(api, "_unsaved", broken)
    assert api._may_close_window() is False
    # The page shows its question all the same, or the next try closes the window.
    with pytest.raises(RuntimeError):
        api.quit_asked()
    assert api._may_close_window() is False
    assert api._may_close_window() is True


def test_quitting_lets_the_font_being_written_finish(fonts_folder: Path) -> None:
    api = Api(str(fonts_folder))
    api.initial()
    api.info_edit("OS/2", [0, 1, 2], "os2.weight", 300)
    api.info_write("OS/2")
    closed: list[bool] = []
    # When the window closes, no font is in the middle of being written.
    api._close_window = lambda: closed.append(api.unsaved()["writing"])
    api.quit()
    assert closed == [False]


def test_fix_check_selected_fonts(variable_folder: Path) -> None:
    api = Api(str(variable_folder))
    api.initial()
    fonts = api.snapshot()["folder"]["fonts"]
    first = fonts[0]["id"]
    api.fix_check([first])
    state = _wait(api)
    assert set(state["results"]) == {str(first)}
    assert state["unchecked"] == sorted(f["id"] for f in fonts if f["id"] != first)
    # Without fonts: the ones not checked yet, and the first keeps its results.
    assert api.fix_check()["job"]["total"] == len(fonts) - 1
    state = _wait(api)
    assert len(state["results"]) == len(fonts) and state["unchecked"] == []
