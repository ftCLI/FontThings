"""Column sizing of the font file table (no fonts needed: a plain item model)."""

from collections.abc import Iterator

import pytest
from PySide6.QtGui import QStandardItem, QStandardItemModel
from PySide6.QtTest import QTest
from PySide6.QtWidgets import QApplication

from font_things.widgets.column_widths import (
    FIRST_COLUMN_MIN_WIDTH,
    FORMAT_BADGES,
    OPTIONAL_COLUMN_MAX_WIDTH,
    OUTLINE_BADGES,
    badge_width,
    upm_width,
)
from font_things.widgets.controls import FileTable
from font_things.widgets.styles import LIGHT, build_stylesheet

ROW = ("Name.ttf", "TTF", "TrueType", "16384", "Family", "Style")


@pytest.fixture
def table(qapp: QApplication) -> Iterator[FileTable]:
    view = FileTable()
    view.setStyleSheet(build_stylesheet(LIGHT))
    model = QStandardItemModel(0, len(ROW), view)
    model.appendRow([QStandardItem(text) for text in ROW])
    view.setModel(model)
    view.configure_columns()
    view.resize(800, 300)
    view.show()
    QTest.qWait(30)
    yield view
    view.close()


def test_fixed_columns_fit_their_widest_content(table: FileTable) -> None:
    header = table.horizontalHeader()
    assert header.sectionSize(1) >= badge_width(FORMAT_BADGES)
    assert header.sectionSize(2) >= badge_width(OUTLINE_BADGES)
    assert header.sectionSize(3) >= upm_width(table.font())


def test_name_fills_the_rest_of_the_view(table: FileTable) -> None:
    header = table.horizontalHeader()
    used = sum(header.sectionSize(column) for column in range(4))
    assert table.isColumnHidden(4) and table.isColumnHidden(5)
    assert header.sectionSize(0) >= FIRST_COLUMN_MIN_WIDTH
    assert abs(used - table.header_width()) <= 1


def test_optional_columns_fit_their_content_and_name_gives_way(table: FileTable) -> None:
    header = table.horizontalHeader()
    name_before = header.sectionSize(0)
    table.setColumnHidden(4, False)
    QTest.qWait(30)
    assert 0 < header.sectionSize(4) <= OPTIONAL_COLUMN_MAX_WIDTH
    assert header.sectionSize(0) < name_before
