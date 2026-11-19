"""管理平台页面流程。"""
from __future__ import annotations

import json
import sys
import threading
import unittest
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlencode, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from linkee_admin.app import AdminApp
from linkee_admin.store import Store
from linkee_admin.tokens import verify_rs256


class EngineHandler(BaseHTTPRequestHandler):
    def _auth(self) -> bool:
        if self.headers.get("Authorization") != "Bearer admin-token-0123456789":
            self._json({"error": "unauthorized"}, 401)
            return False
        return True

    def do_GET(self) -> None:
        if not self._auth():
            return
        path = urlparse(self.path).path
        if path == "/admin/policy":
            self._json({"grants": [], "revoked": []})
            return
        if path == "/admin/experiences":
            self._json({"items": [{"id": "exp-1", "name": "部署", "person": "zhangsan", "status": "pending", "excerpt": "先检查环境"}]})
            return
        self._json({"error": "not found"}, 404)

    def do_POST(self) -> None:
        if not self._auth():
            return
        length = int(self.headers.get("Content-Length", "0"))
        payload = json.loads(self.rfile.read(length).decode("utf-8"))
        self.server.calls.append((self.path, payload))
        self._json({"ok": True})

    def do_DELETE(self) -> None:
        self.do_POST()

    def _json(self, payload: dict, status: int = 200) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def log_message(self, fmt: str, *args: object) -> None:
        return


class AdminFlowTests(unittest.TestCase):
    def test_operator_can_issue_grant_and_revoke(self):
        engine = ThreadingHTTPServer(("127.0.0.1", 0), EngineHandler)
        engine.calls = []
        engine_thread = threading.Thread(target=engine.serve_forever, daemon=True)
        engine_thread.start()
        with tempfile_dir() as directory:
            store = Store(Path(directory) / "admin.sqlite")
            app = AdminApp(store, Path(directory) / "keys")
            from linkee_admin.app import Handler

            httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
            httpd.app = app
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            try:
                port = httpd.server_address[1]
                engine_port = engine.server_address[1]
                client = Client(port)
                client.post("/setup", {"username": "admin", "password": "password-1"})
                page = client.get("/")
                self.assertIn("连接记忆服务", page)
                csrf = _csrf(page)
                client.post("/", {"csrf": csrf, "engine_url": f"http://127.0.0.1:{engine_port}", "admin_token": "admin-token-0123456789"})
                client.post("/workspaces", {"csrf": csrf, "name": "alpha", "title": "产品组"})
                team = client.get("/workspaces/alpha")
                self.assertIn("产品组", team)
                client.post("/workspaces/alpha/members", {"csrf": csrf, "person": "zhangsan", "display_name": "张三", "role": "member"})
                team = client.get("/workspaces/alpha")
                self.assertIn("张三", team)
                member_id = store.members("alpha")[0]["id"]
                client.post("/workspaces/alpha/clients", {"csrf": csrf, "member_id": str(member_id), "name": "cursor"})
                client_id = store.clients("alpha")[0]["id"]
                client.post("/workspaces/alpha/tokens", {"csrf": csrf, "client_id": str(client_id), "hours": "24"})
                revealed = client.last_body
                self.assertIn("eyJ", revealed)
                token = revealed.split("<textarea", 1)[1].split(">", 1)[1].split("</textarea>", 1)[0]
                claims = verify_rs256(app.private.public_key(), token)
                self.assertEqual((claims["sub"], claims["ws"], claims["client"], claims["role"]), ("zhangsan", "alpha", "cursor", "member"))
                client.post("/workspaces/alpha/grants", {"csrf": csrf, "reader": "lisi", "subject": "zhangsan"})
                issued = store.issued("alpha")[0]
                client.post("/workspaces/alpha/revoke", {"csrf": csrf, "jti": issued["jti"]})
                client.post("/workspaces/alpha/approve", {"csrf": csrf, "id": "exp-1"})
                paths = [item[0] for item in engine.calls]
                self.assertIn("/admin/grants", paths)
                self.assertIn("/admin/revocations", paths)
                self.assertIn("/admin/experiences/approve", paths)
                self.assertEqual(store.issued("alpha")[0]["revoked_at"] is not None, True)
            finally:
                httpd.shutdown()
                httpd.server_close()
                thread.join(timeout=5)
                store.close()
                engine.shutdown()
                engine.server_close()
                engine_thread.join(timeout=5)


class Client:
    def __init__(self, port: int) -> None:
        self.port = port
        self.cookie = ""
        self.location = "/"
        self.last_body = ""

    def get(self, path: str) -> str:
        connection = HTTPConnection("127.0.0.1", self.port, timeout=5)
        connection.request("GET", path, headers={"Cookie": self.cookie})
        response = connection.getresponse()
        body = response.read().decode("utf-8")
        self._cookie(response)
        connection.close()
        return body

    def post(self, path: str, form: dict[str, str]) -> None:
        raw = urlencode(form).encode("utf-8")
        connection = HTTPConnection("127.0.0.1", self.port, timeout=10)
        connection.request(
            "POST",
            path,
            body=raw,
            headers={"Content-Type": "application/x-www-form-urlencoded", "Cookie": self.cookie},
        )
        response = connection.getresponse()
        response.read()
        self._cookie(response)
        if response.status == 303:
            self.location = response.getheader("Location") or "/"
            if self.location.startswith("/"):
                self.last_body = self.get(self.location)
        connection.close()

    def _cookie(self, response) -> None:
        raw = response.getheader("Set-Cookie")
        if raw and "linkee_admin=" in raw:
            self.cookie = raw.split(";", 1)[0]


def _csrf(page: str) -> str:
    return page.split('name="csrf" value="', 1)[1].split('"', 1)[0]


class tempfile_dir:
    def __enter__(self):
        import tempfile

        self._tmp = tempfile.TemporaryDirectory()
        return self._tmp.__enter__()

    def __exit__(self, exc_type, exc, tb):
        return self._tmp.__exit__(exc_type, exc, tb)


if __name__ == "__main__":
    unittest.main()
