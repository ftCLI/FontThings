from pathlib import Path

from PySide6.QtCore import QRect, QSize
from PySide6.QtGui import (
    QColor,
    QIcon,
    QImage,
    QPainter,
    QPixmap,
)
from PySide6.QtWidgets import QApplication

from font_things.widgets.styles import UI_FONT_FAMILY, mono_family, stylesheet


def test_material_icon_renders_tinted_pixmaps(qapp: QApplication) -> None:
    from font_things.widgets.icons import SvgIconEngine, material_icon

    icon = material_icon("visibility", "#123456", 18, disabled_color="#abcdef")
    assert not icon.isNull()
    # Rendered from the SVG at the requested device pixel ratio, not scaled from 1x / 2x.
    for ratio in (1.0, 1.5, 2.0):
        pixmap = icon.pixmap(QSize(18, 18), ratio)
        assert pixmap.devicePixelRatio() == ratio
        assert pixmap.width() == round(18 * ratio)
    image = icon.pixmap(QSize(18, 18), 2.0).toImage()

    def opaque_colors(image: QImage) -> set[str]:
        return {
            image.pixelColor(x, y).name()
            for x in range(image.width())
            for y in range(image.height())
            if image.pixelColor(x, y).alpha() == 255
        }

    assert opaque_colors(image) == {"#123456"}
    disabled = icon.pixmap(QSize(18, 18), 2.0, QIcon.Mode.Disabled).toImage()
    assert opaque_colors(disabled) == {"#abcdef"}
    # Without a disabled color the glyph is faded, not recolored.
    plain = material_icon("visibility", "#123456")
    faded = plain.pixmap(QSize(18, 18), 1.0, QIcon.Mode.Disabled).toImage()
    assert max(faded.pixelColor(x, y).alpha() for x in range(18) for y in range(18)) < 255
    # paint() honors the target device's ratio; pixmaps are cached.
    target = QImage(36, 36, QImage.Format.Format_ARGB32_Premultiplied)
    target.setDevicePixelRatio(2.0)
    target.fill(0)
    painter = QPainter(target)
    icon.paint(painter, QRect(0, 0, 18, 18))
    painter.end()
    assert "#123456" in opaque_colors(target)
    assert icon.pixmap(QSize(18, 18), 2.0).cacheKey() == icon.pixmap(QSize(18, 18), 2.0).cacheKey()
    assert icon.actualSize(QSize(24, 24)) == QSize(24, 24)
    assert not QIcon(icon).isNull()

    engine = SvgIconEngine("visibility", "#123456", None)
    normal, off = QIcon.Mode.Normal, QIcon.State.Off
    assert engine.pixmap(QSize(18, 18), normal, off).devicePixelRatio() == 1.0
    assert engine.actualSize(QSize(20, 20), normal, off) == QSize(20, 20)
    copy = engine.clone()
    assert isinstance(copy, SvgIconEngine) and copy.key() == engine.key() == "SvgIconEngine"

    assert material_icon("does_not_exist", "#000000").isNull()


def test_monospaced_font_is_applied_to_paths_log_counters_badges_and_chips() -> None:
    sheet = stylesheet()
    for selector in (
        "QLabel#pathLabel",
        "QLabel#filenamePreview",
        "QLineEdit#destinationEdit",
        "QListWidget#conversionLog",
        "QLabel#runCounter",
        "QLabel#runFile",
        "QLabel#formatChip",
        "QLabel#modifiedChip",
        'QLabel#stepHint[mono="true"]',
        "QLabel#organizationLevelNumber,\nQLabel#cardNumber",
    ):
        # Anchored at a line start: "QFrame#dropZone QLabel#formatChip {" also matches.
        block = sheet[sheet.index(f"\n{selector} {{") :].split("}", 1)[0]
        assert f'font-family: "{mono_family()}"' in block, selector
    root = sheet[: sheet.index("}")]
    assert f'font-family: "{UI_FONT_FAMILY}"' in root


def _write_png(path: Path, size: int) -> None:
    pixmap = QPixmap(size, size)
    pixmap.fill(QColor("#2F5DA8"))
    assert pixmap.save(str(path), "PNG")
