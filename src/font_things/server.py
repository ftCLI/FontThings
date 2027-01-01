"""
Browser mode, for working on the interface: the page is served from ``web/`` and calls the
:class:`~font_things.api.Api` with ``POST /api/<method>`` (the arguments as a JSON list), the
windows of their own with ``POST /stemhist/<method>`` and ``POST /variable/<method>``. It listens
on 127.0.0.1 only.
"""

import contextlib
import json
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from font_things.api import Api
from font_things.stemhist import StemhistApi
from font_things.variable.window import VariableApi

#: The built interface (``npm run build`` in ``frontend/``).
WEB = Path(__file__).with_name("web")
#: Tells the page to call the API over HTTP instead of pywebview's bridge.
BROWSER_FLAG = "<script>window.FT_BROWSER=1</script>"


def make_handler(
    api: Api | StemhistApi | VariableApi, web: Path = WEB, home: str = "index.html"
) -> type[BaseHTTPRequestHandler]:
    """``home`` is the page at the address alone: the one of the app that was started."""
    root = web.resolve()

    def own(kind: type) -> Any:
        return api if isinstance(api, kind) else None

    def called(path: str) -> Any:
        """The API a page calls: that of a window of its own also when FontThings has opened it."""
        if path.startswith("/stemhist/"):
            return api._stemhist if isinstance(api, Api) else own(StemhistApi)
        if path.startswith("/variable/"):
            return api._variable if isinstance(api, Api) else own(VariableApi)
        return api if path.startswith("/api/") and isinstance(api, Api) else None

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            pass

        def _send(self, status: int, body: bytes, kind: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:  # noqa: N802
            path = self.path.split("?", 1)[0].lstrip("/") or home
            file = (root / path).resolve()
            if not file.is_relative_to(root) or not file.is_file():
                self.send_error(404)
                return
            if file.suffix == ".html":
                page = file.read_text(encoding="utf-8").replace(
                    "<head>", "<head>" + BROWSER_FLAG, 1
                )
                self._send(200, page.encode(), "text/html; charset=utf-8")
                return
            kind = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
            self._send(200, file.read_bytes(), kind)

        def do_POST(self) -> None:  # noqa: N802
            name = self.path.rpartition("/")[2]
            found = called(self.path)
            method = getattr(found, name, None) if not name.startswith("_") else None
            if not callable(method):
                self.send_error(404)
                return
            length = int(self.headers.get("Content-Length") or 0)
            args = json.loads(self.rfile.read(length) or b"[]")
            try:
                result = method(*args)
            except Exception as e:  # noqa: BLE001 - the page shows the message
                self._send(500, json.dumps({"error": str(e)}).encode(), "application/json")
                return
            self._send(200, json.dumps(result).encode(), "application/json")

    return Handler


def serve(
    api: Api | StemhistApi | VariableApi,
    port: int,
    home: str = "index.html",
    name: str = "FontThings",
) -> None:
    server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(api, home=home))
    print(f"{name}: http://127.0.0.1:{port}")
    with contextlib.suppress(KeyboardInterrupt):
        server.serve_forever()
