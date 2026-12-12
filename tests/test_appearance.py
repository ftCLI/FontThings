"""App setup: bundled fonts, palette, style sheet on the main window."""

import pytest
from PySide6.QtCore import Qt
from PySide6.QtGui import QFontDatabase
from PySide6.QtWidgets import QApplication
from pytestqt.qtbot import QtBot

from font_things.app import appearance
from font_things.app.main_window import MainWindow
from font_things.widgets import styles, theme


def test_bundled_fonts_load(qapp: QApplication) -> None:
    font = appearance.app_font()
    assert font.family() == styles.UI_FONT_FAMILY
    assert appearance.mono_family() == styles.MONO_FONT_FAMILY


def test_missing_fonts_fall_back_to_the_system_fonts(
    qapp: QApplication, tmp_path: object, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(appearance, "FONTS", tmp_path)
    general = QFontDatabase.systemFont(QFontDatabase.SystemFont.GeneralFont)
    fixed = QFontDatabase.systemFont(QFontDatabase.SystemFont.FixedFont)
    assert appearance.app_font().family() == general.family()
    assert appearance.mono_family() == fixed.family()


def test_windows_app_id_is_a_no_op_elsewhere(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(appearance.sys, "platform", "linux")
    appearance.set_windows_app_id()


def test_setup_styles_the_window_and_follows_the_scheme(qtbot: QtBot, qapp: QApplication) -> None:
    original_font = qapp.font()
    original_style = qapp.style().name()
    try:
        appearance.setup_application(qapp)
        window = MainWindow([])
        qtbot.addWidget(window)
        appearance.style_window(qapp, window)
        assert window.styleSheet() == styles.stylesheet()
        assert "QWidget#sidebar" in window.styleSheet()
        theme.apply_palette(theme.palette_for(Qt.ColorScheme.Dark), window)
        assert styles.colors() is styles.DARK
        assert window.styleSheet() == styles.build_stylesheet(styles.DARK)
    finally:
        qapp.setFont(original_font)
        qapp.setStyle(original_style)
