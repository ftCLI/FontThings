"""OTF hinting: its own screen, opened by FontThings or alone."""

import re
import threading
from collections.abc import Iterator
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest
from fontTools.ttLib import TTFont
from playwright.sync_api import Browser, Locator, Page, expect

from font_things import apart, stems_recalc
from font_things.server import make_handler
from font_things.stemhist import StemhistApi
from ui_tests.conftest import App
from ui_tests.test_window import OUTSIDE

REGULAR, ITALIC = "SourceSans3-Regular.otf", "SourceSans3-It.otf"


def _shown(page: Page) -> Locator:
    """The row of the font shown, in the list or in Compare."""
    grid = page.get_by_role("grid", name="Fonts")
    return page.locator(f"[id='{grid.get_attribute('aria-activedescendant')}']")


@pytest.fixture
def alone(browser: Browser, fonts_folder: Path) -> Iterator[Page]:
    """The window of ``otf-hinting`` with no font, at the narrowest it gets."""
    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), make_handler(StemhistApi(), home="stemhist.html")
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    context = browser.new_context(viewport={"width": 900, "height": 640})
    page = context.new_page()
    page.set_default_timeout(10_000)
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(f"http://127.0.0.1:{server.server_port}")
    yield page
    context.close()
    server.shutdown()
    server.server_close()
    assert not errors, errors


def test_alone(alone: Page, fonts_folder: Path) -> None:
    path = alone.get_by_placeholder("Font or folder path")
    path.fill(str(fonts_folder / "TestVF.ttf"))
    alone.keyboard.press("Enter")
    expect(alone.get_by_role("alert")).to_contain_text("No static PostScript font here")
    path.fill(str(fonts_folder))
    alone.keyboard.press("Enter")
    font = alone.get_by_role("combobox", name="Font", exact=True)
    expect(font.locator("option")).to_have_text([REGULAR, ITALIC])
    expect(alone.locator("footer")).to_contain_text("2 files left out")
    for tab in ("Zones", "Hints", "Stems"):
        alone.get_by_role("button", name=tab, exact=True).click()
        expect(alone.get_by_role("group").first).to_be_visible()
        alone.evaluate("() => new Promise(r => setTimeout(r, 150))")
        assert not alone.evaluate(OUTSIDE), tab
    # In a narrow window the list is closed at first: open, it takes the place of the menu.
    alone.get_by_role("button", name="Show the list of the fonts").click()
    expect(font).to_have_count(0)
    alone.evaluate("() => new Promise(r => setTimeout(r, 150))")
    assert not alone.evaluate(OUTSIDE), "the list"
    for tab in ("Zones", "Hints", "Stems"):
        alone.get_by_role("button", name="Compare", exact=True).click()
        alone.get_by_role("button", name=tab, exact=True).click()
        expect(alone.get_by_role("columnheader").nth(2)).to_be_visible()
        alone.evaluate("() => new Promise(r => setTimeout(r, 150))")
        assert not alone.evaluate(OUTSIDE), f"Compare, {tab}"
        alone.get_by_role("button", name="One font", exact=True).click()
    alone.get_by_role("button", name="Hide the list of the fonts").click()
    expect(font).to_be_visible()
    # What waits is asked about before other fonts take the place of these.
    wide = alone.get_by_role("group", name="Widths of the vertical stems")
    wide.get_by_role("checkbox", checked=True).first.click()
    expect(alone.locator("footer")).to_contain_text("1 font to change")
    alone.get_by_role("button", name="Open", exact=True).click()
    alone.get_by_role("menuitem", name="Open folder…").click()
    expect(alone.get_by_role("dialog")).to_contain_text("The changes of 1 font wait for Write")
    alone.keyboard.press("Escape")
    expect(alone.locator("footer")).to_contain_text("1 font to change")


def test_chosen_with_clicks_written_and_taken_back(app: App) -> None:
    name = REGULAR
    before = (app.folder / name).read_bytes()
    app.row(name).get_by_role("rowheader").click()
    app.tools.get_by_role("button", name="OTF hinting").click()
    page = app.page
    main, footer, dialog = app.main, app.footer, app.dialog
    # It opens on the font shown in FontThings.
    expect(_shown(page)).to_contain_text(name)
    page.get_by_role("button", name="Stems", exact=True).click()
    wide = main.get_by_role("group", name="Widths of the vertical stems")
    standard = wide.get_by_role("checkbox", name="84 units")
    expect(standard).to_be_checked()
    # The sides of the round letters are counted when asked, and the choice stays.
    curves = main.get_by_role("button", name="Include curved stems")
    curves.click()
    expect(wide.get_by_role("checkbox", name="86 units, 5 stems")).to_be_visible()
    expect(standard).to_be_checked()
    curves.click()
    expect(wide.get_by_role("checkbox", name="86 units, 0 stems")).to_be_visible()
    # Without a standard width nothing is written, and the dialog says why.
    write = footer.get_by_role("button", name="Write…")
    standard.click()
    expect(main.get_by_text("Choose the standard width of the vertical stems")).to_be_visible()
    write.click()
    dialog.get_by_role("button", name="Write", exact=True).click()
    expect(dialog).to_contain_text("Choose the standard width of the vertical stems")
    page.keyboard.press("Escape")
    expect(dialog).to_have_count(0)
    # The arrows go through the widths, Space chooses one.
    standard.focus()
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("Space")
    expect(wide.get_by_role("checkbox", name="82 units")).to_be_checked()

    page.get_by_role("button", name="Zones", exact=True).click()
    main.get_by_role("button", name="Other zone 518 to 530").click()
    main.get_by_role("button", name="Remove this zone").click()
    expect(main.get_by_role("button", name="Other zone 518 to 530")).to_have_count(0)
    main.get_by_role("button", name="x-height 486 to 498").click()
    heights = main.get_by_role("group", name="Heights where the glyphs end")
    heights.get_by_role("checkbox", name="Height 484").click()
    expect(main.get_by_role("button", name="x-height 484 to 498")).to_be_visible()

    write.click()
    dialog.get_by_role("button", name="Write", exact=True).click()
    expect(main.get_by_text("Done: 1 saved")).to_be_visible(timeout=60_000)
    with TTFont(app.folder / name) as font:
        private = font["CFF "].cff.topDictIndex[0].Private
        assert private.StdVW == 82
        assert private.BlueValues[:6] == [-12, 0, 484, 498, 574, 586]
    page.get_by_role("button", name="Undo", exact=True).first.click()
    expect(footer).to_contain_text("1 font to change")
    assert (app.folder / name).read_bytes() == before
    # FontThings has read the font again.
    page.get_by_role("button", name="Back to FontThings").click()
    app.tools.get_by_role("button", name="Log").click()
    expect(app.page.get_by_role("region", name="Log")).to_contain_text(
        re.compile("OTF hinting: 1 font written")
    )


def test_typed_by_hand(app: App) -> None:
    """A width and the edges of a zone typed: what can't be is said in the field."""
    app.row(REGULAR).get_by_role("rowheader").click()
    app.tools.get_by_role("button", name="OTF hinting").click()
    page, main, footer = app.page, app.main, app.footer
    page.get_by_role("button", name="Stems", exact=True).click()
    stems = main.get_by_role("region", name="Vertical stems")
    add = stems.get_by_role("button", name="Add width")
    add.click()
    page.keyboard.type("84")
    page.keyboard.press("Enter")
    expect(page.get_by_role("alert")).to_have_text("84 is chosen already")
    page.keyboard.press("Escape")
    expect(add).to_be_focused()
    expect(footer).not_to_contain_text("to change")
    page.keyboard.press("Enter")
    # A width no stem has, out of the chart too.
    page.keyboard.type("240")
    page.keyboard.press("Enter")
    expect(stems.get_by_role("button", name="Remove 240")).to_be_visible()
    expect(stems.get_by_role("checkbox", name="240 units, 0 stems")).to_be_checked()
    expect(add).to_be_focused()

    page.get_by_role("button", name="Zones", exact=True).click()
    main.get_by_role("button", name="x-height 486 to 498").click()
    main.get_by_role("button", name="486 to 498", exact=True).click()
    form = main.get_by_role("group", name="Edges of the zone")
    low, high = form.get_by_role("textbox").first, form.get_by_role("textbox").last
    expect(low).to_be_focused()
    high.fill("470")
    high.press("Enter")
    expect(form.get_by_role("alert")).to_have_text("486 or more")
    high.fill("520")
    high.press("Enter")
    expect(form.get_by_role("alert")).to_have_text("Over the zone 518 to 530")
    low.fill("abc")
    high.fill("500")
    form.get_by_role("button", name="Set").click()
    expect(form.get_by_role("alert")).to_contain_text("Only digits")
    low.fill("487")
    low.press("Enter")
    edges = main.get_by_role("button", name="487 to 500", exact=True)
    expect(edges).to_be_focused()
    page.get_by_role("button", name="Undo", exact=True).click()
    expect(main.get_by_role("button", name="x-height 486 to 498")).to_be_visible()

    main.get_by_role("button", name="Add zone").click()
    form = main.get_by_role("group", name="New zone")
    form.get_by_role("button", name="Add", exact=True).click()
    expect(form.get_by_role("alert")).to_have_text("Type a height")
    page.keyboard.press("Escape")
    expect(form).to_have_count(0)
    page.keyboard.press("Enter")
    form.get_by_role("textbox").first.fill("430")
    form.get_by_role("textbox").last.fill("442")
    page.keyboard.press("Enter")
    expect(main.get_by_role("button", name="Other zone 430 to 442")).to_be_visible()


def test_chosen_on_the_start_screen(started: App) -> None:
    """As the other tools: a folder is opened first, and then the tool on its fonts."""
    started.api._folder_dialog = lambda: str(started.folder)
    started.page.get_by_role("button", name="OTF hinting").click()
    rows = started.page.get_by_role("grid", name="Fonts").get_by_role("row")
    expect(rows.filter(has_text=".otf")).to_contain_text([REGULAR, ITALIC])
    expect(started.footer).to_contain_text("2 fonts left out")
    started.page.get_by_role("button", name="Back to FontThings").click()
    expect(started.row(REGULAR)).to_be_visible()


def test_several_fonts_recalculated_and_compared(app: App, monkeypatch: pytest.MonkeyPatch) -> None:
    """All the fonts measured with a click wait for Write, and one Undo takes them back."""
    app.tools.get_by_role("button", name="OTF hinting").click()
    page, footer, dialog = app.page, app.footer, app.dialog
    page.get_by_role("button", name="Stems", exact=True).click()
    grid = page.get_by_role("grid", name="Fonts")
    regular = grid.get_by_role("row").filter(has_text=REGULAR)
    italic = grid.get_by_role("row").filter(has_text=ITALIC)
    # The values are under the files when asked, and it is remembered.
    expect(regular).not_to_contain_text("V84")
    page.get_by_role("button", name="Values", exact=True).click()
    expect(regular).to_contain_text("V84")
    # With nothing to do, or a zone typed by half, the dialog says why.
    page.get_by_role("button", name="Recalculate…").click()
    go = dialog.get_by_role("button", name="Recalculate 2 fonts")
    for name in ("Zones", "Stems"):
        dialog.get_by_role("checkbox", name=name, exact=True).click()
    go.click()
    expect(dialog).to_contain_text("Choose the zones, the stems or both.")
    for name in ("Zones", "Stems"):
        dialog.get_by_role("checkbox", name=name, exact=True).click()
    dialog.get_by_role("button", name="More options").click()
    dialog.get_by_role("textbox", name="x-height, flat edge").fill("490")
    go.click()
    expect(dialog.get_by_role("alert")).to_have_text("Type both edges, or none")
    dialog.get_by_role("textbox", name="x-height, round edge").fill("500")
    go.click()
    expect(app.main).to_contain_text("2 of 2 fonts changed", timeout=60_000)
    expect(footer).to_contain_text("2 fonts to change")
    expect(regular).to_contain_text("V7182")
    expect(regular.get_by_role("img", name="Waits for Write")).to_be_visible()

    page.get_by_role("button", name="Zones", exact=True).click()
    page.get_by_role("button", name="Compare", exact=True).click()
    expect(grid.get_by_role("columnheader", name="x-height")).to_be_visible()
    for row in (regular, italic):
        expect(row.get_by_role("gridcell", name="490 to 500")).to_be_visible()
    # The arrows show a font, Enter goes to its page; the tabs go and come back.
    pages = page.get_by_role("navigation", name="OTF hinting pages").get_by_role("button")
    expect(pages).to_have_text(["One font", "Compare"])
    grid.focus()
    page.keyboard.press("End")
    page.keyboard.press("Enter")
    expect(pages.first).to_be_focused()
    expect(pages.first).to_have_attribute("aria-current", "page")
    expect(_shown(page)).to_contain_text(ITALIC)
    page.keyboard.press("Control+z")
    expect(footer).not_to_contain_text("to change")
    expect(regular.get_by_role("img", name="Waits for Write")).to_have_count(0)

    # The count of those selected makes no second line: the words of a button give way.
    bar = page.get_by_role("complementary", name="Fonts").locator("[data-region=toolbar]")
    height = bar.bounding_box()["height"]  # type: ignore[index]
    grid.get_by_role("columnheader").get_by_role("checkbox").first.click()
    expect(bar).to_contain_text("2 selected")
    assert bar.bounding_box()["height"] == height  # type: ignore[index]
    page.get_by_role("button", name="Clear the selection").click()
    # Only the fonts selected, also with the list closed: one button, in the other bar.
    regular.get_by_role("checkbox").click()
    page.get_by_role("button", name="Hide the list of the fonts").click()
    expect(grid).to_have_count(0)
    page.get_by_role("button", name="Recalculate…").click()
    expect(dialog.get_by_role("button", name="Recalculate 1 font")).to_be_visible()
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Show the list of the fonts").click()
    page.get_by_role("button", name="Recalculate…").click()
    go_on = threading.Event()
    real = stems_recalc.recalculate
    # A function of the test can't go to another process.
    monkeypatch.setattr(apart, "run", lambda work, *args: work(*args))
    monkeypatch.setattr(stems_recalc, "recalculate", lambda *a: go_on.wait(20) and real(*a))
    dialog.get_by_role("button", name="Recalculate 1 font").click()
    # How far it is, under the header as in the other tools.
    expect(page.get_by_role("progressbar", name="Measuring")).to_be_visible()
    expect(page.get_by_text(f"Measuring {REGULAR}")).to_be_visible()
    page.get_by_role("button", name="Pause").click()
    expect(page.get_by_text("Paused", exact=True)).to_be_visible()
    page.get_by_role("button", name="Resume").click()
    go_on.set()
    expect(footer).to_contain_text("1 font to change", timeout=60_000)
    expect(italic.get_by_role("img", name="Waits for Write")).to_have_count(0)


def test_zones_without_hints(alone: Page, fonts_folder: Path) -> None:
    """In a font with no hints the zones change nothing: it says so, and a click makes the hints."""
    font = TTFont(fonts_folder / REGULAR)
    font["CFF "].cff.remove_hints()
    plain = fonts_folder / "plain"
    plain.mkdir()
    font.save(plain / REGULAR)
    alone.get_by_placeholder("Font or folder path").fill(str(plain))
    alone.keyboard.press("Enter")
    alone.get_by_role("button", name="Zones", exact=True).click()
    preview = alone.get_by_role("region", name="Preview")
    expect(preview.get_by_role("img")).to_have_count(1)
    alone.get_by_role("button", name="Start from the measured values").click()
    expect(preview).to_contain_text("After Write")
    expect(preview).to_contain_text("this font has none")
    alone.evaluate("() => new Promise(r => setTimeout(r, 150))")
    assert not alone.evaluate(OUTSIDE)
    preview.get_by_role("button", name="Hint the glyphs").click()
    expect(preview.get_by_role("img", name=re.compile("after write"))).to_be_visible()
    expect(preview).to_contain_text("With new hints")
    expect(preview).not_to_contain_text("the same pixels")
    alone.get_by_role("button", name="Hints", exact=True).click()
    expect(alone.get_by_role("radio", name="New hints")).to_be_checked()
    # There is nothing to fix nor to remove.
    expect(alone.get_by_role("radio", name="Remove")).to_be_disabled()


def test_hints(app: App) -> None:
    """The hints wait for Write too: of the font shown, or of several fonts."""
    bare = app.folder / ITALIC
    font = TTFont(bare)
    font["CFF "].cff.remove_hints()
    for key in ("BlueValues", "OtherBlues", "StdHW", "StdVW", "StemSnapH", "StemSnapV"):
        font["CFF "].cff.topDictIndex[0].Private.rawDict.pop(key, None)
    font.save(bare)
    before = {name: (app.folder / name).read_bytes() for name in (REGULAR, ITALIC)}
    page, main, footer, dialog = app.page, app.main, app.footer, app.dialog
    # From TTF hinting a button gets here.
    app.go("TTF hinting")
    main.get_by_role("button", name="Open OTF hinting").click()
    expect(page.get_by_role("heading", name="OTF hinting")).to_be_visible()
    grid = page.get_by_role("grid", name="Fonts")
    regular = grid.get_by_role("row").filter(has_text=REGULAR)
    italic = grid.get_by_role("row").filter(has_text=ITALIC)
    regular.get_by_role("rowheader").click()
    page.get_by_role("button", name="Hints", exact=True).click()
    page.get_by_role("button", name="Values", exact=True).click()
    expect(regular).to_contain_text("Hinted")
    expect(italic).to_contain_text("No hints")
    as_they_are = main.get_by_role("radio", name="As they are")
    expect(as_they_are).to_be_checked()
    main.get_by_role("radio", name="Remove").click()
    expect(regular).to_contain_text("Hinted → no hints")
    expect(main.get_by_role("img", name=re.compile("after write, at 24"))).to_be_visible()
    main.get_by_role("checkbox", name="Remove the zones and stems too").click()
    page.get_by_role("button", name="Zones", exact=True).click()
    expect(main.get_by_role("button", name="Baseline")).to_have_count(0)
    page.get_by_role("button", name="Hints", exact=True).click()
    as_they_are.click()
    expect(footer).not_to_contain_text("to change")
    # A zone that changes takes new hints with it.
    page.get_by_role("button", name="Zones", exact=True).click()
    main.get_by_role("button", name="Other zone 518 to 530").click()
    main.get_by_role("button", name="Remove this zone").click()
    expect(footer).to_contain_text("1 font to change, with new hints")
    page.keyboard.press("Control+z")
    page.get_by_role("button", name="Hints", exact=True).click()

    page.get_by_role("button", name="Change hints…").click()
    expect(dialog).to_contain_text("1 font has no zones nor stems")
    dialog.get_by_role("radio", name="Fix overlapping stems only").click()
    dialog.get_by_role("textbox").fill("101")
    dialog.get_by_role("button", name="Change 1 font").click()
    expect(dialog.get_by_role("alert")).to_be_visible()
    dialog.get_by_role("radio", name="New hints").click()
    dialog.get_by_role("checkbox", name="Only the fonts without hints (1)").click()
    dialog.get_by_role("button", name="Change 1 font").click()
    expect(main).to_contain_text("1 of 1 font changed", timeout=60_000)
    expect(italic).to_contain_text("No hints → new hints")
    page.get_by_role("button", name="Compare", exact=True).click()
    expect(italic.get_by_role("gridcell", name="New hints")).to_be_visible()
    expect(regular.get_by_role("gridcell", name="As now")).to_be_visible()
    footer.get_by_role("button", name="Write…").click()
    expect(dialog).to_contain_text("new ones")
    dialog.get_by_role("button", name="Write", exact=True).click()
    expect(main.get_by_text("Done: 1 saved").filter(visible=True)).to_be_visible(timeout=60_000)
    expect(italic.get_by_role("gridcell", name="Hinted")).to_be_visible()
    page.keyboard.press("Control+z")
    expect(footer).to_contain_text("1 font to change")
    assert before == {name: (app.folder / name).read_bytes() for name in before}
