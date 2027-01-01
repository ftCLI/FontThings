"""The ways through the app that lose work, or the trust of the user, when they break."""

import re

import pytest
from fontTools.ttLib import TTFont
from playwright.sync_api import expect

from .conftest import App

PLEX = "IBMPlexSans-Bold.ttf"


def _x_height(app: App) -> int:
    with TTFont(app.folder / PLEX) as font:
        return font["OS/2"].sxHeight


def test_a_folder_opens_on_the_values_and_closes(started: App) -> None:
    app = started
    app.open()
    expect(app.page.get_by_role("navigation", name="Fonts pages")).to_be_visible()
    for file in ("SourceSans3-Regular.otf", "SourceSans3-It.otf", "TestVF.ttf"):
        expect(app.row(file)).to_be_visible()
    # Nothing waits: no question.
    app.close_folder()
    expect(app.page.get_by_role("heading", name="Open a fonts folder")).to_be_visible()
    expect(app.dialog).to_have_count(0)


def test_edit_write_undo_and_redo(app: App) -> None:
    before = (app.folder / PLEX).read_bytes()
    app.type_x_height("525", "530")
    assert (app.folder / PLEX).read_bytes() == before, "written before Write"

    app.command("Write…").click()
    expect(app.dialog).to_contain_text("What changes")
    app.dialog.get_by_role("button", name="Write", exact=True).click()
    expect(app.main.get_by_text("Done: 1 saved")).to_be_visible()
    expect(app.dialog).to_have_count(0)
    expect(app.footer).to_contain_text("No changes")
    assert _x_height(app) == 530

    # The write is taken back: the file as it was, and the edit waits again.
    undo = app.toolbar.get_by_role("button", name="Undo")
    undo.click()
    expect(app.command("1 value changed in 1 font")).to_be_visible()
    assert (app.folder / PLEX).read_bytes() == before
    # Then the edit, and both made again.
    undo.click()
    expect(app.footer).to_contain_text("No changes")
    expect(undo).to_be_disabled()
    app.page.keyboard.press("ControlOrMeta+y")
    expect(app.command("1 value changed in 1 font")).to_be_visible()


def test_escape_and_a_wrong_value_change_nothing(app: App) -> None:
    app.go("Metrics", "Heights and widths")
    app.panel.get_by_role("button", name="525", exact=True).click()
    app.page.keyboard.press("ControlOrMeta+a")
    app.page.keyboard.type("999999")
    app.page.keyboard.press("Enter")
    # The field stays open, with the reason, until Esc.
    expect(app.panel.locator("input:focus")).to_have_value("999999")
    app.page.keyboard.press("Escape")
    expect(app.panel.get_by_role("button", name="525", exact=True)).to_be_visible()
    expect(app.footer).to_contain_text("No changes")


def test_closing_asks_when_changes_wait(app: App) -> None:
    app.type_x_height("525", "530")
    app.close_folder()
    expect(app.dialog).to_contain_text("The changes of 1 font wait for Write")
    app.page.keyboard.press("Escape")
    expect(app.dialog).to_have_count(0)
    expect(app.command("1 value changed in 1 font")).to_be_visible()

    app.close_folder()
    app.dialog.get_by_role("button", name="Close and drop them").click()
    expect(app.page.get_by_role("heading", name="Open a fonts folder")).to_be_visible()
    assert _x_height(app) == 525


def test_closing_asks_when_it_cannot_be_told(app: App, monkeypatch: pytest.MonkeyPatch) -> None:
    def broken() -> None:
        raise RuntimeError("broken")

    monkeypatch.setattr(app.api, "_unsaved", broken)
    app.close_folder()
    expect(app.dialog).to_contain_text("An error keeps FontThings from telling")
    app.dialog.get_by_role("button", name="Cancel").click()
    expect(app.row(PLEX)).to_be_visible()


def test_quitting_asks_when_changes_wait(app: App) -> None:
    app.type_x_height("525", "530")
    app.page.evaluate("window.dispatchEvent(new Event('fontthings:quit'))")
    expect(app.dialog).to_contain_text("Quit FontThings and drop the changes?")


def test_an_error_of_the_page_keeps_the_changes(
    started: App, monkeypatch: pytest.MonkeyPatch
) -> None:
    app = started
    app.open()
    app.type_x_height("525", "530")
    with monkeypatch.context() as broken:
        broken.setattr(app.api, "hinting_state", lambda *_: {})
        app.go("Hinting")
        expect(app.page.get_by_role("alert")).to_contain_text("Something went wrong in the window")
    app.page.get_by_role("button", name="Reload").click()
    app.go("Metrics", "Heights and widths")
    expect(app.command("1 value changed in 1 font")).to_be_visible()


def test_check_fixes_the_files_and_undo_puts_them_back(app: App) -> None:
    files = {f.name: f.read_bytes() for f in app.folder.glob("*.?tf")}
    app.go("Check")
    app.toolbar.get_by_role("button", name=re.compile("^Check 4 fonts")).click()
    # The button of the footer counts what the check found.
    expect(app.footer).to_contain_text("3 problems chosen", timeout=30_000)
    app.command(re.compile("^Fix 3 problems")).click()
    app.dialog.get_by_role("button", name="Fix", exact=True).click()
    expect(app.main.get_by_text(re.compile("^Fix applied: 1 saved"))).to_be_visible()
    changed = [name for name, data in files.items() if (app.folder / name).read_bytes() != data]
    assert len(changed) == 1

    app.toolbar.get_by_role("button", name="Undo").click()
    expect(app.toolbar.get_by_role("button", name="Undo")).to_be_disabled()
    assert all((app.folder / name).read_bytes() == data for name, data in files.items())


def test_the_converter_makes_a_new_file(app: App) -> None:
    before = (app.folder / PLEX).read_bytes()
    app.go("Converter")
    app.command("Convert 1 font to OTF").click()
    expect(app.main.get_by_text("1 of 1 font converted to OTF")).to_be_visible(timeout=30_000)
    assert (app.folder / "IBMPlexSans-Bold.otf").is_file()
    assert (app.folder / PLEX).read_bytes() == before


def test_zones_and_stems_chosen_with_clicks(app: App) -> None:
    name = "SourceSans3-Regular.otf"
    before = (app.folder / name).read_bytes()
    app.go("Hinting", "Zones and stems")
    app.toolbar.get_by_role("combobox", name="Font", exact=True).select_option(label=name)
    wide = app.main.get_by_role("group", name="Widths of the vertical stems")
    standard = wide.get_by_role("checkbox", name="84 units")
    expect(standard).to_be_checked()
    # The sides of the round letters are counted when asked, and the choice stays.
    curves = app.main.get_by_role("button", name="Include curved stems")
    curves.click()
    expect(wide.get_by_role("checkbox", name="86 units, 5 stems")).to_be_visible()
    expect(standard).to_be_checked()
    curves.click()
    expect(wide.get_by_role("checkbox", name="86 units, 0 stems")).to_be_visible()
    # Without a standard width nothing is written, and the dialog says why.
    standard.click()
    expect(app.main.get_by_text("Choose the standard width of the vertical stems")).to_be_visible()
    app.command("Write…").click()
    app.dialog.get_by_role("button", name="Write", exact=True).click()
    expect(app.dialog).to_contain_text("Choose the standard width of the vertical stems")
    app.page.keyboard.press("Escape")
    expect(app.dialog).to_have_count(0)
    # The arrows go through the widths, Space chooses one.
    standard.focus()
    app.page.keyboard.press("ArrowLeft")
    app.page.keyboard.press("ArrowLeft")
    app.page.keyboard.press("Space")
    expect(wide.get_by_role("checkbox", name="82 units")).to_be_checked()

    app.toolbar.get_by_role("button", name="Zones", exact=True).click()
    app.main.get_by_role("button", name="Other zone 518 to 530").click()
    app.main.get_by_role("button", name="Remove this zone").click()
    expect(app.main.get_by_role("button", name="Other zone 518 to 530")).to_have_count(0)
    app.main.get_by_role("button", name="x-height 486 to 498").click()
    heights = app.main.get_by_role("group", name="Heights where the glyphs end")
    heights.get_by_role("checkbox", name="Height 484").click()
    expect(app.main.get_by_role("button", name="x-height 484 to 498")).to_be_visible()

    app.command("Write…").click()
    app.dialog.get_by_role("button", name="Write", exact=True).click()
    expect(app.main.get_by_text("Done: 1 saved")).to_be_visible(timeout=60_000)
    with TTFont(app.folder / name) as font:
        private = font["CFF "].cff.topDictIndex[0].Private
        assert private.StdVW == 82
        assert private.BlueValues[:6] == [-12, 0, 484, 498, 574, 586]
    app.toolbar.get_by_role("button", name="Undo").click()
    expect(app.footer).to_contain_text("1 font with zones and stems")
    assert (app.folder / name).read_bytes() == before
