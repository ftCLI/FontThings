"""The internal boundaries of the package (see docs/architecture.md)."""

import ast
import sys
from pathlib import Path

import pytest

SRC = Path(__file__).parent.parent / "src" / "font_things"
STDLIB = set(sys.stdlib_module_names)
QT = {"PySide6", "shiboken6"}
FONT_LIBS = {"foundrytools_cli", "fontTools"}


def _imports(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            names.add(node.module)
    return names


def _files(package: str) -> list[Path]:
    return sorted((SRC / package).rglob("*.py"))


@pytest.mark.parametrize("path", _files("widgets"), ids=lambda p: p.name)
def test_widgets_import_only_qt_and_the_standard_library(path: Path) -> None:
    for name in _imports(path):
        top = name.split(".")[0]
        assert top in STDLIB | QT or name.startswith("font_things.widgets"), name


@pytest.mark.parametrize("path", _files("app"), ids=lambda p: p.name)
def test_app_does_not_use_the_font_libraries_or_the_tools(path: Path) -> None:
    for name in _imports(path):
        assert name.split(".")[0] not in FONT_LIBS, name
        assert not name.startswith(("font_things.tools", "font_things.bridge")), name


@pytest.mark.parametrize("path", _files("bridge"), ids=lambda p: p.name)
def test_bridge_does_not_import_the_tools(path: Path) -> None:
    for name in _imports(path):
        assert not name.startswith("font_things.tools"), name


@pytest.mark.parametrize(
    "path",
    [p for p in _files("tools") if p.name != "registry_loader.py"],
    ids=lambda p: str(p.relative_to(SRC)),
)
def test_a_tool_does_not_import_another_tool(path: Path) -> None:
    relative = path.relative_to(SRC / "tools")
    own = "font_things.tools." + (relative.parts[0].removesuffix(".py"))
    for name in _imports(path):
        if name.startswith("font_things.tools."):
            assert name == own or name.startswith(own + "."), name
