"""
The command line tools that the lib runs, in a window app.

- On Windows, every program started by the app (``tx`` of cffsubr and of checkoutlinesufo,
  ``sfntedit``, ``ttfautohint``) would open a console window for a moment, as the app has none:
  :func:`hide_console_windows` starts them without one.
- What a tool run in the app's process prints (checkoutlinesufo prints what it finds) can be
  caught for the font being worked on: :func:`captured_output`, for the thread that calls it
  only, so that the log of each font gets its own lines.
"""

import io
import subprocess  # nosec B404
import sys
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any, TextIO

#: ``creationflags`` that keep a program from opening a console window on Windows.
CREATE_NO_WINDOW = 0x08000000


def hide_console_windows(platform: str = sys.platform) -> bool:
    """
    Start every program without a console window, unless the caller asks for other
    ``creationflags``. Only Windows opens such a window: elsewhere nothing changes. Returns whether
    the change was made (once is enough).
    """
    if platform != "win32" or getattr(subprocess.Popen, "_font_things", False):
        return False

    class Popen(subprocess.Popen):  # type: ignore[type-arg]
        _font_things = True

        def __init__(self, *args: Any, **kwargs: Any) -> None:
            if not kwargs.get("creationflags"):
                kwargs["creationflags"] = CREATE_NO_WINDOW
            super().__init__(*args, **kwargs)

    # subprocess.run, call and check_output look Popen up in the module when they are called.
    subprocess.Popen = Popen  # type: ignore[misc]
    return True


class _ThreadStream(io.TextIOBase):
    """``sys.stdout`` or ``sys.stderr``: what a thread that catches its output writes goes to it."""

    def __init__(self, original: TextIO | None) -> None:
        self.original = original
        self.buffers: dict[int, io.StringIO] = {}

    def write(self, text: str) -> int:
        buffer = self.buffers.get(threading.get_ident())
        if buffer is not None:
            return buffer.write(text)
        # A window app on Windows has no console: sys.stdout is None.
        if self.original is not None:
            return self.original.write(text)
        return len(text)

    def flush(self) -> None:
        if self.original is not None:
            self.original.flush()


_lock = threading.Lock()


def _stream(name: str) -> _ThreadStream:
    with _lock:
        stream = getattr(sys, name)
        if not isinstance(stream, _ThreadStream):
            stream = _ThreadStream(stream)
            setattr(sys, name, stream)
        return stream


@contextmanager
def captured_output() -> Iterator[io.StringIO]:
    """What this thread prints (stdout and stderr) in the block; other threads print as before."""
    buffer = io.StringIO()
    streams = [_stream("stdout"), _stream("stderr")]
    ident = threading.get_ident()
    for stream in streams:
        stream.buffers[ident] = buffer
    try:
        yield buffer
    finally:
        for stream in streams:
            stream.buffers.pop(ident, None)
