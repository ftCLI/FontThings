import threading
import time

from font_things import jobs
from font_things.jobs import Job


def test_job_runs_every_item() -> None:
    seen: list[Job] = []
    job = Job("test", [1, 2, 3], lambda n: {"n": n * 2}, seen.append).start()
    job.wait(5)
    assert job.finished and [r["n"] for r in job.results] == [2, 4, 6]
    assert seen == [job]
    assert job.progress() == {
        "kind": "test",
        "done": 3,
        "total": 3,
        "running": False,
        "cancelled": False,
        "paused": False,
        "current": "",
        "step": "",
    }


def test_job_cancel() -> None:
    gate = threading.Event()

    def work(n: int) -> dict:
        gate.wait(5)
        return {"n": n}

    job = Job("test", list(range(10)), work).start()
    job.cancel()
    gate.set()
    job.wait(5)
    assert job.finished and job.cancelled and len(job.results) <= 1


def test_running_until_on_done_returns() -> None:
    states: list[bool] = []
    job = Job("test", [1], lambda n: {}, lambda j: states.append(j.finished)).start()
    job.wait(5)
    assert states == [False] and job.finished


def test_job_pause_and_resume() -> None:
    gate = threading.Event()
    started = threading.Event()

    def work(n: int) -> dict:
        started.set()
        gate.wait(5)
        return {"n": n}

    job = Job("test", [1, 2, 3], work).start()
    started.wait(5)
    job.pause()
    gate.set()
    # The item being worked on is finished; the next one waits.
    for _ in range(100):
        if job.results:
            break
        threading.Event().wait(0.01)
    threading.Event().wait(0.1)
    assert len(job.results) == 1 and job.paused and job.progress()["running"]
    job.pause(False)
    job.wait(5)
    assert job.finished and len(job.results) == 3 and not job.paused


def test_cancel_a_paused_job() -> None:
    job = Job("test", [1, 2], lambda n: {"n": n})
    job.pause()
    job.start()
    job.cancel()
    job.wait(5)
    assert job.finished and job.results == []


def test_progress_names_the_item_and_its_step() -> None:
    seen: list[dict[str, object]] = []
    holder: list[Job] = []

    def work(item: str) -> dict[str, object]:
        jobs.step(f"Working on {item}…")
        seen.append(holder[0].progress())
        return {}

    job = Job("test", ["a.ttf", "b.otf"], work, name=lambda item: item.upper())
    holder.append(job)
    job.start().wait(5)
    assert [(p["current"], p["step"]) for p in seen] == [
        ("A.TTF", "Working on a.ttf…"),
        ("B.OTF", "Working on b.otf…"),
    ]
    assert job.progress()["current"] == job.progress()["step"] == ""


def test_step_outside_a_job_does_nothing() -> None:
    jobs.step("Nothing…")


def test_some_at_once_keep_the_order_of_the_items() -> None:
    both = threading.Barrier(2, timeout=5)

    def work(n: int) -> dict[str, int]:
        # Passed only by two at once; the first one ends last.
        both.wait()
        time.sleep(0.05 if n == 0 else 0)
        return {"n": n}

    job = Job("test", [0, 1, 2, 3], work, together=2).start()
    job.wait(5)
    assert [r["n"] for r in job.results] == [0, 1, 2, 3]
