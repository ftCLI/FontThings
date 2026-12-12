"""The start page: what FontThings is and which tools it has."""

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QLabel, QVBoxLayout, QWidget

from fontthings import __version__
from fontthings.app.registry import ToolSpec, register


class WelcomePage(QWidget):
    """A short description of the app and its version."""

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        title = QLabel("FontThings")
        title.setObjectName("welcomeTitle")
        font = title.font()
        font.setPointSizeF(font.pointSizeF() * 2)
        font.setBold(True)
        title.setFont(font)
        text = QLabel(
            "The font tools of ftCLI in one window. Pick a tool in the sidebar.\n\n"
            f"Version {__version__}"
        )
        text.setWordWrap(True)
        layout = QVBoxLayout(self)
        layout.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(title, alignment=Qt.AlignmentFlag.AlignHCenter)
        layout.addWidget(text, alignment=Qt.AlignmentFlag.AlignHCenter)


SPEC = register(ToolSpec(id="welcome", title="Welcome", factory=WelcomePage, icon="home"))
