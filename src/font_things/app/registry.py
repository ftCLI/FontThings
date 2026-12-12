"""The registry of the tools shown in the sidebar.

A tool registers an id, a title, an icon name and a factory that builds its widget. The
widget is built the first time the tool is opened. A tool that is not finished is registered
with ``hidden=True``: it is left out of release builds and shown only when the environment
variable ``FONT_THINGS_SHOW_HIDDEN`` is set, so it does not block a release of the others.
"""

import os
from collections.abc import Callable
from dataclasses import dataclass

from PySide6.QtWidgets import QWidget

SHOW_HIDDEN_ENV = "FONT_THINGS_SHOW_HIDDEN"


@dataclass(frozen=True)
class ToolSpec:
    """A tool of the app."""

    id: str
    title: str
    factory: Callable[[], QWidget]
    icon: str = ""
    description: str = ""
    hidden: bool = False


_TOOLS: dict[str, ToolSpec] = {}


def register(spec: ToolSpec) -> ToolSpec:
    """Add a tool to the registry; the ids are unique."""
    if spec.id in _TOOLS:
        raise ValueError(f"A tool with id {spec.id!r} is already registered")
    _TOOLS[spec.id] = spec
    return spec


def unregister(tool_id: str) -> None:
    """Remove a tool from the registry (used by tests)."""
    _TOOLS.pop(tool_id, None)


def show_hidden() -> bool:
    """True when the hidden tools are shown (``FONT_THINGS_SHOW_HIDDEN`` is set and not 0)."""
    return os.environ.get(SHOW_HIDDEN_ENV, "") not in ("", "0")


def tools(include_hidden: bool | None = None) -> list[ToolSpec]:
    """The registered tools, in registration order."""
    if include_hidden is None:
        include_hidden = show_hidden()
    return [spec for spec in _TOOLS.values() if include_hidden or not spec.hidden]


def get(tool_id: str) -> ToolSpec:
    """The tool with this id. Raises ``KeyError`` if there is none."""
    return _TOOLS[tool_id]
