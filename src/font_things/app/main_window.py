"""The main window: a collapsible sidebar with the tools, and the open tool on the right."""

from PySide6.QtCore import QSize, Qt, Signal
from PySide6.QtWidgets import (
    QHBoxLayout,
    QListWidget,
    QListWidgetItem,
    QMainWindow,
    QStackedWidget,
    QToolButton,
    QVBoxLayout,
    QWidget,
)

from font_things.app import registry
from font_things.widgets.icons import material_icon

SIDEBAR_WIDTH = 200
SIDEBAR_COLLAPSED_WIDTH = 48


class Sidebar(QWidget):
    """The list of the tools, with a button that collapses it to a narrow strip."""

    tool_selected = Signal(str)

    def __init__(self, tools: list[registry.ToolSpec], parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("sidebar")
        # A plain QWidget paints a style sheet background only with this attribute.
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        self._collapsed = False
        self.toggle_button = QToolButton()
        self.toggle_button.setObjectName("sidebarToggle")
        self.toggle_button.setIcon(material_icon("menu_open", "text_muted"))
        self.toggle_button.setToolTip("Collapse the sidebar")
        self.toggle_button.clicked.connect(self.toggle)
        self.list = QListWidget()
        self.list.setObjectName("toolList")
        self.list.setIconSize(QSize(20, 20))
        for spec in tools:
            item = QListWidgetItem(spec.title)
            item.setData(Qt.ItemDataRole.UserRole, spec.id)
            item.setToolTip(spec.description or spec.title)
            if spec.icon:
                item.setIcon(material_icon(spec.icon, "text_secondary", 20))
            self.list.addItem(item)
        self.list.currentItemChanged.connect(self._on_current_changed)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(4, 4, 4, 4)
        layout.addWidget(self.toggle_button, alignment=Qt.AlignmentFlag.AlignLeft)
        layout.addWidget(self.list)
        self.setFixedWidth(SIDEBAR_WIDTH)

    @property
    def collapsed(self) -> bool:
        return self._collapsed

    def set_collapsed(self, collapsed: bool) -> None:
        """Collapse the sidebar to a narrow strip, or expand it."""
        self._collapsed = collapsed
        self.list.setVisible(not collapsed)
        icon = "menu" if collapsed else "menu_open"
        self.toggle_button.setIcon(material_icon(icon, "text_muted"))
        self.toggle_button.setToolTip("Expand the sidebar" if collapsed else "Collapse the sidebar")
        self.setFixedWidth(SIDEBAR_COLLAPSED_WIDTH if collapsed else SIDEBAR_WIDTH)

    def toggle(self) -> None:
        self.set_collapsed(not self._collapsed)

    def select(self, tool_id: str) -> None:
        for row in range(self.list.count()):
            item = self.list.item(row)
            if item.data(Qt.ItemDataRole.UserRole) == tool_id:
                self.list.setCurrentItem(item)
                return
        raise KeyError(tool_id)

    def _on_current_changed(self, current: QListWidgetItem | None, _: object) -> None:
        if current is not None:
            self.tool_selected.emit(current.data(Qt.ItemDataRole.UserRole))


class MainWindow(QMainWindow):
    """The app window. Each tool's widget is built the first time the tool is opened."""

    def __init__(self, tools: list[registry.ToolSpec] | None = None) -> None:
        super().__init__()
        self.setWindowTitle("FontThings")
        self.resize(1100, 720)
        self._tools = {spec.id: spec for spec in (tools if tools is not None else registry.tools())}
        self._pages: dict[str, QWidget] = {}
        self.sidebar = Sidebar(list(self._tools.values()))
        self.stack = QStackedWidget()
        central = QWidget()
        layout = QHBoxLayout(central)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)
        layout.addWidget(self.sidebar)
        layout.addWidget(self.stack, stretch=1)
        self.setCentralWidget(central)
        self.sidebar.tool_selected.connect(self.open_tool)
        if self._tools:
            self.sidebar.select(next(iter(self._tools)))

    @property
    def current_tool(self) -> str | None:
        page = self.stack.currentWidget()
        for tool_id, widget in self._pages.items():
            if widget is page:
                return tool_id
        return None

    def page(self, tool_id: str) -> QWidget | None:
        """The widget of a tool, if it was already opened."""
        return self._pages.get(tool_id)

    def open_tool(self, tool_id: str) -> QWidget:
        """Show a tool, building its widget the first time."""
        spec = self._tools[tool_id]
        if tool_id not in self._pages:
            widget = spec.factory()
            self._pages[tool_id] = widget
            self.stack.addWidget(widget)
        widget = self._pages[tool_id]
        self.stack.setCurrentWidget(widget)
        self.setWindowTitle(f"{spec.title} · FontThings")
        if self.sidebar.list.currentItem() is None or (
            self.sidebar.list.currentItem().data(Qt.ItemDataRole.UserRole) != tool_id
        ):
            self.sidebar.select(tool_id)
        return widget
