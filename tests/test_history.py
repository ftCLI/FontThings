"""The writes over the fonts that can be taken back (``history.py``)."""

from pathlib import Path

import pytest

from font_things import history
from font_things.history import WriteHistory


def _write(h: WriteHistory, title: str, files: dict[Path, bytes]) -> None:
    before = {p: p.read_bytes() for p in files}
    for p, data in files.items():
        p.write_bytes(data)
    h.record(title, before)


def test_steps_go_back_in_the_order_they_were_made(tmp_path: Path) -> None:
    a, b = tmp_path / "a.ttf", tmp_path / "b.ttf"
    a.write_bytes(b"a0")
    b.write_bytes(b"b0")
    h = WriteHistory()
    _write(h, "one", {a: b"a1", b: b"b1"})
    _write(h, "two", {a: b"a2"})
    assert (h.undo_title, h.redo_title) == ("two", None)

    assert h.travel(back=True) is not None
    assert (a.read_bytes(), b.read_bytes()) == (b"a1", b"b1")
    assert (h.undo_title, h.redo_title) == ("one", "two")
    h.travel(back=True)
    assert (a.read_bytes(), b.read_bytes()) == (b"a0", b"b0")
    assert h.travel(back=True) is None
    h.travel(back=False)
    assert (a.read_bytes(), b.read_bytes()) == (b"a1", b"b1")
    # A new write ends Redo.
    _write(h, "three", {b: b"b3"})
    assert (h.undo_title, h.redo_title) == ("three", None)


def test_a_font_left_as_it_was_is_no_step(tmp_path: Path) -> None:
    a = tmp_path / "a.ttf"
    a.write_bytes(b"a0")
    h = WriteHistory()
    assert h.record("nothing", {a: b"a0", tmp_path / "gone.ttf": b"x"}) is None
    assert h.undo_title is None


def test_a_font_changed_since_keeps_the_step(tmp_path: Path) -> None:
    a, b = tmp_path / "a.ttf", tmp_path / "b.ttf"
    a.write_bytes(b"a0")
    b.write_bytes(b"b0")
    h = WriteHistory()
    _write(h, "one", {a: b"a1", b: b"b1"})
    b.write_bytes(b"other")
    with pytest.raises(RuntimeError, match=r"b\.ttf changed after this step \(one\)"):
        h.travel(back=True)
    # Nothing was written, and the step is still there.
    assert (a.read_bytes(), h.undo_title) == (b"a1", "one")
    b.unlink()
    with pytest.raises(RuntimeError):
        h.travel(back=True)


def test_only_the_last_steps_are_kept(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    a = tmp_path / "a.ttf"
    a.write_bytes(b"0")
    h = WriteHistory()
    for i in range(1, history.STEPS + 3):
        _write(h, f"step {i}", {a: str(i).encode()})
    assert len(h.undo) == history.STEPS and h.undo[0].title == "step 3"
    # And not more bytes than the limit: the oldest go, the last one stays.
    monkeypatch.setattr(history, "BYTES", 5)
    _write(h, "big", {a: b"123456"})
    assert [s.title for s in h.undo] == ["big"]
