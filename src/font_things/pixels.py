"""
A text drawn pixel by pixel, as a screen shows it with the hints of a font: by FreeType, the same on
every computer. Windows and macOS draw in their own way, so it tells a font before a command from
the same font after it, not how an application will show it.
"""

import base64
import struct
import zlib
from collections.abc import Sequence
from dataclasses import dataclass
from io import BytesIO
from typing import Any

import freetype
from fontTools.ttLib import TTFont
from foundrytools_cli.lib.core.font import Font

Json = dict[str, Any]

#: The sizes in pixels the page can ask for.
SIZES = (10, 11, 12, 13, 14, 16, 18, 20, 24)
#: The longest text drawn.
MOST = 60
#: How many glyphs stand for a text the font has no character of.
STAND_IN = 14


@dataclass(frozen=True)
class Tried:
    """A change tried on a copy of a font: the font before and after, and what it said."""

    before: bytes
    after: bytes
    glyphs: list[int]
    #: Whether the glyphs are those of the text asked for (see :func:`glyphs_of`).
    own: bool
    messages: list[str]


def data_of(font: Font) -> bytes:
    """The font as a file, without compression."""
    font.ttfont.flavor = None
    buffer = BytesIO()
    font.save(buffer, reorder_tables=None)
    return buffer.getvalue()


def glyphs_of(ttfont: TTFont, text: str) -> tuple[list[int], bool]:
    """
    The glyphs of a text, by index, and whether they are its own: a font with none of its
    characters (a font of symbols) gives its first ones.
    """
    cmap = ttfont.getBestCmap()
    if cmap is None:
        # A symbol font: its characters start at U+F000.
        symbol = ttfont["cmap"].getcmap(3, 0)
        cmap = dict(symbol.cmap) if symbol is not None else {}
        cmap |= {code - 0xF000: name for code, name in cmap.items() if code >= 0xF000}
    text = text[:MOST]
    if any(ord(c) in cmap for c in text if not c.isspace()):
        return [ttfont.getGlyphID(cmap.get(ord(c), ".notdef")) for c in text], True
    names = dict.fromkeys(name for code, name in sorted(cmap.items()) if not chr(code).isspace())
    ids = [ttfont.getGlyphID(name) for name in list(names)[:STAND_IN]]
    return ids or list(range(min(STAND_IN, ttfont["maxp"].numGlyphs))), False


def draw(data: bytes, glyphs: Sequence[int], sizes: Sequence[int]) -> list[Json]:
    """A line of glyphs of a font (plain sfnt data) at each size: a picture, in black."""
    face = freetype.Face(BytesIO(data))
    return [_line(face, glyphs, size) for size in sizes]


def _line(face: Any, glyphs: Sequence[int], size: int) -> Json:
    face.set_pixel_sizes(0, size)
    # A pixel on the left, for the letters that go out of their width.
    x = 1
    drawn = []
    for glyph_id in glyphs:
        # The hints of the font, or none: never those FreeType would make by itself.
        face.load_glyph(glyph_id, freetype.FT_LOAD_RENDER | freetype.FT_LOAD_NO_AUTOHINT)
        glyph = face.glyph
        bitmap = glyph.bitmap
        rows = bytes(bitmap.buffer)
        drawn.append(
            (x + glyph.bitmap_left, glyph.bitmap_top, bitmap.width, bitmap.rows, bitmap.pitch, rows)
        )
        x += round(glyph.linearHoriAdvance / 65536)
    width = max([x + 1, *(left + columns for left, _, columns, *_ in drawn)])
    top = max([size, *(high for _, high, *_ in drawn)])
    bottom = max([round(size * 0.3), *(rows - high for _, high, _, rows, *_ in drawn)])
    height = top + bottom
    ink = bytearray(width * height)
    for left, high, columns, rows, pitch, buffer in drawn:
        for row in range(rows):
            for column in range(columns):
                if left + column >= 0:
                    at = (top - high + row) * width + left + column
                    ink[at] = max(ink[at], buffer[row * pitch + column])
    return {"src": _png(width, height, ink), "w": width, "h": height}


def _png(width: int, height: int, ink: bytearray) -> str:
    """Black pixels, each as opaque as its ink, as the address of a PNG."""

    def chunk(kind: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
        )

    rows = bytearray()
    for y in range(height):
        rows.append(0)
        for value in ink[y * width : (y + 1) * width]:
            rows += bytes((0, value))
    header = struct.pack(">IIBBBBB", width, height, 8, 4, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(bytes(rows)))
    return "data:image/png;base64," + base64.b64encode(png + chunk(b"IEND", b"")).decode()
