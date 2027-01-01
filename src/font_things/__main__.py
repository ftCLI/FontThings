"""
Start FontThings (``font-things [FOLDER]``), or one of its tools alone: OTF Stemhist
(``otf-stemhist [FONT...]``), Variable fonts (``variable-fonts [FONT...]``).
"""

import argparse
import sys
import threading
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

from font_things import __version__
from font_things.api import Api
from font_things.console import hide_console_windows
from font_things.own import OWN_TOOLS, OwnApi, OwnTool
from font_things.server import WEB, serve

APP_NAME = "FontThings"
#: Tells the page that the window was asked to close while work would be lost.
ASK_TO_QUIT = "window.dispatchEvent(new Event('fontthings:quit'))"


def fail(message: str, code: int, command: str = "font-things", title: str = APP_NAME) -> int:
    """
    Report a startup error: on the console, and in a message box on Windows, where the app
    runs without a console (gui-scripts) and would otherwise close without a word.
    """
    if sys.stderr is not None:
        print(f"{command}: {message}", file=sys.stderr)
    if sys.platform == "win32":
        import ctypes  # noqa: PLC0415

        ctypes.windll.user32.MessageBoxW(None, message, title, 0x10)  # MB_ICONERROR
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


def _open_window(api: Api | OwnApi, title: str, page: str, files: str = "") -> Any:
    """
    The window, on its page, which asks before it is closed with work to lose. ``files``: what the
    dialog of a tool alone lists (FontThings opens folders, and gives the tools their fonts).
    """
    import webview  # noqa: PLC0415 - only the app window needs it

    window = webview.create_window(
        title,
        url=str(WEB / page),
        js_api=api,
        width=1280,
        height=820,
        min_size=(900, 560),
        # Maximized, not full screen: the title bar and the taskbar or Dock stay. The size above
        # is the one the window takes when it is restored.
        maximized=True,
    )
    if window is None:
        return None

    def choose_folder() -> str | None:
        picked = window.create_file_dialog(webview.FileDialog.FOLDER)
        return str(picked[0]) if picked else None

    def choose_files() -> Sequence[str] | None:
        return window.create_file_dialog(
            webview.FileDialog.OPEN,
            allow_multiple=True,
            file_types=(files, "All files (*.*)"),
        )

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
    if not isinstance(api, Api):
        api._files_dialog = choose_files
    api._close_window = window.destroy
    window.events.closing += on_closing
    return window


def _run_window(api: Api) -> int:
    import webview  # noqa: PLC0415

    window = _open_window(api, APP_NAME, "index.html")
    if window is None:
        return 1
    # It can outlive this window: the fonts are deactivated with it.
    window.events.closed += lambda: threading.Thread(target=api._active_close).start()
    _on_quit(api._active_close)
    try:
        webview.start()
    finally:
        # The window is gone already: nobody waits for the fonts to be deactivated.
        api._active_close()
    return 0


def _run_own(own: OwnTool, api: OwnApi) -> int:
    import webview  # noqa: PLC0415

    if _open_window(api, own.title, own.page, own.files) is None:
        return 1
    webview.start()
    return 0


def _start_own(own: OwnTool, port: int, argv: Sequence[str] | None) -> int:
    """A tool with a screen of its own, alone: its command."""
    parser = argparse.ArgumentParser(prog=own.command, description=own.about)
    parser.add_argument(
        "fonts", nargs="*", type=Path, help="Open these fonts, or those of these folders."
    )
    parser.add_argument(
        "--browser",
        action="store_true",
        help="Serve the interface on 127.0.0.1 instead of opening a window (to work on it).",
    )
    parser.add_argument("--port", type=int, default=port, help="Port of --browser.")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    args = parser.parse_args(argv)
    if missing := [str(p) for p in args.fonts if not p.exists()]:
        return fail(f"Not found: {', '.join(missing)}", 2, own.command, own.title)
    if not (WEB / own.page).is_file():
        text = "The interface is not built: run `npm ci && npm run build` in frontend/."
        return fail(text, 1, own.command, own.title)
    hide_console_windows()
    api = own.alone(args.fonts)
    if args.browser:
        serve(api, args.port, own.page, own.title)
        return 0
    try:
        return _run_own(own, api)
    except Exception as e:  # noqa: BLE001 - shown to the user, who has no console
        text = f"The window cannot be opened: {type(e).__name__}: {e}"
        return fail(text, 1, own.command, own.title)


def stemhist(argv: Sequence[str] | None = None) -> int:
    """OTF Stemhist alone: the command ``otf-stemhist``."""
    return _start_own(OWN_TOOLS["stemhist"], 8766, argv)


def variable(argv: Sequence[str] | None = None) -> int:
    """Variable fonts alone: the command ``variable-fonts``."""
    return _start_own(OWN_TOOLS["variable"], 8767, argv)


if __name__ == "__main__":
    sys.exit(main())
