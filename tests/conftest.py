import gc
import os
from collections.abc import Callable, Iterator

import pytest

# Qt runs without a display in tests and in CI.
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from PySide6.QtCore import QEvent, QEventLoop, QTimer  # noqa: E402
from PySide6.QtWidgets import QApplication  # noqa: E402


@pytest.fixture(scope="session")
def qapp() -> QApplication:
    existing = QApplication.instance()
    app = existing if isinstance(existing, QApplication) else QApplication([])
    # Same neutral base style as the real application entry point.
    app.setStyle("Fusion")
    return app


@pytest.fixture(autouse=True)
def _light_palette() -> Iterator[None]:
    """Each test ends in the light theme, even one that failed after switching to dark."""
    yield
    from font_things.widgets import theme
    from font_things.widgets.styles import LIGHT

    theme.apply_palette(LIGHT, None)


@pytest.fixture(autouse=True)
def _destroy_qt_widgets() -> Iterator[None]:
    """Close and delete every top-level widget after each test, in the GUI thread.

    Left to the garbage collector, widgets would be destroyed in an arbitrary order and
    possibly in another thread, which crashes on macOS.
    """
    yield
    if QApplication.instance() is None:
        return
    for widget in QApplication.topLevelWidgets():
        widget.close()
        widget.deleteLater()
    QApplication.sendPostedEvents(None, QEvent.Type.DeferredDelete)
    QApplication.processEvents()
    gc.collect()


@pytest.fixture
def app_font(qapp: QApplication) -> Iterator[None]:
    """The application's real fonts (Inter UI, JetBrains Mono), as main() sets them."""
    from font_things.app.appearance import app_font as load_app_font
    from font_things.app.appearance import mono_family

    original = qapp.font()
    qapp.setFont(load_app_font())
    mono_family()  # registers JetBrains Mono
    yield
    qapp.setFont(original)


@pytest.fixture
def qtbot_wait(qapp: QApplication) -> Callable[[Callable[[], bool], float], None]:
    """Run the event loop until ``condition()`` is true (TimeoutError after ``timeout`` s)."""

    def wait(condition: Callable[[], bool], timeout: float = 20.0) -> None:
        loop = QEventLoop()
        poll = QTimer()
        poll.setInterval(10)
        poll.timeout.connect(lambda: loop.quit() if condition() else None)
        QTimer.singleShot(int(timeout * 1000), loop.quit)
        poll.start()
        if not condition():
            loop.exec()
        poll.stop()
        if not condition():
            raise TimeoutError("Condition not met in time")

    return wait
