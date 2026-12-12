"""Start FontThings: ``fontthings`` or ``fontthings --tool converter``."""

import argparse
import sys
from collections.abc import Sequence

from PySide6.QtWidgets import QApplication

from fontthings import __version__
from fontthings.app import registry
from fontthings.app.appearance import set_windows_app_id, setup_application, style_window
from fontthings.app.main_window import MainWindow
from fontthings.tools.registry_loader import load_tools


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="fontthings", description="The font tools of ftCLI.")
    parser.add_argument("--tool", help="Open this tool at start (for example: converter).")
    parser.add_argument(
        "--list-tools", action="store_true", help="Print the ids of the tools and exit."
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    load_tools()
    available = {spec.id for spec in registry.tools()}
    if args.list_tools:
        for spec in registry.tools():
            print(f"{spec.id}\t{spec.title}")
        return 0
    if args.tool and args.tool not in available:
        print(
            f"fontthings: unknown tool {args.tool!r}; available: {', '.join(sorted(available))}",
            file=sys.stderr,
        )
        return 2
    set_windows_app_id()
    existing = QApplication.instance()
    app = existing if isinstance(existing, QApplication) else QApplication(sys.argv[:1])
    app.setApplicationName("FontThings")
    app.setOrganizationName("ftCLI")
    setup_application(app)
    window = MainWindow()
    style_window(app, window)
    if args.tool:
        window.open_tool(args.tool)
    window.show()
    return int(app.exec())


if __name__ == "__main__":
    sys.exit(main())
