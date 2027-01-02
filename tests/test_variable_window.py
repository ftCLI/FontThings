"""The window of the variable fonts: what it reads, its Write and Undo, the exports, FontThings."""

import base64
import threading
import time
from pathlib import Path
from typing import Any

import pytest
from fontTools.fontBuilder import FontBuilder
from fontTools.otlLib.builder import buildStatTable
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

from font_things.api import Api
from font_things.variable import export
from font_things.variable.files import NotWritten
from font_things.variable.font import SAMPLE, NotReadable, read
from font_things.variable.kept import Kept
from font_things.variable.names import names_of, postscript_name
from font_things.variable.window import VariableApi


def make(path: Path, chars: str = SAMPLE, variable: bool = True) -> Path:
    names = [".notdef", *(f"g{ord(c)}" for c in sorted(set(chars)))]
    pen = TTGlyphPen(None)
    for i, point in enumerate([(0, 0), (0, 500), (400, 500)]):
        (pen.lineTo if i else pen.moveTo)(point)
    pen.closePath()
    fb = FontBuilder(1000)
    fb.setupGlyphOrder(names)
    fb.setupCharacterMap({ord(c): f"g{ord(c)}" for c in set(chars)})
    fb.setupGlyf(dict.fromkeys(names, pen.glyph()))
    fb.setupHorizontalMetrics(dict.fromkeys(names, (500, 0)))
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({"familyName": "Test", "styleName": "Regular"})
    if variable:
        fb.setupFvar(
            [("wght", 100, 400, 900, "Weight"), ("TEST", -1, 0, 1, "Test axis")],
            [{"location": {"wght": 700, "TEST": 0.5}, "stylename": "Bold"}],
        )
        fb.font["fvar"].axes[1].flags = 1
    fb.setupOS2()
    fb.setupPost()
    fb.save(path)
    return path


def test_axes_and_instances(tmp_path: Path) -> None:
    info = read(make(tmp_path / "a.ttf"))
    assert info["family"] == "Test"
    assert [(a["tag"], a["min"], a["default"], a["max"], a["hidden"]) for a in info["axes"]] == [
        ("wght", 100, 400, 900, False),
        ("TEST", -1, 0, 1, True),
    ]
    assert info["instances"] == [{"name": "Bold", "at": {"wght": 700, "TEST": 0.5}}]
    assert info["sample"] == SAMPLE


def test_the_sample_is_of_the_letters_of_the_font(tmp_path: Path) -> None:
    assert read(make(tmp_path / "a.ttf", "1АБВ"))["sample"] == "АБВ"


@pytest.mark.parametrize(
    "name, why",
    [
        ("s.ttf", "static font"),
        ("x.ttf", "can't be read"),
        ("x.txt", "not a font"),
        ("gone.ttf", "is not in"),
    ],
)
def test_what_is_not_opened_says_why(tmp_path: Path, name: str, why: str) -> None:
    path = tmp_path / name
    if name == "s.ttf":
        make(path, variable=False)
    elif name != "gone.ttf":
        path.write_bytes(b"nothing")
    with pytest.raises(NotReadable, match=why):
        read(path)


def test_what_is_not_opened_keeps_the_others(tmp_path: Path) -> None:
    a = make(tmp_path / "a.ttf")
    before = a.read_bytes()
    api = VariableApi([a, tmp_path / "missing.ttf"])
    first = api.initial()
    assert [f["file"] for f in first["fonts"]] == ["a.ttf"] and len(first["problems"]) == 1
    assert base64.b64decode(api.data(first["fonts"][0]["id"])) == before
    with pytest.raises(ValueError, match="is not in"):
        api.open([str(tmp_path / "missing.ttf")])
    assert len(api.initial()["fonts"]) == 1
    # Other fonts take the place of these, and have ids of their own.
    b = make(tmp_path / "b.ttf")
    opened = api.open([f'"{b}"'])
    assert [f["file"] for f in opened["fonts"]] == ["b.ttf"]
    assert opened["fonts"][0]["id"] != first["fonts"][0]["id"]
    assert a.read_bytes() == before


def test_a_folder_gives_its_variable_fonts(tmp_path: Path) -> None:
    (tmp_path / "in").mkdir()
    make(tmp_path / "in" / "a.ttf")
    make(tmp_path / "s.ttf", variable=False)
    opened = VariableApi([tmp_path]).initial()
    assert [f["file"] for f in opened["fonts"]] == ["a.ttf"] and not opened["problems"]
    (tmp_path / "none").mkdir()
    assert "no variable font" in VariableApi([tmp_path / "none"]).initial()["notice"]


def test_a_font_changed_outside_is_read_again(tmp_path: Path) -> None:
    path = make(tmp_path / "a.ttf")
    api = VariableApi([path])
    api.initial()
    assert api.fresh() is None
    font = TTFont(path)
    font["name"].setName("Other", 1, 3, 1, 0x409)
    font.save(path)
    again = api.fresh()
    assert again and again["fonts"][0]["family"] == "Other"
    assert api.fresh() is None
    path.unlink()
    gone = api.fresh()
    assert gone and "is not in" in gone["problems"][0] and api.fresh() is None


def test_what_is_kept_is_there_the_next_time(tmp_path: Path) -> None:
    path = tmp_path / "app" / "kept.json"
    api = VariableApi(kept=path)
    api.keep("other", 400)
    api.keep("families", {"A": {"roles": {"EXPO": "weight"}}})
    api.keep("other", None)
    assert VariableApi(kept=path).initial()["kept"] == {
        "families": {"A": {"roles": {"EXPO": "weight"}}}
    }
    path.write_text("not json")
    assert VariableApi(kept=path).initial()["kept"] == {}


NOTHING: dict[str, Any] = {"values": {}, "order": None, "instances": []}
BOLD = {"wght": 700, "TEST": 0.5}


def family(folder: Path) -> Path:
    """A variable font with STAT, where ``ital`` is an axis that fvar doesn't have."""
    path = make(folder / "a.ttf")
    font = TTFont(path)
    weight = [
        {"value": 400, "name": "Regular", "flags": 2, "linkedValue": 700},
        {"value": 700, "name": "Bold"},
        {"nominalValue": 900, "rangeMinValue": 800, "rangeMaxValue": 900, "name": "Black"},
    ]
    buildStatTable(
        font,
        [
            {"tag": "wght", "name": "Weight", "values": weight},
            {"tag": "TEST", "name": "Test axis", "values": []},
            {
                "tag": "ital",
                "name": "Italic",
                "values": [{"value": 0, "name": "Roman", "flags": 2}],
            },
        ],
    )
    font.save(path)
    return path


def stat(font: TTFont) -> list[tuple[str, int, float, str, int]]:
    table = font["STAT"].table
    tags = [a.AxisTag for a in table.DesignAxisRecord.Axis]
    return [
        (
            tags[v.AxisIndex],
            v.Format,
            v.NominalValue if v.Format == 2 else v.Value,
            font["name"].getDebugName(v.ValueNameID),
            v.Flags,
        )
        for v in table.AxisValueArray.AxisValue
    ]


def instances(font: TTFont) -> list[tuple[str, dict[str, float]]]:
    name = font["name"].getDebugName
    return [(name(i.subfamilyNameID), i.coordinates) for i in font["fvar"].instances]


def test_save_writes_only_what_changed_and_undo_puts_it_back(tmp_path: Path) -> None:
    path = family(tmp_path)
    before = path.read_bytes()
    api = VariableApi([path])
    font_id = api.initial()["fonts"][0]["id"]
    changes = {
        "values": {
            "wght": [
                {"value": 400, "name": "Book", "elidable": False},
                {"value": 550, "name": "Half", "elidable": False},
                {"value": 700, "name": None, "elidable": False},
            ]
        },
        "order": ["TEST", "wght"],
        "instances": [
            {"kind": "add", "at": {"wght": 550, "TEST": 0}, "styles": {str(font_id): "Half"}},
            {"kind": "rename", "at": BOLD, "styles": {str(font_id): "Fat"}},
        ],
    }
    done = api.write([font_id], ["Test"], changes)
    font = TTFont(path)
    assert stat(font) == [
        ("wght", 3, 400, "Book", 0),
        ("wght", 1, 550, "Half", 0),
        ("wght", 2, 900, "Black", 0),
        ("ital", 1, 0, "Roman", 2),
    ]
    order = {a.AxisTag: a.AxisOrdering for a in font["STAT"].table.DesignAxisRecord.Axis}
    assert order == {"TEST": 0, "wght": 1, "ital": 2}
    assert instances(font) == [("Half", {"wght": 550, "TEST": 0}), ("Fat", BOLD)]
    assert [i["name"] for i in done["opened"]["fonts"][0]["instances"]] == ["Half", "Fat"]

    after = path.read_bytes()
    assert api.travel(done["write"], True)["fonts"][0]["instances"][0]["name"] == "Bold"
    assert path.read_bytes() == before
    api.travel(done["write"], False)
    assert path.read_bytes() == after
    path.write_bytes(b"of another program")
    with pytest.raises(NotWritten, match="another program"):
        api.travel(done["write"], True)
    assert path.read_bytes() == b"of another program"


def test_a_font_without_stat_gets_one(tmp_path: Path) -> None:
    path = make(tmp_path / "a.ttf")
    api = VariableApi([path])
    font_id = api.initial()["fonts"][0]["id"]
    value = {"value": 700, "name": "Bold", "elidable": False}
    remove = {"kind": "remove", "at": BOLD, "styles": {}}
    api.write([font_id], ["Test"], {**NOTHING, "values": {"wght": [value]}, "instances": [remove]})
    assert stat(TTFont(path)) == [("wght", 1, 700, "Bold", 0)]
    assert instances(TTFont(path)) == []


def test_copies_leave_the_fonts_alone_and_never_replace_them(tmp_path: Path) -> None:
    path = family(tmp_path)
    before = path.read_bytes()
    api = VariableApi([path])
    font_id = api.initial()["fonts"][0]["id"]
    changes = {**NOTHING, "instances": [{"kind": "remove", "at": BOLD, "styles": {}}]}
    done = api.write([font_id], ["Test"], changes, str(tmp_path))
    assert [Path(f).name for f in done["files"]] == ["a (2).ttf"] and path.read_bytes() == before
    with pytest.raises(ValueError, match="folder"):
        api.write([font_id], ["Test"], changes, " ")


def finished(api: VariableApi) -> dict[str, Any]:
    end = time.monotonic() + 20
    while api.job()["running"] and time.monotonic() < end:
        time.sleep(0.01)
    return api.job()


def test_static_fonts(tmp_path: Path) -> None:
    api = VariableApi([family(tmp_path)])
    font_id = api.initial()["fonts"][0]["id"]
    items = [
        {"id": font_id, "at": {"wght": 700, "TEST": 0}, "family": "New", "style": "Bold"},
        {"id": font_id, "at": {"wght": 900, "TEST": 0}, "family": "New", "style": "Black"},
    ]
    out = tmp_path / "static"
    api.export_static(items, ["desktop", "woff2"], str(out), False)
    job = finished(api)
    assert job["files"] == 4 and not job["problems"]
    bold, black = TTFont(out / "New-Bold.ttf"), TTFont(out / "New-Black.ttf")
    assert TTFont(out / "New-Bold.woff2").flavor == "woff2"
    assert not {"fvar", "STAT", "avar"} & set(bold.keys())
    assert [bold["name"].getDebugName(i) for i in (1, 2, 4, 6, 16)] == [
        "New", "Bold", "New Bold", "New-Bold", None,
    ]  # fmt: skip
    assert [black["name"].getDebugName(i) for i in (1, 2, 16, 17)] == [
        "New Black", "Regular", "New", "Black",
    ]  # fmt: skip
    assert (bold["OS/2"].usWeightClass, bold["OS/2"].fsSelection & 0b1100001) == (700, 1 << 5)
    assert (black["OS/2"].usWeightClass, bold["head"].macStyle) == (900, 1)

    assert all(p["exists"] for p in api.plan_static(items, ["desktop"], str(out)))
    api.export_static(items[:1], ["desktop"], str(out), False)
    finished(api)
    assert (out / "New-Bold (2).ttf").is_file()


def test_static_fonts_that_cant_be_made_are_said_before(tmp_path: Path) -> None:
    api = VariableApi([family(tmp_path)])
    font_id = api.initial()["fonts"][0]["id"]
    one = {"id": font_id, "at": BOLD, "family": "New", "style": "Bold"}
    plan = api.plan_static([one, one, {**one, "style": "黒"}], ["desktop"], "")
    assert [bool(p["problem"]) for p in plan] == [False, True, True]
    with pytest.raises(ValueError, match="another name"):
        api.export_static([one, one], ["desktop"], str(tmp_path), False)


def test_a_smaller_variable_font_has_what_waits(tmp_path: Path) -> None:
    path = family(tmp_path)
    api = VariableApi([path])
    font_id = api.initial()["fonts"][0]["id"]
    add = {"kind": "add", "at": {"wght": 900, "TEST": 0}, "styles": {str(font_id): "Black"}}
    item = {
        "id": font_id, "was": "Test", "family": "Small", "style": "Bold",
        "limits": {"wght": [700, 700, 900], "TEST": [0, 0, 0]},
    }  # fmt: skip
    out = tmp_path / "variable"
    api.export_smaller([item], {**NOTHING, "instances": [add]}, ["desktop"], str(out), False)
    assert not finished(api)["problems"]
    font = TTFont(out / "Small[wght].ttf")
    axis = font["fvar"].axes[0]
    assert (axis.minValue, axis.defaultValue, axis.maxValue) == (700, 700, 900)
    assert instances(font) == [("Black", {"wght": 900})]
    assert [font["name"].getDebugName(i) for i in (1, 2, 6)] == ["Small", "Bold", "Small-Bold"]

    item["limits"] = {"wght": [700, 700, 700], "TEST": [0, 0, 0]}
    api.export_smaller([item], NOTHING, ["desktop"], str(out), False)
    job = finished(api)
    assert job["files"] == 0 and "static" in job["problems"][0]


def test_the_default_moves_inside_the_range(tmp_path: Path) -> None:
    api = VariableApi([family(tmp_path)])
    item = {
        "id": api.initial()["fonts"][0]["id"], "was": "Test", "family": "Small", "style": "Semi",
        "limits": {"wght": [400, 600, 900], "TEST": [-1, 0, 1]}, "more": {"weight": 650},
    }  # fmt: skip
    api.export_smaller([item], NOTHING, ["desktop"], str(tmp_path / "v"), False)
    job = finished(api)
    assert job["sizes"] and not job["problems"]
    font = TTFont(tmp_path / "v" / "Small[TEST,wght].ttf")
    axis = font["fvar"].axes[0]
    assert (axis.minValue, axis.defaultValue, axis.maxValue) == (400, 600, 900)
    assert font["OS/2"].usWeightClass == 650


def test_what_only_the_page_knows_of_a_style(tmp_path: Path) -> None:
    api = VariableApi([family(tmp_path)])
    at = {"wght": 700, "TEST": 0}
    more = {"bold": True, "italic": None, "weight": 600, "width": 3}
    item = {
        "id": api.initial()["fonts"][0]["id"],
        "at": at,
        "family": "New",
        "style": "Loud",
        "more": more,
    }
    plain = {**item, "style": "Bold", "more": {"bold": False}}
    api.export_static([item, plain], ["desktop"], str(tmp_path / "s"), False, "remove")
    assert not finished(api)["problems"]
    loud, bold = TTFont(tmp_path / "s" / "New-Loud.ttf"), TTFont(tmp_path / "s" / "New-Bold.ttf")
    assert [loud["name"].getDebugName(i) for i in (1, 2, 16, 17)] == ["New", "Bold", "New", "Loud"]
    assert (loud["OS/2"].usWeightClass, loud["OS/2"].usWidthClass) == (600, 3)
    assert [bold["name"].getDebugName(i) for i in (1, 2)] == ["New Bold", "Regular"]


def test_the_files_replaced_can_be_put_back(tmp_path: Path) -> None:
    api = VariableApi([family(tmp_path)])
    item = {"id": api.initial()["fonts"][0]["id"], "at": BOLD, "family": "New", "style": "Bold"}
    there = tmp_path / "New-Bold.ttf"
    there.write_bytes(b"mine")
    api.export_static([item], ["desktop"], str(tmp_path), True)
    assert finished(api)["replaced"] == 1 and there.read_bytes() != b"mine"
    assert api.put_back()["replaced"] == 0
    assert there.read_bytes() == b"mine"


def test_an_export_that_ends_at_once_is_said_to_run(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The page waits for the end of one that runs, and then says how it went."""
    api = VariableApi([family(tmp_path)])
    item = {"id": api.initial()["fonts"][0]["id"], "at": BOLD, "family": "New", "style": "Bold"}
    monkeypatch.setattr(threading.Thread, "start", lambda thread: thread.run())
    assert api.export_static([item], ["desktop"], str(tmp_path), False)["running"]
    assert not api.job()["running"]


def test_an_export_is_paused_and_stopped(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    api = VariableApi([family(tmp_path)])
    font_id = api.initial()["fonts"][0]["id"]
    items = [
        {"id": font_id, "at": {"wght": w, "TEST": 0}, "family": "New", "style": f"W{w}"}
        for w in (500, 600, 700)
    ]
    make = export.make_static

    def first_pauses(*args: Any) -> TTFont:
        api.pause(True)
        return make(*args)

    monkeypatch.setattr(export, "make_static", first_pauses)
    api.export_static(items, ["desktop"], str(tmp_path / "s"), False)
    end = time.monotonic() + 10
    while api.job()["done"] < 1 and time.monotonic() < end:
        time.sleep(0.01)
    time.sleep(0.05)
    assert api.job()["running"] and api.job()["paused"] and api.job()["done"] == 1
    api.stop()
    assert finished(api)["stopped"] and api.job()["files"] == 1


def test_closing_asks_for_what_waits() -> None:
    api = VariableApi()
    closed: list[bool] = []
    api._close_window = lambda: closed.append(api._may_close_window())
    assert api._may_close_window()
    api._fonts = {1: (Path("a.ttf"), {}, (0, 0)), 2: (Path("b.ttf"), {}, (0, 0))}
    api.waiting([1, 2, 3])
    assert not api._may_close_window()
    assert api.quit_asked() == {"fonts": 2, "writing": False}
    api.quit()
    assert closed == [True]


def _from_fontthings(folder: Path) -> tuple[Api, VariableApi, dict[str, Any]]:
    """FontThings opens the window on its variable fonts, with the last one shown."""
    api = Api(str(folder))
    api.initial()
    assert api._workspace is not None
    ids = [i for i, f in enumerate(api._workspace.fonts) if f.variable]
    api.tool_open("variable", ids[-1])
    window = api._own["variable"]
    assert isinstance(window, VariableApi)
    window._kept = Kept(None)
    state = window.initial()
    shown = next(f for f in state["fonts"] if f["id"] == state["show"])
    assert shown["file"] == api._workspace.fonts[ids[-1]].path.name
    assert len(state["fonts"]) == len(ids)
    return api, window, shown


def test_what_it_writes_fontthings_reads_again(variable_folder: Path) -> None:
    api, window, font = _from_fontthings(variable_folder)
    at = {a["tag"]: a["max"] for a in font["axes"]}
    change = {"kind": "add", "at": at, "styles": {str(font["id"]): "Most"}}
    done = window.write([font["id"]], ["Test"], {**NOTHING, "instances": [change]})
    assert "Variable fonts: 1 font written" in [e["text"] for e in api.log()]
    window.travel(done["write"], True)
    said = [e["text"] for e in api.log() if "Variable fonts" in e["text"]]
    assert said == ["Variable fonts: 1 font written"] * 2


def test_what_waits_is_not_dropped_by_fontthings(variable_folder: Path, tmp_path: Path) -> None:
    api, window, font = _from_fontthings(variable_folder)
    window.waiting([font["id"]])
    other = make(tmp_path / "other.ttf")
    window._ask([other], other)
    state = window.initial()
    assert "Fonts were added" in state["notice"] and len(state["fonts"]) >= 1
    window.waiting([])
    window._ask([other], other)
    state = window.initial()
    assert [f["file"] for f in state["fonts"]] == ["other.ttf"] and not state["notice"]
    window._ask([], None)
    assert window.initial()["fonts"] == []


def test_one_writes_at_a_time(variable_folder: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    api, window, font = _from_fontthings(variable_folder)
    window._saving = True
    assert "Variable fonts is writing" in (api._writes_blocked() or "")
    window._saving = False
    monkeypatch.setattr(api, "_writes_blocked", lambda: "Wait.")
    with pytest.raises(RuntimeError, match="FontThings is writing"):
        window.write([font["id"]], ["Test"], NOTHING)


def test_names() -> None:
    assert postscript_name("Exposé [-100]", "Größe") == "Expose-100-Grosse"
    with pytest.raises(ValueError, match="over 63"):
        postscript_name("A" * 60, "Bold")
    italic = names_of("A", "Condensed Bold Italic", False)
    assert (italic.family_id1, italic.style_id2) == ("A Condensed Bold", "Italic")
    assert names_of("A", "Bold Oblique", False).style_id2 == "Bold Italic"


def test_what_waits_in_a_tool_is_said_by_fontthings(variable_folder: Path) -> None:
    """In the page of FontThings, and in the one question on closing the window."""
    api, window, font = _from_fontthings(variable_folder)
    assert api._may_close_window() and api.snapshot()["waiting"] == {}
    window.waiting([font["id"]])
    assert api.snapshot()["waiting"] == {"variable": 1}
    # Closing the folder would drop it too.
    assert api.unsaved()["fonts"] == 1
    assert not api._may_close_window()
    where = [{"title": "Variable fonts", "fonts": 1}]
    assert api.quit_asked() == {"fonts": 1, "writing": False, "where": where}
    closed: list[bool] = []
    api._close_window = lambda: closed.append(True)
    api.quit()
    assert closed and window._quit_confirmed
    # Loaded again, the page has lost it.
    assert api.initial()["waiting"] == {}
