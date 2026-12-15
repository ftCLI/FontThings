from pathlib import Path

import pytest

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
