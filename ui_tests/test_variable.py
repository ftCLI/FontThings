"""Variable fonts: its own screen, opened by FontThings or alone."""

import re
import shutil
import threading
from collections.abc import Iterator
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables
from playwright.sync_api import Browser, Locator, Page, expect
from tests.test_variable_window import family, instances

from font_things.server import make_handler
from font_things.variable.window import VariableApi
from ui_tests.conftest import App
from ui_tests.test_window import OUTSIDE


def two(folder: Path) -> Path:
    """An upright and an italic font, whose second axis is in sight and has names."""
    for italic in (False, True):
        path = family(folder)
        font = TTFont(path)
        axes = font["STAT"].table
        for value, name in ((0.0, "Plain"), (1.0, "Loud")):
            record = otTables.AxisValue()
            record.Format, record.AxisIndex, record.Flags = 1, 1, 0 if value else 2
            record.Value = value
            record.ValueNameID = font["name"].addName(name)
            axes.AxisValueArray.AxisValue.append(record)
        font["fvar"].axes[1].flags = 0
        if italic:
            font["OS/2"].fsSelection |= 1
            font["name"].setName("Test Italic", 1, 3, 1, 0x409)
        font.save(folder / ("i.ttf" if italic else "u.ttf"))
        path.unlink()
    return folder


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    folder = tmp_path / "fonts"
    folder.mkdir()
    return folder


@pytest.fixture
def window(browser: Browser) -> Iterator[Page]:
    """The window of ``variable-fonts`` with no font."""
    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), make_handler(VariableApi(), home="variable.html")
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    home = f"http://127.0.0.1:{server.server_port}"
    context = browser.new_context(viewport={"width": 1280, "height": 760})
    page = context.new_page()
    page.set_default_timeout(10_000)
    wrong: list[str] = []
    page.on("pageerror", lambda error: wrong.append(str(error)))
    page.on("request", lambda r: r.url.startswith((home, "data:")) or wrong.append(r.url))
    page.goto(home)
    yield page
    context.close()
    server.shutdown()
    server.server_close()
    assert not wrong, "an error of the page, or something asked to the network"


def open_path(page: Page, path: Path) -> None:
    page.get_by_placeholder("Font or folder path").fill(str(path))
    page.keyboard.press("Enter")
    expect(page.get_by_role("grid", name="Instances")).to_be_visible()


def tick(page: Page, name: str) -> Locator:
    return page.get_by_role("checkbox", name=f"{name}: in the font", exact=True)


def place(page: Page) -> Locator:
    """The place shown, over the grid."""
    return page.get_by_role("region", name="Place")


def title(page: Page) -> Locator:
    """What a place that is no instance is called."""
    return place(page).get_by_role("heading", level=2)


def called(page: Page) -> Locator:
    return page.get_by_label("Name of the instance")


def report(page: Page) -> Locator:
    return page.locator("[data-slot=report-bar]:visible")


def write(page: Page) -> None:
    page.locator("footer").get_by_role("button", name="Write…").click()
    page.get_by_role("dialog").get_by_role("button", name="Write", exact=True).click()


def export(page: Page, kind: str) -> Locator:
    page.get_by_role("button", name="Export", exact=True).click()
    page.get_by_role("menuitem", name=kind).click()
    return page.get_by_role("dialog")


def names(path: Path) -> list[str]:
    return [name for name, _ in instances(TTFont(path))]


def test_alone(window: Page, fonts_folder: Path) -> None:
    window.set_viewport_size({"width": 900, "height": 640})
    path = window.get_by_placeholder("Font or folder path")
    path.fill(str(fonts_folder / "IBMPlexSans-Bold.ttf"))
    window.keyboard.press("Enter")
    expect(window.get_by_role("alert")).to_contain_text("is a static font")
    open_path(window, fonts_folder)
    # Nothing leaves the window at its narrowest, with what waits in sight.
    square = window.get_by_role("gridcell").get_by_role("checkbox", checked=False).first
    square.click()
    window.evaluate("() => new Promise(r => setTimeout(r, 150))")
    assert not window.evaluate(OUTSIDE)
    window.get_by_role("button", name="Undo", exact=True).click()


def test_written_undone_and_asked_about(window: Page, folder: Path) -> None:
    path = family(folder)
    before = path.read_bytes()
    footer, dialog = window.locator("footer"), window.get_by_role("dialog")
    open_path(window, path)
    footer.get_by_role("button", name="Write…").click()
    expect(dialog).to_contain_text("Nothing to write")
    window.keyboard.press("Escape")
    tick(window, "Black, not an instance").click()
    expect(footer).to_contain_text("1 change to write")
    # Other fonts, and closing the window, ask first.
    window.get_by_role("button", name="Open", exact=True).click()
    window.get_by_role("menuitem", name="Open folder…").click()
    expect(dialog).to_contain_text("The changes of 1 font wait for Write")
    window.keyboard.press("Escape")
    window.evaluate("window.dispatchEvent(new Event('fontthings:quit'))")
    expect(dialog).to_contain_text("closing the window drops them")
    window.keyboard.press("Escape")
    write(window)
    expect(report(window)).to_contain_text("1 font written")
    expect(footer).not_to_contain_text("to write")
    assert names(path) == ["Bold", "Black"]
    report(window).get_by_role("button", name="Undo").click()
    expect(report(window)).to_contain_text("as they were before Write")
    assert path.read_bytes() == before
    expect(footer).to_contain_text("1 change to write")
    # Redo writes them again.
    window.keyboard.press("Control+y")
    expect(footer).not_to_contain_text("to write")
    assert names(path) == ["Bold", "Black"]


def test_the_keys_of_the_grid(window: Page, folder: Path) -> None:
    open_path(window, family(folder))
    window.get_by_role("button", name=re.compile("^Regular")).and_(
        window.locator("[aria-pressed=true]")
    ).focus()
    expect(title(window)).to_contain_text("Regular")
    window.keyboard.press("ArrowRight")
    window.keyboard.press("ArrowRight")
    expect(title(window)).to_contain_text("Black")
    window.keyboard.press("Space")
    expect(tick(window, "Black")).to_be_checked()
    expect(called(window)).to_have_value("Black")
    # Closed, the preview and the axes leave their room to the grid.
    weight = window.get_by_role("slider", name="Weight")
    place(window).get_by_role("button", name="Preview and axes").click()
    expect(weight).to_have_count(0)
    expect(called(window)).to_have_value("Black")
    window.locator("[role=grid] [aria-pressed=true]").focus()
    window.keyboard.press("Enter")
    expect(weight).to_be_visible()


def test_a_place_between_the_names_and_a_name_by_hand(window: Page, folder: Path) -> None:
    path = family(folder)
    open_path(window, path)
    value = window.get_by_role("textbox", name="Weight, value")
    value.fill("640")
    value.press("Enter")
    expect(title(window)).to_have_text("A place without a name")
    drawn = window.get_by_label("Text of the preview")
    assert '"wght" 640' in drawn.evaluate("e => getComputedStyle(e).fontVariationSettings")
    add = window.get_by_role("button", name="Add this instance")
    add.click()
    expect(window.get_by_text("Type a name: every instance")).to_be_visible()
    window.get_by_role("textbox", name="Name for Weight 640, over the grid").fill("Loud")
    add.click()
    name = called(window)
    expect(name).to_have_value("Loud")
    # Two with one name are not written.
    name.fill("Bold")
    name.press("Enter")
    window.locator("footer").get_by_role("button", name="Write…").click()
    expect(window.get_by_role("dialog")).to_contain_text("More than one instance is “Bold”")
    window.keyboard.press("Escape")
    name.fill("Louder")
    name.press("Enter")
    expect(tick(window, "Louder")).to_be_checked()
    write(window)
    expect(report(window)).to_contain_text("1 font written")
    assert names(path) == ["Louder", "Bold"]


def test_changed_outside_keeps_what_waits(window: Page, folder: Path) -> None:
    path = family(folder)
    open_path(window, path)
    tick(window, "Black, not an instance").click()
    font = TTFont(path)
    font["name"].setName("Strong", font["fvar"].instances[0].subfamilyNameID, 3, 1, 0x409)
    font.save(path)
    window.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(tick(window, "Strong")).to_have_count(0)  # At another value of the hidden axis.
    expect(window.get_by_label("Instances at other values")).to_contain_text("Strong")
    write(window)
    expect(report(window)).to_contain_text("1 font written")
    assert names(path) == ["Strong", "Black"]


def test_exports(window: Page, folder: Path) -> None:
    open_path(window, family(folder))
    dialog = export(window, "Static fonts")
    expect(dialog).to_contain_text("Test-Bold")
    dialog.get_by_role("button", name="Export 1 file").click()
    expect(report(window)).to_contain_text("Exported 1 file")
    made = folder / "static" / "Test-Bold.ttf"
    assert made.is_file()
    # Replaced when asked, and put back.
    made.write_bytes(b"mine")
    dialog = export(window, "Static fonts")
    dialog.get_by_role("radio", name="Replace it").check()
    dialog.get_by_role("button", name="Export 1 file").click()
    expect(report(window)).to_contain_text("1 file replaced")
    report(window).get_by_role("button", name="Undo").click()
    expect(report(window)).to_contain_text("1 file put back")
    assert made.read_bytes() == b"mine"
    dialog = export(window, "Variable font with less")
    go = dialog.get_by_role("button", name="Export", exact=True)
    go.click()
    expect(dialog).to_contain_text("The font keeps all its axes")
    dialog.get_by_role("group", name="What to keep of Weight").get_by_text("A part").click()
    low = dialog.get_by_role("textbox", name="Weight, from")
    low.fill("700")
    low.press("Enter")
    go.click()
    expect(report(window)).to_contain_text("Exported 1 file")
    assert [p.name for p in (folder / "variable").iterdir()] == ["Test[TEST,wght].ttf"]


def test_play_and_stop(window: Page, folder: Path) -> None:
    open_path(window, family(folder))
    weight = window.get_by_role("slider", name="Weight")
    window.get_by_role("button", name="Play Weight from end to end").click()
    expect(weight).not_to_have_value("400")
    window.get_by_role("button", name="Stop Weight").click()
    stopped = weight.input_value()
    window.wait_for_timeout(200)
    assert weight.input_value() == stopped


def test_many_values_their_classes_and_the_words_in_the_family(window: Page, folder: Path) -> None:
    open_path(window, two(folder))
    window.get_by_role("button", name="Names…", exact=True).click()
    window.get_by_role("combobox", name="Test axis in the names").select_option("A width")
    window.get_by_role("button", name="Values of Test axis").click()
    dialog = window.get_by_role("dialog", name="Values of Test axis")
    every = dialog.get_by_label("Every")
    every.fill("0.5")
    dialog.get_by_role("button", name="Add values").click()
    classes = dialog.get_by_role("textbox", name=re.compile("Width class of"))
    expect(classes).to_have_count(5)
    for box, cls in ((classes.first, "1"), (classes.last, "9")):
        box.fill(cls)
        box.press("Tab")
    dialog.get_by_role("button", name="Fill the classes between").click()
    # An instance of the font is at 0.5, that has no name yet.
    dialog.get_by_role("button", name="Name the others with their numbers").click()
    dialog.get_by_role("button", name="Done").click()
    expect(dialog).to_have_count(0)
    # It is called Bold, as the one at 0: now its values say another name.
    window.get_by_role("button", name="Name it from the axes").click()
    window.keyboard.press("Escape")
    window.get_by_role("button", name="All the grid").click()
    window.get_by_role("menuitem", name="Put all the grid in the font").click()
    expect(window.locator("footer")).to_contain_text("15 instances in the font")
    dialog = export(window, "Static fonts")
    dialog.get_by_role("radio", name="In the family name: a family for each").check()
    dialog.get_by_role("button", name=re.compile("Export [0-9]+ files")).click()
    expect(report(window)).to_contain_text("Exported 30 files")
    font = TTFont(folder / "static" / "TestLoud-BoldItalic.ttf")
    assert [font["name"].getDebugName(i) for i in (1, 2)] == ["Test Loud", "Bold Italic"]
    assert font["OS/2"].usWidthClass == 9


def test_each_font_alone_and_together_again(window: Page, folder: Path) -> None:
    open_path(window, two(folder))
    fonts = window.get_by_role("grid", name="Fonts")
    menus = fonts.get_by_role("button", name="fonts worked on together")
    expect(menus).to_have_count(1)
    menus.click()
    window.get_by_role("menuitem", name="Work on each font alone").click()
    expect(menus).to_have_count(2)
    fonts.get_by_role("rowheader", name="u.ttf").click()
    tick(window, "Black, not an instance").click()
    # They don't go together while one has changes that wait.
    together = menus.first
    together.click()
    window.get_by_role("menuitem", name="Work on it with").click()
    expect(report(window)).to_contain_text("has changes that wait")
    write(window)
    expect(report(window)).to_contain_text("1 font written")
    assert sorted(len(instances(TTFont(folder / f))) for f in ("u.ttf", "i.ttf")) == [1, 2]
    together.click()
    window.get_by_role("menuitem", name="Work on it with").click()
    expect(menus).to_have_count(1)


def test_the_list_of_the_fonts(window: Page, folder: Path) -> None:
    open_path(window, two(folder))
    fonts = window.get_by_role("grid", name="Fonts")
    row = fonts.get_by_role("row").filter(has_text="i.ttf")
    row.click()
    expect(row).to_have_attribute("aria-selected", "true")
    # The keys go from one font to the other.
    fonts.press("ArrowUp")
    fonts.press("ArrowDown")
    expect(row).to_have_attribute("aria-selected", "true")
    window.get_by_role("button", name="Axes", exact=True).click()
    expect(row).to_contain_text("wght 100–900")
    # A change is of both: they are worked on together.
    tick(window, "Black, not an instance").click()
    expect(row.get_by_role("img")).to_be_visible()
    window.get_by_role("gridcell").get_by_role("button", name=re.compile("^Black")).first.click()
    expect(place(window)).to_contain_text("Black Italic")
    # Closed, its menus take its place, and the font stays.
    window.get_by_role("button", name="Hide the list of the fonts").click()
    expect(fonts).to_have_count(0)
    italic = place(window).get_by_role("button", name="Italic", exact=True)
    expect(italic).to_have_attribute("aria-pressed", "true")
    window.get_by_role("button", name="Show the list of the fonts").click()
    expect(row).to_have_attribute("aria-selected", "true")


def test_opened_by_fontthings_that_reads_again_what_it_writes(app: App) -> None:
    name = "TestVF.ttf"
    was = len(names(app.folder / name))
    app.row(name).get_by_role("rowheader").click()
    app.tools.get_by_role("button", name="Variable fonts").click()
    page = app.page
    square = page.get_by_role("gridcell").get_by_role("checkbox", checked=True).first
    square.click()
    write(page)
    expect(report(page)).to_contain_text("1 font written")
    assert len(names(app.folder / name)) == was - 1
    page.get_by_role("button", name="Back to FontThings").click()
    # Fonts has read it again: Undo is not its own, so the log says it.
    app.tools.get_by_role("button", name="Log").click()
    expect(app.page.get_by_role("region", name="Log")).to_contain_text(
        "Variable fonts: 1 font written"
    )


def test_back_and_forth_keeps_what_waits(app: App) -> None:
    """One window: the screen of a tool takes the place of FontThings, and neither loses a thing."""
    page = app.page
    app.type_x_height("525", "530")
    name = re.compile("^Variable fonts")
    app.tools.get_by_role("button", name=name).click()
    back = page.get_by_role("button", name="Back to FontThings")
    expect(back).to_be_focused()
    expect(app.tools).to_have_count(0)
    square = page.get_by_role("gridcell").get_by_role("checkbox", checked=True).first
    was = square.get_attribute("aria-label")
    square.click()
    expect(app.footer).to_contain_text("1 change to write")
    back.click()
    # The tool says that something waits, and has the keyboard again.
    tool = app.tools.get_by_role("button", name=name)
    expect(tool).to_be_focused()
    expect(tool.locator(".bg-primary")).to_be_visible()
    expect(app.command("1 value changed in 1 font")).to_be_visible()
    # Undo is of what is in sight.
    page.keyboard.press("ControlOrMeta+z")
    expect(app.command("1 value changed in 1 font")).to_have_count(0)
    app.type_x_height("525", "530")
    # One question for the whole window.
    page.evaluate("window.dispatchEvent(new Event('fontthings:quit'))")
    expect(app.dialog).to_contain_text("1 font in FontThings and 1 font in Variable fonts")
    page.keyboard.press("Escape")
    expect(app.dialog).to_have_count(0)
    tool.click()
    expect(app.footer).to_contain_text("1 change to write")
    expect(page.get_by_role("checkbox", name=was or "", exact=True)).not_to_be_checked()
    page.keyboard.press("ControlOrMeta+z")
    expect(page.get_by_role("checkbox", name=was or "", exact=True)).to_be_checked()
    back.click()
    expect(tool.locator(".bg-primary")).to_have_count(0)
    expect(app.command("1 value changed in 1 font")).to_be_visible()


@pytest.mark.parametrize("tool", ["OTF hinting", "Variable fonts"])
def test_the_way_back_fits_in_a_narrow_window(app: App, tool: str) -> None:
    app.page.set_viewport_size({"width": 900, "height": 560})
    app.tools.get_by_role("button", name=tool).click()
    expect(app.footer.get_by_role("button", name="Write…")).to_be_visible()
    app.page.evaluate("() => new Promise(r => setTimeout(r, 150))")
    assert not app.page.evaluate(OUTSIDE)
    app.page.get_by_role("button", name="Back to FontThings").click()
    expect(app.row("TestVF.ttf")).to_be_visible()


def test_the_fonts_come_from_the_folder(app: App, tmp_path: Path) -> None:
    """A tool opens no fonts, says when the folder has none for it, and leaves with the folder."""
    page = app.page
    ttf = tmp_path / "ttf"
    ttf.mkdir()
    shutil.copy(app.folder / "IBMPlexSans-Bold.ttf", ttf / "IBMPlexSans-Bold.ttf")
    back = page.get_by_role("button", name="Back to FontThings")
    app.tools.get_by_role("button", name="Variable fonts").click()
    expect(back).to_be_focused()
    expect(page.locator("header:visible").get_by_role("button", name="Open")).to_have_count(0)
    page.get_by_role("gridcell").get_by_role("checkbox", checked=True).first.click()
    expect(app.footer).to_contain_text("1 change to write")
    back.click()
    # What waits there goes with the folder: it is asked about.
    page.get_by_role("button", name="Close folder").click()
    expect(app.dialog).to_contain_text("The changes of 1 font in Variable fonts wait for Write")
    app.dialog.get_by_role("button", name="Close and drop them").click()
    page.get_by_placeholder("Folder path").fill(str(ttf))
    page.keyboard.press("Enter")
    expect(app.row("IBMPlexSans-Bold.ttf")).to_be_visible()
    for tool, none in (
        ("Variable fonts", "No variable font in ttf"),
        ("OTF hinting", "No static PostScript font in ttf"),
    ):
        app.tools.get_by_role("button", name=tool).click()
        expect(page.get_by_role("heading", name=none)).to_be_visible()
        assert not page.evaluate(OUTSIDE)
        page.locator("main:visible").get_by_role("button", name="Back to FontThings").click()
        expect(app.row("IBMPlexSans-Bold.ttf")).to_be_visible()
