"""管理平台页面流程。"""
from __future__ import annotations

import base64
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
        if path == "/admin/memories":
            self._json({"items": [{"id": "m-1", "layer": "team", "person": "admin", "excerpt": "周会在周一"}]})
            return
        if path == "/admin/experiences":
            self._json({"items": [{"id": "exp-1", "name": "部署", "person": "zhangsan", "status": "pending", "excerpt": "先检查环境"}]})
            return
        self._json({"error": "not found"}, 404)

    def do_POST(self) -> None:
        if urlparse(self.path).path == "/mcp":
            self._mcp()
            return
        if not self._auth():
            return
        length = int(self.headers.get("Content-Length", "0"))
        payload = json.loads(self.rfile.read(length).decode("utf-8"))
        self.server.calls.append((self.path, payload))
        self._json({"ok": True})

    def do_DELETE(self) -> None:
        self.do_POST()

    def _mcp(self) -> None:
        """假的 MCP 入口：记下令牌里的身份，按角色回不同的召回结果。"""
        length = int(self.headers.get("Content-Length", "0"))
        message = json.loads(self.rfile.read(length).decode("utf-8"))
        token = self.headers.get("Authorization", "")[7:]
        claims = json.loads(base64.urlsafe_b64decode(token.split(".")[1] + "==="))
        if message["method"] == "initialize":
            raw = json.dumps({"jsonrpc": "2.0", "id": 1, "result": {}}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Mcp-Session-Id", "s-1")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        name, arguments = message["params"]["name"], message["params"]["arguments"]
        self.server.mcp_calls.append((claims["sub"], claims["role"], name, arguments, self.headers.get("Mcp-Session-Id")))
        if claims["role"] == "ingestor" and name == "memory_recall":
            result = {"isError": True, "content": [{"type": "text", "text": "PermissionError: 无权调用 memory_recall"}]}
        elif name == "memory_recall":
            hits = [{"id": "m-1", "layer": "team", "person": "admin", "content": "周会在周一"}]
            if claims["sub"] == "zhangsan":
                hits.append({"id": "m-2", "layer": "member", "person": "zhangsan", "content": "我喜欢深色主题"})
            result = {"structuredContent": {"count": len(hits), "results": hits}}
        else:
            result = {"structuredContent": {"id": "new-1", "layer": arguments.get("layer")}}
        # 用事件流格式回，顺带测解析
        raw = ("event: message\ndata: " + json.dumps({"jsonrpc": "2.0", "id": 2, "result": result}) + "\n\n").encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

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


class ApiFlowTests(unittest.TestCase):
    def setUp(self):
        self.engine = ThreadingHTTPServer(("127.0.0.1", 0), EngineHandler)
        self.engine.calls = []
        self.engine.mcp_calls = []
        self.engine_thread = threading.Thread(target=self.engine.serve_forever, daemon=True)
        self.engine_thread.start()
        self.tmp = tempfile_dir()
        directory = Path(self.tmp.__enter__())
        self.store = Store(directory / "admin.sqlite")
        console = directory / "console"
        (console / "assets").mkdir(parents=True)
        (console / "index.html").write_text("<div id=root></div>", encoding="utf-8")
        (console / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
        self.app = AdminApp(self.store, directory / "keys", console)
        from linkee_admin.app import Handler

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.httpd.app = self.app
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.port = self.httpd.server_address[1]
        self.token = ""

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=5)
        self.store.close()
        self.engine.shutdown()
        self.engine.server_close()
        self.engine_thread.join(timeout=5)
        self.tmp.__exit__(None, None, None)

    def call(self, method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
        connection = HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        connection.request(method, path, body=None if body is None else json.dumps(body), headers=headers)
        response = connection.getresponse()
        raw = response.read()
        connection.close()
        return response.status, json.loads(raw) if raw else {}

    def test_full_flow_over_api(self):
        self.assertEqual(self.call("GET", "/api/status"), (200, {"needsSetup": True}))
        self.assertEqual(self.call("GET", "/api/overview")[0], 401)
        status, body = self.call("POST", "/api/setup", {"username": "admin", "password": "password-1"})
        self.assertEqual(status, 200)
        self.token = body["token"]
        self.assertEqual(self.call("POST", "/api/setup", {"username": "other", "password": "password-1"})[0], 409)

        engine_url = f"http://127.0.0.1:{self.engine.server_address[1]}"
        status, settings = self.call("PUT", "/api/settings", {"engineUrl": engine_url, "adminToken": "admin-token-0123456789"})
        self.assertEqual(status, 200)
        self.assertTrue(settings["hasToken"])
        self.assertNotIn("admin-token-0123456789", json.dumps(settings))
        # 留空令牌时保留原来的值
        self.assertEqual(self.call("PUT", "/api/settings", {"engineUrl": engine_url, "adminToken": ""})[0], 200)
        self.assertTrue(self.call("POST", "/api/engine/check")[1]["ok"])

        self.assertEqual(self.call("POST", "/api/workspaces", {"name": "alpha", "title": "产品组"})[0], 201)
        self.assertEqual(self.call("POST", "/api/workspaces", {"name": "alpha"})[0], 409)
        status, member = self.call("POST", "/api/workspaces/alpha/members", {"person": "zhangsan", "display_name": "张三", "role": "member"})
        self.assertEqual(status, 201)
        self.call("POST", "/api/workspaces/alpha/members", {"person": "lisi", "role": "admin"})
        status, client = self.call("POST", "/api/workspaces/alpha/clients", {"member_id": member["id"], "name": "cursor"})
        self.assertEqual(status, 201)

        status, issued = self.call("POST", "/api/workspaces/alpha/tokens", {"client_id": client["id"], "hours": 24})
        self.assertEqual(status, 201)
        claims = verify_rs256(self.app.private.public_key(), issued["token"])
        self.assertEqual((claims["sub"], claims["ws"], claims["client"]), ("zhangsan", "alpha", "cursor"))
        self.assertEqual(self.store.take_reveal(issued["jti"]), "")
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/tokens", {"client_id": client["id"], "hours": 9999})[0], 400)

        status, detail = self.call("GET", "/api/workspaces/alpha")
        self.assertEqual(status, 200)
        self.assertEqual([item["person"] for item in detail["members"]], ["lisi", "zhangsan"])
        self.assertEqual(len(detail["tokens"]), 1)

        self.assertEqual(self.call("POST", "/api/workspaces/alpha/grants", {"reader": "lisi", "subject": "zhangsan"})[0], 200)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/grants", {"reader": "lisi", "subject": "lisi"})[0], 400)
        self.assertEqual(self.call("DELETE", "/api/workspaces/alpha/grants", {"reader": "lisi", "subject": "zhangsan"})[0], 200)
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/experiences")[1]["items"][0]["id"], "exp-1")
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/experiences/exp-1/approve")[0], 200)
        self.assertEqual(self.call("POST", f"/api/workspaces/alpha/tokens/{issued['jti']}/revoke")[0], 200)
        self.assertEqual(self.call("POST", f"/api/workspaces/alpha/tokens/{issued['jti']}/revoke")[0], 409)

        paths = [item[0] for item in self.engine.calls]
        for expected in ("/admin/grants", "/admin/revocations", "/admin/experiences/approve"):
            self.assertIn(expected, paths)
        overview = self.call("GET", "/api/overview")[1]
        self.assertEqual(overview["totals"]["members"], 2)
        self.assertEqual(overview["totals"]["activeTokens"], 0)
        self.assertEqual(self.call("GET", "/api/workspaces/nope")[0], 404)

        self.assertEqual(self.call("POST", "/api/logout")[0], 200)
        self.assertEqual(self.call("GET", "/api/me")[0], 401)

    def test_playground_separates_team_and_personal_memory(self):
        _status, body = self.call("POST", "/api/setup", {"username": "admin", "password": "password-1"})
        self.token = body["token"]
        engine_url = f"http://127.0.0.1:{self.engine.server_address[1]}"
        self.call("PUT", "/api/settings", {"engineUrl": engine_url, "adminToken": "admin-token-0123456789"})
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        for person, role in (("zhangsan", "member"), ("lisi", "member"), ("bot", "team_bot"), ("feed", "ingestor")):
            self.call("POST", "/api/workspaces/alpha/members", {"person": person, "role": role})

        status, saved = self.call("POST", "/api/workspaces/alpha/playground/save", {"as": "zhangsan", "content": "我喜欢深色主题"})
        self.assertEqual((status, saved["layer"]), (201, "member"))
        status, saved = self.call("POST", "/api/workspaces/alpha/playground/save", {"as": "@team", "content": "周会在周一"})
        self.assertEqual((status, saved["layer"]), (201, "team"))
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/playground/save", {"as": "bot", "content": "x"})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/playground/save", {"as": "stranger", "content": "x"})[0], 400)
        # 个人写入用成员自己的身份，团队写入用管理员角色，且都带着会话
        self.assertEqual([call[:2] for call in self.engine.mcp_calls], [("zhangsan", "member"), ("admin", "admin")])
        self.assertTrue(all(call[4] == "s-1" for call in self.engine.mcp_calls))

        status, recall = self.call("POST", "/api/workspaces/alpha/playground/recall", {"query": "偏好", "people": ["zhangsan", "lisi", "feed"]})
        self.assertEqual(status, 200)
        columns = {column["person"]: column for column in recall["columns"]}
        self.assertEqual([hit["layer"] for hit in columns["zhangsan"]["results"]], ["team", "member"])
        self.assertEqual([hit["layer"] for hit in columns["lisi"]["results"]], ["team"])
        self.assertIn("无权调用", columns["feed"]["error"])
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/memories")[1]["items"][0]["layer"], "team")

    def test_engine_errors_become_502(self):
        _status, body = self.call("POST", "/api/setup", {"username": "admin", "password": "password-1"})
        self.token = body["token"]
        self.call("PUT", "/api/settings", {"engineUrl": "http://127.0.0.1:1", "adminToken": "admin-token-0123456789"})
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        status, body = self.call("GET", "/api/workspaces/alpha/experiences")
        self.assertEqual(status, 502)
        self.assertIn("连不上记忆服务", body["detail"])

    def test_console_files_and_spa_fallback(self):
        def get(path: str) -> tuple[int, str, str]:
            connection = HTTPConnection("127.0.0.1", self.port, timeout=5)
            connection.request("GET", path)
            response = connection.getresponse()
            body = response.read().decode("utf-8")
            connection.close()
            return response.status, response.getheader("Content-Type") or "", body

        self.assertEqual(get("/console/assets/app.js")[:2], (200, "text/javascript; charset=utf-8"))
        self.assertIn("root", get("/console/workspaces/alpha")[2])
        self.assertIn("root", get("/console/../../admin.sqlite")[2])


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
