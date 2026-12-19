"""
The command line tools that the lib runs, in a window app: on Windows, every program started by
the app (``tx`` of cffsubr and of checkoutlinesufo, ``sfntedit``, ``ttfautohint``) would open a
console window for a moment, as the app has none. :func:`hide_console_windows` starts them
without one.
"""

import subprocess  # nosec B404
import sys
from typing import Any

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
