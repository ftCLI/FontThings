import threading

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
