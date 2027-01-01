"""What has to hold on every page: nothing out of the window, and the keyboard never lost."""

import re

import pytest
from playwright.sync_api import expect

from .conftest import App

PAGES = {
    "Fonts": ["Values", "Glyphs", "Features"],
    "Check": [None],
    "Names and style": ["Build names", "Rules", "All names", "Info and license"],
    "Metrics": ["Line height", "Heights and widths"],
    "Outlines": [None],
    "Glyph set": [None],
    "Feature tags": ["Copy", "Set names", "Languages"],
    "Hinting": [None],
    "Converter": [None],
    "Specimen": [None],
    "Rename and organize": [None],
}

#: The controls that leave the window, or the part that cuts them, and can't be scrolled to.
OUTSIDE = """() => {
  const out = []
  for (const el of document.querySelectorAll("button, input, select, [role=checkbox]")) {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height || getComputedStyle(el).visibility === "hidden") continue
    let left = 0, right = innerWidth, scrolls = false
    for (let p = el.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX
      if (o === "auto" || o === "scroll") { scrolls = true; break }
      if (o === "hidden" || o === "clip") {
        const b = p.getBoundingClientRect()
        left = Math.max(left, b.left); right = Math.min(right, b.right)
      }
    }
    if (!scrolls && (r.left < left - 1 || r.right > right + 1))
      out.push((el.getAttribute("aria-label") || el.textContent || el.tagName).trim())
  }
  return out
}"""


def _show(app: App, tool: str, page: str | None) -> None:
    app.go(tool, page)
    expect(app.main).not_to_contain_text("Reading the")
    expect(app.main.locator("button:visible").first).to_be_visible()


@pytest.mark.parametrize("width", [900, 1280])
def test_nothing_leaves_the_window(app: App, width: int) -> None:
    """900 is the narrowest the window gets. Each page is opened, also by the menu of the tabs."""
    app.page.set_viewport_size({"width": width, "height": 560})
    found = {}
    for tool, pages in PAGES.items():
        for page in pages:
            _show(app, tool, page)
            # What doesn't fit gets smaller once it was measured.
            app.page.evaluate("() => new Promise(r => setTimeout(r, 150))")
            if out := app.page.evaluate(OUTSIDE):
                found[f"{tool} › {page}"] = out
    assert not found


#: In the sidebar too, but no page of the window: OTF Stemhist (``test_stemhist.py``) and Variable
#: Font Explorer have their own.
OTHERS = ("Recipes", "OTF Stemhist", "Variable Font Explorer", "Log", "Collapse panel")


def test_every_tool_and_page_is_tried(app: App) -> None:
    """A tool or a page added to the menu is added to ``PAGES``."""
    # Wide enough for every tab, whatever the fonts of the system.
    app.page.set_viewport_size({"width": 1600, "height": 760})
    tools = [b.inner_text().split("\n")[0] for b in app.tools.get_by_role("button").all()]
    assert [t for t in tools if t not in OTHERS] == list(PAGES)
    for tool, pages in PAGES.items():
        app.go(tool)
        tabs = app.page.get_by_role("navigation", name=f"{tool} pages")
        if pages == [None]:
            expect(tabs).to_have_count(0)
        else:
            shown = [
                re.sub(r"[\s\d]+$", "", t) for t in tabs.get_by_role("button").all_inner_texts()
            ]
            assert shown == pages


def test_the_sidebar_collapsed_keeps_the_names(app: App) -> None:
    app.tools.get_by_role("button", name="Collapse panel").click()
    metrics = app.tools.get_by_role("button", name="Metrics", exact=True)
    # Under the pointer too: its tooltip takes the title away.
    metrics.hover()
    expect(app.page.locator("[role=tooltip]")).to_have_text("Metrics")
    expect(metrics).to_be_visible()


def test_the_keys_of_a_table(app: App) -> None:
    app.row("IBMPlexSans-Bold.ttf").get_by_role("rowheader").click()
    title = app.panel.get_by_role("heading", level=2)
    expect(title).to_have_text("IBMPlexSans-Bold.ttf")
    app.page.keyboard.press("ArrowDown")
    expect(title).to_have_text("SourceSans3-It.otf")
    app.page.keyboard.press("End")
    expect(title).to_have_text("TestVF.ttf")
    # Space selects, and the selection is the same in another tool. Esc clears it.
    app.page.keyboard.press("Space")
    expect(app.main.get_by_text("1 selected")).to_be_visible()
    app.go("Outlines")
    expect(app.main.locator(":visible").get_by_text("1 selected").first).to_be_visible()
    app.go("Fonts")
    app.row("TestVF.ttf").get_by_role("rowheader").click()
    app.page.keyboard.press("Escape")
    expect(app.main.get_by_text("1 selected")).to_have_count(0)


def test_f6_goes_around_the_window(app: App) -> None:
    # The outermost part: the tabs in the header are a nav too.
    part = """['header', 'footer', 'aside', '[role=grid]', '[data-region]', 'nav']
      .find(p => document.activeElement.closest(p)) ?? 'nowhere'"""
    where = []
    for _ in range(7):
        app.page.keyboard.press("F6")
        where.append(app.page.evaluate(part))
    parts = ["header", "nav", "[data-region]", "nav", "[role=grid]", "aside", "footer"]
    assert where == parts
    app.page.keyboard.press("Shift+F6")
    assert app.page.evaluate(part) == "aside"


def test_add_a_word_puts_the_keyboard_in_the_new_row(app: App) -> None:
    app.go("Names and style", "Rules")
    app.main.get_by_role("button", name="Add", exact=True).click()
    expect(app.main.locator("input[data-field='0']:focus")).to_be_visible()
    app.page.keyboard.press("Escape")
    assert app.has_keyboard()


def test_a_dialog_gives_the_keyboard_back(app: App) -> None:
    app.type_x_height("525", "530")
    write = app.command("Write…")
    write.focus()
    app.page.keyboard.press("Enter")
    expect(app.dialog.locator(":focus")).to_have_count(1)
    app.page.keyboard.press("Escape")
    expect(app.dialog).to_have_count(0)
    expect(write).to_be_focused()


def test_variable_font_explorer_not_installed(app: App, monkeypatch: pytest.MonkeyPatch) -> None:
    """It is another program: without it the click says what to do."""
    monkeypatch.setattr("font_things.variable_app.command", lambda: None)
    app.tools.get_by_role("button", name="Variable Font Explorer").click()
    dialog = app.page.get_by_role("dialog", name="Variable Font Explorer isn't installed")
    expect(dialog).to_be_visible()
    app.page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
