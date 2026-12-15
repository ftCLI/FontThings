"""Start FontThings: ``font-things [FOLDER]``."""

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from font_things import __version__
from font_things.api import Api
from font_things.server import WEB, serve

APP_NAME = "FontThings"


def fail(message: str, code: int) -> int:
    """
    Report a startup error: on the console, and in a message box on Windows, where the app
    runs without a console (gui-scripts) and would otherwise close without a word.
    """
    if sys.stderr is not None:
        print(f"font-things: {message}", file=sys.stderr)
    if sys.platform == "win32":
        import ctypes  # noqa: PLC0415

        ctypes.windll.user32.MessageBoxW(None, message, APP_NAME, 0x10)  # MB_ICONERROR
    return code


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="font-things",
        description="The font tools of ftCLI in one window.",
    )
    parser.add_argument("folder", nargs="?", type=Path, help="Open this fonts folder at start.")
    parser.add_argument(
        "-r", "--recursive", action="store_true", help="Include the fonts in the subfolders."
    )
    parser.add_argument(
        "--browser",
        action="store_true",
        help="Serve the interface on 127.0.0.1 instead of opening a window (to work on it).",
    )
    parser.add_argument("--port", type=int, default=8765, help="Port of --browser.")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    if args.folder is not None and not args.folder.is_dir():
        return fail(f"Not a folder: {args.folder}", 2)
    if not (WEB / "index.html").is_file():
        return fail("The interface is not built: run `npm ci && npm run build` in frontend/.", 1)
    api = Api(str(args.folder) if args.folder else None, args.recursive)
    if args.browser:
        serve(api, args.port)
        return 0

    try:
        return _run_window(api)
    except Exception as e:  # noqa: BLE001 - shown to the user, who has no console
        return fail(f"The window cannot be opened: {type(e).__name__}: {e}", 1)


def _run_window(api: Api) -> int:
    import webview  # noqa: PLC0415 - only the app window needs it

    window = webview.create_window(
        APP_NAME,
        url=str(WEB / "index.html"),
        js_api=api,
        width=1280,
        height=820,
        min_size=(900, 560),
        # Maximized, not full screen: the title bar and the taskbar or Dock stay. The size above
        # is the one the window takes when it is restored.
        maximized=True,
    )
    if window is None:
        return 1

    def choose_folder() -> str | None:
        picked = window.create_file_dialog(webview.FileDialog.FOLDER)
        return str(picked[0]) if picked else None

    api._folder_dialog = choose_folder
    webview.start()
    return 0


if __name__ == "__main__":
    sys.exit(main())
