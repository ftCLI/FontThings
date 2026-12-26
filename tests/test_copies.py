"""Copies saved in a folder that has files of the same name already."""

from pathlib import Path

import pytest
from fontTools.ttLib import TTFont

from font_things.api import Api

FONT = "SourceSans3-Regular.otf"


def _open(folder: Path) -> tuple[Api, int]:
    api = Api(str(folder))
    api.initial()
    return api, next(f["id"] for f in api.snapshot()["folder"]["fonts"] if f["file"] == FONT)


def test_a_folder_says_which_copies_it_has(fonts_folder: Path, tmp_path: Path) -> None:
    api, font = _open(fonts_folder)
    out = tmp_path / "out"
    assert api.copies_there([font], str(out)) == {"taken": [], "originals": []}
    out.mkdir()
    (out / FONT).write_bytes(b"other")
    assert api.copies_there([font], str(out)) == {"taken": [FONT], "originals": []}
    same = str(fonts_folder / ".." / fonts_folder.name)
    assert api.copies_there([font], same) == {"taken": [], "originals": [FONT]}


@pytest.mark.parametrize("command", ["fix", "outlines", "features", "write"])
def test_copies_replace_or_get_a_number(fonts_folder: Path, tmp_path: Path, command: str) -> None:
    with TTFont(fonts_folder / FONT) as tt:
        # Bold and Regular at once: something to fix.
        tt["OS/2"].fsSelection |= 1 << 5
        tt.save(fonts_folder / FONT)
    api, font = _open(fonts_folder)
    out = tmp_path / "out"
    out.mkdir()
    (out / FONT).write_bytes(b"other")
    api.info_edit("OS/2", [font], "os2.weight", 550)

    def run(folder: Path, replace: bool) -> None:
        args = (str(folder), True, False, replace)
        if command == "fix":
            api.fix_apply(["fix.fs-selection"], [font], *args)
            job = api._fix_job
        elif command == "outlines":
            api.outlines_apply(["cmap.rebuild"], [font], *args)
            job = api._outlines_job
        elif command == "features":
            copies = [{"old": ["smcp"], "new": "ss20", "name": "Small caps"}]
            api.features_apply(copies, False, [font], *args)
            job = api._features_job
        else:
            api.pending_write(["edits"], [font], *args)
            job = api._info_job
        assert job is not None
        job.wait()

    original = (fonts_folder / FONT).read_bytes()
    with pytest.raises(ValueError, match="folder of the fonts"):
        run(fonts_folder, True)
    run(out, False)
    assert (out / FONT).read_bytes() == b"other"
    assert sorted(p.name for p in out.iterdir()) == ["SourceSans3-Regular#1.otf", FONT]
    run(out, True)
    assert (out / FONT).read_bytes() != b"other"
    assert len(list(out.iterdir())) == 2
    assert (fonts_folder / FONT).read_bytes() == original
