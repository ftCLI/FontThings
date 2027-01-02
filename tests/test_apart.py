"""The long work in processes of its own (the other tests keep it in theirs: ``conftest.py``)."""

import os
import signal
import subprocess
import sys
import textwrap
import time
from multiprocessing.context import SpawnProcess
from pathlib import Path

import pytest

from font_things import apart, jobs
from font_things.api import Api
from font_things.jobs import Job

REAL = apart.run


@pytest.fixture(autouse=True)
def in_processes(here: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(apart, "run", REAL)


def tell(text: str) -> int:
    jobs.step(text)
    time.sleep(0.3)
    return os.getpid()


def fail() -> None:
    raise ValueError("No H in the font")


def end() -> None:
    os.kill(os.getpid(), signal.SIGTERM)
    time.sleep(5)


def test_the_work_is_done_in_another_process_that_is_kept() -> None:
    first = apart.run(os.getpid)
    assert first != os.getpid()
    assert apart.run(os.getpid) == first
    with pytest.raises(ValueError, match="No H"):
        apart.run(fail)
    # What the work does shows in the progress of the job.
    job = Job("test", ["a"], lambda item: {"pid": apart.run(tell, f"Trying {item}…")})
    job.start()
    seen = set()
    while not job.finished:
        seen.add(job.progress()["step"])
        time.sleep(0.01)
    assert "Trying a…" in seen and job.results == [{"pid": first}]


def test_a_process_that_ends() -> None:
    with pytest.raises(apart.Ended):
        apart.run(end)
    # Another one takes its place, also of one that ended while it waited.
    pid = apart.run(os.getpid)
    os.kill(pid, signal.SIGTERM)
    assert apart.run(os.getpid) not in (pid, os.getpid())


def test_a_process_that_cannot_start(monkeypatch: pytest.MonkeyPatch) -> None:
    def refused() -> None:
        raise OSError("No more processes")

    monkeypatch.setattr(apart, "_idle", [])
    monkeypatch.setattr(apart, "_Worker", refused)
    assert apart.run(os.getpid) == os.getpid()


@pytest.mark.skipif(sys.platform == "win32", reason="no signal to ask if a process is there")
def test_the_processes_end_with_the_app(tmp_path: Path) -> None:
    script = tmp_path / "app.py"
    script.write_text(
        textwrap.dedent(
            """
            import os
            from font_things import apart
            if __name__ == "__main__":
                print(apart.run(os.getpid), flush=True)
                os._exit(0)
            """
        )
    )
    done = subprocess.run([sys.executable, str(script)], capture_output=True, text=True, timeout=60)
    pid = int(done.stdout)
    end = time.monotonic() + 10
    while time.monotonic() < end:
        try:
            os.kill(pid, 0)
        except OSError:
            return
        time.sleep(0.05)
    pytest.fail("the process is still there")


def test_a_fix_and_its_undo(fonts_folder: Path) -> None:
    api = Api()
    api.open(str(fonts_folder))
    before = {p.name: p.read_bytes() for p in fonts_folder.iterdir() if p.is_file()}
    ids = [f["id"] for f in api.snapshot()["folder"]["fonts"]]
    api.outlines_apply(["cmap.drop-mac", "font.sort-glyphs"], ids)
    while api.outlines_state()["job"]["running"]:
        time.sleep(0.01)
    report = api.outlines_state()["report"]
    assert report["saved"] and not report["failed"]
    assert [f["id"] for f in report["fonts"]] == ids
    assert before != {p.name: p.read_bytes() for p in fonts_folder.iterdir() if p.is_file()}
    api.outlines_undo()
    assert before == {p.name: p.read_bytes() for p in fonts_folder.iterdir() if p.is_file()}


def test_one_that_just_ended_is_not_taken_again(monkeypatch: pytest.MonkeyPatch) -> None:
    # As on Windows, where the process can look alive for a moment after its pipe is closed.
    monkeypatch.setattr(SpawnProcess, "is_alive", lambda self: True)
    with pytest.raises(apart.Ended):
        apart.run(end)
    assert apart.run(os.getpid) != os.getpid()
