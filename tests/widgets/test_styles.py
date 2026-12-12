from __future__ import annotations

import dataclasses
import re
from collections.abc import Callable
from pathlib import Path

import pytest
from PySide6.QtCore import QPoint, QRect
from PySide6.QtGui import QColor, QFont, QImage, QPalette, QStandardItemModel
from PySide6.QtTest import QTest
from PySide6.QtWidgets import (
    QApplication,
    QDoubleSpinBox,
    QHeaderView,
    QLineEdit,
    QPushButton,
    QScrollArea,
    QSpinBox,
    QWidget,
)

from font_things.widgets import controls as widgets_module
from font_things.widgets import styles
from font_things.widgets.controls import FileTable
from font_things.widgets.styles import DARK, LIGHT, Palette, build_stylesheet

HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
INDICATOR_MARKS = ("check", "dash", "dot")


@pytest.fixture
def icon_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    directory = tmp_path / "icons"
    monkeypatch.setattr(styles, "_icon_directory", lambda: directory)
    return directory


PALETTES = pytest.mark.parametrize("palette", [LIGHT, DARK], ids=["light", "dark"])


@PALETTES
def test_palette_values_are_hex_colors(palette: Palette) -> None:
    for name, value in vars(palette).items():
        assert HEX.match(value), f"{name}={value}"


def _contrast(foreground: str, background: str) -> float:
    def luminance(value: str) -> float:
        color = QColor(value)
        components = (color.redF(), color.greenF(), color.blueF())
        linear = (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in components)
        return sum(
            weight * component
            for weight, component in zip((0.2126, 0.7152, 0.0722), linear, strict=True)
        )

    values = sorted((luminance(foreground), luminance(background)))
    return (values[1] + 0.05) / (values[0] + 0.05)


def test_hint_text_contrast_on_page_and_cards() -> None:
    for foreground in (LIGHT.text_muted, LIGHT.text_secondary, LIGHT.success, LIGHT.primary):
        for background in (LIGHT.page, LIGHT.surface, LIGHT.disabled_bg):
            assert _contrast(foreground, background) >= 4.5
    for background in (LIGHT.surface, LIGHT.page, LIGHT.accent_tint, LIGHT.field):
        assert _contrast(LIGHT.text_muted, background) >= 4.5


@PALETTES
def test_text_contrast_on_every_background(palette: Palette) -> None:
    for name in (
        "page",
        "surface",
        "field",
        "field_hover",
        "accent_tint",
        "table_header",
        "disabled_bg",
    ):
        ratio = _contrast(palette.text, getattr(palette, name))
        assert ratio >= 4.5, f"text on {name}: {ratio:.2f}"
    for name in ("accent_tint", "surface"):
        ratio = _contrast(palette.accent_text, getattr(palette, name))
        assert ratio >= 4.5, f"accent_text on {name}: {ratio:.2f}"


@PALETTES
def test_white_text_contrast_on_filled_controls_and_chips(palette: Palette) -> None:
    for name in (
        "primary",
        "primary_hover",
        "accent_pressed",
        "chip_running_bg",
        "chip_success_bg",
        "chip_error_bg",
        "chip_neutral_bg",
        "warn_accent",
    ):
        ratio = _contrast(palette.on_primary, getattr(palette, name))
        assert ratio >= 4.5, f"on_primary on {name}: {ratio:.2f}"


@PALETTES
def test_non_text_marks_contrast(palette: Palette) -> None:
    # WCAG 1.4.11: checked fills, focus rings and unchecked borders need 3:1.
    for name in ("accent", "control_border_off"):
        ratio = _contrast(getattr(palette, name), palette.surface)
        assert ratio >= 3, f"{name} on surface: {ratio:.2f}"


def test_dark_errors_warnings_and_pause_share_one_amber() -> None:
    assert DARK.danger == DARK.warn_fg
    assert DARK.chip_error_bg == DARK.warn_accent
    assert DARK.danger_bg == DARK.warn_bg
    assert DARK.danger_border == DARK.warn_border
    # The paused bar's border shows on its fill at least as much as in the light theme.
    assert _contrast(DARK.warn_border, DARK.warn_fill) >= 2.0
    assert _contrast(LIGHT.warn_border, LIGHT.warn_fill) >= 2.0
    # The checked Overwrite box and the UPM mark: amber on the card.
    assert _contrast(DARK.warn_accent, DARK.surface) >= 3


def test_dark_keeps_disabled_convert_deliberately_dim() -> None:
    ratio = _contrast(DARK.convert_disabled_text, DARK.footer_disabled_bg)
    assert 2.5 <= ratio <= 3


def test_light_chip_fills_match_their_former_tokens() -> None:
    assert LIGHT.chip_running_bg == LIGHT.accent
    assert LIGHT.chip_success_bg == LIGHT.success_icon
    assert LIGHT.chip_error_bg == LIGHT.danger
    assert LIGHT.chip_neutral_bg == LIGHT.slate


def test_accent_contrast() -> None:
    assert _contrast(LIGHT.on_primary, LIGHT.accent) >= 4.5
    assert _contrast(LIGHT.on_primary, LIGHT.accent_hover) >= 4.5
    assert _contrast(LIGHT.on_primary, LIGHT.accent_pressed) >= 4.5
    assert _contrast(LIGHT.accent, LIGHT.accent_tint) >= 4.5
    assert _contrast(LIGHT.text_muted, LIGHT.page) >= 4.5
    assert _contrast(LIGHT.text_muted, LIGHT.accent_tint) >= 4.5
    # Disabled Convert keeps its old, deliberately low contrast (about 2.7:1).
    assert 2.5 <= _contrast(LIGHT.convert_disabled_text, LIGHT.footer_disabled_bg) <= 3
    # One accent family: primary, accent and accent text are the same blue.
    assert LIGHT.primary == LIGHT.accent == LIGHT.accent_text == "#2f5da8"


def test_control_borders_and_badge_check_contrast() -> None:
    # Unchecked checkbox / radio borders are non-text UI: WCAG 1.4.11 asks for 3:1.
    assert LIGHT.control_border_off == "#8a8fa6"
    assert _contrast(LIGHT.control_border_off, LIGHT.surface) >= 3
    assert _contrast(LIGHT.control_border_hover, LIGHT.surface) >= 3
    # Disabled stays visibly lighter than the idle border.
    assert _contrast(LIGHT.checkbox_disabled_border, LIGHT.surface) < _contrast(
        LIGHT.control_border_off, LIGHT.surface
    )
    # Completed-step badge check on its circle.
    assert _contrast(LIGHT.step_check, LIGHT.success_bg) >= 4.5
    # Fields: visible on white cards, placeholder readable on rest and hover fills.
    assert (LIGHT.field, LIGHT.field_hover) == ("#edf1f6", "#e5eaf1")
    assert _contrast(LIGHT.field, LIGHT.surface) > 1.1
    for fill in (LIGHT.field, LIGHT.field_hover, LIGHT.disabled_bg):
        assert _contrast(LIGHT.placeholder, fill) >= 4.5


def test_indicator_border_states_in_stylesheet(icon_dir: Path) -> None:
    sheet = build_stylesheet(LIGHT)
    idle = _selector_block(
        sheet, r"QCheckBox::indicator, QTableView::indicator, QTreeWidget#instanceTree::indicator"
    )
    assert f"solid {LIGHT.control_border_off};" in idle
    hover = _selector_block(sheet, r"QCheckBox::indicator:unchecked:hover,[^{]*")
    assert f"border-color: {LIGHT.control_border_hover};" in hover
    assert "QRadioButton::indicator:unchecked:hover" in sheet
    disabled = _selector_block(sheet, r"QCheckBox::indicator:disabled")
    assert f"border-color: {LIGHT.checkbox_disabled_border};" in disabled
    field_hover = _selector_block(sheet, r"QComboBox:hover:enabled,[^{]*")
    assert f"background: {LIGHT.field_hover};" in field_hover


def test_unchecked_text_contrast() -> None:
    assert LIGHT.text_dim == "#626678"
    assert _contrast(LIGHT.text_dim, LIGHT.surface) >= 4.5


def test_state_and_badge_text_meets_contrast_requirement() -> None:
    pairs = (
        (LIGHT.success_fg, LIGHT.success_bg),
        (LIGHT.success_icon, LIGHT.success_bg),
        (LIGHT.warn_fg, LIGHT.warn_bg),
        (LIGHT.danger, LIGHT.danger_bg),
        (LIGHT.primary_tint_fg, LIGHT.primary_tint_bg),
        (LIGHT.text_muted, LIGHT.badge_muted),
        (LIGHT.accent, LIGHT.accent_tint),
        (LIGHT.on_primary, LIGHT.primary),
        (LIGHT.on_primary, LIGHT.warn_accent),
    )
    for foreground, background in pairs:
        assert _contrast(foreground, background) >= 4.5


def test_dark_stylesheet_has_no_unresolved_tokens(icon_dir: Path) -> None:
    sheet = build_stylesheet(DARK)
    assert not re.search(r"\$[a-z_]+", sheet)
    assert DARK.page in sheet
    assert f"expand_more_{DARK.text_muted[1:]}.svg" in sheet


def test_stylesheet_has_no_unresolved_tokens(icon_dir: Path) -> None:
    sheet = build_stylesheet(LIGHT)
    assert not re.search(r"\$[a-z_]+", sheet)
    assert LIGHT.page in sheet
    # The two existing ones, plus the column menu button's (hidden) menu indicator.
    assert re.findall(r"image: (\S+);", sheet).count("none") == 3
    assert "QComboBox::down-arrow" in sheet
    for name in ("arrow_downward", "arrow_upward", "expand_more", "expand_less"):
        assert f"{name}_{LIGHT.text_muted[1:]}.svg" in sheet
    assert ".png" not in sheet  # every stylesheet image is vector
    assert "QComboBox QAbstractItemView::item:disabled" in sheet
    assert "QScrollBar::handle:vertical:hover" in sheet
    assert LIGHT.text_disabled in sheet


def test_scrollbar_has_transparent_track_and_handle(qapp: QApplication) -> None:
    area = QScrollArea()
    area.setStyleSheet(build_stylesheet(LIGHT))
    area.resize(180, 120)
    content = QWidget()
    content.setMinimumHeight(500)
    area.setWidget(content)
    area.show()
    qapp.processEvents()
    scrollbar = area.verticalScrollBar()
    assert scrollbar.maximum() > 0
    image = scrollbar.grab().toImage()
    assert image.pixelColor(1, image.height() // 2).alpha() == 0
    assert image.pixelColor(6, 10) == QColor(LIGHT.scroll_handle)
    area.close()


def test_table_header_aligns_when_scrollbar_appears(qapp: QApplication) -> None:
    table = FileTable()
    table.setStyleSheet(build_stylesheet(LIGHT))
    model = QStandardItemModel(0, 6, table)
    table.setModel(model)
    table.configure_columns()
    table.resize(650, 200)
    table.show()
    qapp.processEvents()
    bar = table.verticalScrollBar()
    assert bar.maximum() == 0 and not bar.isVisible()
    width_before = table.columnWidth(0)
    model.setRowCount(100)
    QTest.qWait(30)
    header = table.horizontalHeader()
    assert bar.maximum() > 0 and bar.isVisible()
    # The columns end at the fixed-width header corner, which covers the band above the
    # scrollbar: they keep their width when the bar appears.
    assert table.columnWidth(0) == width_before
    for column in range(4):
        assert header.sectionViewportPosition(column) == table.columnViewportPosition(column)
    assert bar.mapTo(table, QPoint(0, 0)).y() >= header.geometry().bottom()
    table.close()


@pytest.mark.parametrize("fill_header", [False, True])
def test_table_scrollbar_header_filler_tracks_visibility(
    qapp: QApplication, fill_header: bool, qtbot_wait: Callable[..., None]
) -> None:
    table = FileTable()
    table.setStyleSheet(build_stylesheet(LIGHT))
    model = QStandardItemModel(0, 6, table)
    table.setModel(model)
    table.configure_columns()
    header = table.horizontalHeader()
    if not fill_header:
        header.setSectionResizeMode(QHeaderView.ResizeMode.Fixed)
        for column in range(4):
            table.setColumnWidth(column, 60)
    table.resize(650, 200)
    table.show()
    QTest.qWait(30)
    bar = table.verticalScrollBar()
    cap = table._scrollbar_header_cap

    corner = table.column_button
    for rows, width in ((100, 650), (100, 700), (0, 700), (100, 700), (0, 650)):
        table.resize(width, 200)
        model.setRowCount(rows)
        # The scrollbar shows or hides on a later event-loop pass: wait for it (a fixed
        # short wait is not enough on slow CI runners).
        expected = rows > 0
        qtbot_wait(lambda e=expected: cap.isVisible() == bar.isVisible() == e, 2.0)
        # The button (the header corner) is there either way, 32px wide, over the cap.
        assert corner.isVisible() and corner.width() == widgets_module.HEADER_CORNER_WIDTH
        assert corner.geometry().right() == table.contentsRect().right()
        assert corner.geometry().top() == header.geometry().top()
        assert corner.height() == header.height()
        if not rows:
            continue
        assert corner.geometry().contains(QRect(cap.mapTo(table, QPoint(0, 0)), cap.size()))
        cap_pos = cap.mapTo(table, QPoint(0, 0))
        bar_pos = bar.mapTo(table, QPoint(0, 0))
        assert cap_pos.x() == bar_pos.x()
        assert cap.width() == bar.width()
        assert cap.height() == header.height()
        assert cap_pos.y() == header.geometry().top()
        assert cap_pos.y() + cap.height() == bar_pos.y()

        image = table.grab().toImage()
        scale = image.width() / table.width()
        for offset in (-3, -2, -1, 0, 1, 2, 3):
            pixel = image.pixelColor(round((cap_pos.x() + offset) * scale), round(3 * scale))
            expected = QColor(LIGHT.table_header)
            assert abs(pixel.red() - expected.red()) <= 12
            assert abs(pixel.green() - expected.green()) <= 12
            assert abs(pixel.blue() - expected.blue()) <= 12
        for column in range(4):
            assert header.sectionViewportPosition(column) == table.columnViewportPosition(column)
    table.close()


@pytest.mark.parametrize("rows", [0, 100])
@pytest.mark.parametrize("fill_header", [False, True])
def test_table_frame_is_edge_to_edge_hairlines(
    qapp: QApplication, rows: int, fill_header: bool
) -> None:
    """The list has no frame of its own: two hairlines, a full-width header, no clipped corners."""
    table = FileTable()
    table.setStyleSheet(build_stylesheet(LIGHT))
    model = QStandardItemModel(rows, 6, table)
    table.setModel(model)
    table.configure_columns()
    if not fill_header:
        table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Fixed)
        for column in range(4):
            table.setColumnWidth(column, 60)
    table.resize(650, 200)
    table.show()
    # The table is the only focusable widget offscreen: check the rest hairline first.
    # Wait for activation, which would otherwise hand the focus back afterwards.
    QTest.qWaitForWindowActive(table)
    table.clearFocus()
    QTest.qWait(30)

    assert (table.verticalScrollBar().maximum() > 0) == (rows > 0)
    assert table.viewport().mask().isEmpty()
    image = table.grab().toImage()
    scale = image.width() / table.width()
    hairline = QColor(LIGHT.border)
    header_color = QColor(LIGHT.table_header)
    last = image.width() - 1
    for x in (0, image.width() // 2, last):
        assert image.pixelColor(x, 0) == hairline
        assert image.pixelColor(x, image.height() - 1) == hairline
    header_y = round(3 * scale)
    for x in (0, last):
        pixel = image.pixelColor(x, header_y)
        assert abs(pixel.red() - header_color.red()) <= 12
        assert abs(pixel.green() - header_color.green()) <= 12
        assert abs(pixel.blue() - header_color.blue()) <= 12
    middle = image.height() // 2
    assert image.pixelColor(0, middle) != hairline
    assert image.pixelColor(last, middle) != hairline
    table.setFocus()
    QTest.qWait(30)
    focused = table.grab().toImage()
    focus_hairline = QColor(LIGHT.border_hover)
    assert focused.pixelColor(focused.width() // 2, 0) == focus_hairline
    assert focused.pixelColor(focused.width() // 2, focused.height() - 1) == focus_hairline
    table.close()


def _selector_block(sheet: str, selector_pattern: str) -> str:
    match = re.search(rf"{selector_pattern}\s*\{{([^}}]+)\}}", sheet, re.DOTALL)
    assert match is not None
    return match.group(1)


def test_header_sections_have_right_separator_except_last(icon_dir: Path) -> None:
    sheet = build_stylesheet(LIGHT)
    section = _selector_block(
        sheet,
        r"QTableView#fontFileTable QHeaderView::section,\s*"
        r"QTreeWidget#instanceTree QHeaderView::section",
    )
    assert f"border-right: 1px solid {LIGHT.border_strong};" in section
    # The border replaces 1px of the 3px padding: label positions do not move.
    assert "padding-right: 2px;" in section
    last = _selector_block(
        sheet,
        r"QTableView#fontFileTable QHeaderView::section:last,\s*"
        r"QTableView#fontFileTable QHeaderView::section:only-one,\s*"
        r"QTreeWidget#instanceTree QHeaderView::section:last,\s*"
        r"QTreeWidget#instanceTree QHeaderView::section:only-one",
    )
    assert "border-right: none;" in last
    assert "padding-right: 3px;" in last
    # Separators belong to the header only: rows and the scrollbar filler get none.
    assert "border-right" not in _selector_block(sheet, r"QWidget#tableScrollbarHeader")
    assert "border-right" not in _selector_block(
        sheet, r"QHeaderView::section, QTableCornerButton::section"
    )


def test_header_separators_render_between_sections_only(qapp: QApplication) -> None:
    table = FileTable()
    table.setStyleSheet(build_stylesheet(LIGHT))
    model = QStandardItemModel(100, 6, table)
    table.setModel(model)
    table.configure_columns()
    table.resize(650, 200)
    table.show()
    QTest.qWait(30)
    header = table.horizontalHeader()
    visible = [c for c in range(model.columnCount()) if not header.isSectionHidden(c)]
    assert len(visible) > 1
    image = header.grab().toImage()
    scale = image.width() / header.width()
    y = round(header.height() / 2 * scale)

    def right_edge(column: int) -> QColor:
        x = header.sectionViewportPosition(column) + header.sectionSize(column) - 1
        return image.pixelColor(round(x * scale), y)

    for column in visible[:-1]:
        assert right_edge(column) == QColor(LIGHT.border_strong)
    assert right_edge(visible[-1]) == QColor(LIGHT.table_header)
    table.close()


def test_checkbox_and_row_selection_tokens_are_applied(icon_dir: Path) -> None:
    sheet = build_stylesheet(LIGHT)
    checked = _selector_block(
        sheet,
        r"QCheckBox::indicator:checked,\s*QTableView::indicator:checked,\s*"
        r"QTreeWidget#instanceTree::indicator:checked",
    )
    assert f"background: {LIGHT.accent};" in checked
    assert f"border-color: {LIGHT.accent};" in checked
    assert "indicators/check.svg" in checked
    overwrite_checked = _selector_block(sheet, "QCheckBox#warnCheckbox::indicator:checked")
    assert f"background: {LIGHT.warn_accent};" in overwrite_checked
    assert f"border-color: {LIGHT.warn_accent};" in overwrite_checked
    assert "indicators/check.svg" in overwrite_checked
    # Selected rows use row_selection (inactive: row_selection_inactive); the drag-over
    # target is tinted with row_selected_a.
    for state, token in (
        (":active", LIGHT.row_selection),
        (":!active", LIGHT.row_selection_inactive),
    ):
        selected = _selector_block(sheet, rf"QTableView::item:selected{state},[^{{]*")
        assert f"background: {token};" in selected
    drag_over = _selector_block(sheet, r'QTableView\[dragOver="true"\],[^{]*')
    assert f"background: {LIGHT.row_selected_a};" in drag_over
    assert LIGHT.row_separator == "#e1e6ee"
    assert LIGHT.success_border == "#bfe3ce"
    assert f"border: 1px solid {LIGHT.success_btn_border};" in sheet
    assert "QPushButton#addInstanceButton" not in sheet
    assert "QPushButton#quietIconButton:focus" in sheet
    assert LIGHT.accent_border_soft == "#b9c8e2"


def test_indicator_marks_are_white_svgs(icon_dir: Path) -> None:
    sheet = build_stylesheet(LIGHT)
    for name in INDICATOR_MARKS:
        svg = styles._INDICATOR_DIR / f"{name}.svg"
        assert svg.is_file()
        assert "#ffffff" in svg.read_text(encoding="utf-8")
        assert f"indicators/{name}.svg" in sheet
        assert not QImage(str(svg)).isNull()


def test_indicator_mark_falls_back_to_none_when_missing(
    icon_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(styles, "_INDICATOR_DIR", icon_dir / "missing")
    assert styles._indicator_svg("check") == "none"


def test_stylesheet_is_cached(qapp: QApplication) -> None:
    assert styles.stylesheet() is styles.stylesheet()


def test_stylesheet_is_built_from_the_active_palette(qapp: QApplication) -> None:
    assert styles.colors() is LIGHT
    assert styles.stylesheet() == build_stylesheet(LIGHT)


def test_set_palette_reports_a_change_and_switches_the_stylesheet(qapp: QApplication) -> None:
    other = dataclasses.replace(LIGHT, page="#123456")
    try:
        assert styles.set_palette(LIGHT) is False
        assert styles.set_palette(other) is True
        assert styles.colors() is other
        assert "#123456" in styles.stylesheet()
    finally:
        styles.set_palette(LIGHT)
    assert styles.stylesheet() == build_stylesheet(LIGHT)


def test_mono_family_change_rebuilds_the_stylesheet(qapp: QApplication) -> None:
    original = styles.mono_family()
    try:
        styles.set_mono_family("FontThings Test Mono")
        assert "FontThings Test Mono" in styles.stylesheet()
    finally:
        styles.set_mono_family(original)
    assert "FontThings Test Mono" not in styles.stylesheet()


def test_palette_is_read_through_colors_outside_styles() -> None:
    """Code outside styles.py reads the current palette, so a theme switch reaches it.

    Only theme.py names LIGHT and DARK, to pick one for the system color scheme.
    """
    source = Path(styles.__file__).parent.parent
    offenders = [
        f"{path.relative_to(source)}:{number}"
        for path in sorted(source.rglob("*.py"))
        if path.name != "styles.py"
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
        if re.search(r"\b(LIGHT|DARK)\.", line)
        or (path.name != "theme.py" and re.search(r"\b(LIGHT|DARK)\b", line))
    ]
    assert offenders == []


@pytest.mark.parametrize("field_type", [QLineEdit, QSpinBox, QDoubleSpinBox])
def test_text_selection_colors_apply_in_active_and_inactive_palettes(
    qapp: QApplication, field_type: type[QLineEdit]
) -> None:
    field = field_type()
    field.setStyleSheet(styles.stylesheet())
    field.ensurePolished()

    for group in (QPalette.ColorGroup.Active, QPalette.ColorGroup.Inactive):
        assert field.palette().color(group, QPalette.ColorRole.Highlight) == QColor(
            LIGHT.text_selection_bg
        )
        assert field.palette().color(group, QPalette.ColorRole.HighlightedText) == QColor(
            LIGHT.text
        )


@pytest.mark.parametrize(
    ("name", "footer"),
    [
        ("", False),
        ("importButton", False),
        ("primaryButton", False),
        ("primaryButton", True),
        ("organizationIconButton", False),
        ("stepperButton", False),
    ],
)
def test_buttons_use_medium_weight(qapp: QApplication, name: str, footer: bool) -> None:
    button = QPushButton("Test")
    button.setObjectName(name)
    if footer:
        button.setProperty("footerPrimary", True)
    button.setStyleSheet(styles.stylesheet())
    button.ensurePolished()
    # Every button is Medium except Convert (SemiBold).
    expected_weight = QFont.Weight.DemiBold if footer else QFont.Weight.Medium
    assert button.font().weight() == expected_weight


def test_tinted_svgs_are_vector_copies_written_once(qapp: QApplication, icon_dir: Path) -> None:
    for name in ("expand_more", "expand_less", "arrow_upward", "arrow_downward"):
        url = styles._tinted_svg(name, "#123456")
        path = icon_dir / f"{name}_123456.svg"
        assert url == f"url({path.as_posix()})"
        text = path.read_text(encoding="utf-8")
        assert text.startswith('<svg fill="#123456" ')
        assert text.replace('fill="#123456" ', "") == (
            styles._MATERIAL_DIR / f"{name}.svg"
        ).read_text(encoding="utf-8")
        # Rendered from the vector at a 2x size: no upscaled raster.
        assert QImage(str(path)).isNull() is False
    # Existing files are reused, not rewritten.
    stamp = (icon_dir / "expand_more_123456.svg").stat().st_mtime_ns
    styles._tinted_svg("expand_more", "#123456")
    assert (icon_dir / "expand_more_123456.svg").stat().st_mtime_ns == stamp


def test_tinted_svg_falls_back_to_none_on_write_error(
    qapp: QApplication, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    blocker = tmp_path / "not_a_directory"
    blocker.write_text("x", encoding="utf-8")
    monkeypatch.setattr(styles, "_icon_directory", lambda: blocker)
    assert styles._tinted_svg("expand_more", "#abcdef") == "none"


def test_selected_row_color_is_distinct_from_hover() -> None:
    assert LIGHT.row_selection == "#e6ecf5"
    assert LIGHT.row_selection != LIGHT.row_hover


@pytest.mark.parametrize("ratio", [1.0, 1.25, 1.5, 1.75, 2.0])
def test_step_badge_check_lands_on_whole_pixels(ratio: float) -> None:
    from font_things.widgets.controls import STEP_ICON_SIZE, centered_icon_pixels

    icon_px, offset_px = centered_icon_pixels(24, STEP_ICON_SIZE, ratio)
    box_px = round(24 * ratio)
    assert offset_px * 2 + icon_px == box_px  # same margin on both sides
    assert abs(icon_px - STEP_ICON_SIZE * ratio) <= 1


def _near(color: QColor, expected: str, tolerance: int = 16) -> bool:
    """Same color up to the antialiasing of a 1px rounded border."""
    target = QColor(expected)
    return all(
        abs(a - b) <= tolerance
        for a, b in zip(color.getRgb()[:3], target.getRgb()[:3], strict=True)
    )


def test_warning_palette_is_one_amber_family() -> None:
    """warn_accent is amber like the other warn_* tokens; ``warning`` merged into warn_fg."""
    assert not hasattr(LIGHT, "warning")
    for name in ("warn_accent", "warn_fg", "warn_border", "warn_fill"):
        hue = QColor(getattr(LIGHT, name)).hslHue()
        assert 34 <= hue <= 42, f"{name} hue {hue}"
    # Chip and checked Overwrite: white on warn_accent; the "Non-standard UPM" mark:
    # warn_accent on the card.
    assert _contrast(LIGHT.on_primary, LIGHT.warn_accent) >= 4.5
    assert _contrast(LIGHT.warn_accent, LIGHT.surface) >= 4.5


def test_radius_scale_replaces_single_radius() -> None:
    import inspect

    from font_things.widgets import styles

    assert not hasattr(styles, "RADIUS")
    source = (
        inspect.getsource(styles._QSS_TEMPLATE)
        if hasattr(styles, "_QSS_TEMPLATE")
        else inspect.getsource(styles)
    )
    assert not re.search(r"border-radius: \d+px", source)
