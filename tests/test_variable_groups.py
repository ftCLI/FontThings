"""Variable fonts: the groups a folder is worked on by, with fonts of a family that differ."""

from pathlib import Path
from typing import Any

import pytest
from fontTools.ttLib import TTFont
from test_instancer import WGHT_OPSZ, _read, _vf
from test_static import _wait

from font_things.api import Api
from font_things.instancer import edits as vf_edits
from font_things.instancer import files

OPSZ, WGHT = ("opsz", 14, 14, 32), ("wght", 100, 400, 900)
BOTH, ONE = "Acme · opsz, wght", "Acme · wght"
BOLD, BLACK = {"opsz": 14, "wght": 700}, {"opsz": 14, "wght": 900}


def _font(family: str, whole: bool = True, italic: bool = False) -> TTFont:
    axes = [OPSZ, WGHT] if whole else [WGHT]
    stat = WGHT_OPSZ if whole else WGHT_OPSZ[1:]
    return _vf(family, axes, stat, italic)


def _folder(tmp_path: Path) -> Api:
    """A family whole (upright and italic) and one of its parts, with one axis: as Muoto VAR."""
    _font("Acme").save(tmp_path / "Acme.ttf")
    _font("Acme", italic=True).save(tmp_path / "AcmeItalic.ttf")
    _font("Acme", whole=False).save(tmp_path / "AcmeText.ttf")
    return _open(tmp_path)


def _open(folder: Path) -> Api:
    api = Api()
    api.open(str(folder))
    return api


def _families(api: Api) -> list[str]:
    return [f["family"] for f in api.variable_state()["families"]]


def _group(api: Api, family: str) -> dict[str, Any]:
    return next(g for g in api.instancer_state()["groups"] if g["family"] == family)


def _write(api: Api, ids: list[int] | None = None) -> None:
    api.pending_write(["instances", "edits"], ids)
    assert api._info_job is not None
    api._info_job.wait(60)


def test_fonts_of_a_family_with_other_axes_are_told_apart() -> None:
    whole, part = _read(_font("Acme")), _read(_font("Acme", whole=False))
    other = _read(_font("Other"))
    named = vf_edits.told_apart([(0, whole, "a.ttf"), (1, part, "b.ttf"), (2, other, "c.ttf")])
    assert [vf.id for _, vf in named] == [BOTH, ONE, "Other"]
    # Alone, the family is enough.
    assert vf_edits.told_apart([(0, whole, "a.ttf")])[0][1].id == "Acme"
    # The same axes with other limits: they are said.
    short = _read(_vf("Acme", [("wght", 400, 400, 700)]))
    named = vf_edits.told_apart([(0, part, "a.ttf"), (1, short, "b.ttf")])
    assert [vf.id for _, vf in named] == ["Acme · wght 100–900", "Acme · wght 400–700"]
    # The same axes in another order are one group.
    turned = _read(_vf("Acme", [WGHT, OPSZ]))
    named = vf_edits.told_apart([(0, whole, "a.ttf"), (1, turned, "b.ttf"), (2, part, "c.ttf")])
    assert [vf.id for _, vf in named] == [BOTH, BOTH, ONE]


def test_an_italic_family_goes_with_the_upright_one_of_the_same_axes() -> None:
    read = [
        (0, _read(_font("Expo")), "a.ttf"),
        (1, _read(_font("Expo", whole=False)), "b.ttf"),
        (2, _read(_font("Expo Italic", italic=True)), "c.ttf"),
        (3, _read(_font("Expo Italic", whole=False, italic=True)), "d.ttf"),
    ]
    groups = vf_edits.families(vf_edits.told_apart(read))
    assert {k: [i for i, _ in of] for k, of in groups.items()} == {
        "Expo · opsz, wght": [0, 2],
        "Expo · wght": [1, 3],
    }


def test_what_is_changed_goes_to_one_group(tmp_path: Path) -> None:
    api = _folder(tmp_path)
    assert _families(api) == [BOTH, ONE]
    assert [f["title"] for f in api.variable_state()["families"]] == ["Acme", "Acme"]
    api.variable_edit(BOTH, {"kind": "add", "at": [BOLD]})
    api.variable_edit(ONE, {"kind": "add", "at": [{"wght": 700}]})
    # Files of the same name in two groups are no clash: they are exported one at a time.
    for family in (BOTH, ONE):
        outputs = _group(api, family)["static"]["instances"][0]["outputs"]
        assert not any(o["clash"] for o in outputs)
    _write(api, [0, 1])
    counts = [len(TTFont(f.path)["fvar"].instances) for f in api._workspace.fonts]
    assert counts == [1, 1, 0]
    assert api.pending()["parts"]["instances"]["fonts"] == [2]


def test_a_file_is_worked_on_alone_and_goes_back(tmp_path: Path) -> None:
    api = _folder(tmp_path)
    api.variable_edit(BOTH, {"kind": "add", "at": [BOLD]})
    state = api.variable_alone(BOTH)["families"]
    alone = [f"{BOTH} · Acme.ttf", f"{BOTH} · AcmeItalic.ttf"]
    assert [(f["family"], f["alone"], f["design"]) for f in state] == [
        (alone[0], True, BOTH),
        (alone[1], True, BOTH),
        (ONE, False, ONE),
    ]
    # Each has what waited; choosing is no step of Undo.
    assert [len(f["instances"]) for f in state] == [1, 1, 0]
    assert api.pending()["undo"]["title"] == f"Add 1 named instance ({BOTH})"
    # Kept when the folder is opened again.
    assert _families(_open(tmp_path)) == [*alone, ONE]
    # With the same changes the two go back together; not with others.
    assert [f["family"] for f in api.variable_together(alone[1])["families"]] == [BOTH, ONE]
    api.variable_alone(BOTH)
    api.variable_edit(alone[0], {"kind": "add", "at": [BLACK]})
    with pytest.raises(ValueError, match="different changes that wait"):
        api.variable_together(alone[0])


def test_undo_finds_the_groups_of_its_change(tmp_path: Path) -> None:
    api = _folder(tmp_path)
    api.variable_alone(BOTH)
    alone = f"{BOTH} · Acme.ttf"
    api.variable_put(alone, [BOLD], True)
    _write(api)
    api.variable_together(alone)
    assert _families(api) == [BOTH, ONE]
    # The write taken back: the change waits again in the file it was made in.
    api.pending_travel(True)
    assert api.pending()["parts"]["instances"]["fonts"] == [0]
    assert _families(api)[0] == alone
    api.pending_travel(False)
    assert api.pending()["parts"]["instances"]["fonts"] == []


def test_a_group_is_found_when_its_name_changes(tmp_path: Path) -> None:
    api = _folder(tmp_path)
    api.variable_edit(BOTH, {"kind": "role", "tag": "opsz", "role": "other"})
    api.variable_edit(BOTH, {"kind": "add", "at": [BOLD]})
    api.instancer_edit(BOTH, {"kind": "family_name", "name": "Nova"})
    api.instancer_edit(BOTH, {"kind": "export", "at": [BOLD], "on": False})
    _write(api)
    # Without the font with one axis, the family alone is the name of the group.
    (tmp_path / "away").mkdir()
    (tmp_path / "AcmeText.ttf").rename(tmp_path / "away" / "AcmeText.ttf")
    api = _open(tmp_path)
    group = _group(api, "Acme")
    assert group["axes"][0]["role"] == "other"
    assert group["static"]["family_name"] == "Nova"
    assert [i["export"] for i in group["static"]["instances"]] == [False]
    api.instancer_edit("Acme", {"kind": "family_name", "name": "Nova Pro"})
    assert [g.families for g in files.read_instances(tmp_path).groups] == [["Acme"]]
    # It comes back: what was kept goes to the group with those axes, the instances too.
    (tmp_path / "away" / "AcmeText.ttf").rename(tmp_path / "AcmeText.ttf")
    api = _open(tmp_path)
    assert _group(api, BOTH)["static"]["family_name"] == "Nova Pro"
    assert _group(api, BOTH)["axes"][0]["role"] == "other"
    assert [i["export"] for i in _group(api, BOTH)["static"]["instances"]] == [False]
    assert _group(api, ONE)["static"]["instances"] == []


def test_a_family_renamed_leaves_the_axes_out_of_the_other_name(tmp_path: Path) -> None:
    api = _folder(tmp_path)
    api.variable_edit(BOTH, {"kind": "role", "tag": "opsz", "role": "other"})
    api.variable_edit(BOTH, {"kind": "add", "at": [BOLD]})
    api.instancer_edit(ONE, {"kind": "family_name", "name": "Nova"})
    api.info_command("name", [2], "name.set-name", {"name_id": 1, "name_string": "Acme Text"})
    _write(api, [2])
    assert _families(api) == ["Acme", "Acme Text"]
    # What waits in the other group still does.
    assert api.pending()["parts"]["instances"]["fonts"] == [0, 1]
    assert _group(api, "Acme Text")["static"]["family_name"] == "Nova"
    api.pending_travel(True)
    assert _families(api) == [BOTH, ONE]
    assert api.pending()["parts"]["instances"]["fonts"] == [0, 1]
    assert _group(api, ONE)["static"]["family_name"] == "Nova"


def test_a_file_alone_is_followed_when_it_is_renamed(tmp_path: Path) -> None:
    api = _folder(tmp_path)
    api.variable_alone(BOTH)
    api.instancer_edit(f"{BOTH} · Acme.ttf", {"kind": "family_name", "name": "Nova"})
    (tmp_path / "Acme.ttf").rename(tmp_path / "New.ttf")
    api._files_followed(api._workspace, [(tmp_path / "Acme.ttf", tmp_path / "New.ttf")])
    assert f"{BOTH} · New.ttf" in _families(api)
    assert _group(api, f"{BOTH} · New.ttf")["static"]["family_name"] == "Nova"


def test_an_instance_in_the_fonts_or_only_exported(tmp_path: Path) -> None:
    api = _folder(tmp_path)

    def shown() -> list[tuple[str, bool]]:
        return [(i["origin"], i["export"]) for i in _group(api, BOTH)["static"]["instances"]]

    api.variable_put(BOTH, [BOLD], True)
    assert shown() == [("waiting", True)]
    assert api.pending()["undo"]["title"] == f"Put an instance in the fonts ({BOTH})"
    # Out of the fonts, still exported: one step.
    api.variable_put(BOTH, [BOLD], False)
    assert shown() == [("added", True)]
    assert api.pending()["parts"]["instances"]["fonts"] == []
    api.pending_travel(True)
    assert shown() == [("waiting", True)]
    # Left out of the export and removed from the list, nothing of it stays.
    api.instancer_edit(BOTH, {"kind": "export", "at": [BOLD], "on": False})
    api.variable_put(BOTH, [BOLD], False, False)
    assert shown() == []
    assert api.pending()["undo"]["title"] == f"Remove an instance ({BOTH})"
    # One of the fonts: taken out at the next Write, and put back.
    api.variable_put(BOTH, [BOLD], True)
    _write(api)
    assert shown() == [("fvar", True)]
    api.variable_put(BOTH, [BOLD], False)
    assert shown() == [("added", True)]
    assert api.pending()["parts"]["instances"]["fonts"] == [0, 1]
    api.variable_put(BOTH, [BOLD], True)
    assert shown() == [("fvar", True)]
    assert api.pending()["parts"]["instances"]["fonts"] == []


def test_one_instance_is_exported(tmp_path: Path) -> None:
    api = _folder(tmp_path)
    api.variable_edit(BOTH, {"kind": "add", "at": [BOLD, BLACK]})
    api.instancer_run(families=[BOTH], only=BOLD)
    report = _wait(api)["report"]
    assert (len(report["fonts"]), report["failed"]) == (2, 0)
    assert sorted(p.name for p in (tmp_path / "static").iterdir()) == [
        "Acme-Bold.ttf",
        "Acme-BoldItalic.ttf",
    ]
    # Only exported, the variable fonts are as they were.
    assert "fvar" in TTFont(tmp_path / "Acme.ttf")
    assert not TTFont(tmp_path / "Acme.ttf")["fvar"].instances
