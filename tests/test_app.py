from collections.abc import Iterator

import pytest
from PySide6.QtWidgets import QLabel, QWidget
from pytestqt.qtbot import QtBot

from font_things import __main__ as entry
from font_things.app import registry
from font_things.app.main_window import SIDEBAR_COLLAPSED_WIDTH, SIDEBAR_WIDTH, MainWindow


@pytest.fixture
def two_tools() -> Iterator[list[registry.ToolSpec]]:
    built: list[str] = []

    def factory(name: str) -> QWidget:
        built.append(name)
        return QLabel(name)

    specs = [
        registry.register(registry.ToolSpec("t-one", "One", lambda: factory("one"))),
        registry.register(registry.ToolSpec("t-two", "Two", lambda: factory("two"))),
        registry.register(registry.ToolSpec("t-hidden", "Hidden", QWidget, hidden=True)),
    ]
    yield specs
    for spec in specs:
        registry.unregister(spec.id)


def test_registry_ids_are_unique(two_tools: list[registry.ToolSpec]) -> None:
    with pytest.raises(ValueError):
        registry.register(registry.ToolSpec("t-one", "Again", QWidget))


def test_hidden_tools_need_the_environment_variable(
    two_tools: list[registry.ToolSpec], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(registry.SHOW_HIDDEN_ENV, raising=False)
    assert "t-hidden" not in {spec.id for spec in registry.tools()}
    monkeypatch.setenv(registry.SHOW_HIDDEN_ENV, "1")
    assert "t-hidden" in {spec.id for spec in registry.tools()}
    monkeypatch.setenv(registry.SHOW_HIDDEN_ENV, "0")
    assert "t-hidden" not in {spec.id for spec in registry.tools()}


def test_main_window_builds_tools_lazily(qtbot: QtBot, two_tools: list[registry.ToolSpec]) -> None:
    window = MainWindow(two_tools[:2])
    qtbot.addWidget(window)

    # The first tool is open at start; the second is built only when opened.
    assert window.current_tool == "t-one"
    assert window.page("t-two") is None
    page = window.open_tool("t-two")
    assert isinstance(page, QLabel) and page.text() == "two"
    assert window.current_tool == "t-two"
    assert window.windowTitle() == "Two · FontThings"
    # Opening it again reuses the widget.
    assert window.open_tool("t-two") is page

    # Selecting in the sidebar opens the tool.
    window.sidebar.select("t-one")
    assert window.current_tool == "t-one"


def test_sidebar_collapses(qtbot: QtBot, two_tools: list[registry.ToolSpec]) -> None:
    window = MainWindow(two_tools[:2])
    qtbot.addWidget(window)
    window.show()

    window.sidebar.toggle_button.click()
    assert window.sidebar.collapsed
    assert window.sidebar.width() == SIDEBAR_COLLAPSED_WIDTH
    assert not window.sidebar.list.isVisible()
    window.sidebar.toggle_button.click()
    assert not window.sidebar.collapsed
    assert window.sidebar.width() == SIDEBAR_WIDTH


def test_list_tools(capsys: pytest.CaptureFixture[str]) -> None:
    assert entry.main(["--list-tools"]) == 0
    assert "welcome\tWelcome" in capsys.readouterr().out


def test_unknown_tool(capsys: pytest.CaptureFixture[str]) -> None:
    assert entry.main(["--tool", "nope"]) == 2
    assert "unknown tool 'nope'" in capsys.readouterr().err


def test_welcome_tool_opens(qtbot: QtBot) -> None:
    entry.load_tools()
    window = MainWindow()
    qtbot.addWidget(window)
    assert window.current_tool == "welcome"
