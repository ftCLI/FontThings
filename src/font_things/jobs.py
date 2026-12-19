"""
Work that takes a while (checking or fixing every font of a folder) runs in a thread, one font at a
time; the page asks for its progress and its results while it runs, and can pause or cancel it.
"""

import threading
from collections.abc import Callable
from typing import Any

Json = dict[str, Any]

#: The job whose thread this is: :func:`step` tells it what the work is doing.
_local = threading.local()


def step(text: str) -> None:
    """
    Say what the work on the current item is doing now ("Subroutinizing…"), for the progress of
    the job that runs it; outside a job it does nothing.
    """
    job = getattr(_local, "job", None)
    if job is not None:
        job.step = text


class Job:
    """
    ``work(item)`` called on each item in a thread; its results are kept by item index.

    ``on_done(job)`` is called in the thread when the last item is done or the job is cancelled;
    the job counts as running until it returns, so that work it starts (a new job) is seen
    without a gap.
    """

    def __init__(
        self,
        kind: str,
        items: list[Any],
        work: Callable[[Any], Json],
        on_done: Callable[["Job"], None] | None = None,
        name: Callable[[Any], str] | None = None,
    ) -> None:
        self.kind = kind
        self.items = items
        self.results: list[Json] = []
        self._work = work
        self._on_done = on_done
        self._cancel = threading.Event()
        # Set while the job may go on to the next item: cleared by pause.
        self._go = threading.Event()
        self._go.set()
        self._thread = threading.Thread(target=self._run, name=f"job-{kind}", daemon=True)
        self.finished = False
        #: ``name(item)``: how the progress names the item being worked on (a font's file).
        self._name = name
        #: The item being worked on, and what the work on it is doing (see :func:`step`).
        self.current = ""
        self.step = ""

    def start(self) -> "Job":
        self._thread.start()
        return self

    def cancel(self) -> None:
        self._cancel.set()
        # A paused job ends at once: it waits for nothing.
        self._go.set()

    def pause(self, paused: bool = True) -> None:
        """Stop after the item being worked on, until resumed (``paused=False``)."""
        if paused:
            self._go.clear()
        else:
            self._go.set()

    @property
    def paused(self) -> bool:
        return not self._go.is_set() and not self.finished

    @property
    def cancelled(self) -> bool:
        return self._cancel.is_set()

    def wait(self, timeout: float | None = None) -> None:
        self._thread.join(timeout)

    def _run(self) -> None:
        _local.job = self
        try:
            for item in self.items:
                self._go.wait()
                if self._cancel.is_set():
                    break
                self.current = self._name(item) if self._name is not None else ""
                self.step = ""
                self.results.append(self._work(item))
        finally:
            self.current = self.step = ""
            _local.job = None
            try:
                if self._on_done is not None:
                    self._on_done(self)
            finally:
                self.finished = True

    def progress(self) -> Json:
        return {
            "kind": self.kind,
            "done": len(self.results),
            "total": len(self.items),
            "running": not self.finished,
            "cancelled": self.cancelled,
            "paused": self.paused,
            "current": "" if self.paused else self.current,
            "step": "" if self.paused else self.step,
        }
