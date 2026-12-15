from pathlib import Path

import pytest

from font_things import __main__ as main_module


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
