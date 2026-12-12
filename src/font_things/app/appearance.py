"""Look of the app: bundled fonts, base style, light/dark palette and tooltips.

Everything here sets up Qt only; the colors and the style sheet live in
``font_things.widgets.styles`` so that tools and widgets share them.
"""

import ctypes
import logging
import sys
from pathlib import Path

from PySide6.QtCore import Qt
from PySide6.QtGui import QFont, QFontDatabase
from PySide6.QtWidgets import QApplication, QStyleFactory, QWidget

from font_things.widgets.app_style import AppStyle
from font_things.widgets.styles import (
    MONO_FONT_FAMILY,
    UI_FONT_FAMILY,
    set_mono_family,
    set_palette,
    stylesheet,
    ui_font,
)
from font_things.widgets.theme import follow_system_color_scheme, palette_for
from font_things.widgets.tooltips import install_tooltip_theme

FONTS = Path(__file__).parent.parent / "assets" / "fonts"
WINDOWS_APP_ID = "ftCLI.FontThings"

logger = logging.getLogger(__name__)


def _load_fonts(folder: Path, files: tuple[str, ...], family: str) -> bool:
    """Register the bundled font files; False if any of them is missing or unusable."""
    for name in files:
        font_id = QFontDatabase.addApplicationFont(str(folder / name))
        if font_id < 0 or family not in QFontDatabase.applicationFontFamilies(font_id):
            logger.warning("Could not load font %s; using the system font", folder / name)
            return False
    return True


def app_font() -> QFont:
    """Inter Medium with the UI features, or the system font if Inter cannot be loaded."""
    styles = ("Regular", "Medium", "SemiBold", "Bold")
    files = tuple(f"Inter-{style}.ttf" for style in styles)
    if not _load_fonts(FONTS / "inter", files, UI_FONT_FAMILY):
        return QFontDatabase.systemFont(QFontDatabase.SystemFont.GeneralFont)
    font = ui_font(QFontDatabase.systemFont(QFontDatabase.SystemFont.GeneralFont))
    font.setWeight(QFont.Weight.Medium)
    return font


def mono_family() -> str:
    """JetBrains Mono, or the system fixed font if it cannot be loaded."""
    files = ("JetBrainsMono-Regular.ttf", "JetBrainsMono-Medium.ttf")
    if _load_fonts(FONTS / "jetbrains_mono", files, MONO_FONT_FAMILY):
        return MONO_FONT_FAMILY
    return QFontDatabase.systemFont(QFontDatabase.SystemFont.FixedFont).family()


def set_windows_app_id() -> None:
    """Group the windows under FontThings in the Windows taskbar (no-op elsewhere)."""
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(WINDOWS_APP_ID)
    except (AttributeError, OSError) as error:
        logger.warning("Could not set the Windows application id: %s", error)


def setup_application(app: QApplication) -> None:
    """Style, fonts, palette and tooltips; call before building any window."""
    # The combo roll-out animation paints an opaque copy of the rounded popup.
    app.setEffectEnabled(Qt.UIEffect.UI_AnimateCombo, False)
    app.setStyle(AppStyle(QStyleFactory.create("Fusion")))
    app.setFont(app_font())
    set_mono_family(mono_family())
    set_palette(palette_for(app.styleHints().colorScheme()))
    install_tooltip_theme(app)


def style_window(app: QApplication, window: QWidget) -> None:
    """Apply the style sheet to ``window`` and keep it in step with the system scheme."""
    window.setStyleSheet(stylesheet())
    follow_system_color_scheme(app, window)
