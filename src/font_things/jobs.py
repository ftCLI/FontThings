"""
Work that takes a while (checking or fixing every font of a folder) runs in a thread, one font at a
time, or some at once where each goes in a process of its own (:mod:`font_things.apart`); the page
asks for its progress and its results while it runs, and can pause or cancel it.
"""

import threading
from collections.abc import Callable
from typing import Any, Protocol

Json = dict[str, Any]


class _Hears(Protocol):
    def tell(self, text: str) -> None: ...


#: The job whose thread this is: :func:`step` tells it what the work is doing.
_local = threading.local()


def step(text: str) -> None:
    """
    Say what the work on the current item is doing now ("Subroutinizing…"), for the progress of
    the job that runs it; outside a job it does nothing.
    """
    job = getattr(_local, "job", None)
    if job is not None:
        job.tell(text)


def speak_to(hears: _Hears) -> None:
    """What :func:`step` says in this thread goes to ``hears``."""
    _local.job = hears


class Job:
    """
    ``work(item)`` called on each item in a thread; its results are kept by item index.

    ``on_done(job)`` is called in the thread when the last item is done or the job is cancelled;
    the job counts as running until it returns, so that work it starts (a new job) is seen
    without a gap. ``together`` items are worked on at once; the results are in the order of the
    items when the job is done.
    """

    def __init__(
        self,
        kind: str,
        items: list[Any],
        work: Callable[[Any], Json],
        on_done: Callable[["Job"], None] | None = None,
        name: Callable[[Any], str] | None = None,
        together: int = 1,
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
        #: The items being worked on, by thread: their names, and what the work is doing on them.
        self._now: dict[int, tuple[str, str]] = {}
        self._together = max(1, min(together, len(items)))
        self._next = 0
        self._order: list[int] = []
        self._lock = threading.Lock()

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

    def tell(self, text: str) -> None:
        """What the work on the item of this thread is doing (see :func:`step`)."""
        me = threading.get_ident()
        self._now[me] = (self._now.get(me, ("", ""))[0], text)

    def _work_on(self) -> None:
        """The items left, one after another, until none is left or the job is cancelled."""
        speak_to(self)
        me = threading.get_ident()
        try:
            while True:
                self._go.wait()
                with self._lock:
                    if self._cancel.is_set() or self._next >= len(self.items):
                        return
                    k, self._next = self._next, self._next + 1
                item = self.items[k]
                self._now[me] = (self._name(item) if self._name is not None else "", "")
                result = self._work(item)
                with self._lock:
                    self.results.append(result)
                    self._order.append(k)
        finally:
            self._now.pop(me, None)

    def _run(self) -> None:
        others = [
            threading.Thread(target=self._work_on, name=f"job-{self.kind}", daemon=True)
            for _ in range(self._together - 1)
        ]
        try:
            for thread in others:
                thread.start()
            self._work_on()
        finally:
            for thread in others:
                thread.join()
            done = zip(self._order, self.results, strict=True)
            self.results = [result for _, result in sorted(done, key=lambda d: d[0])]
            try:
                if self._on_done is not None:
                    self._on_done(self)
            finally:
                self.finished = True

    def progress(self) -> Json:
        # The one begun first, of those being worked on.
        current, doing = next(iter(list(self._now.values())), ("", ""))
        return {
            "kind": self.kind,
            "done": len(self.results),
            "total": len(self.items),
            "running": not self.finished,
            "cancelled": self.cancelled,
            "paused": self.paused,
            "current": "" if self.paused else current,
            "step": "" if self.paused else doing,
        }
