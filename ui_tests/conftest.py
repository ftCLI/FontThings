"""
The interface in a real browser (Chromium, with Playwright), on the same page and API as
``font-things --browser``. They need the interface built and a browser:

    npm run build                             (in frontend)
    uv sync --group ui
    uv run playwright install chromium
    uv run pytest ui_tests --no-cov

``FONT_THINGS_CHROMIUM`` is the path of another Chromium, in the place of the one of Playwright.
The window of a test that failed is in ``ui_tests/failed``.
"""

import os
import re
import shutil
import threading
from collections.abc import Generator, Iterator
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest
from playwright.sync_api import Browser, Locator, Page, expect, sync_playwright

from font_things.api import Api
from font_things.server import WEB, make_handler

FIXTURES = Path(__file__).parents[1] / "tests" / "fixtures" / "fonts"
FONTS = ("IBMPlexSans-Bold.ttf", "SourceSans3-Regular.otf", "SourceSans3-It.otf", "TestVF.ttf")

FAILED = Path(__file__).with_name("failed")

expect.set_options(timeout=10_000)


@pytest.hookimpl(wrapper=True)
def pytest_runtest_makereport(
    item: pytest.Item, call: pytest.CallInfo[None]
) -> Generator[None, pytest.TestReport, pytest.TestReport]:
    """A picture of the window when a test fails, before its page is closed."""
    report = yield
    app = getattr(item, "funcargs", {}).get("started")
    if report.when == "call" and report.failed and app is not None:
        FAILED.mkdir(exist_ok=True)
        app.page.screenshot(path=FAILED / f"{re.sub(r'\W+', '-', item.name)}.png")
    return report


@pytest.fixture(scope="session")
def browser() -> Iterator[Browser]:
    if not (WEB / "index.html").is_file():
        pytest.fail("The interface is not built: run `npm ci && npm run build` in frontend/.")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get("FONT_THINGS_CHROMIUM") or None
        )
        yield browser
        browser.close()


@pytest.fixture
def fonts_folder(tmp_path: Path) -> Path:
    folder = tmp_path / "fonts"
    folder.mkdir()
    for name in FONTS:
        shutil.copy(FIXTURES / name, folder / name)
    return folder


class App:
    """The window, by what the user sees of it."""

    def __init__(self, page: Page, api: Api, folder: Path) -> None:
        self.page = page
        self.api = api
        self.folder = folder
        self.tools = page.get_by_role("navigation", name="Tools")
        self.main = page.get_by_role("main")
        # The tools opened before stay in the page, hidden.
        self.footer = page.locator("footer:visible")
        self.toolbar = page.locator("[data-region=toolbar]:visible")
        self.panel = page.locator("aside:visible")
        self.grid = page.locator("[role=grid]:visible")
        self.dialog = page.get_by_role("dialog")

    def open(self) -> None:
        self.page.get_by_placeholder("Folder path").fill(str(self.folder))
        self.page.keyboard.press("Enter")
        expect(self.row("IBMPlexSans-Bold.ttf")).to_be_visible()
        # The panel and the count of the problems come after the table.
        expect(self.panel.get_by_role("heading", level=2)).to_be_visible()
        expect(self.command("1 with problems")).to_be_visible()

    def go(self, tool: str, tab: str | None = None) -> None:
        # Exact, but for the count of problems after Check.
        self.tools.get_by_role("button", name=re.compile(rf"^{re.escape(tool)}( \d+)?$")).click()
        if tab is None:
            return
        tabs = self.page.get_by_role("navigation", name=f"{tool} pages")
        button = tabs.get_by_role("button", name=re.compile(rf"^{re.escape(tab)}"))
        if button.count():
            button.click()
        else:  # The tabs that don't fit are in a menu.
            tabs.get_by_role("button", name="More pages").click()
            self.page.get_by_role("menuitemradio", name=tab).or_(
                self.page.get_by_role("menuitem", name=tab)
            ).click()

    def row(self, file: str) -> Locator:
        return self.grid.get_by_role("row").filter(
            has=self.page.get_by_role("rowheader", name=file)
        )

    def command(self, name: str | re.Pattern[str]) -> Locator:
        """A button of the footer: what the tool does."""
        return self.footer.get_by_role("button", name=name)

    def close_folder(self) -> None:
        self.page.get_by_role("button", name="Close folder", exact=True).click()

    def type_x_height(self, old: str, new: str) -> None:
        """In Metrics, Heights and widths: the x-height of IBM Plex Sans, the font shown."""
        self.go("Metrics", "Heights and widths")
        self.panel.get_by_role("button", name=old, exact=True).click()
        # On a busy computer the keys could come before the field.
        expect(self.panel.locator("input:focus")).to_have_value(old)
        self.page.keyboard.press("ControlOrMeta+a")
        self.page.keyboard.type(new)
        self.page.keyboard.press("Enter")
        expect(self.command("1 value changed in 1 font")).to_be_visible()

    def has_keyboard(self) -> bool:
        """Whether something has the keyboard: not the page as a whole."""
        return self.page.evaluate("document.activeElement !== document.body")


@pytest.fixture
def started(browser: Browser, fonts_folder: Path) -> Iterator[App]:
    """The start screen. At the end, no error of the page may have been left unseen."""
    api = Api()
    server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(api))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    context = browser.new_context(viewport={"width": 1280, "height": 760})
    page = context.new_page()
    page.set_default_timeout(10_000)
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(f"http://127.0.0.1:{server.server_port}")
    yield App(page, api, fonts_folder)
    context.close()
    server.shutdown()
    server.server_close()
    api.close()
    assert not errors, errors


@pytest.fixture
def app(started: App) -> App:
    """The folder of the fonts, open."""
    started.open()
    return started
