"""The glyph view of Fonts: what it reads of a font, and when."""

from pathlib import Path

import pytest
from fontTools.ttLib import TTFont

from font_things.api import Api
from font_things.glyphs import GlyphFont, GlyphFonts


def _api(folder: Path) -> tuple[Api, dict[str, int]]:
    api = Api()
    snap = api.open(str(folder))
    assert snap is not None
    return api, {f["file"]: f["id"] for f in snap["folder"]["fonts"]}


def test_opening_a_folder_reads_no_glyph(
    fonts_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def never(*args: object) -> None:
        raise AssertionError("a font was opened for its glyphs")

    monkeypatch.setattr(GlyphFont, "__init__", never)
    _api(fonts_folder)


@pytest.mark.parametrize("file", ["IBMPlexSans-Bold.ttf", "SourceSans3-Regular.otf"])
def test_the_list_has_every_glyph(fonts_folder: Path, file: str) -> None:
    api, ids = _api(fonts_folder)
    listing = api.glyphs_list(ids[file])
    font = TTFont(fonts_folder / file)
    order = font.getGlyphOrder()
    assert [g[0] for g in listing["glyphs"]] == order
    name, codes, width, block, kind = listing["glyphs"][order.index("A")]
    assert (name, codes, block, kind) == ("A", [65], "Basic Latin", "Letters")
    assert width == font["hmtx"]["A"][0]
    assert listing["glyphs"][0][3:] == ["Without a code"] * 2
    assert listing["truetype"] is file.endswith(".ttf")
    assert (listing["axes"], listing["instances"]) == ([], [])


@pytest.mark.parametrize("flavor", ["woff", "woff2"])
def test_a_web_font_draws_the_same_glyphs(fonts_folder: Path, flavor: str) -> None:
    source = fonts_folder / "SourceSans3-It.otf"
    font = TTFont(source)
    font.flavor = flavor
    web = source.with_suffix(f".{flavor}")
    font.save(web)
    gids = [font.getGlyphID(n) for n in ("H", "a", "space")]
    plain = GlyphFont(source).paths(gids, {})
    assert GlyphFont(web).paths(gids, {}) == plain
    assert plain[str(gids[0])][0].startswith("M") and plain[str(gids[2])][0] == ""


def test_a_glyph_as_the_file_has_it(fonts_folder: Path) -> None:
    api, ids = _api(fonts_folder)
    font = TTFont(fonts_folder / "IBMPlexSans-Bold.ttf")
    glyf = font["glyf"]
    composite = next(n for n in font.getGlyphOrder() if glyf[n].isComposite())
    plex = ids["IBMPlexSans-Bold.ttf"]
    data = api.glyphs_glyph(plex, font.getGlyphID(composite), {})
    parts = [c.glyphName for c in glyf[composite].components]
    assert [c["name"] for c in data["components"]] == parts and not data["contours"]
    assert data["stems"] is None
    # The points of the components are where the glyph draws them.
    drawn = [p[:2] for c in data["components"] for contour in c["contours"] for p in contour]
    placed, _, _ = glyf[composite].getCoordinates(glyf)
    assert sorted(drawn) == sorted([x, y] for x, y in placed)
    # The part says which glyphs use it.
    part = api.glyphs_glyph(plex, font.getGlyphID(parts[0]), {})
    assert composite in [name for _, name in part["used_by"]]

    cff = TTFont(fonts_folder / "SourceSans3-Regular.otf")
    h = api.glyphs_glyph(ids["SourceSans3-Regular.otf"], cff.getGlyphID("H"), {})
    assert h["names"] == [[72, "LATIN CAPITAL LETTER H"]]
    assert len(h["contours"]) == 1 and h["zones"]
    # The two stems of the H are inside it.
    left, _, right, _ = h["bounds"]
    assert h["stems"]["v"] and all(left <= x and x + w <= right for x, w in h["stems"]["v"])


def test_a_variable_font_is_drawn_where_the_axes_are(variable_folder: Path) -> None:
    api, ids = _api(variable_folder)
    vf = ids["SourceSans3VF-Upright.otf"]
    listing = api.glyphs_list(vf)
    axis = next(a for a in listing["axes"] if a["tag"] == "wght")
    assert listing["instances"]
    gid = next(i for i, g in enumerate(listing["glyphs"]) if g[0] == "H")
    light = api.glyphs_paths(vf, [gid], {"wght": axis["min"]})[str(gid)]
    black = api.glyphs_paths(vf, [gid], {"wght": axis["max"]})[str(gid)]
    assert light != black
    # The large glyph is at the same place as the small one.
    large = api.glyphs_glyph(vf, gid, {"wght": axis["max"]})
    assert large["width"] == pytest.approx(black[1], abs=1)


def test_the_filters(fonts_folder: Path) -> None:
    api, ids = _api(fonts_folder)
    font = TTFont(fonts_folder / "IBMPlexSans-Bold.ttf")
    plex, glyf = ids["IBMPlexSans-Bold.ttf"], font["glyf"]
    order = font.getGlyphOrder()
    assert api.glyphs_filter(plex, "composites") == [
        i for i, n in enumerate(order) if glyf[n].isComposite()
    ]
    assert api.glyphs_filter(plex, "empty") == [
        i for i, n in enumerate(order) if not glyf[n].numberOfContours
    ]
    for kind in ("unreachable", "overlaps"):
        assert set(api.glyphs_filter(plex, kind)) <= set(range(len(order)))
    with pytest.raises(ValueError):
        api.glyphs_filter(plex, "nothing")
    with pytest.raises(ValueError):
        api.glyphs_list(99)


def test_a_few_fonts_stay_open_and_a_changed_one_is_read_again(fonts_folder: Path) -> None:
    fonts = GlyphFonts()
    path = fonts_folder / "SourceSans3-It.otf"
    first = fonts.get(path, 1)
    assert fonts.get(path, 1) is first
    assert fonts.get(path, 2) is not first
    for stamp in range(3, 3 + fonts.KEPT):
        fonts.get(path, stamp)
    assert len(fonts._open) == fonts.KEPT and fonts.get(path, 1) is not first


def test_a_font_shown_can_be_written_and_renamed(fonts_folder: Path) -> None:
    """On Windows a file left open can't be renamed, nor one mapped in memory written over."""
    api, ids = _api(fonts_folder)
    for file in ("IBMPlexSans-Bold.ttf", "SourceSans3-Regular.otf"):
        path, font_id = fonts_folder / file, ids[file]
        api.glyphs_list(font_id)
        api.glyphs_paths(font_id, [5], {})
        api.glyphs_glyph(font_id, 5, {})
        for kind in ("composites", "empty", "unreachable", "overlaps"):
            api.glyphs_filter(font_id, kind)
        maps = Path("/proc/self/maps")
        if maps.exists():  # Linux lets both be done: look for the file itself.
            opened = [p.resolve() for p in Path("/proc/self/fd").iterdir()]
            assert path.resolve() not in opened
            assert str(path.resolve()) not in maps.read_text()
        path.write_bytes(path.read_bytes())
        path.rename(path.with_name(f"New {file}"))
