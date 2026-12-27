import json
import threading
import time
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fontTools.ttLib import TTFont
from fontTools.ttLib.sfnt import SFNTReader
from fontTools.ttLib.ttFont import reorderFontTables

from font_things.api import Api
from font_things.naming import api as naming_api
from font_things.naming.api import NamingApi, display_file_name, plain_warning


class Naming:
    """The Naming tool as the page calls it: ``api.naming(method, args)``."""

    def __init__(self, folder: Path) -> None:
        self.app = Api(str(folder))
        self.app.initial()

    def __getattr__(self, method: str) -> Any:
        return lambda *args: self.app.naming(method, list(args))

    @property
    def project(self) -> NamingApi:
        self.app.naming("snapshot")
        assert self.app._naming is not None
        return self.app._naming


def _files(folder: Path) -> dict[str, bytes]:
    return {str(p.relative_to(folder)): p.read_bytes() for p in folder.rglob("*") if p.is_file()}


def test_snapshot_is_json_and_nothing_is_written(fonts_folder: Path) -> None:
    before = _files(fonts_folder)
    api = Naming(fonts_folder)
    snap = api.snapshot()
    assert snap is not None
    json.dumps(snap)  # the page receives it as JSON
    assert [r["file"] for r in snap["rows"]] == [
        "IBMPlexSans-Bold.ttf",
        "SourceSans3-It.otf",
        "SourceSans3-Regular.otf",
    ]
    assert snap["source"].startswith("New project")
    assert snap["revertable"] is False
    assert snap["collisions"] == []
    italic = snap["rows"][1]
    assert italic["slope"] == "italic"
    assert italic["weightText"] == "400 · Regular (Rg)"
    assert italic["old"] and italic["new"]
    assert {"width", "weight", "slope", "optical", "recalc"} <= set(snap["choices"])
    assert _files(fonts_folder) == before


def test_edits_are_saved_at_once_and_change_the_names(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    snap = api.edit([1, 2], "family", "Test Sans")
    assert {r["family"] for r in snap["rows"][1:]} == {"Test Sans"}
    assert snap["revertable"] is True and snap["save_error"] == ""
    assert snap["source"] == "Project in ftCLI_files"
    data = json.loads((fonts_folder / "ftCLI_files" / "fonts_data.json").read_text())
    assert "Test Sans" in json.dumps(data)
    snap = api.edit([2], "weight", 700)
    assert snap["rows"][2]["weightText"] == "700 · Bold (Bd)"
    assert snap["rows"][2]["new"] == "Test Sans Bold"
    assert snap["rows"][2]["changed"] is True
    assert any("Full name (ID 4)" in c for c in snap["rows"][2]["changes"])
    snap = api.edit([2], "slope", "oblique")
    assert snap["rows"][2]["slope"] == "oblique"
    snap = api.edit([2], "width", 3)
    assert snap["rows"][2]["width"] == 3
    snap = api.edit([2], "optical", "Display")
    assert snap["rows"][2]["optical"] == "Display"
    assert snap["uses_optical"] is True
    # A blank family is ignored.
    assert api.edit([2], "family", "  ")["rows"][2]["family"] == "Test Sans"
    with pytest.raises(ValueError):
        api.edit([2], "colour", "red")


def test_fonts_that_word_shows_alike_are_marked(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    # 31 characters are the same: "Acme Grotesque Display Condensed" is one longer.
    api.edit([0, 1], "family", "Acme Grotesque Display Condensed")
    api.edit([0, 1], "slope", "upright")
    api.edit([0], "weight", 300)
    snap = api.edit([1], "weight", 500)
    assert snap["collisions"] == []
    assert len(snap["similar"]) == 1
    assert snap["similar"][0].startswith(
        "Same first 31 characters 'Acme Grotesque Display Condense' for: "
    )
    assert [r["similar"] for r in snap["rows"]] == [i in (0, 1) for i in range(len(snap["rows"]))]
    # The write dialog of all the tools says it too.
    assert api.app.pending()["similar"] == snap["similar"]
    snap = api.set_checked([0], False)
    assert snap["similar"] == [] and not any(r["similar"] for r in snap["rows"])


def test_collisions_are_marked(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    api.edit([0, 1, 2], "family", "Same")
    snap = api.edit([0, 1, 2], "slope", "upright")
    snap = api.edit([0, 1, 2], "weight", 400)
    assert snap["collisions"]
    assert any(c.startswith("Same family and style 'Same") for c in snap["collisions"])
    assert all(r["collision"] for r in snap["rows"])
    snap = api.set_checked([0, 1], False)
    assert not any(r["collision"] for r in snap["rows"])
    assert snap["collisions"] == []


def test_recalc_keeps_the_checks(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    api.set_checked([0], False)
    api.edit([1], "weight", 900)
    snap = api.recalc([1], 1)
    assert snap["rows"][1]["weight"] == 400
    assert [r["checked"] for r in snap["rows"]] == [False, True, True]


def test_rebuild_and_save(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    api.edit([0], "family", "Changed")
    snap = api.rebuild()
    assert snap["rows"][0]["family"] == "IBM Plex Sans"
    snap = api.project.save()
    assert snap["source"] == "Project in ftCLI_files"
    data = json.loads((fonts_folder / "ftCLI_files" / "fonts_data.json").read_text())
    assert len(data["fonts"]) == 3
    assert (fonts_folder / "ftCLI_files" / "styles_mapping.json").exists()
    # Opened again, the project comes from ftCLI_files.
    assert Naming(fonts_folder).snapshot()["source"] == "Project in ftCLI_files"  # type: ignore[index]


@pytest.mark.parametrize(
    ("stored", "shown"),
    [
        ("Font-Bold.otf", "Font-Bold.otf"),
        ("sub/Font-Bold.otf", "sub/Font-Bold.otf"),
        (r"C:\Users\me\fonts\Font-Bold.ttf", "Font-Bold.ttf"),
        ("C:/Users/me/fonts/Font-Bold.ttf", "Font-Bold.ttf"),
        ("/home/me/fonts/Font-Bold.ttf", "Font-Bold.ttf"),
    ],
)
def test_display_file_name(stored: str, shown: str) -> None:
    assert display_file_name(stored) == shown


def test_the_elidable_word_follows_its_rename(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    snap = api.snapshot()
    assert snap is not None
    # The italic: "Source Sans 3 Italic", without the word of weight 400.
    italic_names = snap["rows"][1]["new"]
    weights = [w if w[0] != 400 else [400, "Nm", "Normal"] for w in snap["mapping"]["weights"]]
    snap = api.set_mapping("weights", weights)
    # The option takes the new word, and the rows that had the old one too: still left out.
    assert snap["options"]["weight_elidable"] == "Normal"
    assert snap["rows"][2]["weightText"] == "400 · Normal (Nm)"
    assert snap["rows"][1]["new"] == italic_names
    # And after Detect style from too.
    assert api.recalc([1], 1)["rows"][1]["new"] == italic_names
    widths = [w if w[0] != 5 else [5, "Std", "Standard"] for w in snap["mapping"]["widths"]]
    assert api.set_mapping("widths", widths)["options"]["width_elidable"] == "Standard"
    # Back to the defaults: back to Normal.
    assert api.reset_mapping("widths")["options"]["width_elidable"] == "Normal"
    # Another word renamed: the option stays.
    snap = api.set_mapping("weights", [w if w[0] != 700 else [700, "Hv", "Heavy"] for w in weights])
    assert snap["options"]["weight_elidable"] == "Normal"


def test_mapping_edits(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    snap = api.snapshot()
    assert snap is not None
    assert snap["mapping"]["slopes"] == [["italic", "It", "Italic"], ["oblique", "Obl", "Oblique"]]
    weights = snap["mapping"]["weights"]
    weights = [w if w[0] != 700 else [700, "Heavy", "Hv"] for w in weights]
    snap = api.set_mapping("weights", weights)
    assert [700, "Hv", "Heavy"] in snap["mapping"]["weights"]
    # The rows keep their words until the style is detected again.
    assert snap["rows"][0]["weightText"] == "700 · Bold (Bd)"
    snap = api.recalc([0], 1)
    assert snap["rows"][0]["weightText"] == "700 · Heavy (Hv)"
    snap = api.set_mapping("slopes", [["italic", "Ita", "Kursiv"]])
    assert snap["mapping"]["slopes"][0] == ["italic", "Ita", "Kursiv"]
    snap = api.set_mapping("optical", [[1, "Sm", "Small"]])
    assert snap["mapping"]["optical"] == [[1, "Sm", "Small"]]
    for bad in ([[1001, "X", "Xx"]], [[400, "A", "Aa"], [400, "B", "Bb"]], [[400, "", "A"]], []):
        with pytest.raises(ValueError):
            api.set_mapping("weights", bad)
    with pytest.raises(ValueError):
        api.set_mapping("colours", [])
    for kind in ("weights", "widths", "slopes", "optical"):
        snap = api.reset_mapping(kind)
    assert [400, "Rg", "Regular"] in snap["mapping"]["weights"]
    assert snap["mapping"]["slopes"][0] == ["italic", "It", "Italic"]


def test_options(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    snap = api.snapshot()
    assert snap is not None
    options = snap["options"]
    assert options["linked_styles"] == [400, 700]
    assert snap["name_ids"]["all"] == [1, 2, 3, 4, 5, 6, 16, 17, 21, 22]
    snap = api.set_options({**options, "linked_styles": [700, 300], "weight_elidable": " Book "})
    assert snap["options"]["linked_styles"] == [300, 700]
    assert snap["options"]["weight_elidable"] == "Book"
    with pytest.raises(ValueError):
        api.set_options({**options, "linked_styles": [400, 400]})
    snap = api.set_options({**options, "exclude_name_ids": [3, 5]})
    assert snap["options"]["exclude_name_ids"] == [3, 5]
    assert api.reset_options()["options"] == options
    # Options that are not the defaults are saved.
    api.set_options({**options, "alt_uid": True})
    api.project.save()
    assert (fonts_folder / "ftCLI_files" / "assistant_options.json").exists()


def test_write(fonts_folder: Path, tmp_path: Path) -> None:
    api = Naming(fonts_folder)
    api.edit([0, 1, 2], "family", "Written")
    api.set_checked([0], False)
    result = api.write(str(tmp_path / "out"))
    report = result["report"]
    assert report["written"] == 2 and report["failed"] == 0
    assert sorted(f["file"] for f in report["fonts"]) == [
        "SourceSans3-It.otf",
        "SourceSans3-Regular.otf",
    ]
    assert (tmp_path / "out" / "SourceSans3-Regular.otf").exists()
    # In place: the names are written, and writing again changes nothing.
    report = api.write()["report"]
    assert report["written"] == 2
    snap = api.snapshot()
    assert snap is not None and snap["rows"][2]["old"] == "Written Regular"
    assert api.write()["report"]["unchanged"] == 2


def test_write_updates_the_modified_date_on_request(fonts_folder: Path) -> None:
    def modified() -> int:
        return int(TTFont(fonts_folder / "SourceSans3-Regular.otf")["head"].modified)

    api = Naming(fonts_folder)
    before = modified()
    api.edit([2], "family", "Kept")
    assert api.write()["report"]["written"] >= 1
    assert modified() == before
    api.edit([2], "family", "Stamped")
    assert api.write(None, None, True, True)["report"]["written"] >= 1
    assert modified() > before


def test_write_keeps_the_table_order_on_request(fonts_folder: Path) -> None:
    path = fonts_folder / "SourceSans3-Regular.otf"

    def order() -> list[str]:
        with path.open("rb") as f:
            tables = SFNTReader(f).tables
            return [tag for tag, entry in sorted(tables.items(), key=lambda t: t[1].offset)]

    recommended = order()
    with path.open("rb") as f:
        data = BytesIO(f.read())
    with path.open("wb") as f:
        reorderFontTables(data, f, sorted(recommended))
    by_tag = order()
    api = Naming(fonts_folder)
    api.edit([2], "family", "Kept")
    assert api.write(None, None, False)["report"]["written"] >= 1
    assert order() == by_tag
    api.edit([2], "family", "Ordered")
    assert api.write()["report"]["written"] >= 1
    assert order() == recommended


def test_write_only_selected(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    api.edit([0, 1, 2], "family", "Written")
    api.set_checked([1], False)
    # Rows 1 (skipped) and 2 are selected: only row 2 is written.
    report = api.write(None, [1, 2])["report"]
    assert [f["file"] for f in report["fonts"]] == ["SourceSans3-Regular.otf"]
    assert report["written"] == 1
    snap = api.snapshot()
    assert snap is not None
    assert [r["checked"] for r in snap["rows"]] == [True, False, True]
    # The others are written later.
    assert api.write()["report"]["written"] == 1


def test_write_refuses_collisions(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    api.edit([0, 1, 2], "family", "Same")
    api.edit([0, 1, 2], "slope", "upright")
    api.edit([0, 1, 2], "weight", 400)
    with pytest.raises(ValueError, match="Nothing was written"):
        api.write()


def test_plain_warning() -> None:
    cli = (
        "is_bold is false in the fonts data, but the bold flag is set only for the bold weight "
        "of --linked-styles: bold flag set"
    )
    assert "--linked-styles" not in plain_warning(cli)
    assert plain_warning(cli.replace("flag set", "flag cleared")).startswith(
        "The bold flag was set"
    )
    assert plain_warning("Name shortened") == "Name shortened"


def test_preview(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    api.edit([2], "family", "Previewed")
    preview = api.preview(2)
    weight = next(line for line in preview["lines"] if line["label"] == "Weight class")
    assert weight["field"] == "OS/2.usWeightClass"
    family = next(line for line in preview["lines"] if line["label"] == "Family name (ID 1)")
    assert family["new"] == "Previewed" and family["changed"] is True
    with pytest.raises(ValueError, match="No row"):
        api.preview(99)


def test_details(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    snapshot = api.snapshot()
    assert snapshot is not None
    cff_row = next(r["id"] for r in snapshot["rows"] if r["file"] == "SourceSans3-Regular.otf")
    before = (fonts_folder / "SourceSans3-Regular.otf").read_bytes()
    api.edit([cff_row], "family", "Detailed")
    details = api.details(cff_row)
    sections = {s["title"]: s for s in details["sections"]}
    assert list(sections) == ["Names written", "Other names", "CFF names", "OS/2", "head", "post"]
    assert sections["Other names"]["compact"] and not sections["Names written"]["compact"]
    assert all(not line["label"].startswith("1 ·") for line in sections["Other names"]["lines"])
    family = next(
        line for line in sections["Names written"]["lines"] if line["label"] == "Family name (ID 1)"
    )
    assert family["old"] == "Source Sans 3" and family["new"] == "Detailed" and family["changed"]
    names = sections["Names written"]["lines"] + sections["Other names"]["lines"]
    assert any(line["other_platform"] for line in names)
    # CFF names are written only with the option on.
    assert sections["CFF names"]["note"]
    assert not any(line["changed"] for line in sections["CFF names"]["lines"])
    options = dict(snapshot["options"], cff=True)
    api.set_options(options)
    cff = {line["field"]: line for line in api.details(cff_row)["sections"][2]["lines"]}
    assert cff["CFF.FamilyName"]["new"] == "Detailed" and cff["CFF.FamilyName"]["changed"]
    # The values are named in words, with the field of the table next to them.
    assert cff["CFF.FamilyName"]["label"] == "Family name"
    os2 = {line["field"]: line["label"] for line in sections["OS/2"]["lines"]}
    assert os2["OS/2.usWeightClass"] == "Weight class" and os2["OS/2.fsSelection"] == "Style flags"
    # Nothing is written to the font.
    assert (fonts_folder / "SourceSans3-Regular.otf").read_bytes() == before
    with pytest.raises(ValueError, match="No row"):
        api.details(99)


def test_revert_a_new_project(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    api.edit([0], "family", "Reverted")
    assert (fonts_folder / "ftCLI_files").is_dir()
    snap = api.revert()
    # The project did not exist: its files and folder are gone, the rows come from the fonts.
    assert not (fonts_folder / "ftCLI_files").exists()
    assert snap["rows"][0]["family"] == "IBM Plex Sans"
    assert snap["revertable"] is False and snap["source"].startswith("New project")


def test_revert_a_saved_project(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    api.edit([0], "family", "Saved before")
    data = fonts_folder / "ftCLI_files" / "fonts_data.json"
    saved = data.read_bytes()
    api = Naming(fonts_folder)
    api.set_options(dict(api.snapshot()["options"], cff=True))  # type: ignore[index]
    api.edit([0], "family", "Changed after")
    assert data.read_bytes() != saved
    snap = api.revert()
    assert data.read_bytes() == saved
    assert not (fonts_folder / "ftCLI_files" / "assistant_options.json").exists()
    assert snap["rows"][0]["family"] == "Saved before"
    assert snap["options"]["cff"] is False


def test_autosave_failure_is_shown(fonts_folder: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    api = Naming(fonts_folder)

    def fail(*_: object) -> None:
        raise PermissionError("read-only folder")

    monkeypatch.setattr(api.project, "_save", fail)
    snap = api.edit([0], "family", "In memory")
    assert snap["rows"][0]["family"] == "In memory"
    assert "read-only folder" in snap["save_error"]


def test_family_names_suggestions(tmp_path: Path) -> None:
    from fontTools.ttLib import TTFont

    folder = tmp_path / "fonts"
    folder.mkdir()
    for weight, word in ((400, ""), (800, "ExtraBold")):
        font = TTFont(Path(__file__).parent / "fixtures" / "fonts" / "IBMPlexSans-Bold.ttf")
        name = font["name"]
        for record in [r for r in name.names if r.nameID in (16, 17)]:
            name.removeNames(nameID=record.nameID)
        family = f"Test Sans {word}".strip()
        style = word or "Regular"
        name.setName(family, 1, 3, 1, 0x409)
        name.setName("Regular", 2, 3, 1, 0x409)
        name.setName(f"TestSans-{style}", 6, 3, 1, 0x409)
        font["OS/2"].usWeightClass = weight
        font.save(folder / f"TestSans-{style}.ttf")
    api = Naming(folder)
    snap = api.snapshot()
    assert snap is not None
    hints = snap["family_names"]
    assert hints["dismissed"] is False
    assert [(s["old"], s["new"]) for s in hints["suggestions"]] == [
        ("Test Sans ExtraBold", "Test Sans")
    ]
    assert hints["suggestions"][0]["example"]["before"] == "Test Sans ExtraBold ExtraBold"
    assert hints["suggestions"][0]["example"]["after"] == "Test Sans ExtraBold"
    assert api.dismiss_family_names()["family_names"]["dismissed"] is True
    snap = api.apply_family_names([hints["suggestions"][0]["key"]])
    assert {r["family"] for r in snap["rows"]} == {"Test Sans"}
    assert snap["family_names"]["suggestions"] == []


def test_no_family_names_suggestions_on_the_fixtures(fonts_folder: Path) -> None:
    snap = Naming(fonts_folder).snapshot()
    assert snap is not None
    assert snap["family_names"]["suggestions"] == snap["family_names"]["proposals"] == []


# The Naming tool in FontThings -------------------------------------------------------------


def test_the_project_is_opened_when_first_used(fonts_folder: Path) -> None:
    app = Api(str(fonts_folder))
    app.initial()
    assert app._naming is None
    snap = app.naming("snapshot")
    assert snap["folder"] == str(fonts_folder.resolve())
    project = app._naming
    assert app.naming("snapshot") == snap and app._naming is project
    # Reading the folder again (or opening another) starts from the project files again.
    app.reload()
    assert app._naming is None
    app.close()
    with pytest.raises(RuntimeError):
        app.naming("snapshot")


def test_only_the_actions_of_the_page_can_be_called(fonts_folder: Path) -> None:
    app = Api(str(fonts_folder))
    app.initial()
    for method in ("save", "_save", "fonts_changed", "__init__"):
        with pytest.raises(ValueError, match="Unknown Naming action"):
            app.naming(method)


def _wait_for_fix(app: Api) -> dict[str, Any]:
    deadline = time.monotonic() + 60
    state = app.fix_state()
    while state["job"] and state["job"]["running"]:
        assert time.monotonic() < deadline, "the job did not finish"
        time.sleep(0.05)
        state = app.fix_state()
    return state


def test_a_check_with_new_values_is_of_every_font(fonts_folder: Path) -> None:
    app = Api(str(fonts_folder))
    app.initial()
    assert app.fix_state()["job"] is None  # nothing is checked until asked
    app.fix_check()
    _wait_for_fix(app)
    app.naming("edit", [[2], "family", "Renamed"])
    app.naming("write", [None, [2]])
    assert app.fix_state()["unchecked"] == [2]
    app.fix_set_param("fix.italic-angle", "min_slant", 3)
    assert app.fix_check()["job"]["total"] == 3
    assert _wait_for_fix(app)["unchecked"] == []


def test_writing_over_the_fonts_updates_the_other_tools(fonts_folder: Path, tmp_path: Path) -> None:
    app = Api(str(fonts_folder))
    app.initial()
    app.fix_check()
    assert _wait_for_fix(app)["results"] is not None
    app.naming("edit", [[2], "family", "Renamed"])

    # Copies: the folder and the last check stay as they are.
    app.naming("write", [str(tmp_path / "out"), [2]])
    fonts = {f["file"]: f for f in app.snapshot()["folder"]["fonts"]}
    assert fonts["SourceSans3-Regular.otf"]["family"] == "Source Sans 3"
    assert app.fix_state()["results"] is not None

    report = app.naming("write", [None, [2]])["report"]
    assert report["written"] == 1
    snap = app.snapshot()
    fonts = {f["file"]: f for f in snap["folder"]["fonts"]}
    assert fonts["SourceSans3-Regular.otf"]["family"] == "Renamed"
    # The font changed: its last check is dropped, and the next check is only of it.
    fix = app.fix_state()
    assert fix["unchecked"] == [2] and "2" not in fix["results"]
    assert app.fix_check()["job"]["total"] == 1
    fix = _wait_for_fix(app)
    assert fix["unchecked"] == [] and "2" in fix["results"]
    texts = [e["text"] for e in snap["log"]]
    assert any(t.startswith("Naming done: 1 written") for t in texts)


def test_a_write_over_the_fonts_is_taken_back(fonts_folder: Path, tmp_path: Path) -> None:
    app = Api(str(fonts_folder))
    app.initial()
    path = fonts_folder / "SourceSans3-Regular.otf"
    original = path.read_bytes()
    snap = app.naming("edit", [[2], "family", "Renamed"])
    edit = snap["undo"]
    assert edit and snap["rows"][2]["changed"]

    # Copies are no step: Undo still takes back the edit.
    assert app.naming("write", [str(tmp_path / "out"), [2]])["snapshot"]["undo"] == edit

    snap = app.naming("write", [None, [2]])["snapshot"]
    written = path.read_bytes()
    assert written != original and not snap["rows"][2]["changed"]
    # The write ended the steps of Naming: Undo takes back the write, here and in the other tools.
    assert snap["undo"] == "Naming: names on 1 font" and snap["redo"] is None
    assert app.fix_state()["undo"] == "Naming: names on 1 font"

    # The font is as it was, its names wait again, and the edit can be taken back as before.
    snap = app.naming("travel", [True])
    assert path.read_bytes() == original
    assert snap["rows"][2]["changed"] and snap["undo"] == edit
    assert snap["redo"] == "Naming: names on 1 font"
    fonts = {f["file"]: f for f in app.snapshot()["folder"]["fonts"]}
    assert fonts["SourceSans3-Regular.otf"]["family"] == "Source Sans 3"

    snap = app.naming("travel", [False])
    assert path.read_bytes() == written
    assert not snap["rows"][2]["changed"] and snap["undo"] == "Naming: names on 1 font"


def test_no_writing_while_fix_runs(fonts_folder: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    app = Api(str(fonts_folder))
    app.initial()
    app.naming("edit", [[0], "family", "Waiting"])
    monkeypatch.setattr(app, "_fix_job", SimpleNamespace(finished=False))
    with pytest.raises(RuntimeError, match="Wait for the running check"):
        app.naming("write", [None, [0]])
    monkeypatch.setattr(app, "_fix_job", None)
    assert app.naming("write", [None, [0]])["report"]["written"] == 1


def test_the_log_holds_the_report_of_a_write(fonts_folder: Path) -> None:
    app = Api(str(fonts_folder))
    app.initial()
    app.naming("edit", [[0, 2], "family", "Logged"])
    file = fonts_folder / app.naming("snapshot", [])["rows"][0]["file"]
    file.unlink()
    report = app.naming("write", [None, [0, 2]])["report"]
    assert report["written"] == 1
    assert report["missing"] == [file.name]
    log = [(e["level"], e["text"]) for e in app.snapshot()["log"]]
    assert ("warning", f"Not found {file.name}") in log
    assert sum(1 for level, text in log if level == "info" and text.startswith("Saved ")) == 1
    assert log[-1] == ("info", "Naming done: 1 written, 0 unchanged, 0 failed, 1 not found")


def test_the_progress_of_a_write_can_be_asked_while_it_runs(
    fonts_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    app = Api(str(fonts_folder))
    app.initial()
    app.naming("edit", [[0, 1, 2], "family", "Progress"])
    seen: list[Any] = []
    real = naming_api.apply_rows

    def apply_rows(state: Any, options: Any, on_progress: Any = None, stamp: bool = False) -> Any:
        def spy(done: int, total: int, file: Path) -> None:
            on_progress(done, total, file)
            # Asked as the page does, from another thread, while the write holds its lock.
            asked: list[Any] = []
            thread = threading.Thread(target=lambda: asked.append(app.naming("progress")))
            thread.start()
            thread.join(5)
            seen.append(asked[0]["progress"])

        return real(state, options, spy, stamp)

    monkeypatch.setattr(naming_api, "apply_rows", apply_rows)
    assert app.naming("progress") == {"progress": None}
    assert app.naming("write", [None, [0, 1, 2]])["report"]["written"] == 3
    assert [(p["done"], p["total"]) for p in seen] == [(0, 3), (1, 3), (2, 3)]
    assert all(p["file"].endswith((".otf", ".ttf")) for p in seen)
    assert app.naming("progress") == {"progress": None}


def test_undo_and_redo(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    snap = api.snapshot()
    assert snap["undo"] is None and snap["redo"] is None
    first = snap["rows"]
    snap = api.edit([1, 2], "family", "Test Sans")
    assert snap["undo"] == "Family of 2 fonts"
    snap = api.edit([2], "weight", 700)
    assert snap["undo"] == "Weight of 1 font"
    # A change that changes nothing is no step.
    assert api.edit([2], "weight", 700)["undo"] == "Weight of 1 font"
    snap = api.travel(True)
    assert snap["rows"][2]["weight"] == first[2]["weight"]
    assert snap["undo"] == "Family of 2 fonts" and snap["redo"] == "Weight of 1 font"
    # Undo is saved, as every change.
    data = json.loads((fonts_folder / "ftCLI_files" / "fonts_data.json").read_text())
    assert "Test Sans" in json.dumps(data)
    snap = api.travel(False)
    assert snap["rows"][2]["weight"] == 700 and snap["redo"] is None
    api.travel(True)
    snap = api.travel(True)
    assert [r["family"] for r in snap["rows"]] == [r["family"] for r in first]
    assert snap["undo"] is None
    with pytest.raises(ValueError):
        api.travel(True)
    # A new change drops what Redo had.
    snap = api.set_checked([0], False)
    assert snap["undo"] == "Don’t write: 1 font" and snap["redo"] is None


def test_undo_covers_the_mapping_and_the_options(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    snap = api.snapshot()
    options, weights = snap["options"], snap["mapping"]["weights"]
    api.set_mapping("weights", [w if w[0] != 700 else [700, "Hv", "Heavy"] for w in weights])
    snap = api.set_options({**options, "alt_uid": True})
    assert snap["undo"] == "Rules"
    snap = api.travel(True)
    assert snap["options"] == options and snap["undo"] == "Styles mapping: weights"
    snap = api.travel(True)
    assert snap["mapping"]["weights"] == weights
    # Reading again rows that are as the fonts have them changes nothing.
    assert api.rebuild()["undo"] is None
    api.edit([0], "weight", 900)
    snap = api.rebuild()
    assert snap["undo"] == "Read the fonts again"
    assert api.travel(True)["rows"][0]["weight"] == 900


def test_writing_over_the_fonts_ends_the_steps_of_the_edits(
    fonts_folder: Path, tmp_path: Path
) -> None:
    api = Naming(fonts_folder)
    api.edit([0, 1, 2], "family", "Written")
    # Copies: the fonts are as they were, Undo stays.
    assert api.write(str(tmp_path / "out"))["snapshot"]["undo"] == "Family of 3 fonts"
    snap = api.write()["snapshot"]
    # Undo now takes back the write itself.
    assert snap["undo"] == "Naming: names on 3 fonts" and snap["redo"] is None


def test_own_words_are_for_the_chosen_rows_only(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    mapping = api.snapshot()["mapping"]
    api.edit([1, 2], "family", "Test Sans")
    snap = api.edit_words([2], "weight", 720, "Fat", "Fattish")
    row = snap["rows"][2]
    assert (row["weight"], row["weightText"]) == (720, "720 · Fattish (Fat)")
    assert (row["new"], row["own"]) == ("Test Sans Fattish", ["weight"])
    assert snap["mapping"] == mapping
    assert snap["rows"][1]["own"] == []
    # Another class with its words of the mapping: a value like the others again.
    assert api.edit([2], "weight", 700)["rows"][2]["own"] == []
    # The words of a class that the mapping has.
    snap = api.edit_words([2], "width", 8, "Ex", "Extra")
    assert snap["rows"][2]["new"] == "Test Sans Extra Bold"
    assert snap["rows"][2]["own"] == ["width"]
    snap = api.edit_words([1], "slope", "oblique", "Sl", "Slanted")
    assert (snap["rows"][1]["slope"], snap["rows"][1]["slopeText"]) == ("oblique", "Slanted (Sl)")
    snap = api.edit_words([1], "optical", None, "Mic", "Micro")
    assert snap["rows"][1]["own"] == ["slope", "optical"]
    assert snap["undo"] == "Optical size of 1 font"
    assert api.travel()["rows"][1]["own"] == ["slope"]
    # They are in the project, opened again.
    assert Naming(fonts_folder).snapshot()["rows"][2]["own"] == ["width"]


@pytest.mark.parametrize(
    ("field", "value", "short", "long"),
    [
        ("weight", 1001, "A", "Aa"),
        ("weight", None, "A", "Aa"),
        ("width", 0, "A", "Aa"),
        ("slope", "upright", "A", "Aa"),
        ("weight", 500, "", "Aa"),
        ("colour", 1, "A", "Aa"),
    ],
)
def test_own_words_that_cannot_be(
    fonts_folder: Path, field: str, value: Any, short: str, long: str
) -> None:
    api = Naming(fonts_folder)
    before = api.snapshot()
    with pytest.raises(ValueError):
        api.edit_words([0], field, value, short, long)
    assert api.snapshot()["rows"] == before["rows"]


def test_super_family_says_how_many_fonts_it_changes(fonts_folder: Path) -> None:
    api = Naming(fonts_folder)
    snap = api.snapshot()
    # No width and no optical size: the option has nothing to move.
    assert snap["super_family"] == {"fonts": 0, "possible": False}
    assert api.edit([2], "optical", "Display")["super_family"] == {"fonts": 1, "possible": True}
    # The same with the option on: it is the difference it makes.
    snap = api.set_options({**snap["options"], "super_family": True})
    assert snap["super_family"] == {"fonts": 1, "possible": True}
    # A skipped font doesn't count, nor do names that are not written.
    assert api.set_checked([2], False)["super_family"]["fonts"] == 0
    api.set_checked([2], True)
    snap = api.set_options({**snap["options"], "exclude_name_ids": [3, 4, 6, 16, 17, 21, 22]})
    assert snap["super_family"] == {"fonts": 0, "possible": True}


def test_proposed_words_are_added_together(tmp_path: Path) -> None:
    folder = tmp_path / "fonts"
    folder.mkdir()
    for size in ("100", "150"):
        font = TTFont(Path(__file__).parent / "fixtures" / "fonts" / "IBMPlexSans-Bold.ttf")
        name = font["name"]
        for name_id in (16, 17):
            name.removeNames(nameID=name_id)
        name.setName(f"Test Sans {size}", 1, 3, 1, 0x409)
        name.setName(f"TestSans{size}-Bold", 6, 3, 1, 0x409)
        font.save(folder / f"TestSans{size}-Bold.ttf")
    api = Naming(folder)
    snap = api.snapshot()
    keys = [p["key"] for p in snap["family_names"]["proposals"]]
    assert keys == ["optical:0:100", "optical:0:150"]
    snap = api.accept_family_proposals(keys)
    assert snap["undo"] == "Add 2 words to the styles mapping"
    assert snap["family_names"]["proposals"] == []
    snap = api.apply_family_names([s["key"] for s in snap["family_names"]["suggestions"]])
    assert [(r["family"], r["optical"]) for r in snap["rows"]] == [
        ("Test Sans", "100"),
        ("Test Sans", "150"),
    ]
    assert snap["super_family"]["fonts"] == 2
    with pytest.raises(ValueError):
        api.accept_family_proposals(keys)
