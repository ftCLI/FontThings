"""
Long work on a font in a process of its own.

Python runs one thread at a time: while a check works in a thread of the app, each call of the page
waits for its turn again and again, and the window stops for seconds. In another process the work
takes nothing from the window, and several fonts go at once.

The work is a function of a module, given and giving values that can be pickled. What it says with
:func:`jobs.step` reaches the job that asked for it.
"""

import contextlib
import multiprocessing
import os
import pickle
import threading
from collections.abc import Callable
from multiprocessing.connection import Connection
from typing import Any

from font_things import jobs
from font_things.console import hide_console_windows

#: How many fonts are worked on at once: one processor is left to the window, and each process
#: takes some 100 MB.
TOGETHER = max(1, min(3, (os.cpu_count() or 1) - 1))
#: A process with nothing to do ends after this time (seconds).
IDLE = 60.0
#: Work in this process, for the tests that don't look at the others: what goes there and back is
#: pickled all the same.
HERE = False

_lock = threading.Lock()
_idle: list["_Worker"] = []
#: Work that has to be done here goes one font at a time: some programs keep the font in classes.
_one = threading.Lock()


class Ended(RuntimeError):
    """The process ended with the work half done."""

    def __init__(self) -> None:
        super().__init__("The process that worked on the font ended before it was done")


class _Told:
    """In the process, the job that :func:`jobs.step` speaks to: it is in the app."""

    def __init__(self, app: Connection) -> None:
        self._app = app

    def tell(self, text: str) -> None:
        self._app.send(("step", text))


def _serve(app: Connection) -> None:
    """What a process does: one work after another, until the app ends or leaves it idle."""
    hide_console_windows()
    jobs.speak_to(_Told(app))
    with contextlib.suppress(EOFError, OSError):
        while app.poll(IDLE):
            work, args = app.recv()
            app.send(("started", None))
            try:
                answer = ("done", work(*args))
            except Exception as e:  # noqa: BLE001 - raised again in the app
                answer = ("failed", e)
            try:
                app.send(answer)
            except (pickle.PicklingError, TypeError, AttributeError) as e:
                app.send(("failed", RuntimeError(f"{e}: {answer[1]}")))


class _Worker:
    def __init__(self) -> None:
        # Spawned on every system: a fork of an app with threads can stop for ever.
        context = multiprocessing.get_context("spawn")
        self._here, there = context.Pipe()
        self._process = context.Process(target=_serve, args=(there,), daemon=True)
        self._process.start()
        # Only the process has the other end: when it ends, or the app does, the other one knows.
        there.close()

    def alive(self) -> bool:
        return self._process.is_alive()

    def run(self, work: Callable[..., Any], args: tuple[Any, ...]) -> tuple[bool, Any]:
        """Whether the work started, and what it gave."""
        started = False
        try:
            self._here.send((work, args))
            while True:
                what, value = self._here.recv()
                if what == "started":
                    started = True
                elif what == "step":
                    jobs.step(value)
                elif what == "failed":
                    raise value
                else:
                    return True, value
        except (EOFError, ConnectionError) as e:
            self._here.close()
            if started:
                raise Ended from e
            return False, None


def run[T](work: Callable[..., T], *args: Any) -> T:
    """``work(*args)`` in another process; here, if one can't be started."""
    if HERE:
        work, args = pickle.loads(pickle.dumps((work, args)))
        with _one:
            done: T = pickle.loads(pickle.dumps(work(*args)))
        return done
    while True:
        with _lock:
            worker = _idle.pop() if _idle else None
        if worker is not None and not worker.alive():
            continue
        fresh = worker is None
        try:
            worker = worker or _Worker()
        except OSError:
            break
        try:
            started, value = worker.run(work, args)
        finally:
            if worker.alive():
                with _lock:
                    _idle.append(worker)
        if started:
            result: T = value
            return result
        # An idle process that was just ending: another one. A new one that doesn't start: here.
        if fresh:
            break
    with _one:
        return work(*args)
