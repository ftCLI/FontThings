"""Start FontThings: ``font-things [FOLDER]``."""

import argparse
import sys
import threading
from collections.abc import Callable, Sequence
from pathlib import Path

from font_things import __version__
from font_things.api import Api
from font_things.console import hide_console_windows
from font_things.server import WEB, serve

APP_NAME = "FontThings"
#: Tells the page that the window was asked to close while work would be lost.
ASK_TO_QUIT = "window.dispatchEvent(new Event('fontthings:quit'))"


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
    # tx, sfntedit and ttfautohint would flash a console window on Windows.
    hide_console_windows()
    api = Api(str(args.folder) if args.folder else None, args.recursive)
    if args.browser:
        try:
            serve(api, args.port)
        finally:
            api._active_close()
        return 0

    try:
        return _run_window(api)
    except Exception as e:  # noqa: BLE001 - shown to the user, who has no console
        return fail(f"The window cannot be opened: {type(e).__name__}: {e}", 1)


def _on_quit(run: Callable[[], None]) -> None:
    """
    macOS ends the program itself when the app is quit (Cmd+Q, the Dock): nothing after the loop of
    the window runs then, but what is asked here.
    """
    if sys.platform != "darwin":
        return
    import AppKit  # noqa: PLC0415 - of pywebview, only on macOS

    AppKit.NSNotificationCenter.defaultCenter().addObserverForName_object_queue_usingBlock_(
        AppKit.NSApplicationWillTerminateNotification, None, None, lambda _: run()
    )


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

    def on_closing() -> bool:
        """
        With work that would be lost, the window stays open and the page asks: the question is
        sent from another thread, since this one is the window's and must not wait for it.
        """
        if api._may_close_window():
            return True
        threading.Thread(target=window.evaluate_js, args=(ASK_TO_QUIT,), daemon=True).start()
        return False

    api._folder_dialog = choose_folder
    api._close_window = window.destroy
    window.events.closing += on_closing
    _on_quit(api._active_close)
    try:
        webview.start()
    finally:
        # The window is gone already: nobody waits for the fonts to be deactivated.
        api._active_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
