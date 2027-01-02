import json
import threading
import urllib.error
import urllib.request
from collections.abc import Iterator
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

from font_things.api import Api
from font_things.server import BROWSER_FLAG, make_handler


@pytest.fixture
def server(fonts_folder: Path, tmp_path: Path) -> Iterator[str]:
    web = tmp_path / "web"
    (web / "assets").mkdir(parents=True)
    (web / "index.html").write_text("<html><head></head><body></body></html>", encoding="utf-8")
    (web / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("no", encoding="utf-8")
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(Api(str(fonts_folder)), web))
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}"
    httpd.shutdown()
    httpd.server_close()


def _post(url: str, *args: object) -> tuple[int, object]:
    request = urllib.request.Request(url, data=json.dumps(list(args)).encode(), method="POST")
    try:
        with urllib.request.urlopen(request) as response:  # noqa: S310 - local test server
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as e:
        body = e.read()
        return e.code, json.loads(body) if body.startswith(b"{") else None


def test_page_and_assets(server: str) -> None:
    with urllib.request.urlopen(server + "/") as response:  # noqa: S310
        assert BROWSER_FLAG in response.read().decode()
    with urllib.request.urlopen(server + "/assets/app.js") as response:  # noqa: S310
        assert "javascript" in response.headers["Content-Type"]
    for path in ("/../secret.txt", "/missing.js"):
        with pytest.raises(urllib.error.HTTPError) as error:
            urllib.request.urlopen(server + path)  # noqa: S310
        assert error.value.code == 404


def test_api_calls(server: str) -> None:
    status, snap = _post(server + "/api/initial")
    assert status == 200 and isinstance(snap, dict) and len(snap["folder"]["fonts"]) == 3
    status, snap = _post(server + "/api/close")
    assert status == 200 and isinstance(snap, dict) and snap["folder"] is None
    status, body = _post(server + "/api/open", "/no/such/folder")
    assert status == 500 and isinstance(body, dict) and "Not a folder" in body["error"]
    assert _post(server + "/api/_snapshot")[0] == 404
    assert _post(server + "/api/missing")[0] == 404


def test_each_page_calls_its_own_api(server: str, fonts_folder: Path) -> None:
    # Nothing answers for OTF Stemhist until FontThings has opened it, on the fonts of its folder.
    assert _post(server + "/stemhist/state")[0] == 404
    assert _post(server + "/api/tool_open", "stemhist")[0] == 500
    assert _post(server + "/api/open", str(fonts_folder))[0] == 200
    assert _post(server + "/api/tool_open", "stemhist")[0] == 200
    status, state = _post(server + "/stemhist/initial")
    assert status == 200 and isinstance(state, dict) and len(state["fonts"]) == 2
    assert _post(server + "/stemhist/snapshot")[0] == 404
    assert _post(server + "/stemhist/_works")[0] == 404


def test_a_window_has_one_api_for_every_tool(fonts_folder: Path) -> None:
    """pywebview gives the page one object: what a tool is asked goes through it."""
    api = Api(str(fonts_folder))
    api.initial()
    with pytest.raises(ValueError, match="stemhist has no state"):
        api.tool_call("stemhist", "state", [])
    api.tool_open("stemhist")
    assert "fonts" in api.tool_call("stemhist", "initial", [])
    for name in ("_works", "missing"):
        with pytest.raises(ValueError, match="stemhist has no"):
            api.tool_call("stemhist", name, [])
