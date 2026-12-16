"""Assemble app.ico (Windows) and app.icns (macOS) from the PNGs in png/.

    python packaging/icon/build_icons.py

The PNGs are renders of the SVGs in this folder, at exact pixel sizes, with a transparent
background (any SVG renderer works, e.g. `inkscape -w 32 -h 32 icon-windows-small.svg`):

    win-16/24/32.png             icon-windows-small.svg   (full bleed, simplified)
    win-48/64/128/256.png        icon-windows.svg         (full bleed)
    mac-16/32.png                icon-macos-small.svg     (macOS grid, simplified)
    mac-64/128/256/512/1024.png  icon-macos.svg           (macOS grid)

Both containers hold the PNGs as they are (PNG entries are valid in .ico since Windows Vista and
in .icns since macOS 10.7), so the script needs only the standard library.
"""

import struct
from pathlib import Path

HERE = Path(__file__).parent
PNG = HERE / "png"

WIN_SIZES = (16, 24, 32, 48, 64, 128, 256)
# icns type codes for PNG data, by pixel size (the @2x types reuse the larger renders).
ICNS_TYPES = (
    ("icp4", 16),
    ("icp5", 32),
    ("icp6", 64),
    ("ic07", 128),
    ("ic08", 256),
    ("ic09", 512),
    ("ic10", 1024),
    ("ic11", 32),
    ("ic12", 64),
    ("ic13", 256),
    ("ic14", 512),
)


def build_ico(target: Path) -> None:
    images = [(size, (PNG / f"win-{size}.png").read_bytes()) for size in WIN_SIZES]
    header = struct.pack("<HHH", 0, 1, len(images))
    offset = len(header) + 16 * len(images)
    entries, blobs = b"", b""
    for size, data in images:
        side = 0 if size >= 256 else size  # 0 means 256 in an ICONDIRENTRY
        entries += struct.pack("<BBBBHHII", side, side, 0, 0, 1, 32, len(data), offset)
        blobs += data
        offset += len(data)
    target.write_bytes(header + entries + blobs)


def build_icns(target: Path) -> None:
    body = b""
    for code, size in ICNS_TYPES:
        data = (PNG / f"mac-{size}.png").read_bytes()
        body += code.encode("ascii") + struct.pack(">I", len(data) + 8) + data
    target.write_bytes(b"icns" + struct.pack(">I", len(body) + 8) + body)


if __name__ == "__main__":
    build_ico(HERE / "app.ico")
    build_icns(HERE / "app.icns")
    print(f"wrote {HERE / 'app.ico'} and {HERE / 'app.icns'}")
