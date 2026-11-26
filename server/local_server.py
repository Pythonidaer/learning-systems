"""Same-origin local server. Courses and learner records come from SQLite."""

from __future__ import annotations

from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlparse

from server.content import catalog_document, course_slug
from server.db import DEFAULT_DATABASE, ROOT, connect, database_ready
from server.learner import ProgressError, import_backup, read_progress, replace_progress

HOST = "127.0.0.1"
DEFAULT_PORT = 4174
MAX_BODY = 20 * 1024 * 1024
MODE_SNIPPET = '<script>window.learningSystemsMode="sqlite";</script>'


class LocalServer(HTTPServer):
    allow_reuse_address = True

    def __init__(self, server_address, database_path: Path):
        self.database_path = Path(database_path)
        super().__init__(server_address, LocalHandler)


class LocalHandler(BaseHTTPRequestHandler):
    server_version = "LearningSystemsLocal/1"

    def do_GET(self):
        self.dispatch()

    def do_PUT(self):
        self.dispatch()

    def do_POST(self):
        self.dispatch()

    def log_message(self, fmt, *args):
        message = fmt % args
        if self.path.startswith("/api/") or self.path in {"/", "/index.html"}:
            print(f"{self.address_string()} {message}", flush=True)

    def dispatch(self):
        if not self.origin_allowed():
            self.send_json(
                403,
                {
                    "error": "This local studio only accepts requests from this computer."
                },
            )
            return
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        try:
            if path == "/api/health":
                self.health()
                return
            if path == "/api/catalog":
                self.catalog()
                return
            if path == "/api/progress" and self.command == "GET":
                self.progress()
                return
            if path == "/api/progress" and self.command == "PUT":
                self.save_progress()
                return
            if path == "/api/progress/import" and self.command == "POST":
                self.save_import()
                return
            if path.startswith("/api/courses/"):
                slug = path.removeprefix("/api/courses/").strip("/")
                self.course(slug)
                return
            if path.startswith("/api/"):
                self.send_json(404, {"error": "That local API route does not exist."})
                return
            self.static_file(path)
        except ProgressError as error:
            self.send_json(400, {"error": str(error)})
        except json.JSONDecodeError:
            self.send_json(400, {"error": "The request body is not valid JSON."})
        except Exception:
            self.send_json(500, {"error": "The local database request failed."})

    def origin_allowed(self) -> bool:
        host = self.headers.get("Host", "")
        port = self.server.server_address[1]
        allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        if host not in allowed_hosts:
            return False
        if self.headers.get("Sec-Fetch-Site") in {"cross-site", "cross-origin"}:
            return False
        origin = self.headers.get("Origin")
        allowed_origins = {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}
        if origin is None:
            return self.command in {"GET", "HEAD"}
        return origin in allowed_origins

    def health(self):
        self.send_json(
            200,
            {
                "ok": True,
                "mode": "sqlite",
                "database": "data/learning-systems.sqlite",
            },
        )

    def catalog(self):
        if self.command != "GET":
            self.send_json(405, {"error": "Use GET for the catalog."})
            return
        connection = connect(self.server.database_path)
        try:
            payload = catalog_document(connection)
        finally:
            connection.close()
        self.send_json(200, payload)

    def course(self, slug: str):
        if self.command != "GET":
            self.send_json(405, {"error": "Use GET for a course."})
            return
        if not valid_slug(slug):
            self.send_json(404, {"error": "That course was not found in the local database."})
            return
        connection = connect(self.server.database_path)
        try:
            course = course_slug(connection, slug)
        finally:
            connection.close()
        if course is None:
            self.send_json(
                404,
                {"error": "That course was not found in the local database."},
            )
            return
        self.send_json(200, course)

    def progress(self):
        connection = connect(self.server.database_path)
        try:
            payload = read_progress(connection)
        finally:
            connection.close()
        self.send_json(200, payload)

    def save_progress(self):
        payload = self.read_json()
        connection = connect(self.server.database_path)
        try:
            replace_progress(connection, payload)
        finally:
            connection.close()
        self.send_json(200, {"ok": True})

    def save_import(self):
        payload = self.read_json()
        connection = connect(self.server.database_path)
        try:
            state = import_backup(connection, payload)
        finally:
            connection.close()
        self.send_json(200, state)

    def read_json(self):
        content_type = self.headers.get("Content-Type", "")
        if not content_type.startswith("application/json"):
            raise ProgressError("Send JSON with Content-Type application/json.")
        length_header = self.headers.get("Content-Length")
        if length_header is None or not length_header.isdigit():
            raise ProgressError("The request needs a Content-Length.")
        length = int(length_header)
        if length <= 0 or length > MAX_BODY:
            raise ProgressError("This backup is too large.")
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def static_file(self, path: str):
        if self.command != "GET":
            self.send_json(405, {"error": "That request is not available."})
            return
        relative = "index.html" if path in {"", "/"} else path.lstrip("/")
        if relative.startswith("content/"):
            root = ROOT / "content"
            target = safe_path(root, relative.removeprefix("content/"))
        else:
            root = ROOT / "web"
            target = safe_path(root, relative)
        if target is None:
            self.send_error(404)
            return
        if target.name == "index.html":
            page = target.read_text(encoding="utf-8")
            if MODE_SNIPPET not in page:
                page = page.replace("<head>", f"<head>\n    {MODE_SNIPPET}", 1)
            body = page.encode("utf-8")
            content_type = "text/html; charset=utf-8"
        else:
            body = target.read_bytes()
            content_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if target.suffix == ".js":
                content_type = "text/javascript; charset=utf-8"
            elif target.suffix == ".css":
                content_type = "text/css; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status: int, payload) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)


def valid_slug(slug: str) -> bool:
    if not slug or not slug.isascii() or not slug.islower():
        return False
    return bool(slug.replace("-", "").isalnum()) and "--" not in slug


def safe_path(root: Path, relative: str) -> Path | None:
    if relative == "" or relative.startswith("/") or "\\" in relative or "\x00" in relative:
        return None
    candidate = (root / relative).resolve()
    try:
        candidate.relative_to(root.resolve())
    except ValueError:
        return None
    if not candidate.is_file():
        return None
    return candidate


def make_server(port: int = DEFAULT_PORT, database_path: Path | None = None) -> LocalServer:
    database = Path(database_path) if database_path is not None else DEFAULT_DATABASE
    if not database_ready(database):
        raise SystemExit(
            "The local database is not initialized. From the repository root, run:\n"
            "  python3 -m server setup"
        )
    return LocalServer((HOST, port), database)


def serve(port: int = DEFAULT_PORT, database_path: Path | None = None) -> None:
    server = make_server(port, database_path)
    bound = server.server_address[1]
    print(f"Learning Systems local studio at http://{HOST}:{bound}", flush=True)
    print(f"Database: {server.database_path}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.", flush=True)
    finally:
        server.server_close()
