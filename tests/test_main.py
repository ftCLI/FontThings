import sys
import threading
import types
from collections.abc import Callable
from pathlib import Path

import pytest

from font_things import __main__ as main_module
from font_things.api import Api


@pytest.fixture(autouse=True)
def _no_message_box(monkeypatch: pytest.MonkeyPatch) -> None:
    """On Windows, fail() would open a message box and wait for a click."""
    monkeypatch.setattr(main_module.sys, "platform", "linux")


def test_not_a_folder(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert main_module.main([str(tmp_path / "missing")]) == 2
    assert "Not a folder" in capsys.readouterr().err


def test_interface_not_built(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(main_module, "WEB", tmp_path)
    assert main_module.main([]) == 1
    assert "npm run build" in capsys.readouterr().err


def test_browser_mode(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / "index.html").write_text("<html></html>", encoding="utf-8")
    monkeypatch.setattr(main_module, "WEB", tmp_path)
    served: list[int] = []
    monkeypatch.setattr(main_module, "serve", lambda api, port: served.append(port))
    assert main_module.main(["--browser", "--port", "9999"]) == 0
    assert served == [9999]


def test_window_errors_are_reported(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    (tmp_path / "index.html").write_text("<html></html>", encoding="utf-8")
    monkeypatch.setattr(main_module, "WEB", tmp_path)

    def broken(api: object) -> int:
        raise RuntimeError("no WebView2")

    monkeypatch.setattr(main_module, "_run_window", broken)
    assert main_module.main([]) == 1
    assert "RuntimeError: no WebView2" in capsys.readouterr().err


def test_the_window_asks_before_closing_with_edits_that_wait(
    fonts_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The closing event of the window: let it close, or keep it open and ask the page."""
    asked = threading.Event()

    class Closing:
        def __init__(self) -> None:
            self.handlers: list[object] = []

        def __iadd__(self, handler: object) -> "Closing":
            self.handlers.append(handler)
            return self

    class Window:
        def __init__(self) -> None:
            self.events = types.SimpleNamespace(closing=Closing(), closed=Closing())
            self.scripts: list[str] = []
            self.destroyed = False

        def evaluate_js(self, script: str) -> None:
            self.scripts.append(script)
            asked.set()

        def destroy(self) -> None:
            self.destroyed = True

    window = Window()
    fake = types.SimpleNamespace(create_window=lambda *a, **k: window, start=lambda: None)
    monkeypatch.setitem(sys.modules, "webview", fake)
    api = Api(str(fonts_folder))
    api.initial()
    assert main_module._run_window(api) == 0
    (on_closing,) = window.events.closing.handlers
    assert callable(on_closing)

    assert on_closing() is True and not window.scripts
    api.info_edit("OS/2", [0], "os2.weight", 300)
    assert on_closing() is False
    assert asked.wait(5) and window.scripts == [main_module.ASK_TO_QUIT]
    api.quit_asked()
    api.quit()
    assert window.destroyed and on_closing() is True


def test_stemhist_has_a_window_of_its_own(
    fonts_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """FontThings opens it once, and brings it to the front after."""

    class Event:
        def __init__(self) -> None:
            self.handlers: list[Callable[[], object]] = []

        def __iadd__(self, handler: Callable[[], object]) -> "Event":
            self.handlers.append(handler)
            return self

    class Window:
        def __init__(self, title: str) -> None:
            self.title = title
            self.events = types.SimpleNamespace(closing=Event(), closed=Event())
            self.did: list[str] = []

        def evaluate_js(self, script: str) -> None:
            self.did.append(script)

        def restore(self) -> None:
            self.did.append("restore")

        def show(self) -> None:
            self.did.append("show")

        def destroy(self) -> None:
            self.did.append("destroy")

    windows: list[Window] = []

    def create_window(title: str, **_: object) -> Window:
        windows.append(Window(title))
        return windows[-1]

    fake = types.SimpleNamespace(create_window=create_window, start=lambda: None)
    monkeypatch.setitem(sys.modules, "webview", fake)
    api = Api(str(fonts_folder))
    api.initial()
    assert main_module._run_window(api) == 0
    assert api.open_stemhist() == {"url": None}
    assert [w.title for w in windows] == ["FontThings", "OTF Stemhist"]
    api.open_stemhist()
    assert len(windows) == 2
    assert windows[1].did == ["restore", "show", main_module.ASK_TO_SHOW]
    for closed in windows[1].events.closed.handlers:
        closed()
    api.open_stemhist()
    assert len(windows) == 3
    assert api._stemhist is not None
    # Variable fonts has one too, next to it.
    assert api.open_variable() == {"url": None}
    assert windows[3].title == "Variable fonts"
    for closed in windows[3].events.closed.handlers:
        closed()
    assert api._variable is None and api._stemhist is not None


@pytest.mark.parametrize(
    "command, page", [("stemhist", "stemhist.html"), ("variable", "variable.html")]
)
def test_a_window_alone(
    command: str, page: str, fonts_folder: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / page).write_text("<html></html>", encoding="utf-8")
    monkeypatch.setattr(main_module, "WEB", tmp_path)
    run = getattr(main_module, command)
    assert run([str(tmp_path / "missing.otf")]) == 2
    served: list[object] = []
    monkeypatch.setattr(main_module, "serve", lambda *args: served.append(args[2]))
    assert run([str(fonts_folder), "--browser"]) == 0
    assert served == [page]
