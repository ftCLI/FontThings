from __future__ import annotations

import pytest
from PySide6.QtCore import Qt
from PySide6.QtGui import QImage

from font_things.widgets import theme
from font_things.widgets.icons import material_icon
from font_things.widgets.styles import DARK, LIGHT, resolve_color


def _glyph_color(icon_pixmap_image: QImage) -> str:
    for y in range(icon_pixmap_image.height()):
        for x in range(icon_pixmap_image.width()):
            color = icon_pixmap_image.pixelColor(x, y)
            if color.alpha() == 255:
                return color.name()
    raise AssertionError("no opaque pixel in the icon")


def test_palette_follows_the_system_scheme() -> None:
    assert theme.palette_for(Qt.ColorScheme.Dark) is DARK
    assert theme.palette_for(Qt.ColorScheme.Light) is LIGHT
    assert theme.palette_for(Qt.ColorScheme.Unknown) is LIGHT


def test_icon_tokens_are_checked_when_created() -> None:
    with pytest.raises(ValueError, match="not_a_token"):
        material_icon("check", "not_a_token")
    assert resolve_color("#123456") == "#123456"
