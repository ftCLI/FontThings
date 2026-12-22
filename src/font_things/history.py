"""
The writes over the fonts that can be taken back.

A tool that saves fonts over themselves keeps, for each font, the bytes of its file before and
after (a *step*): Undo puts the bytes before back, Redo the bytes after. The steps are those of
the open folder, whichever tool made them, in the order they were made: Undo takes back the last
write, so that a font is never put back over a later one. A font that changed since its step
(another program wrote it, or it was moved) keeps the step from being taken back.
"""

from dataclasses import dataclass, field
from pathlib import Path

#: The steps kept: each holds its fonts twice.
STEPS = 10
#: And the bytes they may hold together: the oldest steps go first.
BYTES = 1024 * 1024 * 1024


@dataclass(frozen=True)
class Written:
    """A font written over itself: its file, as it was before and as it is after."""

    path: Path
    before: bytes
    after: bytes


@dataclass(frozen=True)
class Step:
    #: What Undo and Redo say they take back: "Fix: Style flags on 3 fonts".
    title: str
    fonts: tuple[Written, ...]

    @property
    def size(self) -> int:
        return sum(len(f.before) + len(f.after) for f in self.fonts)


@dataclass
class WriteHistory:
    """The steps of Undo and of Redo, the last one at the end."""

    undo: list[Step] = field(default_factory=list)
    redo: list[Step] = field(default_factory=list)

    def record(self, title: str, before: dict[Path, bytes]) -> Step | None:
        """
        A tool wrote these fonts over themselves: ``before`` has the bytes each file had. The
        fonts whose file is as it was (nothing was saved after all) are left out; with none left
        there is no step. A new step ends Redo.
        """
        fonts = []
        for path, old in before.items():
            try:
                new = path.read_bytes()
            except OSError:
                continue
            if new != old:
                fonts.append(Written(path, old, new))
        if not fonts:
            return None
        step = Step(title, tuple(fonts))
        self.undo.append(step)
        self.redo = []
        del self.undo[:-STEPS]
        while len(self.undo) > 1 and sum(s.size for s in self.undo) > BYTES:
            del self.undo[0]
        return step

    def travel(self, back: bool) -> Step | None:
        """
        Undo (``back``) or redo the last step: its fonts get the bytes they had before, or after.
        Nothing is written when one of them is no longer as the step left it.
        """
        source, target = (self.undo, self.redo) if back else (self.redo, self.undo)
        if not source:
            return None
        step = source[-1]
        for font in step.fonts:
            now = font.after if back else font.before
            if not font.path.is_file() or font.path.read_bytes() != now:
                raise RuntimeError(
                    f"{font.path.name} changed after this step ({step.title}): "
                    "it can't be put back."
                )
        for font in step.fonts:
            font.path.write_bytes(font.before if back else font.after)
        source.pop()
        target.append(step)
        return step

    @property
    def undo_title(self) -> str | None:
        return self.undo[-1].title if self.undo else None

    @property
    def redo_title(self) -> str | None:
        return self.redo[-1].title if self.redo else None
