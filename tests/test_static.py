"""Variable fonts: the static fonts of the instances of variable fonts."""

import json
import time
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont
from test_instancer import WGHT_OPSZ, _vf

from font_things.api import Api


def _wait(api: Api) -> dict[str, Any]:
    end = time.time() + 60
    while (state := api.instancer_job())["job"] and state["job"]["running"]:
        assert time.time() < end
        time.sleep(0.02)
    return state


def _open(tmp_path: Path, families: tuple[str, ...] = ("Acme", "Acme Italic")) -> Api:
    for family in families:
        font = _vf(
            family,
            [("opsz", 14, 14, 32), ("wght", 100, 400, 900)],
            WGHT_OPSZ,
            italic="Italic" in family,
        )
        font.save(tmp_path / f"{family.replace(' ', '')}VF.ttf")
    api = Api()
    api.open(str(tmp_path))
    return api


def _names(path: Path) -> list[str | None]:
    return [TTFont(path)["name"].getDebugName(i) for i in (1, 2, 4, 6, 16, 17)]


def test_an_instance_becomes_a_static_font_of_each_variable_font(tmp_path: Path) -> None:
    api = _open(tmp_path)
    at = [{"opsz": 14, "wght": 700}, {"opsz": 14, "wght": 900}]
    api.instancer_edit("Acme", {"kind": "add", "at": at})
    group = api.instancer_state()["groups"][0]["static"]
    assert [i["origin"] for i in group["instances"]] == ["added", "added"]
    before = {p: p.read_bytes() for p in tmp_path.glob("*.ttf")}

    api.instancer_run()
    report = _wait(api)["report"]
    assert (report["converted"], report["failed"]) == (4, 0)
    out = tmp_path / "static"
    assert sorted(p.name for p in out.iterdir()) == [
        "Acme-Black.ttf",
        "Acme-BlackItalic.ttf",
        "Acme-Bold.ttf",
        "Acme-BoldItalic.ttf",
    ]
    # The italic family of its own is the italic of the upright one.
    assert _names(out / "Acme-BoldItalic.ttf") == [
        "Acme",
        "Bold Italic",
        "Acme Bold Italic",
        "Acme-BoldItalic",
        None,
        None,
    ]
    assert _names(out / "Acme-Black.ttf") == [
        "Acme Black",
        "Regular",
        "Acme Black",
        "Acme-Black",
        "Acme",
        "Black",
    ]
    font = TTFont(out / "Acme-BoldItalic.ttf")
    assert not {"fvar", "STAT", "gvar", "avar"} & set(font.keys())
    assert font["OS/2"].usWeightClass == 700
    assert font["OS/2"].fsSelection & 0b1100001 == 0b0100001
    assert font["head"].macStyle == 0b11
    assert {p: p.read_bytes() for p in before} == before


def test_what_is_exported_is_kept_in_the_folder(tmp_path: Path) -> None:
    api = _open(tmp_path, ("Acme",))
    api.variable_edit("Acme", {"kind": "add", "at": [{"opsz": 14, "wght": 400}]})
    api.instancer_edit("Acme", {"kind": "add", "at": [{"opsz": 14, "wght": 900}]})
    # The one that waits for Write is there too, and is left out.
    api.instancer_edit("Acme", {"kind": "export", "at": [{"opsz": 14, "wght": 400}], "on": False})
    api.instancer_edit("Acme", {"kind": "family_name", "name": " Acme  Pro "})
    api.instancer_set_option("overlaps", "remove")
    state = api.instancer_state()
    found = [(i["origin"], i["export"]) for i in state["groups"][0]["static"]["instances"]]
    assert found == [("waiting", False), ("added", True)]

    again = Api()
    again.open(str(tmp_path))
    state = again.instancer_state()
    static = state["groups"][0]["static"]
    found = [(i["origin"], i["at"]["wght"], i["export"]) for i in static["instances"]]
    assert found == [("added", 400, False), ("added", 900, True)]
    assert static["family_name"] == "Acme Pro"
    assert static["instances"][1]["outputs"][0]["postscript"] == "AcmePro-Black"
    assert state["options"] == {"overlaps": "remove"}
    kept = json.loads((tmp_path / "ftCLI_files" / "instances.json").read_text("utf-8"))
    assert kept["version"] == 1


def test_an_instance_without_a_name_or_twice_is_not_exported(tmp_path: Path) -> None:
    api = _open(tmp_path, ("Acme",))
    with pytest.raises(ValueError, match="No instance chosen"):
        api.instancer_run()
    api.instancer_edit("Acme", {"kind": "add", "at": [{"opsz": 32, "wght": 700}]})
    instance = api.instancer_state()["groups"][0]["static"]["instances"][0]
    assert instance["missing"] == [{"tag": "opsz", "value": 32}]
    with pytest.raises(ValueError, match="without a name"):
        api.instancer_run()
    # Named here, the name is the one of the axis: Axes and instances has it too.
    api.variable_edit("Acme", {"kind": "name", "tag": "opsz", "value": 32, "name": "Text"})
    api.variable_edit("Acme", {"kind": "elidable", "tag": "opsz", "value": 32, "on": True})
    api.instancer_edit("Acme", {"kind": "add", "at": [{"opsz": 14, "wght": 700}]})
    outputs = [
        o for i in api.instancer_state()["groups"][0]["static"]["instances"] for o in i["outputs"]
    ]
    assert [o["clash"] for o in outputs] == [True, True]
    with pytest.raises(ValueError, match="same name"):
        api.instancer_run()


def test_files_replaced_by_an_export_come_back(tmp_path: Path) -> None:
    api = _open(tmp_path, ("Acme",))
    api.instancer_edit("Acme", {"kind": "add", "at": [{"opsz": 14, "wght": 700}]})
    out = tmp_path / "static"
    out.mkdir()
    (out / "Acme-Bold.ttf").write_bytes(b"mine")
    output = api.instancer_state()["groups"][0]["static"]["instances"][0]["outputs"][0]
    assert output["exists"]
    api.instancer_run()
    state = _wait(api)
    assert state["report"]["replaced"] == 1
    assert state["undo"] == "Variable fonts: 1 file replaced"
    api.instancer_travel(True)
    assert (out / "Acme-Bold.ttf").read_bytes() == b"mine"
    # Next to it, with a number.
    api.instancer_run(overwrite=False)
    _wait(api)
    assert (out / "Acme-Bold.ttf").read_bytes() == b"mine"
    assert len(list(out.iterdir())) == 2


def test_an_added_instance_is_moved_and_removed(tmp_path: Path) -> None:
    api = _open(tmp_path, ("Acme",))
    first, second = {"opsz": 14, "wght": 700}, {"opsz": 14, "wght": 900}
    api.instancer_edit("Acme", {"kind": "add", "at": [first]})
    api.instancer_edit("Acme", {"kind": "place", "at": first, "to": second})
    listed = api.instancer_state()["groups"][0]["static"]["instances"]
    assert [i["at"] for i in listed] == [second]
    # Left out, it stays in the list; removed, it doesn't.
    api.instancer_edit("Acme", {"kind": "export", "at": [second], "on": False})
    listed = api.instancer_state()["groups"][0]["static"]["instances"]
    assert [i["export"] for i in listed] == [False]
    api.instancer_edit("Acme", {"kind": "remove", "at": [second]})
    assert api.instancer_state()["groups"][0]["static"]["instances"] == []
    # Each change is a step of Undo, with those of the named instances.
    assert api.pending()["undo"]["title"] == "Remove an instance (Acme)"
    api.pending_travel(True)
    listed = api.instancer_state()["groups"][0]["static"]["instances"]
    assert [(i["at"], i["export"]) for i in listed] == [(second, False)]
    kept = json.loads((tmp_path / "ftCLI_files" / "instances.json").read_text())
    assert kept["groups"][0]["instances"][0]["at"] == second
    # Nothing of it waits for Write.
    assert api.pending()["parts"]["instances"]["fonts"] == []


def test_names_and_classes_are_typed_together(tmp_path: Path) -> None:
    _vf("Expo", [("EXPO", -100, 0, 100)], {}).save(tmp_path / "Expo.ttf")
    api = Api()
    api.open(str(tmp_path))
    api.variable_edit("Expo", {"kind": "role", "tag": "EXPO", "role": "weight"})
    at = [{"EXPO": -100.0}, {"EXPO": 100.0}]
    api.instancer_edit("Expo", {"kind": "add", "at": at})
    names = [
        {"tag": "EXPO", "value": -100, "name": "Dark", "cls": 900},
        {"tag": "EXPO", "value": 100, "name": "Light"},
    ]
    api.variable_edit("Expo", {"kind": "names", "names": names})
    dark, light = api.instancer_state()["groups"][0]["static"]["instances"]
    assert (dark["outputs"][0]["weight_class"], dark["problems"]) == (900, [])
    assert light["problems"] == ["EXPO 100 (Light) has no weight class"]
    names = [{"tag": "EXPO", "value": 100, "cls": 300}]
    api.variable_edit("Expo", {"kind": "names", "names": names})
    assert api.instancer_state()["groups"][0]["static"]["instances"][1]["problems"] == []


def test_names_in_brackets_are_exported(tmp_path: Path) -> None:
    _vf("Expo", [("EXPO", -100, 0, 100)], {}).save(tmp_path / "Expo.ttf")
    api = Api()
    api.open(str(tmp_path))
    at = [{"EXPO": -100.0}, {"EXPO": 100.0}]
    api.instancer_edit("Expo", {"kind": "add", "at": at})
    names = [{"tag": "EXPO", "value": v, "name": f"[{v}]"} for v in (-100, 100)]
    api.variable_edit("Expo", {"kind": "names", "names": names})
    listed = api.instancer_state()["groups"][0]["static"]["instances"]
    assert [i["problems"] for i in listed] == [[], []]
    made = [i["outputs"][0] for i in listed]
    assert [(o["style"], o["postscript"], o["dropped"], o["clash"]) for o in made] == [
        ("[-100]", "Expo--100", "[]", False),
        ("[100]", "Expo-100", "[]", False),
    ]
    api.instancer_run()
    assert _wait(api)["report"]["failed"] == 0
    font = TTFont(tmp_path / "static" / "Expo--100.ttf")
    assert font["name"].getDebugName(6) == "Expo--100"
    assert font["name"].getDebugName(17) == "[-100]"
