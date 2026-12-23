import shutil
import time
from pathlib import Path

import pytest
from fontTools.ttLib import TTFont
from foundrytools_cli.lib import convert
from foundrytools_cli.lib.core.font import Font

from font_things import converter, jobs
from font_things.api import Api
from font_things.workspace import open_workspace, read_font_file

FIXTURES = Path(__file__).parent / "fixtures" / "fonts"


def _wait(api: Api) -> dict:
    deadline = time.monotonic() + 120
    state = api.convert_state()
    while state["job"] and state["job"]["running"]:
        assert time.monotonic() < deadline, "the conversion did not finish"
        time.sleep(0.05)
        state = api.convert_state()
    return state


def test_targets_and_options() -> None:
    assert list(converter.TARGETS) == ["otf", "ttf", "web", "desktop"]
    otf = converter.bind_options("otf", {})
    assert otf == {
        "mode": "qu2cu",
        "tolerance": 1.0,
        "simplify": 0,
        "target_upm": None,
        "correct_contours": True,
        "check_outlines": False,
        "subroutinize": True,
        "recalc_hinting_data": False,
    }
    # otf2ttf doesn't autohint unless asked.
    assert converter.bind_options("ttf", {})["autohint"] is False
    assert converter.bind_options("ttf", {"tolerance": 1.234})["tolerance"] == 1.23
    assert converter.bind_options("otf", {"target_upm": ""})["target_upm"] is None
    for wrong in ({"tolerance": 4}, {"simplify": 1.5}, {"mode": "fast"}, {"subroutinize": 1}):
        with pytest.raises(ValueError):
            converter.bind_options("otf", wrong)
    with pytest.raises(ValueError, match="Unknown options"):
        converter.bind_options("ttf", {"mode": "tx"})
    with pytest.raises(ValueError, match="Unknown conversion"):
        converter.bind_options("eot", {})


def test_changed_flags() -> None:
    options = converter.bind_options(
        "otf", {"tolerance": 0.5, "subroutinize": False, "target_upm": 1000}
    )
    assert converter.changed_flags("otf", options) == [
        "--tolerance 0.5",
        "--target-upm 1000",
        "--no-subroutinize",
    ]
    # The tolerance counts only for qu2cu.
    tx = options | {"mode": "tx"}
    assert converter.changed_flags("otf", tx) == [
        "--mode tx",
        "--target-upm 1000",
        "--no-subroutinize",
    ]


def _file(entry, target_id: str, output_dir: Path | None = None, overwrite: bool = True) -> Path:
    options = converter.bind_options(target_id, {})
    (file,) = converter.output_files(entry, target_id, options, output_dir, overwrite)
    return file


def test_output_file_is_the_one_of_the_lib(tmp_path: Path) -> None:
    shutil.copy(FIXTURES / "IBMPlexSans-Bold.ttf", tmp_path / "IBMPlexSans-Bold.ttf")
    for flavor in ("woff", "woff2"):
        web = TTFont(FIXTURES / "IBMPlexSans-Bold.ttf")
        web.flavor = flavor
        web.save(tmp_path / f"IBMPlexSans-Bold.{flavor}")
    ws = open_workspace(tmp_path)
    out = tmp_path / "out"
    for entry in ws.fonts:
        font = Font(entry.path)
        for overwrite in (True, False):
            for output_dir in (None, out):
                expected = convert.converted_file_path(
                    font,
                    ".otf",
                    output_dir=converter.output_folder(entry, output_dir),
                    overwrite=overwrite,
                )
                # The lib keeps a web font a web font; here OTF is always an .otf.
                if not entry.flavor:
                    assert _file(entry, "otf", output_dir, overwrite) == expected
        font.close()
    names = {e.file: _file(e, "otf").name for e in ws.fonts}
    assert names == {
        "IBMPlexSans-Bold.ttf": "IBMPlexSans-Bold.otf",
        "IBMPlexSans-Bold.woff": "IBMPlexSans-Bold.otf",
        "IBMPlexSans-Bold.woff2": "IBMPlexSans-Bold.otf",
    }


def test_plan(variable_folder: Path) -> None:
    ws = open_workspace(variable_folder)
    plans = {e.file: converter.plan_font(e, "otf", None, False) for e in ws.fonts}
    assert plans["SourceSans3-Regular.otf"] == {"status": "n/a", "reason": "Already OTF"}
    assert plans["TestVF.ttf"] == {"status": "n/a", "reason": "A variable font"}
    bold = plans["IBMPlexSans-Bold.ttf"]
    assert bold["status"] == "ok" and bold["exists"] is False
    assert Path(bold["out_file"]).name == "IBMPlexSans-Bold.otf"
    # A name that is taken: overwritten, or a number is added.
    (variable_folder / "IBMPlexSans-Bold.otf").write_bytes(b"")
    taken = ws.fonts[0]
    assert converter.plan_font(taken, "otf", None, True)["exists"] is True
    numbered = converter.plan_font(taken, "otf", None, False)
    assert Path(numbered["out_file"]).name == "IBMPlexSans-Bold#1.otf"
    assert numbered["exists"] is False
    ttf = {e.file: converter.plan_font(e, "ttf", None, True) for e in ws.fonts}
    assert ttf["IBMPlexSans-Bold.ttf"]["reason"] == "Already TTF"
    assert ttf["SourceSans3VF-Upright.otf"]["reason"] == "A variable font"
    assert Path(ttf["SourceSans3-It.otf"]["out_file"]).name == "SourceSans3-It.ttf"


def test_convert_font_to_otf_and_back(fonts_folder: Path, tmp_path: Path) -> None:
    ws = open_workspace(fonts_folder)
    bold = next(e for e in ws.fonts if e.file == "IBMPlexSans-Bold.ttf")
    out = tmp_path / "out"
    result = converter.convert_font(bold, "otf", converter.bind_options("otf", {}), out)
    assert result["status"] == "converted", result
    otf = Path(result["out_file"])
    assert otf == out / "IBMPlexSans-Bold.otf"
    assert "CFF " in TTFont(otf) and "glyf" not in TTFont(otf)
    assert (fonts_folder / "IBMPlexSans-Bold.ttf").read_bytes() == (
        FIXTURES / "IBMPlexSans-Bold.ttf"
    ).read_bytes()

    it = next(e for e in ws.fonts if e.file == "SourceSans3-It.otf")
    result = converter.convert_font(
        it, "ttf", converter.bind_options("ttf", {"target_upm": 2048}), out
    )
    assert result["status"] == "converted", result
    ttf = TTFont(result["out_file"])
    assert "glyf" in ttf and ttf["head"].unitsPerEm == 2048
    # Not autohinted by default.
    assert "fpgm" not in ttf

    skipped = converter.convert_font(it, "otf", converter.bind_options("otf", {}), out)
    assert skipped == {"status": "skipped", "messages": ["Already OTF"], "out_file": ""}


def test_convert_font_tx(fonts_folder: Path, tmp_path: Path) -> None:
    ws = open_workspace(fonts_folder)
    bold = next(e for e in ws.fonts if e.file == "IBMPlexSans-Bold.ttf")
    options = converter.bind_options("otf", {"mode": "tx", "subroutinize": False})
    result = converter.convert_font(bold, "otf", options, tmp_path)
    assert result["status"] == "converted", result
    assert "CFF " in TTFont(result["out_file"])


def test_convert_font_that_fails(fonts_folder: Path, tmp_path: Path) -> None:
    ws = open_workspace(fonts_folder)
    bold = next(e for e in ws.fonts if e.file == "IBMPlexSans-Bold.ttf")
    (fonts_folder / "IBMPlexSans-Bold.ttf").write_bytes(b"broken")
    result = converter.convert_font(bold, "otf", converter.bind_options("otf", {}), tmp_path)
    assert result["status"] == "failed" and result["messages"][0].startswith("The font can't")
    assert not list(tmp_path.glob("*.otf"))


def test_api_convert_adds_the_new_fonts(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    state = api.convert_state()
    assert [t["id"] for t in state["targets"]] == ["otf", "ttf", "web", "desktop"]
    assert state["commands"]["ttf"] == ["ftcli converter otf2ttf"]
    state = api.convert_set_option("ttf", "tolerance", 0.5)
    assert state["options"]["ttf"]["tolerance"] == 0.5
    assert state["commands"]["ttf"] == ["ftcli converter otf2ttf --tolerance 0.5"]
    with pytest.raises(ValueError):
        api.convert_set_option("ttf", "tolerance", 9)
    assert api.convert_reset_options("ttf")["options"]["ttf"]["tolerance"] == 1.0

    plan = api.convert_plan("ttf")
    assert [plan[i]["status"] for i in ("0", "1", "2")] == ["n/a", "ok", "ok"]
    with pytest.raises(ValueError, match="None of these fonts"):
        api.convert_run("ttf", [0])

    api.convert_run("ttf", [0, 1, 2])
    state = _wait(api)
    report = state["report"]
    assert report["converted"] == 2 and report["failed"] == 0 and report["total"] == 2
    files = [f["file"] for f in api.snapshot()["folder"]["fonts"]]
    # The new fonts are in the folder, after the others: the ids of the others stay.
    assert files == [
        "IBMPlexSans-Bold.ttf",
        "SourceSans3-It.otf",
        "SourceSans3-Regular.otf",
        "SourceSans3-It.ttf",
        "SourceSans3-Regular.ttf",
    ]
    log = [e["text"] for e in api.log()]
    assert "Conversion done: 2 of 2 converted" in log
    # Each font is in the log as it is done, before the summary.
    done = log.index("Conversion done: 2 of 2 converted")
    assert all(i < done for i, t in enumerate(log) if t.startswith("Converted "))
    assert sum(t.startswith("Converted ") for t in log) == 2
    assert "Added to the folder: 2 new font(s)" in log

    # Again, overwriting: the fonts are read again, not added twice.
    api.convert_run("ttf", [1, 2])
    _wait(api)
    assert len(api.snapshot()["folder"]["fonts"]) == 5


def test_a_file_written_over_is_put_back(fonts_folder: Path) -> None:
    # A font that has the name the conversion gives to its new file.
    taken = fonts_folder / "SourceSans3-It.ttf"
    taken.write_bytes((fonts_folder / "IBMPlexSans-Bold.ttf").read_bytes())
    original = taken.read_bytes()
    api = Api()
    api.open(str(fonts_folder))
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    assert api.convert_state()["undo"] is None

    api.convert_run("ttf", [ids["SourceSans3-It.otf"], ids["SourceSans3-Regular.otf"]])
    state = _wait(api)
    assert state["report"]["converted"] == 2 and state["report"]["replaced"] == 1
    assert state["undo"] == "Converter: 1 file replaced"
    converted = taken.read_bytes()
    assert converted != original
    fonts = {f["file"]: f for f in api.snapshot()["folder"]["fonts"]}
    assert fonts["SourceSans3-It.ttf"]["family"] == "Source Sans 3"

    # Undo puts back the file that was there; the new file of the other font stays.
    state = api.convert_undo()
    assert taken.read_bytes() == original and state["redo"] == "Converter: 1 file replaced"
    assert (fonts_folder / "SourceSans3-Regular.ttf").is_file()
    fonts = {f["file"]: f for f in api.snapshot()["folder"]["fonts"]}
    assert fonts["SourceSans3-It.ttf"]["family"] == "IBM Plex Sans"
    assert api.fix_redo()["undo"] == "Converter: 1 file replaced"
    assert taken.read_bytes() == converted

    # Without overwriting, the new file gets a number: nothing is replaced, and no step.
    api.convert_run("ttf", [ids["SourceSans3-It.otf"]], None, False)
    state = _wait(api)
    assert state["report"]["replaced"] == 0 and state["undo"] == "Converter: 1 file replaced"


def test_api_convert_elsewhere(fonts_folder: Path, tmp_path: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    out = tmp_path / "converted"
    plan = api.convert_plan("otf", str(out), True)
    assert plan["0"]["out_file"] == str(out / "IBMPlexSans-Bold.otf")
    api.convert_run("otf", [0], str(out))
    state = _wait(api)
    assert state["report"]["converted"] == 1
    assert (out / "IBMPlexSans-Bold.otf").is_file()
    # Outside the folder: the folder stays as it is.
    assert len(api.snapshot()["folder"]["fonts"]) == 3
    # Closing the folder forgets the report.
    api.close()
    assert api.convert_state()["report"] is None


def test_upm_steps() -> None:
    upm = next(o for o in converter.TARGETS["otf"].options if o.name == "target_upm")
    assert upm.json()["steps"] == list(converter.UPM_STEPS)
    assert 1000 in upm.steps and 2048 in upm.steps and 1200 not in upm.steps
    # A value out of the standard is still taken.
    assert converter.bind_options("ttf", {"target_upm": 1200})["target_upm"] == 1200


@pytest.mark.parametrize("target_id", ["otf", "ttf"])
def test_tolerance_from_0_1(target_id: str) -> None:
    # 0 makes both conversions fail, so the field starts from 0.1 and steps by 0.1.
    tolerance = next(o for o in converter.TARGETS[target_id].options if o.name == "tolerance")
    assert tolerance.min == converter.MIN_TOLERANCE == 0.1
    assert tolerance.json()["increment"] == 0.1 and tolerance.json()["per_em"] is True
    with pytest.raises(ValueError, match="from 0.1 to 3"):
        tolerance.check(0.0)
    assert tolerance.check(0.1) == 0.1


def test_simplify_levels() -> None:
    simplify = next(o for o in converter.TARGETS["otf"].options if o.name == "simplify")
    data = simplify.json()
    assert data["segmented"] is True and data["labels"] == {"0": "Off"}
    assert data["multiple_of"] == "tolerance"
    assert (simplify.min, simplify.max) == (0, 3)


def test_naming_gets_the_converted_fonts(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    before = api.naming("snapshot")["rows"]
    assert len(before) == 3
    # An edit, so that Undo has a step: going back keeps the new rows.
    api.naming("edit", [[0], "family", "Plex Test"])
    api.convert_run("ttf", [1, 2])
    _wait(api)
    rows = api.naming("snapshot")["rows"]
    files = [r["file"] for r in rows]
    assert len(rows) == 5 and files[:3] == [r["file"] for r in before]
    assert any(f.endswith("SourceSans3-Regular.ttf") for f in files)
    api.naming("travel", [True])
    assert len(api.naming("snapshot")["rows"]) == 5

    # Opened again, the saved project lists the new fonts too, and a font copied there since.
    shutil.copy(fonts_folder / "IBMPlexSans-Bold.ttf", fonts_folder / "Copy-Bold.ttf")
    api.close()
    api.open(str(fonts_folder))
    files = [r["file"] for r in api.naming("snapshot")["rows"]]
    assert len(files) == 6 and any(f.endswith("Copy-Bold.ttf") for f in files)


def test_convert_font_says_its_steps(
    fonts_folder: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    steps: list[str] = []
    monkeypatch.setattr(jobs, "step", steps.append)
    ws = open_workspace(fonts_folder)
    bold = next(e for e in ws.fonts if e.file == "IBMPlexSans-Bold.ttf")
    converter.convert_font(bold, "otf", converter.bind_options("otf", {}), tmp_path)
    assert steps[0] == "Converting to OTF…" and steps[-1] == "Saving…"
    assert "Subroutinizing…" in steps


def test_web_and_desktop_files(fonts_folder: Path, tmp_path: Path) -> None:
    ws = open_workspace(fonts_folder)
    bold = next(e for e in ws.fonts if e.file == "IBMPlexSans-Bold.ttf")
    regular = next(e for e in ws.fonts if e.file == "SourceSans3-Regular.otf")
    web = converter.bind_options("web", {})
    assert converter.not_applicable(bold, "desktop") == "Already a desktop font"
    plan = converter.plan_font(bold, "web", None, True, web)
    assert [Path(f).name for f in plan["out_files"]] == [
        "IBMPlexSans-Bold.ttf.woff2",
        "IBMPlexSans-Bold.ttf.woff",
    ]
    assert plan["taken"] == [] and plan["css_file"] == ""
    only = converter.bind_options("web", {"woff": False, "css_kit": True})
    plan = converter.plan_font(regular, "web", None, True, only)
    assert [Path(f).name for f in plan["out_files"]] == ["SourceSans3-Regular.otf.woff2"]
    assert Path(plan["css_file"]).name == "fonts.css"
    assert converter.changed_flags("web", only) == ["-f woff2", "--css-kit"]
    assert converter.problem("web", converter.bind_options("web", {"woff2": False, "woff": False}))

    # As the lib names them, the obfuscated ones too.
    out = tmp_path / "web"
    hidden = converter.bind_options("web", {"obfuscate_names": True})
    entries: list = []
    result = converter.convert_font(bold, "web", hidden, out, web_entries=entries)
    assert result["status"] == "converted", result
    planned = converter.plan_font(bold, "web", out, True, hidden)["out_files"]
    assert result["out_files"] == planned and len(entries) == 2
    assert Path(planned[0]).name.startswith(bold.obfuscated)
    css = converter.write_css(entries, True)
    assert css == [out / "fonts.css"] and "@font-face" in css[0].read_text()

    # Back to the desktop: font.ttf.woff2 becomes font.ttf, not font.ttf.ttf.
    result = converter.convert_font(bold, "web", web, out)
    woff2 = read_font_file(Path(result["out_files"][0]), out)
    assert converter.not_applicable(woff2, "web") == "Already WOFF2 and WOFF"
    back = tmp_path / "back"
    plan = converter.plan_font(woff2, "desktop", back, True)
    assert Path(plan["out_file"]).name == "IBMPlexSans-Bold.ttf"
    result = converter.convert_font(woff2, "desktop", {}, back)
    assert result["status"] == "converted" and result["out_files"] == [plan["out_file"]]
    assert TTFont(plan["out_file"]).flavor is None


def test_api_convert_to_web_with_css(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    api.convert_set_option("web", "css_kit", True)
    api.convert_set_option("web", "woff", False)
    api.convert_run("web", [0, 1, 2])
    report = _wait(api)["report"]
    assert report["converted"] == 3 and report["css_files"] == [str(fonts_folder / "fonts.css")]
    files = [f["file"] for f in api.snapshot()["folder"]["fonts"]]
    assert "IBMPlexSans-Bold.ttf.woff2" in files and len(files) == 6
    assert f"CSS saved to {fonts_folder / 'fonts.css'}" in [e["text"] for e in api.log()]
    api.convert_set_option("web", "woff2", False)
    assert api.convert_state()["problems"]["web"]
    with pytest.raises(ValueError, match="WOFF2, WOFF"):
        api.convert_run("web", [0])


def test_otf_to_ttf_without_correcting_contours(
    fonts_folder: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    steps: list[str] = []
    monkeypatch.setattr(jobs, "step", steps.append)
    ws = open_workspace(fonts_folder)
    otf = next(e for e in ws.fonts if e.file == "SourceSans3-Regular.otf")
    on = converter.bind_options("ttf", {})
    assert converter.convert_font(otf, "ttf", on, tmp_path / "on")["status"] == "converted"
    assert "Correcting contours…" in steps
    steps.clear()
    off = converter.bind_options("ttf", {"correct_contours": False})
    assert converter.changed_flags("ttf", off) == ["--no-correct-contours"]
    assert converter.convert_font(otf, "ttf", off, tmp_path / "off")["status"] == "converted"
    assert "Correcting contours…" not in steps


def _web_font(folder: Path, source: str, name: str) -> None:
    font = TTFont(folder / source)
    font.flavor = name.rpartition(".")[2]
    font.save(folder / name)


def _reasons(folder: Path, prefer: str = "woff2") -> tuple[dict[str, str | None], list[str]]:
    ws = open_workspace(folder)
    entries = Api._convert_entries(ws)
    options = converter.bind_options("desktop", {"prefer": prefer})
    reasons = converter.why_not(entries, "desktop", options)
    commands = converter.commands("desktop", entries, options, {})
    return {e.file: reasons[i] for i, e in entries.items()}, commands


@pytest.mark.parametrize("flavor", ["woff", "woff2"])
def test_desktop_from_a_folder_of_one_kind(tmp_path: Path, flavor: str) -> None:
    shutil.copy(FIXTURES / "IBMPlexSans-Bold.ttf", tmp_path / "source.ttf")
    _web_font(tmp_path, "source.ttf", f"A.{flavor}")
    _web_font(tmp_path, "source.ttf", f"B.{flavor}")
    (tmp_path / "source.ttf").unlink()
    api = Api()
    api.open(str(tmp_path))
    assert {p["status"] for p in api.convert_plan("desktop").values()} == {"ok"}
    assert api.convert_state()["commands"]["desktop"] == [f"ftcli converter wf2ft -f {flavor}"]


def test_desktop_from_several_kinds(fonts_folder: Path) -> None:
    bold = "IBMPlexSans-Bold.ttf"
    # The same font in two formats, one of them named as ft2wf does; and two others.
    _web_font(fonts_folder, bold, "Twin.woff")
    _web_font(fonts_folder, bold, "Twin.ttf.woff2")
    _web_font(fonts_folder, bold, "Alone.woff")
    # The same name with other outlines is another file.
    _web_font(fonts_folder, "SourceSans3-Regular.otf", "Alone.woff2")
    reasons, commands = _reasons(fonts_folder)
    assert reasons[bold] == "Already a desktop font"
    assert reasons["Twin.woff"] == "Same as Twin.ttf.woff2"
    assert reasons["Twin.ttf.woff2"] is None
    assert reasons["Alone.woff"] is None and reasons["Alone.woff2"] is None
    # The kind preferred is run last: it writes over the file of the other.
    woff2, woff = "ftcli converter wf2ft -f woff2", "ftcli converter wf2ft -f woff"
    assert commands == [woff, woff2]

    # WOFF preferred: only the font that is there twice changes.
    preferred, commands = _reasons(fonts_folder, "woff")
    assert preferred == reasons | {"Twin.woff": None, "Twin.ttf.woff2": "Same as Twin.woff"}
    assert commands == [woff2, woff]

    api = Api()
    api.open(str(fonts_folder))
    api.convert_set_option("desktop", "prefer", "woff")
    assert api.convert_state()["commands"]["desktop"] == [woff2, woff]
    ids = {f["file"]: f["id"] for f in api.snapshot()["folder"]["fonts"]}
    plan = api.convert_plan("desktop")
    assert plan[str(ids["Twin.ttf.woff2"])] == {"status": "n/a", "reason": "Same as Twin.woff"}
    api.convert_run("desktop", list(ids.values()))
    report = _wait(api)["report"]
    assert report["converted"] == report["total"] == 3
    assert "Twin.woff" in {r["file"] for r in report["fonts"]}
    assert {Path(r["out_file"]).name for r in report["fonts"]} == {
        "Twin.ttf",
        "Alone.ttf",
        "Alone.otf",
    }


def test_desktop_from_the_same_font_in_two_folders(tmp_path: Path) -> None:
    # The subfolders are kept: they are two files.
    for name in ("web/Font.woff2", "old/Font.woff"):
        (tmp_path / name).parent.mkdir()
        shutil.copy(FIXTURES / "IBMPlexSans-Bold.ttf", tmp_path / "Font.ttf")
        _web_font(tmp_path, "Font.ttf", name)
    entries = dict(enumerate(open_workspace(tmp_path, recursive=True).fonts))
    reasons = converter.why_not(entries, "desktop", {})
    assert [e.file for i, e in entries.items() if reasons[i] is not None] == ["Font.ttf"]


def test_desktop_from_a_collection_and_its_web_font(fonts_folder: Path) -> None:
    _collection(fonts_folder, "Plex.ttc", "IBMPlexSans-Bold.ttf")
    _web_font(fonts_folder, "IBMPlexSans-Bold.ttf", "IBMPlexSans-Bold.woff2")
    reasons, commands = _reasons(fonts_folder)
    assert reasons["Plex.ttc"] is None
    assert reasons["IBMPlexSans-Bold.woff2"] == "Also in Plex.ttc"
    assert commands == ["ftcli converter ttc2sfnt"]


def _collection(folder: Path, name: str, *fonts: str) -> Path:
    from fontTools.ttLib import TTCollection

    collection = TTCollection()
    collection.fonts = [TTFont(folder / f) for f in fonts]
    collection.save(folder / name)
    return folder / name


def test_desktop_from_a_collection(fonts_folder: Path, tmp_path: Path) -> None:
    _collection(fonts_folder, "Source.otc", "SourceSans3-Regular.otf", "SourceSans3-It.otf")
    # Twice the same font: the second one gets #1, as the lib names it.
    _collection(fonts_folder, "Twice.ttc", "IBMPlexSans-Bold.ttf", "IBMPlexSans-Bold.ttf")
    ws = open_workspace(fonts_folder)
    assert [c.file for c in ws.collections] == ["Source.otc", "Twice.ttc"]
    assert len(ws.fonts) == 3 and ws.collections[0].format == "OTC"
    source, twice = ws.collections
    assert all(converter.not_applicable(source, t) is None for t in converter.TARGETS)
    bold = next(e for e in ws.fonts if e.file == "IBMPlexSans-Bold.ttf")
    assert converter.not_applicable(bold, "desktop") == "Already a desktop font"

    out = tmp_path / "out"
    for entry, names in (
        (source, ["SourceSans3-Regular.otf", "SourceSans3-It.otf"]),
        (twice, ["IBMPlexSans-Bold.ttf", "IBMPlexSans-Bold#1.ttf"]),
    ):
        plan = converter.plan_font(entry, "desktop", out, True)
        assert [Path(f).name for f in plan["out_files"]] == names
        result = converter.convert_font(entry, "desktop", {}, out)
        assert result["status"] == "converted", result
        assert result["out_files"] == plan["out_files"]


def test_api_lists_and_extracts_collections(fonts_folder: Path) -> None:
    _collection(fonts_folder, "Source.otc", "SourceSans3-Regular.otf", "SourceSans3-It.otf")
    api = Api()
    api.open(str(fonts_folder))
    folder = api.snapshot()["folder"]
    assert len(folder["fonts"]) == 3
    assert folder["collections"] == [
        {
            "id": -1,
            "file": "Source.otc",
            "format": "OTC",
            "family": "Source Sans 3",
            "styles": ["Regular", "Italic"],
            "count": 2,
            "glyphs": folder["collections"][0]["glyphs"],
            "upm": 1000,
        }
    ]
    assert api.convert_plan("otf")["-1"]["status"] == "ok"
    assert api.convert_plan("desktop", str(fonts_folder / "x"))["-1"]["status"] == "ok"
    api.convert_run("desktop", [-1, 0], str(fonts_folder / "x"))
    report = _wait(api)["report"]
    assert report["converted"] == 1 and report["total"] == 1
    assert [Path(f).name for f in report["fonts"][0]["out_files"]] == [
        "SourceSans3-Regular.otf",
        "SourceSans3-It.otf",
    ]


def test_tricky_names_are_planned_as_the_lib_writes_them(tmp_path: Path) -> None:
    # A dot in the name, a number at its end, an upper-case extension (lib.utils.output_files).
    for name in ("Font 1.5 Regular.ttf", "Plex#2.ttf", "UPPER.TTF"):
        shutil.copy(FIXTURES / "IBMPlexSans-Bold.ttf", tmp_path / name)
    shutil.copy(FIXTURES / "IBMPlexSans-Bold.ttf", tmp_path / "Plex.ttf")
    ws = open_workspace(tmp_path)
    out = tmp_path / "out"
    for entry in ws.fonts:
        font = Font(entry.path)
        for output_dir in (None, out):
            expected = convert.converted_file_path(
                font, ".otf", output_dir=converter.output_folder(entry, output_dir)
            )
            assert _file(entry, "otf", output_dir) == expected
        font.close()
    names = {e.file: _file(e, "otf").name for e in ws.fonts}
    assert names["Font 1.5 Regular.ttf"] == "Font 1.5 Regular.otf"
    assert names["Plex#2.ttf"] == "Plex#2.otf"

    entry = next(e for e in ws.fonts if e.file == "Font 1.5 Regular.ttf")
    web = converter.bind_options("web", {})
    result = converter.convert_font(entry, "web", web, out)
    assert result["status"] == "converted", result
    assert result["out_files"] == converter.plan_font(entry, "web", out, True, web)["out_files"]
    assert Path(result["out_files"][0]).name == "Font 1.5 Regular.ttf.woff2"


def _plan(api: Api, target_id: str) -> dict[str, list[str] | str]:
    """What each file of the folder becomes, or why it doesn't."""
    folder = api.snapshot()["folder"]
    files = {str(f["id"]): f["file"] for f in [*folder["fonts"], *folder["collections"]]}
    return {
        files[i]: [Path(f).name for f in p["out_files"]] if p["status"] == "ok" else p["reason"]
        for i, p in api.convert_plan(target_id).items()
    }


def _convert_all(api: Api, target_id: str) -> dict[str, TTFont]:
    folder = api.snapshot()["folder"]
    ids = [f["id"] for f in [*folder["fonts"], *folder["collections"]]]
    planned = [f for p in api.convert_plan(target_id).values() for f in p.get("out_files", [])]
    api.convert_run(target_id, ids)
    report = _wait(api)["report"]
    assert report["failed"] == 0 and report["converted"] == report["total"], report
    # The files written are the ones of the plan.
    written = [f for r in report["fonts"] for f in r["out_files"]]
    assert sorted(written) == sorted(planned)
    return {Path(f).name: TTFont(f) for f in written}


@pytest.fixture
def web_folder(tmp_path: Path) -> Path:
    """Two fonts, a TrueType and a PostScript one, only as WOFF."""
    for name, source in (("Bold", "IBMPlexSans-Bold.ttf"), ("It", "SourceSans3-It.otf")):
        font = TTFont(FIXTURES / source)
        font.flavor = "woff"
        font.save(tmp_path / f"{name}.woff")
    return tmp_path


def test_woff_to_each_target(web_folder: Path) -> None:
    api = Api()
    api.open(str(web_folder))
    assert _plan(api, "otf") == {"Bold.woff": ["Bold.otf"], "It.woff": ["It.otf"]}
    assert _plan(api, "ttf") == {"Bold.woff": ["Bold.ttf"], "It.woff": ["It.ttf"]}
    assert _plan(api, "desktop") == {"Bold.woff": ["Bold.ttf"], "It.woff": ["It.otf"]}
    # The other format, with the same name.
    assert _plan(api, "web") == {"Bold.woff": ["Bold.woff2"], "It.woff": ["It.woff2"]}
    wf2ft = "ftcli converter wf2ft -f woff"
    assert api.convert_state()["commands"] == {
        "otf": [wf2ft, "ftcli converter ttf2otf"],
        "ttf": [wf2ft, "ftcli converter otf2ttf"],
        "web": [wf2ft, "ftcli converter ft2wf"],
        "desktop": [wf2ft],
    }
    fonts = _convert_all(api, "otf")
    assert all("CFF " in f and f.flavor is None for f in fonts.values())
    # The fonts are now there as OTF too: they are the ones converted to the web, not their twins.
    assert _plan(api, "web")["It.woff"] == ["It.woff2"]
    assert _plan(api, "ttf")["It.woff"] == "Same as It.otf"


def test_woff_to_woff2(web_folder: Path) -> None:
    api = Api()
    api.open(str(web_folder))
    fonts = _convert_all(api, "web")
    assert {name: f.flavor for name, f in fonts.items()} == {
        "Bold.woff2": "woff2",
        "It.woff2": "woff2",
    }
    assert "glyf" in fonts["Bold.woff2"] and "CFF " in fonts["It.woff2"]
    assert set(_plan(api, "web").values()) == {"Already WOFF2 and WOFF"}
    api.convert_set_option("web", "woff", False)
    assert set(_plan(api, "web").values()) == {"Already WOFF2"}
    # With other outlines they are new fonts; of the two formats, the one preferred.
    api.convert_set_option("web", "outlines", "PostScript")
    assert _plan(api, "web") == {
        "Bold.woff": "Same as Bold.woff2",
        "Bold.woff2": ["Bold.otf.woff2"],
        "It.woff": "Already WOFF2",
        "It.woff2": "Already WOFF2",
    }
    api.convert_set_option("desktop", "prefer", "woff")
    assert _plan(api, "web")["Bold.woff2"] == "Same as Bold.woff"


def test_web_with_other_outlines(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    api.convert_set_option("web", "outlines", "TrueType")
    api.convert_set_option("web", "woff", False)
    # The options of TTF count.
    api.convert_set_option("ttf", "target_upm", 2048)
    assert api.convert_state()["commands"]["web"] == [
        "ftcli converter otf2ttf --target-upm 2048",
        "ftcli converter ft2wf -f woff2",
    ]
    fonts = _convert_all(api, "web")
    assert set(fonts) == {
        "IBMPlexSans-Bold.ttf.woff2",
        "SourceSans3-It.ttf.woff2",
        "SourceSans3-Regular.ttf.woff2",
    }
    assert all("glyf" in f and f.flavor == "woff2" for f in fonts.values())
    assert fonts["SourceSans3-It.ttf.woff2"]["head"].unitsPerEm == 2048
    assert fonts["IBMPlexSans-Bold.ttf.woff2"]["head"].unitsPerEm == 1000


def test_variable_fonts_keep_their_outlines(variable_folder: Path) -> None:
    font = TTFont(variable_folder / "TestVF.ttf")
    font.flavor = "woff2"
    font.save(variable_folder / "Web.woff2")
    api = Api()
    api.open(str(variable_folder))
    assert _plan(api, "otf")["Web.woff2"] == "A variable font"
    assert _plan(api, "ttf")["Web.woff2"] == ["Web.ttf"]
    assert _plan(api, "web")["TestVF.ttf"] == ["TestVF.ttf.woff2", "TestVF.ttf.woff"]
    api.convert_set_option("web", "outlines", "PostScript")
    assert _plan(api, "web")["TestVF.ttf"] == "A variable font"


def test_a_collection_to_each_target(tmp_path: Path) -> None:
    fonts = ("IBMPlexSans-Bold.ttf", "IBMPlexSans-Bold.ttf", "SourceSans3-It.otf")
    for name in set(fonts):
        shutil.copy(FIXTURES / name, tmp_path)
    _collection(tmp_path, "Mixed.ttc", *fonts)
    for name in set(fonts):
        (tmp_path / name).unlink()
    api = Api()
    api.open(str(tmp_path))
    # Two fonts with one name: the second gets a number.
    assert _plan(api, "web")["Mixed.ttc"] == [
        "IBMPlexSans-Bold.ttf.woff2",
        "IBMPlexSans-Bold.ttf.woff",
        "IBMPlexSans-Bold#1.ttf.woff2",
        "IBMPlexSans-Bold#1.ttf.woff",
        "SourceSans3-It.otf.woff2",
        "SourceSans3-It.otf.woff",
    ]
    assert api.convert_state()["commands"]["otf"] == [
        "ftcli converter ttc2sfnt",
        "ftcli converter ttf2otf",
    ]
    otf = _convert_all(api, "otf")
    assert set(otf) == {"IBMPlexSans-Bold.otf", "IBMPlexSans-Bold#1.otf", "SourceSans3-It.otf"}
    assert all("CFF " in f for f in otf.values())
    api.convert_set_option("web", "woff", False)
    api.convert_set_option("web", "obfuscate_names", True)
    web = _convert_all(api, "web")
    # The three of the collection and the Bold.otf made above; the other two would be the same file.
    assert len(web) == 4 and all(f.flavor == "woff2" for f in web.values())
    assert not any("Plex" in name or "Source" in name for name in web)


def test_a_font_of_a_collection_that_fails(
    fonts_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _collection(fonts_folder, "Source.otc", "SourceSans3-Regular.otf", "SourceSans3-It.otf")
    (source,) = open_workspace(fonts_folder).collections
    otf_to_ttf = convert.otf_to_ttf

    def fails_on_italic(font: Font, **options: object) -> None:
        if font.flags.is_italic:
            raise ValueError("no")
        otf_to_ttf(font, **options)

    monkeypatch.setattr(convert, "otf_to_ttf", fails_on_italic)
    out = fonts_folder / "out"
    result = converter.convert_font(source, "ttf", converter.bind_options("ttf", {}), out)
    assert result["status"] == "converted"
    assert [Path(f).name for f in result["out_files"]] == ["SourceSans3-Regular.ttf"]
    assert result["messages"][-2:] == [
        "Warning: 1 of 2 fonts not converted",
        "SourceSans3-It: ValueError: no",
    ]
