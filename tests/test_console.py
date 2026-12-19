import subprocess

from font_things import console


def test_hide_console_windows(monkeypatch) -> None:
    monkeypatch.setattr(subprocess, "Popen", subprocess.Popen)
    assert console.hide_console_windows("linux") is False
    assert not getattr(subprocess.Popen, "_font_things", False)
    seen = {}

    class Fake:
        def __init__(self, *args, **kwargs) -> None:
            seen.update(kwargs)

    monkeypatch.setattr(subprocess, "Popen", Fake)
    assert console.hide_console_windows("win32") is True
    # Once is enough.
    assert console.hide_console_windows("win32") is False
    subprocess.Popen(["tx"])
    assert seen["creationflags"] == console.CREATE_NO_WINDOW
    subprocess.Popen(["tx"], creationflags=0x200)
    assert seen["creationflags"] == 0x200
