"""Variable fonts: limited variable fonts, with less of the axes."""

import json
import time
from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont
from test_instancer import FIXTURES, WGHT_OPSZ, _vf

from font_things.api import Api


def _wait(api: Api) -> dict[str, Any]:
    end = time.time() + 60
    while (state := api.limited_job())["job"] and state["job"]["running"]:
        assert time.time() < end
        time.sleep(0.02)
    return state


def _open(tmp_path: Path, families: tuple[str, ...] = ("Acme", "Acme Italic")) -> Api:
    for family in families:
        italic = "Italic" in family
        axes = [("opsz", 14.0, 14.0, 32.0), ("wght", 100.0, 400.0, 900.0)]
        font = _vf(family, axes, WGHT_OPSZ, italic=italic)
        font.save(tmp_path / f"{family.replace(' ', '')}VF.ttf")
    api = Api()
    api.open(str(tmp_path))
    return api


def _limit(api: Api, tag: str, limit: dict[str, float] | None) -> None:
    api.instancer_edit("Acme", {"kind": "limit", "tag": tag, "limit": limit})


def _outputs(api: Api) -> list[dict[str, Any]]:
    outputs: list[dict[str, Any]] = api.limited_state()["groups"][0]["limited"]["outputs"]
    return outputs


def _axes(font: TTFont) -> list[tuple[str, float, float, float]]:
    return [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in font["fvar"].axes]


def test_axes_limited_and_pinned(tmp_path: Path) -> None:
    api = _open(tmp_path)
    # Those that wait for Write go in the new fonts too.
    added = [{"opsz": 14, "wght": w} for w in (400, 700, 900)]
    api.variable_edit("Acme", {"kind": "add", "at": added})
    assert not any(o["changed"] for o in _outputs(api))
    with pytest.raises(ValueError, match="Nothing changes"):
        api.limited_run([0, 1])
    _limit(api, "opsz", {"at": 14})
    _limit(api, "wght", {"min": 300, "default": 400, "max": 700})
    api.instancer_edit("Acme", {"kind": "limited_name", "name": "Acme Text"})
    upright = _outputs(api)[0]
    assert upright["file"] == "AcmeText[wght]"
    assert upright["instances"] == [
        {"style": "Regular", "kept": True},
        {"style": "Bold", "kept": True},
        {"style": "Black", "kept": False},
    ]
    before = {p: p.read_bytes() for p in tmp_path.glob("*.ttf")}
    api.limited_run([0, 1])
    report = _wait(api)["report"]
    assert (report["converted"], report["failed"]) == (2, 0)
    assert {p: p.read_bytes() for p in before} == before
    out = tmp_path / "variable"
    assert {p.name for p in out.iterdir()} == {"AcmeText[wght].ttf", "AcmeTextItalic[wght].ttf"}
    font = TTFont(out / "AcmeText[wght].ttf")
    name = font["name"]
    assert _axes(font) == [("wght", 300, 400, 700)]
    assert [name.getDebugName(i.subfamilyNameID) for i in font["fvar"].instances] == [
        "Regular",
        "Bold",
    ]
    assert [name.getDebugName(i.postscriptNameID) for i in font["fvar"].instances] == [
        "AcmeText-Regular",
        "AcmeText-Bold",
    ]
    assert (name.getDebugName(1), name.getDebugName(2)) == ("Acme Text", "Regular")
    italic = TTFont(out / "AcmeTextItalic[wght].ttf")["name"]
    assert italic.getDebugName(1) == "Acme Text Italic"


def test_a_default_that_moves_names_the_font_again(tmp_path: Path) -> None:
    api = _open(tmp_path, ("Acme",))
    _limit(api, "wght", {"min": 700, "default": 700, "max": 900})
    assert _outputs(api)[0]["style"] == "Bold"
    api.limited_run([0])
    _wait(api)
    font = TTFont(tmp_path / "variable" / "Acme[opsz,wght].ttf")
    assert (font["name"].getDebugName(1), font["name"].getDebugName(2)) == ("Acme", "Bold")
    assert font["OS/2"].usWeightClass == 700
    assert font["OS/2"].fsSelection & 0b1100001 == 0b100000
    # What stands for no word at all is still Regular.
    assert font["name"].getDebugName(font["STAT"].table.ElidedFallbackNameID) == "Regular"
    # A new default without a name is asked for.
    _limit(api, "wght", {"min": 500, "default": 500, "max": 900})
    assert _outputs(api)[0]["missing"] == [{"tag": "wght", "value": 500}]
    with pytest.raises(ValueError, match="no name"):
        api.limited_run([0])
    api.variable_edit("Acme", {"kind": "name", "tag": "wght", "value": 500, "name": "Medium"})
    assert _outputs(api)[0]["style"] == "Medium"


def test_limits_are_checked_kept_and_taken_back(tmp_path: Path) -> None:
    api = _open(tmp_path, ("Acme",))
    for wrong in ({"at": 50}, {"min": 300, "default": 200, "max": 400}):
        with pytest.raises(ValueError, match="goes from 100 to 900"):
            _limit(api, "wght", wrong)
    # The whole axis is no change, and one value for each axis no variable font.
    _limit(api, "wght", {"min": 100, "default": 400, "max": 900})
    assert not _outputs(api)[0]["changed"]
    _limit(api, "wght", {"at": 400})
    _limit(api, "opsz", {"at": 14})
    assert "no variable font" in _outputs(api)[0]["problems"][0]
    assert api.pending()["undo"]["title"] == "Keep only opsz 14 (Acme)"
    api.pending_travel(True)
    assert _outputs(api)[0]["problems"] == []
    kept = json.loads((tmp_path / "ftCLI_files" / "instances.json").read_text("utf-8"))
    assert kept["groups"][0]["limited"] == {"limits": {"wght": {"at": 400}}}
    again = Api()
    again.open(str(tmp_path))
    assert _outputs(again)[0]["file"] == "Acme[opsz]"


def test_a_real_font(tmp_path: Path) -> None:
    name = "SourceSans3VF-Upright.otf"
    source = tmp_path / name
    source.write_bytes((FIXTURES / name).read_bytes())
    api = Api()
    api.open(str(tmp_path))
    family = api.limited_state()["groups"][0]["family"]
    limit = {"min": 300, "default": 400, "max": 700}
    api.instancer_edit(family, {"kind": "limit", "tag": "wght", "limit": limit})
    api.limited_run([0])
    report = _wait(api)["report"]
    assert report["failed"] == 0, report["fonts"]
    made = Path(report["fonts"][0]["out_files"][0])
    font = TTFont(made)
    assert _axes(font) == [("wght", 300, 400, 700)]
    assert report["fonts"][0]["sizes"] == [source.stat().st_size, made.stat().st_size]
    assert "CFF2" in font
    assert font["OS/2"].usWeightClass == 400
    assert font["name"].getDebugName(4) == "SourceSans3VF Regular"
