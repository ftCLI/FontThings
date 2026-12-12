"""Import every tool module, so that each one registers itself."""

import importlib

# The order of the modules is the order of the tools in the sidebar.
TOOL_MODULES = ("font_things.tools.welcome",)


def load_tools() -> None:
    """Import the tool modules (importing one twice does not register it twice)."""
    for module in TOOL_MODULES:
        importlib.import_module(module)
