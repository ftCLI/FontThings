import json
from pathlib import Path
from typing import Any

import pytest
from fontTools.fontBuilder import FontBuilder
from fontTools.otlLib.builder import buildStatTable
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

from font_things.instancer import edits as vf_edits
from font_things.instancer import files, names
from font_things.instancer.names import AxisEdit, ValueEdit

FIXTURES = Path(__file__).parent / "fixtures" / "fonts"


def _vf(
    family: str,
    axes: list[tuple[str, float, float, float]],
    stat: list[dict[str, Any]] | None = None,
    italic: bool = False,
) -> TTFont:
    """A small TrueType variable font with the axes given and, when asked, a STAT table."""
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder([".notdef"])
    fb.setupCharacterMap({})
    pen = TTGlyphPen(None)
    fb.setupGlyf({".notdef": pen.glyph()})
    fb.setupHorizontalMetrics({".notdef": (500, 0)})
    fb.setupHorizontalHeader()
    fb.setupNameTable({"familyName": family, "styleName": "Italic" if italic else "Regular"})
    fb.setupOS2(fsSelection=0x01 if italic else 0x40)
    fb.setupPost(italicAngle=-10 if italic else 0)
    fb.setupFvar(
        [(tag, lo, default, hi, tag) for tag, lo, default, hi in axes],
        [],
    )
    if stat is not None:
        buildStatTable(fb.font, stat)
    return fb.font


def _read(font: TTFont) -> names.VariableFont:
    return names.read(font)


WGHT_OPSZ = [
    {
        "tag": "opsz",
        "name": "Optical size",
        "values": [{"value": 14, "name": "Text", "flags": 2}],
    },
    {
        "tag": "wght",
        "name": "Weight",
        "values": [
            {"value": 400, "name": "Regular", "flags": 2, "linkedValue": 700},
            {"value": 700, "name": "Bold"},
            {"value": 900, "name": "Black"},
        ],
    },
]


@pytest.fixture
def inter() -> names.VariableFont:
    return _read(_vf("Acme", [("opsz", 14, 14, 32), ("wght", 100, 400, 900)], WGHT_OPSZ))


def test_names_come_from_stat(inter: names.VariableFont) -> None:
    bold = names.compose(inter, inter.axes, {"wght": 700})
    assert (bold.family, bold.style, bold.family_id1, bold.style_id2) == (
        "Acme",
        "Bold",
        "Acme",
        "Bold",
    )
    assert bold.postscript == "Acme-Bold"
    assert bold.weight_class == 700
    assert bold.complete and bold.ribbi

    regular = names.compose(inter, inter.axes, {})
    assert (regular.style, regular.style_id2, regular.postscript) == (
        "Regular",
        "Regular",
        "Acme-Regular",
    )


def test_a_weight_not_linked_goes_into_the_family_name(inter: names.VariableFont) -> None:
    black = names.compose(inter, inter.axes, {"wght": 900})
    assert (black.family_id1, black.style_id2) == ("Acme Black", "Regular")
    assert (black.family, black.style) == ("Acme", "Black")
    assert not black.ribbi


def test_a_value_without_a_name_is_missing(inter: names.VariableFont) -> None:
    display = names.compose(inter, inter.axes, {"opsz": 32, "wght": 700})
    assert display.missing == (("opsz", 32.0),)
    assert not display.complete


def test_axis_names_add_what_stat_lacks(inter: names.VariableFont) -> None:
    edits = {"opsz": AxisEdit(values=[ValueEdit(32, "Display")])}
    axes = names.with_edits(inter, edits)
    at = {"opsz": 32, "wght": 700}
    super_family = names.compose(inter, axes, at)
    assert super_family.style == "Display Bold"
    assert (super_family.family_id1, super_family.style_id2) == ("Acme Display Bold", "Regular")

    apart = names.compose(inter, axes, at, family_name="Acme Pro", super_family=False)
    assert (apart.family, apart.style) == ("Acme Pro Display", "Bold")
    assert apart.ribbi


def test_named_instances_keep_every_word_in_the_style(inter: names.VariableFont) -> None:
    axes = names.with_edits(inter, {"opsz": AxisEdit(values=[ValueEdit(32, "Display")])})
    instance = names.instance_names(inter, axes, {"opsz": 32, "wght": 900})
    assert (instance.family, instance.style, instance.postscript) == (
        "Acme",
        "Display Black",
        "Acme-DisplayBlack",
    )


def test_the_order_of_stat_and_of_the_axis_names(inter: names.VariableFont) -> None:
    edits = {
        "opsz": AxisEdit(order=5, values=[ValueEdit(32, "Display")]),
    }
    axes = names.with_edits(inter, edits)
    assert names.compose(inter, axes, {"opsz": 32, "wght": 900}).style == "Black Display"


def test_a_name_of_stat_changed_or_removed(inter: names.VariableFont) -> None:
    edits = {
        "wght": AxisEdit(
            values=[
                ValueEdit(900, "Heavy"),
                ValueEdit(400, elidable=False),
                ValueEdit(700, removed=True),
            ]
        )
    }
    axes = names.with_edits(inter, edits)
    assert names.compose(inter, axes, {"wght": 900}).style == "Heavy"
    assert names.compose(inter, axes, {"wght": 400}).style == "Regular"
    assert names.compose(inter, axes, {"wght": 400}).family_id1 == "Acme"
    assert names.compose(inter, axes, {"wght": 700}).missing == (("wght", 700.0),)


def test_an_italic_font_without_an_axis_of_slope(inter: names.VariableFont) -> None:
    font = _read(
        _vf("Acme", [("opsz", 14, 14, 32), ("wght", 100, 400, 900)], WGHT_OPSZ, italic=True)
    )
    assert font.italic
    bold = names.compose(font, font.axes, {"wght": 700})
    assert (bold.style, bold.style_id2, bold.postscript) == (
        "Bold Italic",
        "Bold Italic",
        "Acme-BoldItalic",
    )
    black = names.compose(font, font.axes, {"wght": 900})
    assert (black.family_id1, black.style_id2) == ("Acme Black", "Italic")
    assert names.compose(font, font.axes, {}).style == "Italic"


def test_an_axis_of_slope_says_if_the_instance_is_italic() -> None:
    font = _read(
        _vf(
            "Acme",
            [("wght", 400, 400, 700), ("slnt", -10, 0, 0)],
            [
                {
                    "tag": "wght",
                    "name": "Weight",
                    "values": [
                        {"value": 400, "name": "Regular", "flags": 2, "linkedValue": 700},
                        {"value": 700, "name": "Bold"},
                    ],
                },
                {
                    "tag": "slnt",
                    "name": "Slant",
                    "values": [
                        {"value": 0, "name": "Upright", "flags": 2},
                        {"value": -10, "name": "Italic"},
                    ],
                },
            ],
        )
    )
    slanted = names.compose(font, font.axes, {"wght": 700, "slnt": -10})
    assert (slanted.style, slanted.style_id2, slanted.italic) == (
        "Bold Italic",
        "Bold Italic",
        True,
    )
    upright = names.compose(font, font.axes, {"wght": 700})
    assert (upright.style, upright.italic) == ("Bold", False)


def test_a_custom_weight_axis_needs_its_classes() -> None:
    font = _read(_vf("Exposure", [("EXPO", -100, 0, 100)]))
    assert font.axes[0].role == "other" and font.axes[0].order is None
    edits = {
        "EXPO": AxisEdit(
            role="weight",
            values=[
                ValueEdit(0, "Regular", elidable=True, cls=400, linked=-50),
                ValueEdit(-50, "Bold", cls=700),
                ValueEdit(-100, "Black"),
            ],
        )
    }
    axes = names.with_edits(font, edits)
    bold = names.compose(font, axes, {"EXPO": -50})
    assert (bold.style_id2, bold.weight_class) == ("Bold", 700)
    black = names.compose(font, axes, {"EXPO": -100})
    assert black.weight_class is None
    assert black.problems == ("EXPO -100 (Black) has no weight class",)


def test_without_stat_the_words_go_width_optical_other_weight_slope() -> None:
    font = _read(
        _vf("Acme", [("wght", 100, 400, 900), ("SOFT", 0, 0, 100), ("wdth", 75, 100, 100)])
    )
    edits = {
        "wght": AxisEdit(values=[ValueEdit(700, "Bold")]),
        "SOFT": AxisEdit(values=[ValueEdit(100, "SuperSoft")]),
        "wdth": AxisEdit(
            values=[ValueEdit(75, "Condensed"), ValueEdit(100, "Normal", elidable=True)]
        ),
    }
    axes = names.with_edits(font, edits)
    at = {"wght": 700, "SOFT": 100, "wdth": 75}
    composed = names.compose(font, axes, at)
    assert composed.style == "Condensed SuperSoft Bold"
    assert composed.width_class == 3
    assert names.compose(font, axes, at, super_family=False).family == "Acme Condensed SuperSoft"


def test_an_axis_out_of_the_names() -> None:
    font = _read(_vf("Acme", [("wght", 100, 400, 900), ("GRAD", -50, 0, 50)]))
    axes = names.with_edits(
        font,
        {
            "GRAD": AxisEdit(role="none"),
            "wght": AxisEdit(values=[ValueEdit(400, "Regular", elidable=True)]),
        },
    )
    assert names.compose(font, axes, {"GRAD": 50}).complete


def test_width_classes() -> None:
    assert [names.width_class(p) for p in (50, 62.5, 75, 87.5, 100, 112.5, 125, 150, 200)] == list(
        range(1, 10)
    )
    assert names.width_class(80) == 3


def test_a_postscript_name_is_written_without_what_it_cannot_have() -> None:
    assert names.postscript_name("Acme Pro", "Bold Italic") == ("AcmePro-BoldItalic", None)
    assert names.postscript_name("Söhne (Pro)", "50% Bold") == ("SohnePro-50Bold", None)
    # The minus stays, or -100 and 100 would be one name.
    assert names.postscript_name("Expo", "[-100]") == ("Expo--100", None)
    assert names.postscript_name("Expo", "[100] Italic") == ("Expo-100Italic", None)


def test_a_postscript_name_too_long_or_empty() -> None:
    for family, style, why in (
        ("A" * 60, "Bold", "over 63"),
        ("Acme", "Жирный", "axis values"),
        ("Акме", "Bold", "family name"),
        ("Acme", "[-]", "axis values"),
    ):
        problem = names.postscript_name(family, style)[1]
        assert problem is not None and why in problem


def test_the_variable_fonts_of_the_fixtures() -> None:
    font = names.read(TTFont(FIXTURES / "SourceSans3VF-Upright.otf"))
    assert [i.style for i in font.instances][:3] == ["ExtraLight", "Light", "Regular"]
    for instance in font.instances:
        composed = names.instance_names(font, font.axes, instance.at)
        assert composed.style == instance.style
        assert composed.postscript == instance.postscript


# The files


def _write(folder: Path, name: str, data: object) -> None:
    (folder / files.FOLDER).mkdir(exist_ok=True)
    (folder / files.FOLDER / name).write_text(json.dumps(data), encoding="utf-8")


def test_no_files_no_groups(tmp_path: Path) -> None:
    assert files.read_axis_names(tmp_path).groups == []
    assert files.read_instances(tmp_path).groups == []


def test_the_files_as_the_format_says(tmp_path: Path) -> None:
    _write(
        tmp_path,
        files.AXIS_NAMES,
        {
            "version": 1,
            "groups": [
                {
                    "families": ["Exposure VAR", "Exposure VAR Italic"],
                    "axes": {
                        "EXPO": {
                            "role": "weight",
                            "order": 0,
                            "values": [
                                {"value": -50, "name": "Bold", "class": 700},
                                {
                                    "value": 0,
                                    "name": "Regular",
                                    "class": 400,
                                    "elidable": True,
                                    "linked": -50,
                                },
                            ],
                        }
                    },
                },
                {
                    "families": ["Inter"],
                    "axes": {"opsz": {"values": [{"value": 32, "name": "Display"}]}},
                },
            ],
        },
    )
    _write(
        tmp_path,
        files.INSTANCES,
        {
            "version": 1,
            "groups": [
                {
                    "families": ["Exposure VAR"],
                    "family_name": "Exposure",
                    "instances": [
                        {"at": {"EXPO": -50}, "fvar": "add"},
                        {"at": {"EXPO": 50}, "export": False},
                    ],
                }
            ],
            "options": {"overlaps": 1, "autohint": False},
        },
    )
    axis_names = files.read_axis_names(tmp_path)
    assert axis_names.problems == []
    expo = files.group_of(axis_names.groups, "Exposure VAR Italic")
    assert expo is not None
    edit = expo.axes["EXPO"]
    assert (edit.role, edit.order) == ("weight", 0)
    assert edit.values[1] == ValueEdit(0, "Regular", elidable=True, cls=400, linked=-50)

    instances = files.read_instances(tmp_path)
    group = instances.groups[0]
    assert (group.family_name, group.super_family) == ("Exposure", True)
    assert [(i.at, i.export, i.fvar) for i in group.instances] == [
        ({"EXPO": -50}, True, "add"),
        ({"EXPO": 50}, False, None),
    ]
    assert instances.options == {"overlaps": 1, "autohint": False}

    # Written again, they are read the same.
    files.write_axis_names(tmp_path, axis_names)
    files.write_instances(tmp_path, instances)
    assert files.read_axis_names(tmp_path).groups == axis_names.groups
    assert files.read_instances(tmp_path).groups == instances.groups
    saved = json.loads((tmp_path / files.FOLDER / files.INSTANCES).read_text(encoding="utf-8"))
    assert saved["groups"][0]["instances"][1] == {"at": {"EXPO": 50}, "export": False}


def test_an_unknown_version_is_not_read(tmp_path: Path) -> None:
    _write(tmp_path, files.AXIS_NAMES, {"version": 2, "groups": []})
    with pytest.raises(files.FileProblem, match="version 2"):
        files.read_axis_names(tmp_path)
    (tmp_path / files.FOLDER / files.INSTANCES).write_text("{", encoding="utf-8")
    with pytest.raises(files.FileProblem, match="can't be read"):
        files.read_instances(tmp_path)


def test_entries_that_cant_be_read_are_left_out(tmp_path: Path) -> None:
    _write(
        tmp_path,
        files.AXIS_NAMES,
        {
            "version": 1,
            "groups": [
                {"axes": {}},
                {
                    "families": ["Acme"],
                    "axes": {
                        "wght": {
                            "role": "heaviness",
                            "values": [{"value": "bold"}, {"value": 700, "name": "Bold"}],
                        }
                    },
                },
                {"families": ["Acme"], "axes": {}},
            ],
        },
    )
    read = files.read_axis_names(tmp_path)
    assert [g.families for g in read.groups] == [["Acme"]]
    assert read.groups[0].axes["wght"].values == [ValueEdit(700, "Bold")]
    assert read.groups[0].axes["wght"].role is None
    assert len(read.problems) == 4


def test_a_family_renamed_by_fontthings(tmp_path: Path) -> None:
    groups = [
        files.AxisNamesGroup(["Exposure VAR", "Exposure VAR Italic"]),
        files.AxisNamesGroup(["Inter"]),
    ]
    assert files.rename_family(groups, "Exposure VAR", "Exposure")
    assert groups[0].families == ["Exposure", "Exposure VAR Italic"]
    assert not files.rename_family(groups, "Unknown", "Other")
    with pytest.raises(files.FamilyConflict):
        files.rename_family(groups, "Exposure", "Inter")
    assert groups[0].families == ["Exposure", "Exposure VAR Italic"]


# Axes and instances, a part of the shared Write


def _api_with(tmp_path: Path) -> tuple[Any, Path]:
    import time

    from font_things.api import Api

    folder = tmp_path / "vf"
    folder.mkdir()
    _vf("Acme", [("opsz", 14, 14, 32), ("wght", 100, 400, 900)], WGHT_OPSZ).save(
        folder / "Acme[opsz,wght].ttf"
    )
    api = Api()
    api.open(str(folder))

    def write() -> dict[str, Any]:
        api.pending_write(["instances"])
        for _ in range(600):
            job = api.pending()["job"]
            if not (job and job["running"]):
                return api.pending()
            time.sleep(0.05)
        raise AssertionError("Still running")

    api.write = write
    return api, folder / "Acme[opsz,wght].ttf"


def test_named_instances_and_axis_names_wait_for_write(tmp_path: Path) -> None:
    api, path = _api_with(tmp_path)
    original = path.read_bytes()
    family = api.variable_state()["families"][0]
    assert family["family"] == "Acme" and family["instances"] == []
    assert family["order"] == ["opsz", "wght"]

    api.variable_edit("Acme", {"kind": "name", "tag": "opsz", "value": 32, "name": "Display"})
    state = api.variable_edit("Acme", {"kind": "add", "at": [{"opsz": 32, "wght": 700}]})
    added = state["families"][0]["instances"][0]
    assert (added["change"], added["fresh_style"], added["fresh_postscript"]) == (
        "add",
        "Display Bold",
        "Acme-DisplayBold",
    )
    api.variable_edit("Acme", {"kind": "role", "tag": "opsz", "role": "other"})
    pending = api.pending()
    assert pending["parts"]["instances"] == {"fonts": [0], "touched": True}
    assert pending["undo"]["kind"] == "instances"
    assert path.read_bytes() == original

    review = api.pending_review()
    lines = [(line["label"], line["old"], line["new"]) for line in review[0]["lines"]]
    assert ("Named instance at opsz 32, wght 700", None, "Display Bold") in lines
    assert ("opsz 32", None, "Display") in lines

    after = api.write()
    assert after["parts"]["instances"]["fonts"] == []
    font = names.read(TTFont(path))
    assert [(i.style, i.postscript) for i in font.instances] == [
        ("Display Bold", "Acme-DisplayBold")
    ]
    assert font.axis("opsz").named(32).name == "Display"
    # The role is in no table: it stays, in axis_names.json too.
    saved = files.read_axis_names(path.parent)
    assert saved.groups[0].axes["opsz"].role == "other"
    assert api.variable_state()["families"][0]["axes"][0]["role"] == "other"

    # Undo takes back the write, and the changes wait again.
    api.pending_travel(True)
    assert path.read_bytes() == original
    assert api.pending()["parts"]["instances"]["fonts"] == [0]


def test_a_named_instance_removed_or_renamed(tmp_path: Path) -> None:
    api, path = _api_with(tmp_path)
    api.variable_edit("Acme", {"kind": "add", "at": [{"wght": 900}, {"wght": 700}]})
    api.write()
    api.variable_edit("Acme", {"kind": "name", "tag": "wght", "value": 900, "name": "Heavy"})
    api.variable_edit("Acme", {"kind": "instance", "at": {"wght": 900}, "fvar": "rename"})
    api.variable_edit("Acme", {"kind": "instance", "at": {"wght": 700}, "fvar": "remove"})
    with pytest.raises(ValueError, match="already have"):
        api.variable_edit("Acme", {"kind": "add", "at": [{"wght": 900}]})
    api.write()
    assert [i.style for i in names.read(TTFont(path)).instances] == ["Heavy"]

    # Each change is a step of Undo, in the order made.
    api.variable_edit("Acme", {"kind": "move", "tag": "wght", "by": -1})
    assert api.variable_state()["families"][0]["order"] == ["wght", "opsz"]
    api.pending_travel(True)
    assert api.variable_state()["families"][0]["order"] == ["opsz", "wght"]
    api.pending_travel(False)
    assert api.variable_state()["families"][0]["order"] == ["wght", "opsz"]


def test_a_write_keeps_the_axes_that_only_stat_has() -> None:
    def stat(font: TTFont) -> tuple[list[tuple[str, str, int]], list[dict[str, Any]]]:
        table, name = font["STAT"].table, font["name"].getDebugName
        axes = table.DesignAxisRecord.Axis
        values = []
        for v in table.AxisValueArray.AxisValue:
            fields = {k: x for k, x in vars(v).items() if k not in ("AxisIndex", "ValueNameID")}
            if v.Format == 4:
                fields["AxisValueRecord"] = {
                    axes[r.AxisIndex].AxisTag: r.Value for r in v.AxisValueRecord
                }
            else:
                fields["tag"] = axes[v.AxisIndex].AxisTag
            values.append(fields | {"name": name(v.ValueNameID)})
        return [(a.AxisTag, name(a.AxisNameID), a.AxisOrdering) for a in axes], values

    roman = {"value": 0, "name": "Roman", "flags": 2, "linkedValue": 1}
    ital = {"tag": "ital", "name": "Italic", "values": [roman]}
    contrast = {"nominalValue": 5, "rangeMinValue": 1, "rangeMaxValue": 9, "name": "Low"}
    font = _vf("Acme", [("opsz", 14, 14, 32), ("wght", 100, 400, 900)])
    # One of them between the words, one at the end.
    buildStatTable(
        font,
        [
            WGHT_OPSZ[0],
            ital,
            WGHT_OPSZ[1],
            {"tag": "CTRS", "name": "Contrast", "values": [contrast]},
        ],
        locations=[{"name": "Poster", "location": {"wght": 900, "ital": 0}}],
    )
    axes, values = stat(font)

    heavy = AxisEdit(values=[ValueEdit(900, name="Heavy")])
    assert vf_edits.apply(font, vf_edits.FamilyEdits(axes={"wght": heavy}), [])
    after_axes, after = stat(font)
    assert [(t, k) for t, _, k in after_axes] == [(t, k) for t, _, k in axes]
    assert {t: n for t, n, _ in after_axes}["ital"] == "Italic"
    expected = [v | {"name": "Heavy"} if v["name"] == "Black" else v for v in values]
    key = str
    assert sorted(after, key=key) == sorted(expected, key=key)

    # The words of the other axes change place around them.
    move = {"wght": AxisEdit(order=0), "opsz": AxisEdit(order=1)}
    assert vf_edits.apply(font, vf_edits.FamilyEdits(axes=move), [])
    assert [(t, k) for t, _, k in stat(font)[0]] == [
        ("wght", 0),
        ("ital", 1),
        ("opsz", 2),
        ("CTRS", 3),
    ]
    assert sorted(stat(font)[1], key=key) == sorted(expected, key=key)


def test_the_axis_names_follow_a_family_renamed_by_a_write(tmp_path: Path) -> None:
    api, path = _api_with(tmp_path)
    api.variable_edit("Acme", {"kind": "role", "tag": "opsz", "role": "other"})
    api.info_command("name", [0], "name.set-name", {"name_id": 1, "name_string": "Acme Pro"})
    api.pending_write(["instances", "edits"])
    import time

    for _ in range(600):
        job = api.pending()["job"]
        if not (job and job["running"]):
            break
        time.sleep(0.05)
    saved = files.read_axis_names(path.parent)
    assert [g.families for g in saved.groups] == [["Acme Pro"]]
    assert api.variable_state()["families"][0]["family"] == "Acme Pro"
    assert api.variable_state()["families"][0]["axes"][0]["role"] == "other"
    # Undo of the write gives them their old name back.
    api.pending_travel(True)
    assert [g.families for g in files.read_axis_names(path.parent).groups] == [["Acme"]]


def test_several_named_instances_at_once_with_a_name(tmp_path: Path) -> None:
    api, path = _api_with(tmp_path)
    at = [{"opsz": opsz, "wght": wght} for opsz in (14, 32) for wght in (400, 700)]
    names_typed = [{"tag": "opsz", "value": 32, "name": "Display"}]
    state = api.variable_edit("Acme", {"kind": "add", "at": at, "names": names_typed})
    added = state["families"][0]["instances"]
    assert len(added) == 4 and all(not i["missing"] for i in added)
    # The names and the named instances are one step of Undo.
    api.pending_travel(True)
    family = api.variable_state()["families"][0]
    assert family["instances"] == []
    opsz = next(a for a in family["axes"] if a["tag"] == "opsz")
    assert all(v["value"] != 32 or v["change"] == "removed" for v in opsz["values"])


def test_an_added_named_instance_is_moved(tmp_path: Path) -> None:
    api, _ = _api_with(tmp_path)
    api.variable_edit("Acme", {"kind": "add", "at": [{"opsz": 14, "wght": 700}]})
    state = api.variable_edit(
        "Acme", {"kind": "place", "at": {"opsz": 14, "wght": 700}, "to": {"opsz": 14, "wght": 600}}
    )
    assert [i["at"]["wght"] for i in state["families"][0]["instances"]] == [600]
    with pytest.raises(ValueError, match="out of"):
        api.variable_edit(
            "Acme",
            {"kind": "place", "at": {"opsz": 14, "wght": 600}, "to": {"opsz": 14, "wght": 950}},
        )
    api.pending_travel(True)
    assert [i["at"]["wght"] for i in api.variable_state()["families"][0]["instances"]] == [700]


def test_an_italic_family_of_its_own_is_in_the_group_of_the_upright() -> None:
    axes = [("wght", 100, 400, 900)]
    read = [
        (0, _read(_vf("Expo Italic", axes, italic=True))),
        (1, _read(_vf("Expo", axes))),
        (2, _read(_vf("Other Italic", axes, italic=True))),
        (3, _read(_vf("Expo Wide Oblique", [("wdth", 75, 100, 100)]))),
    ]
    groups = vf_edits.families(read)
    assert list(groups) == ["Expo", "Other Italic", "Expo Wide Oblique"]
    assert [i for i, _ in groups["Expo"]] == [0, 1]
    assert vf_edits.family_json(groups["Expo"], vf_edits.FamilyEdits(), "Expo")["fonts"] == [1, 0]
    # Kept apart by hand, they stay apart.
    assert list(vf_edits.families(read, [["Expo"], ["Expo Italic"]]))[:2] == ["Expo Italic", "Expo"]


def _two_families(tmp_path: Path) -> tuple[Any, Path]:
    from font_things.api import Api

    folder = tmp_path / "two"
    folder.mkdir()
    axes = [("opsz", 14, 14, 32), ("wght", 100, 400, 900)]
    _vf("Acme", axes, WGHT_OPSZ).save(folder / "Acme.ttf")
    _vf("Acme Text", axes, WGHT_OPSZ, italic=True).save(folder / "AcmeText.ttf")
    api = Api()
    api.open(str(folder))
    return api, folder


def test_families_are_joined_and_separated_by_hand(tmp_path: Path) -> None:
    api, folder = _two_families(tmp_path)
    assert [f["family"] for f in api.variable_state()["families"]] == ["Acme", "Acme Text"]
    api.variable_edit("Acme Text", {"kind": "add", "at": [{"opsz": 14, "wght": 700}]})
    state = api.variable_join("Acme", "Acme Text")
    assert [(f["family"], f["families"]) for f in state["families"]] == [
        ("Acme", ["Acme", "Acme Text"])
    ]
    assert [i["at"]["wght"] for i in state["families"][0]["instances"]] == [700]
    saved = files.read_axis_names(folder).groups
    assert [(g.families, g.chosen) for g in saved] == [(["Acme", "Acme Text"], True)]
    # Kept when the folder is opened again.
    api.open(str(folder))
    assert [f["family"] for f in api.variable_state()["families"]] == ["Acme"]

    api.variable_edit("Acme", {"kind": "add", "at": [{"opsz": 14, "wght": 700}]})
    state = api.variable_separate("Acme")
    assert [f["family"] for f in state["families"]] == ["Acme", "Acme Text"]
    assert all(len(f["instances"]) == 1 for f in state["families"])
    api.pending_travel(True)
    assert [f["family"] for f in api.variable_state()["families"]] == ["Acme"]
    assert len(files.read_axis_names(folder).groups) == 1


def test_families_with_changes_of_their_own_are_not_joined(tmp_path: Path) -> None:
    api, _ = _two_families(tmp_path)
    api.variable_edit("Acme", {"kind": "add", "at": [{"opsz": 14, "wght": 700}]})
    api.variable_edit("Acme Text", {"kind": "add", "at": [{"opsz": 14, "wght": 600}]})
    with pytest.raises(ValueError, match="changes that wait"):
        api.variable_join("Acme", "Acme Text")


def test_many_values_are_named_in_one_step_without_their_class(tmp_path: Path) -> None:
    from font_things.api import Api

    folder = tmp_path / "expo"
    folder.mkdir()
    _vf("Expo", [("EXPO", -100, 0, 100)]).save(folder / "Expo.ttf")
    api = Api()
    api.open(str(folder))
    api.variable_edit("Expo", {"kind": "role", "tag": "EXPO", "role": "weight"})
    api.variable_edit("Expo", {"kind": "add", "at": [{"EXPO": v} for v in (-100, -50, 50)]})
    found = [{"tag": "EXPO", "value": v, "name": str(v)} for v in (-100, -50, 50)]
    state = api.variable_edit("Expo", {"kind": "names", "names": found})
    instances = state["families"][0]["instances"]
    assert [i["fresh_style"] for i in instances] == ["-100", "-50", "50"]
    # fvar has no class: a custom weight axis without them doesn't keep the instances from it.
    assert not any(i["problems"] for i in instances)
    with TTFont(folder / "Expo.ttf") as font:
        vf = names.read(font)
        waiting = vf_edits.changes(vf, api._vf_edits["Expo"])
    assert len([w for w, _, _ in waiting if w.startswith("Named instance")]) == 3
    api.pending_travel(True)
    assert all(i["missing"] for i in api.variable_state()["families"][0]["instances"])
