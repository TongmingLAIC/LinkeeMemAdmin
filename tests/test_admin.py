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
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from linkee_admin.app import AdminApp
from linkee_admin.store import Store
from linkee_admin.tokens import verify_rs256

TOKEN = "admin-token-0123456789"
VIEWS = ("overview", "devices", "shortcuts", "kb", "db", "graph", "skills", "evolution", "dream", "requests")


class EngineHandler(BaseHTTPRequestHandler):
    def _auth(self) -> bool:
        if self.headers.get("Authorization") != f"Bearer {TOKEN}":
            self._json({"error": "unauthorized"}, 401)
            return False
        return True

    def do_GET(self) -> None:
        if self.path == "/health":
            self.server.health_authorization = self.headers.get("Authorization")
            if getattr(self.server, "old", False):
                self._json({"error": "not found"}, 404)
            else:
                self._json({"ok": True, "version": getattr(self.server, "version", "0.1.1")})
            return
        parsed = urlparse(self.path)
        path = parsed.path
        if path.startswith("/member/"):
            # 成员视图：不认管理令牌，只记下令牌里的身份和查询参数。
            token = self.headers.get("Authorization", "")[7:]
            try:
                claims = json.loads(base64.urlsafe_b64decode(token.split(".")[1] + "==="))
            except Exception:  # noqa: BLE001
                self._json({"error": "unauthorized"}, 401)
                return
            query = parse_qs(parsed.query)
            self.server.member_calls.append((path, claims, query))
            if path == "/member/overview":
                summary = {"id": "m-1", "kind": "fact", "layer": "member", "person": claims["sub"], "excerpt": "我喜欢深色主题",
                           "recallCount": 1, "lastRecalledAt": None, "createdAt": 1_700_000_000, "validTo": ""}
                self._json({"mode": "enterprise", "workspace": claims["ws"], "person": claims["sub"], "readable": ["lisi"],
                            "generatedAt": 1_700_000_100, "total": 1, "layers": {"team": 0, "mine": 1, "others": 0}, "recent30": 1,
                            "byKind": {"fact": 1}, "byOrigin": {"agent": 1}, "byPerson": [{"person": claims["sub"], "layer": "member", "count": 1}],
                            "trend": [{"day": "2026-12-27", "count": 1}], "topRecalled": [summary], "expiring": [], "recent": [summary]})
                return
            if path == "/member/memories":
                self._json({"total": 1, "offset": int(query.get("offset", ["0"])[0]), "limit": int(query.get("limit", ["200"])[0]),
                            "items": [{"id": "m-1", "kind": "fact", "layer": "member", "person": claims["sub"], "excerpt": "我喜欢深色主题",
                                       "recallCount": 1, "lastRecalledAt": None, "createdAt": 1_700_000_000, "validTo": ""}]})
                return
            if path == "/member/memory":
                if query.get("id", [""])[0] == "missing":
                    self._json({"error": "没有这条记忆，或者你没有权限查看"}, 404)
                    return
                self._json({"item": {"id": "m-1", "kind": "fact", "layer": "member", "person": claims["sub"], "agent": "codex",
                                     "origin": "agent", "reviewStatus": "", "content": "我喜欢深色主题", "excerpt": "我喜欢深色主题",
                                     "createdAt": 1_700_000_000, "updatedAt": 1_700_000_000, "occurredAt": "", "validFrom": "", "validTo": "",
                                     "supersedes": "", "recallCount": 1, "lastRecalledAt": None, "sourceCount": 0}})
                return
            self._json({"error": "not found"}, 404)
            return
        
        if not self._auth():
            return
        if path.startswith(("/admin/tidy/", "/admin/conflict", "/admin/departures/")):
            self.server.governance_query = parse_qs(parsed.query)
            if path.endswith("/export"):
                raw = b'{"id":"m1"}\n{"id":"m2"}\n'
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
                return
            self._json({"items": [], "groups": [], "id": "c"})
            return
        if path in {"/admin/events", "/admin/event"}:
            self.server.event_query = parse_qs(parsed.query)
            self._json({"events": []})
            return
        if path in {"/admin/records", "/admin/shares"}:
            self.server.record_query = parse_qs(parsed.query)
            self._json({"records" if path == "/admin/records" else "shares": []})
            return
        if path in {"/admin/terms", "/admin/projects", "/admin/private-audit"}:
            items = [{"created_at": "2026-01-01T00:00:00+00:00", "detail": "读取甲 1 条", "operator": "admin"}] if path == "/admin/private-audit" else []
            self._json({"workspace": parse_qs(parsed.query)["workspace"][0], "items": items, "projects": {}})
            return
        if path == "/admin/settings":
            workspace = parse_qs(parsed.query)["workspace"][0]
            self._json({"workspace": workspace, "settings": {"recall.layer_quota": 0.5}, "ignored": []})
        if path == "/admin/status":
            mode = getattr(self.server, "mode", "enterprise")
            self._json({"mode": mode, "profile": getattr(self.server, "profile", "shared")})
            return
        if path == "/admin/libraries":
            self._json({"items": getattr(self.server, "libraries", ["alpha"]), "current": "shared"})
            return
        if path == "/admin/team-proposals":
            query = parse_qs(parsed.query)
            self.server.last_proposals_query = query
            self._json({"workspace": query.get("workspace", [""])[0], "items": [
                {"id": "p-1", "kind": "fact", "content": "周会在周一", "person": "zhangsan", "layer": "team", "origin": "rollup",
                 "reviewStatus": "pending", "people": ["zhangsan"], "sourceIds": ["m-1"], "conflicts": ["t-old"], "suggestedSupersedes": "t-old",
                 "flags": [], "submittedBy": "zhangsan", "approvedBy": "", "approvedAt": "", "rejectedReason": "", "occurredAt": "", "createdAt": 1_700_000_000,
                 "singleSource": True, "audience": {"persons": [], "groups": []}, "confirmations": [], "confirmCount": 0,
                 "perspectives": [{"id": "p-view", "person": "lisi", "content": "只针对主库", "status": "open", "createdAt": ""}]},
            ]})
            return
        if path == "/admin/materials":
            query = parse_qs(parsed.query)
            self.server.last_materials_query = query
            self._json({"workspace": query.get("workspace", [""])[0], "items": [
                {"id": "mat-1", "tool": "memory_save", "label": "周一例会", "status": "done", "chars": 120, "sha256": "abc",
                 "createdAt": 1_700_000_000, "memories": 1, "memoriesTotal": 2},
            ]})
            return
        if path == "/admin/policy":
            if getattr(self.server, "mode", "enterprise") == "personal":
                self._json({"error": "not found"}, 404)
                return
            self._json({"grants": getattr(self.server, "policy_grants", []), "revoked": getattr(self.server, "policy_revoked", [])})
            return
        if path == "/admin/devices":
            self._json({"workspace": parse_qs(parsed.query).get("workspace", [""])[0], "items": [
                {"id": "watch-linlan", "type": "watch", "name": "林岚的手表", "platform": "vela", "owner": "linlan", "layer": "member",
                 "agents": ["xiaoai-watch"], "verified": True, "graphSynced": False, "memoryCount": 2, "firstSeenAt": 1_700_000_000, "lastSeenAt": 1_700_000_500},
            ]})
            return
        if path.startswith("/admin/") and path.rsplit("/", 1)[1] in VIEWS:
            # 只读汇总接口。old=True 模拟版本较旧、还没有这些接口的记忆服务。
            if getattr(self.server, "old", False):
                self._json({"error": "not found"}, 404)
                return
            query = parse_qs(parsed.query)
            workspace = query.get("workspace", [""])[0]
            name = path.rsplit("/", 1)[1]
            if name == "overview":
                self._json(
                    {
                        "workspace": workspace,
                        "memories": {"total": 3, "active": 3, "archived": 0, "byPerson": getattr(self.server, "people", {}).get(workspace, [])},
                        "experiences": {"pending": 1, "approved": 0, "rejected": 0},
                        "counts": {"shortcuts": 1, "kbDocuments": 2, "kbChunks": 5, "tables": 1, "graphNodes": 4, "graphEdges": 3, "skills": 6},
                    }
                )
                return
            self._json({"dimension": name, "workspace": workspace, "q": query.get("q", [""])[0], "entity": query.get("entity", [""])[0],
                        "full": query.get("full", [""])[0]})
            return
        if path == "/admin/memories":
            self.server.last_memories_query = parse_qs(parsed.query)
            self._json({"items": [{"id": "m-1", "layer": "team", "person": "admin", "excerpt": "周会在周一", "recordStatus": "active"}]})
            return
        if path in {"/admin/kb/document", "/admin/db/rows", "/admin/audit", "/admin/kb/versions",
                    "/admin/recycle", "/admin/materials/pending"}:
            query = parse_qs(parsed.query)
            self.server.material_query = (path, query)
            if path == "/admin/kb/document":
                self._json({"workspace": query.get("workspace", [""])[0], "source": query.get("source", [""])[0],
                            "chunks": [], "text": "海星计划", "layer": "team", "person": "admin", "project": "", "updatedAt": ""})
            elif path == "/admin/db/rows":
                self._json({"table": query.get("table", [""])[0], "columns": ["name"], "rows": [{"_rowid": 1, "name": "甲"}], "truncated": False})
            elif path == "/admin/kb/versions":
                self._json({"workspace": "alpha", "source": query.get("source", [""])[0], "versions": []})
            elif path == "/admin/recycle":
                self._json({"workspace": query.get("workspace", [""])[0], "items": []})
            elif path == "/admin/materials/pending":
                self._json({"workspace": query.get("workspace", [""])[0], "items": []})
            else:
                self._json({"workspace": query.get("workspace", [""])[0], "items": [{"id": 1, "at": "2026-01-01T00:00:00+00:00",
                                                                                     "operator": "admin", "action": "kb_upload",
                                                                                     "target": "a.md", "detail": ""}]})
            return
        if path == "/admin/memory":
            self._json({"id": "m-1", "layer": "team", "person": "admin", "content": "周会在周一", "recordStatus": "active", "supersedes": ""})
            return
        if path in {"/admin/experience", "/admin/experiences"}:
            self.server.review_query = parse_qs(parsed.query)
        if path == "/admin/experiences":
            self._json({"items": [{"id": "exp-1", "name": "部署", "person": "zhangsan", "status": "pending", "excerpt": "先检查环境"}]})
            return
        if path == "/admin/experience":
            self._json({"id": "exp-1", "name": "部署", "person": "zhangsan", "status": "pending", "content": "# 部署\n先检查环境"})
            return
        self._json({"error": "not found"}, 404)

    def do_POST(self) -> None:
        if urlparse(self.path).path == "/mcp":
            self._mcp()
            return
        if not self._auth():
            return
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8") if length else ""
        payload = json.loads(raw) if raw else {}
        path = urlparse(self.path).path
        self.server.calls.append((path, payload))
        if path == "/admin/policy":
            self.server.policy_grants = payload.get("grants") or []
            self.server.policy_revoked = payload.get("revoked") or []
            self._json({"grants": self.server.policy_grants, "revoked": self.server.policy_revoked})
            return
        if path == "/admin/departures" and getattr(self.server, "reject_departure", False):
            self._json({"error": "temporary"}, 503)
            return
        if path == "/admin/team-proposals/approve":
            if not payload.get("supersedes") and payload.get("id") == "p-conflict":
                self._json({"error": "候选与已有团队记忆冲突，请指定 supersedes"}, 400)
                return
            reply = {"id": payload.get("id"), "reviewStatus": "approved", "layer": "team"}
            if payload.get("supersedes"):
                reply["superseded"] = payload["supersedes"]
            if payload.get("audience"):
                reply["audience"] = payload["audience"]
            self._json(reply)
            return
        if path == "/admin/team-proposals/resolve-perspective":
            if payload.get("perspectiveId") == "missing":
                self._json({"error": "没有这个视角：missing"}, 400)
                return
            self._json({"id": payload.get("id"), "perspectiveId": payload.get("perspectiveId"), "status": "merged" if payload.get("action") == "merge" else "dismissed",
                        "contentUpdated": bool(payload.get("content"))})
            return
        if path == "/admin/team-proposals/reject":
            self._json({"id": payload.get("id"), "reviewStatus": "rejected"})
            return
        if path == "/admin/team-proposals/resolve-flag":
            self._json({"id": payload.get("id"), "resolution": payload.get("action"), "recordStatus": "active"})
            return
        if path == "/admin/materials/withdraw":
            if payload.get("id") != "mat-1":
                self._json({"error": "素材不存在"}, 400)
                return
            self._json({"id": "mat-1", "status": "withdrawn", "memories": 2 if payload.get("hard") else 1, "hard": bool(payload.get("hard"))})
        if path.startswith(("/admin/kb/", "/admin/db/", "/admin/graph/")):
            self._json({"ok": True, "path": path})
            return
        if path == "/admin/experiences/approve" and getattr(self.server, "approve_reply", None) is not None:
            # 较新的记忆服务会说明有没有同时发布成技能。
            self._json(self.server.approve_reply)
            return
        self._json({"ok": True, "content": payload.get("content", ""), "recordStatus": "archived" if path.endswith("/archive") else "active"})

    def do_PUT(self) -> None:
        self.do_POST()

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
            hits = [
                {
                    "id": "m-1",
                    "layer": "team",
                    "person": "admin",
                    "content": "周会在周一",
                    "score": 0.91,
                    "occurredAt": "2026-11-26T08:00:00+00:00",
                    "matchSource": "keyword+vector",
                    "recallCount": 4,
                }
            ]
            if claims["sub"] == "zhangsan":
                hits.append(
                    {
                        "id": "m-2",
                        "layer": "member",
                        "person": "zhangsan",
                        "content": "我喜欢深色主题",
                        "score": 0.73,
                        "occurredAt": "2026-11-25T08:00:00+00:00",
                        "matchSource": "keyword",
                        "recallCount": 1,
                    }
                )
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
    """旧网页已经关掉，根路径只跳到控制台，不再回管理令牌。"""

    def test_home_redirects_to_the_console(self):
        with tempfile_dir() as directory:
            store = Store(Path(directory) / "admin.sqlite")
            app = AdminApp(store, Path(directory) / "keys")
            from linkee_admin.app import Handler

            httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
            httpd.app = app
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            try:
                connection = HTTPConnection("127.0.0.1", httpd.server_address[1], timeout=5)
                connection.request("GET", "/")
                response = connection.getresponse()
                body = response.read()
                self.assertEqual(response.status, 303)
                self.assertEqual(response.getheader("Location"), "/console/")
                self.assertNotIn(b"admin_token", body)
                connection.close()
                connection = HTTPConnection("127.0.0.1", httpd.server_address[1], timeout=5)
                connection.request(
                    "POST",
                    "/",
                    body=b"admin_token=admin-token-0123456789",
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                )
                response = connection.getresponse()
                body = response.read()
                connection.close()
                self.assertEqual(response.status, 405)
                self.assertNotIn(b"admin-token-0123456789", body)
            finally:
                httpd.shutdown()
                httpd.server_close()
                thread.join(timeout=5)
                store.close()


class ApiFlowTests(unittest.TestCase):
    def setUp(self):
        self.engine = ThreadingHTTPServer(("127.0.0.1", 0), EngineHandler)
        self.engine.calls = []
        self.engine.mcp_calls = []
        self.engine.member_calls = []
        self.engine.people = {}
        self.engine.old = False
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
        first_hit = columns["zhangsan"]["results"][0]
        self.assertEqual((first_hit["score"], first_hit["matchSource"], first_hit["recallCount"]), (0.91, "keyword+vector", 4))
        self.assertEqual(first_hit["occurredAt"], "2026-11-26T08:00:00+00:00")
        self.assertEqual([hit["layer"] for hit in columns["lisi"]["results"]], ["team"])
        self.assertIn("无权调用", columns["feed"]["error"])
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/memories")[1]["items"][0]["layer"], "team")

    def test_personal_mode_viewer_allows_listing_and_hard_delete(self):
        self.engine.mode = "personal"
        _status, body = self.call("POST", "/api/setup", {"username": "admin", "password": "password-1"})
        self.token = body["token"]
        engine_url = f"http://127.0.0.1:{self.engine.server_address[1]}"
        self.call("PUT", "/api/settings", {"engineUrl": engine_url, "adminToken": "admin-token-0123456789"})
        status, checked = self.call("POST", "/api/engine/check")
        self.assertEqual((status, checked["ok"], checked["mode"]), (200, True, "personal"))
        self.assertEqual(self.call("GET", "/api/personal/memories")[1]["items"][0]["id"], "m-1")
        self.assertEqual(self.call("GET", "/api/personal/memories/m-1")[1]["content"], "周会在周一")
        self.assertEqual(self.call("PUT", "/api/personal/memories/m-1", {"content": "改过"})[0], 200)
        self.assertEqual(self.call("DELETE", "/api/personal/memories/m-1")[0], 200)
        self.assertIn("/admin/memories/delete", [item[0] for item in self.engine.calls])

    def test_personal_experiences_use_the_authenticated_profile(self):
        base = "/api/personal/experiences"
        self.assertEqual(self.call("GET", base)[0], 401)
        self.engine.mode, self.engine.profile = "personal", "my-library"
        self.signIn()
        status = self.call("POST", "/api/engine/check")[1]
        self.assertIsNone(self.engine.health_authorization)
        self.assertEqual((status["version"], status["personalExperiences"]), ("0.1.1", True))
        self.assertEqual(self.call("GET", base + "?workspace=other")[1]["items"][0]["id"], "exp-1")
        self.assertEqual(self.engine.review_query, {"workspace": ["my-library"]})
        item = base + "/exp-1"
        self.assertEqual(self.call("GET", item)[1]["name"], "部署")
        self.assertEqual(self.engine.review_query, {"workspace": ["my-library"], "id": ["exp-1"]})
        self.assertEqual(self.call("PUT", item, {"workspace": "other", "content": "经验正文"})[0], 200)
        self.engine.approve_reply = {"status": "approved", "skill": {"published": True, "name": "deploy"}}
        self.assertEqual(self.call("POST", item + "/approve", {"workspace": "other"})[1]["skill"]["name"], "deploy")
        self.assertEqual(self.call("POST", base + "/exp-2/approve", {"publishSkill": False})[0], 200)
        self.assertEqual(self.call("POST", base + "/exp-3/reject")[0], 200)
        self.assertEqual(self.engine.calls, [
            ("/admin/experiences/update", {"workspace": "my-library", "id": "exp-1", "content": "经验正文", "name": "", "description": ""}),
            ("/admin/experiences/approve", {"workspace": "my-library", "id": "exp-1", "publishSkill": True}),
            ("/admin/experiences/approve", {"workspace": "my-library", "id": "exp-2", "publishSkill": False}),
            ("/admin/experiences/reject", {"workspace": "my-library", "id": "exp-3"}),
        ])
        audit = self.store.recent_audit(10)
        self.assertNotIn("经验正文", str(audit))
        self.assertIn(("通过经验", "my-library/exp-1"), [(row["action"], row["detail"]) for row in audit])

    def test_personal_review_requires_current_mode_and_supported_version(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        path = "/api/personal/experiences/exp-1/approve"
        self.assertEqual(self.call("POST", path)[0], 400)
        self.engine.mode = "personal"
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/experiences/exp-1/approve")[0], 400)
        for version in [None, "unknown", "0.1.0"]:
            self.engine.version = version
            status = self.call("GET", "/api/overview")[1]["engine"]
            self.assertTrue(status["ok"])
            self.assertFalse(status["personalExperiences"])
            self.assertEqual(self.call("POST", path)[0], 409)
        self.engine.old = True
        self.assertEqual(self.call("GET", "/api/personal/memories")[0], 200)
        self.assertFalse(self.call("POST", "/api/engine/check")[1]["personalExperiences"])
        self.assertEqual(self.engine.calls, [])
        self.engine.mode = "enterprise"
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/experiences")[0], 200)

    def test_cross_client_membership_lifecycle(self):
        self.signIn()
        ids = {}
        for name, role in [("a1", "admin"), ("b1", "member"), ("c1", "member")]:
            self.call("POST", "/api/workspaces", {"name": name, "title": "团队 " + name})
            ids[name] = self.call("POST", f"/api/workspaces/{name}/members", {"person": "alex", "role": role})[1]["id"]
        person = "/api/people/alex"
        clients = person + "/cross-clients"
        data = {"name": "laptop", "workspaces": ["a1", "b1"], "workspace": "b1",
                "roles": {"b1": "admin"}, "device_id": "pc-1", "device_type": "pc", "hours": 48}
        self.assertEqual(self.call("POST", clients, data)[0], 409)
        self.engine.version = "0.3.0"
        self.assertTrue(self.call("GET", "/api/overview")[1]["engine"]["crossControls"])
        self.assertEqual(len(self.call("GET", person)[1]["memberships"]), 3)
        for invalid in (["a1", "a1"], ["b1"], ["b1", "other"], ["a1", "c1"], list(range(21))):
            self.assertEqual(self.call("POST", clients, {**data, "workspaces": invalid})[0], 400)
        status, issued = self.call("POST", clients, data)
        self.assertEqual(status, 201, issued.get("detail"))
        claims = verify_rs256(self.app.private.public_key(), issued["token"])
        self.assertEqual((claims["sub"], claims["ws"], claims["wss"]), ("alex", "b1", ["a1", "b1"]))
        self.assertEqual(claims["roles"], {"a1": "admin", "b1": "member"})
        self.assertEqual(claims["role"], "member")
        self.assertEqual(claims["device"]["id"], "pc-1")
        self.assertEqual(self.store.take_reveal(issued["jti"]), "")
        self.assertNotIn(issued["token"], json.dumps(self.call("GET", person)[1]))
        second = self.call("POST", clients, {**data, "name": "watch", "workspaces": ["b1", "c1"]})[1]
        role = f"/api/workspaces/a1/members/{ids['a1']}"
        self.assertEqual(self.call("PUT", role, {"role": "member"})[0], 200)
        self.assertEqual(self.store.cross_tokens("alex", live=True), [])
        self.assertEqual({body["jti"] for path, body in self.engine.calls if path == "/admin/revocations"},
                         {issued["jti"], second["jti"]})
        self.assertEqual(len(self.call("GET", clients)[1]["items"]), 2)
        repeat = {"client_id": issued["client_id"]}
        new = self.call("POST", clients, repeat)[1]
        self.assertEqual(verify_rs256(self.app.private.public_key(), new["token"])["roles"]["a1"], "member")
        self.assertEqual(self.call("DELETE", f"/api/workspaces/b1/members/{ids['b1']}")[1]["revoked"], 1)
        self.assertTrue(self.store.issued_one(new["jti"])["revoked_at"])
        self.assertEqual(self.call("POST", clients, repeat)[0], 400)
        self.assertEqual(self.call("DELETE", clients + "/" + str(issued["client_id"]))[0], 200)

    def test_cross_client_migration_is_idempotent(self):
        import sqlite3
        from contextlib import closing
        from tempfile import TemporaryDirectory

        with TemporaryDirectory() as folder:
            path = Path(folder) / "admin.sqlite"
            with closing(sqlite3.connect(path, isolation_level=None)) as db:
                db.execute("CREATE TABLE members(id INTEGER PRIMARY KEY, workspace TEXT, person TEXT, display_name TEXT, role TEXT, created_at INTEGER)")
                db.execute("INSERT INTO members VALUES (5,'a1','alex','甲','member',2),(6,'b1','alex','乙','admin',3)")
                db.execute("CREATE TABLE workspaces(name TEXT PRIMARY KEY,title TEXT,created_at INTEGER)")
                db.execute("INSERT INTO workspaces VALUES ('a1','研发',1),('b1','设计',2)")
            for _ in range(2):
                with closing(Store(path)) as store:
                    person = store.person("alex")
                    self.assertEqual((person["display_name"], len(person["memberships"])), ("甲", 2))
                    self.assertEqual(store.member(6)["display_name"], "乙")
            self.assertTrue(path.with_suffix(".before-cross-clients.sqlite").exists())

    def test_governance_proxies_and_retryable_departure(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        base = "/api/workspaces/alpha"
        for person in ("alex", "new-owner"):
            self.call("POST", base + "/members", {"person": person})
        self.engine.version = "0.5.0"
        self.assertEqual(self.call("GET", base + "/conflicts")[0], 409)
        self.assertFalse(self.call("GET", "/api/overview")[1]["engine"]["governanceControls"])
        self.engine.version = "0.6.0"
        self.assertTrue(self.call("GET", "/api/overview")[1]["engine"]["governanceControls"])
        for path in ("tidy/status", "tidy/proposals", "conflicts", "conflict", "conflicts/stats"):
            self.assertEqual(self.call("GET", base + "/" + path + "?workspace=x&project=A&cursor=n&id=c")[0], 200)
            self.assertEqual(self.engine.governance_query["workspace"], ["alpha"])
        for path in ("tidy/run", "tidy/proposals/apply", "tidy/proposals/dismiss", "tidy/proposals/undo",
                     "conflicts/resolve", "conflicts/dismiss", "conflicts/undo"):
            body = {"id": "c", "action": "pick", "winner": "m"}
            self.assertEqual(self.call("POST", base + "/" + path, {**body, "workspace": "x"})[0], 200)
            self.assertEqual(self.engine.calls[-1], ("/admin/" + path, {**body, "workspace": "alpha"}))
        self.engine.reject_departure = True
        self.assertEqual(self.call("POST", base + "/departures", {"person": "alex"})[0], 502)
        self.assertIn("alex", [m["person"] for m in self.store.members("alpha")])
        self.engine.reject_departure = False
        self.assertEqual(self.call("POST", base + "/departures", {"person": "alex"})[0], 200)
        self.assertEqual(self.engine.calls[-1], ("/admin/departures", {"workspace": "alpha", "person": "alex"}))
        self.assertEqual([m["person"] for m in self.store.members("alpha")], ["new-owner"])
        self.assertEqual(self.call("GET", base + "/departures/export?person=alex")[1]["jsonl"], '{"id":"m1"}\n{"id":"m2"}\n')
        self.assertEqual(self.call("POST", base + "/departures/transfer", {"person": "alex", "to": "outsider"})[0], 400)
        self.assertEqual(self.call("POST", base + "/departures/transfer", {"person": "alex", "to": "new-owner"})[0], 200)
        self.assertEqual(self.call("POST", base + "/departures/purge", {"person": "alex"})[0], 200)
        self.engine.mode, self.engine.profile = "personal", "desk"
        self.assertEqual(self.call("GET", "/api/personal/conflict?id=c&workspace=other")[0], 200)
        self.assertEqual(self.engine.governance_query["workspace"], ["desk"])
        self.assertEqual(self.call("GET", "/api/personal/departures/export?person=alex")[0], 404)

    def test_events_and_recall_defaults_follow_engine_and_workspace(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        base = "/api/workspaces/alpha"
        self.engine.version = "0.4.0"
        update = {"settings": {"recall.include": ["memory", "events", "evidence"]}, "workspace": "other"}
        self.assertFalse(self.call("GET", "/api/overview")[1]["engine"]["eventControls"])
        self.assertEqual(self.call("GET", base + "/events")[0], 409)
        self.assertEqual(self.call("POST", base + "/settings", update)[0], 409)
        self.engine.version = "0.5.0"
        self.assertTrue(self.call("GET", "/api/overview")[1]["engine"]["eventControls"])
        self.assertEqual(self.call("GET", base + "/events?between=1&between=2&workspace=x&cursor=e")[1]["events"], [])
        self.assertEqual(self.engine.event_query, {"workspace": ["alpha"], "between": ["1", "2"], "cursor": ["e"]})
        self.assertEqual(self.call("GET", base + "/event?id=e&key=k")[0], 400)
        self.assertEqual(self.call("GET", base + "/event?key=JD123&cursor=r")[0], 200)
        self.assertEqual(self.engine.event_query, {"workspace": ["alpha"], "key": ["JD123"], "cursor": ["r"]})
        self.assertEqual(self.call("POST", base + "/settings", update)[0], 200)
        self.assertEqual(self.engine.calls[-1], ("/admin/settings", {"workspace": "alpha", "settings": update["settings"]}))
        self.assertEqual(self.call("POST", base + "/settings", {"settings": {"recall.include": ["unknown"]}})[0], 400)
        self.engine.mode, self.engine.profile = "personal", "desk"
        self.assertEqual(self.call("GET", "/api/personal/event?id=e")[0], 200)
        self.assertEqual(self.engine.event_query, {"workspace": ["desk"], "id": ["e"]})

    def test_record_routes_bind_workspace_filters_and_share_decisions(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        base = "/api/workspaces/alpha"
        self.engine.version = "0.3.0"
        self.assertEqual(self.call("GET", base + "/records")[0], 409)
        self.assertFalse(self.call("GET", "/api/overview")[1]["engine"]["recordControls"])
        self.engine.version = "0.4.0"
        self.assertTrue(self.call("GET", "/api/overview")[1]["engine"]["recordControls"])
        self.assertEqual(self.call("GET", base + "/records?workspace=other&person=alex&type=sms&between=1&between=2&cursor=r")[0], 200)
        self.assertEqual(self.engine.record_query, {"workspace": ["alpha"], "person": ["alex"], "type": ["sms"],
                                                  "between": ["1", "2"], "cursor": ["r"]})
        for payload in [{"ids": ["r1"]}, {"source_type": "sms", "before": 1000}]:
            self.assertEqual(self.call("POST", base + "/records/archive", {**payload, "workspace": "other"})[0], 200)
            self.assertEqual(self.engine.calls[-1], ("/admin/records/archive", {**payload, "workspace": "alpha"}))
        self.assertEqual(self.call("POST", base + "/records/archive", {"ids": []})[0], 400)
        self.assertEqual(self.call("GET", base + "/shares")[0], 200)
        for action in ("approve", "reject"):
            self.assertEqual(self.call("POST", base + "/shares/" + action, {"id": "s", "workspace": "other"})[0], 200)
            self.assertEqual(self.engine.calls[-1], ("/admin/shares/" + action, {"id": "s", "workspace": "alpha"}))
        self.engine.mode, self.engine.profile = "personal", "desk"
        self.assertEqual(self.call("GET", "/api/personal/records?workspace=other")[0], 200)
        self.assertEqual(self.engine.record_query["workspace"], ["desk"])
        self.assertEqual(self.call("GET", base + "/records")[0], 400)
        self.assertEqual(self.call("GET", "/api/personal/shares")[0], 404)
        self.assertEqual(self.call("POST", "/api/personal/shares/approve", {"id": "s"})[0], 404)

    def test_project_terms_and_scoped_grants(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        base = "/api/workspaces/alpha"
        self.assertEqual(self.call("GET", base + "/terms")[0], 409)
        self.engine.version = "0.2.0"
        self.assertTrue(self.call("GET", "/api/overview")[1]["engine"]["projectControls"])
        for path in ("/terms", "/projects", "/private-audit"):
            self.assertEqual(self.call("GET", base + path)[1]["workspace"], "alpha")
        event = self.call("GET", base + "/private-audit")[1]["items"][0]
        self.assertEqual(event["action"], "管理员读取私有记忆")
        self.assertEqual(event["created_at"], 1767225600)
        project = {"A": {"title": "研发", "members": ["a", "b"], "owner": "a"}}
        self.assertEqual(self.call("PUT", base + "/projects", {"projects": project})[0], 200)
        self.assertEqual(self.engine.calls[-1], ("/admin/projects", {"workspace": "alpha", "projects": project}))
        scope = {"reader": "a", "subject": "b", "projects": ["A"], "kinds": ["fact"], "reason": "交接", "expires_at": 4102444800}
        self.assertEqual(self.call("POST", base + "/grants", {**scope, "expires_at": 0})[0], 400)
        self.assertEqual(self.call("POST", base + "/grants", scope)[0], 200)
        self.assertEqual(self.engine.calls[-1], ("/admin/grants", {**scope, "workspace": "alpha"}))
        self.assertEqual(self.call("GET", base)[1]["grants"][0]["projects"], ["A"])
        self.call("POST", "/api/engine/check")
        self.assertEqual(self.engine.calls[-1][1]["grants"], [{**scope, "workspace": "alpha"}])
        self.engine.version = "0.1.2"
        self.assertFalse(self.call("POST", "/api/engine/check")[1]["ok"])
        self.engine.version = "0.2.0"
        self.engine.mode = "personal"
        self.assertEqual(self.call("GET", "/api/personal/projects")[0], 404)
        data = base64.b64encode("术语,别名\n仓库系统,WMS".encode()).decode()
        self.assertEqual(self.call("POST", "/api/personal/terms/import", {"filename": "demo.csv", "file": data})[0], 200)
        self.assertEqual(self.engine.calls[-1][1]["rows"], [{"术语": "仓库系统", "别名": "WMS"}])
        self.assertEqual(self.engine.calls[-1][1]["workspace"], "shared")

    def test_old_grants_migrate_without_losing_unlimited_access(self):
        import sqlite3
        from contextlib import closing
        from tempfile import TemporaryDirectory

        with TemporaryDirectory() as folder:
            path = Path(folder) / "admin.sqlite"
            with closing(sqlite3.connect(path, isolation_level=None)) as database:
                database.execute("CREATE TABLE grants (workspace TEXT, reader TEXT, subject TEXT, created_at INTEGER, PRIMARY KEY(workspace,reader,subject))")
                database.execute("INSERT INTO grants VALUES ('alpha','a','b',1)")
            with closing(Store(path)) as store:
                self.assertEqual(store.grants("alpha"), [{"reader": "a", "subject": "b", "created_at": 1}])
                store.add_grant("alpha", "a", "b", {"projects": ["A"]})
                self.assertEqual(store.grants("alpha")[0]["projects"], ["A"])
            with closing(sqlite3.connect(path.with_suffix(".before-grant-scope.sqlite"))) as backup:
                self.assertEqual(backup.execute("SELECT * FROM grants").fetchone(), ("alpha", "a", "b", 1))

    def test_excel_import_resolves_headers_and_empty_cells(self):
        from io import BytesIO
        from zipfile import ZipFile
        from linkee_admin.term_import import read_terms

        buf = BytesIO()
        with ZipFile(buf, "w") as book:
            book.writestr("xl/worksheets/sheet1.xml", (
                '<worksheet><row><c r="A1" t="inlineStr"><is><t>术语</t></is></c>'
                '<c r="C1" t="inlineStr"><is><t>类型</t></is></c></row>'
                '<row><c r="A2" t="inlineStr"><is><t>产品甲</t></is></c>'
                '<c r="C2" t="inlineStr"><is><t>产品</t></is></c></row></worksheet>'
            ))
        rows = read_terms("book.xlsx", base64.b64encode(buf.getvalue()).decode())
        self.assertEqual(rows, [{"术语": "产品甲", "类型": "产品"}])

    def test_library_controls_follow_mode_version_and_profile(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        team = "/api/workspaces/alpha"
        personal = "/api/personal"
        self.assertFalse(self.call("GET", "/api/overview")[1]["engine"]["libraryControls"])
        self.assertEqual(self.call("GET", team + "/settings")[0], 409)
        self.assertEqual(self.call("POST", team + "/experiences/exp-1/rollback")[0], 409)
        self.engine.version = "0.1.2"
        self.assertTrue(self.call("GET", "/api/overview")[1]["engine"]["libraryControls"])
        self.assertEqual(self.call("GET", personal + "/settings")[0], 400)
        for base, workspace, mode in [(team, "alpha", "enterprise"), (personal, "mine", "personal")]:
            self.engine.mode, self.engine.profile = mode, "mine"
            self.assertEqual(self.call("GET", base + "/settings?workspace=other")[1]["workspace"], workspace)
            self.assertEqual(self.call("POST", base + "/memories/m-1/pin", {"pinned": "false"})[0], 400)
            self.assertEqual(self.call("POST", base + "/settings", {"settings": {"recall.layer_quota": 1.1}})[0], 400)
            settings = {"recall.layer_quota": 0.25}
            for route, expected, payload in [
                ("/settings", "/admin/settings", {"settings": settings}),
                ("/memories/m-1/pin", "/admin/memories/pin", {"id": "m-1", "pinned": False}),
                ("/experiences/exp-1/rollback", "/admin/experiences/rollback", {"id": "exp-1"}),
            ]:
                self.assertEqual(self.call("POST", base + route, {**payload, "workspace": "other"})[0], 200)
                self.assertEqual(self.engine.calls[-1], (expected, {**payload, "workspace": workspace}))
        self.assertEqual(self.call("POST", team + "/memories/m-1/pin", {"pinned": True})[0], 400)
        self.assertTrue({"回滚经验", "取消置顶", "修改库设置"}.issubset(
            {event["action"] for event in self.store.recent_audit(10)}))

    def test_governance_reconcile_and_offboarding(self):
        _status, body = self.call("POST", "/api/setup", {"username": "admin", "password": "password-1"})
        self.token = body["token"]
        engine_url = f"http://127.0.0.1:{self.engine.server_address[1]}"
        self.call("PUT", "/api/settings", {"engineUrl": engine_url, "adminToken": "admin-token-0123456789"})
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        _status, member = self.call("POST", "/api/workspaces/alpha/members", {"person": "zhangsan", "display_name": "张三", "role": "member"})
        self.call("POST", "/api/workspaces/alpha/members", {"person": "lisi", "role": "admin"})
        _status, client = self.call("POST", "/api/workspaces/alpha/clients", {"member_id": member["id"], "name": "cursor"})
        _status, issued = self.call("POST", "/api/workspaces/alpha/tokens", {"client_id": client["id"], "hours": 24})
        self.call("POST", "/api/workspaces/alpha/grants", {"reader": "lisi", "subject": "zhangsan"})
        self.engine.calls.clear()

        status, checked = self.call("POST", "/api/engine/check")
        self.assertEqual(status, 200)
        self.assertTrue(checked["reconciled"])
        self.assertEqual(self.engine.policy_grants, [{"workspace": "alpha", "reader": "lisi", "subject": "zhangsan"}])
        status, again = self.call("POST", "/api/engine/check")
        self.assertFalse(again["reconciled"])

        self.assertEqual(self.call("GET", "/api/workspaces/alpha/experiences/exp-1")[1]["content"], "# 部署\n先检查环境")
        self.assertEqual(self.call("PUT", "/api/workspaces/alpha/experiences/exp-1", {"content": "改过的全文", "name": "部署", "description": ""})[0], 200)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/experiences/exp-1/reject")[0], 200)
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/memories/m-1")[1]["content"], "周会在周一")
        self.assertEqual(self.call("PUT", "/api/workspaces/alpha/memories/m-1", {"content": "周会改到周二"})[0], 200)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/memories/m-1/archive")[0], 200)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/memories/m-1/restore")[0], 200)

        status, changed = self.call("PUT", f"/api/workspaces/alpha/members/{member['id']}", {"role": "admin"})
        self.assertEqual(status, 200)
        self.assertEqual(changed["role"], "admin")
        self.assertIsNotNone(self.store.issued_one(issued["jti"])["revoked_at"])
        self.assertIn("/admin/revocations", [item[0] for item in self.engine.calls])

        status, removed = self.call("DELETE", f"/api/workspaces/alpha/members/{member['id']}")
        self.assertEqual(status, 200)
        self.assertEqual(removed["grants"], 1)
        self.assertEqual(self.store.members("alpha")[0]["person"], "lisi")
        self.assertEqual(self.store.grants("alpha"), [])
        self.assertEqual(self.store.clients("alpha"), [])

    def test_passing_an_experience_publishes_a_skill_unless_told_not_to(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})

        def forwarded() -> list[dict]:
            return [payload for path, payload in self.engine.calls if path == "/admin/experiences/approve"]

        reply = {"id": "exp-1", "status": "approved", "layer": "team", "skill": {"published": True, "name": "deploy-service"}}
        self.engine.approve_reply = reply
        # 不带请求体：默认通过的同时写进团队技能库，记忆服务说的技能名带给页面。
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/experiences/exp-1/approve"), (200, {**reply, "ok": True}))
        self.assertEqual(forwarded(), [{"workspace": "alpha", "id": "exp-1", "publishSkill": True}])

        self.engine.approve_reply = {"id": "exp-1", "status": "approved", "layer": "team", "skill": {"published": False, "skipped": True}}
        self.call("POST", "/api/workspaces/alpha/experiences/exp-1/approve", {"publishSkill": False})
        self.assertIs(forwarded()[-1]["publishSkill"], False)

        # 技能没写成：经验照常通过，原因原样带给操作员。
        self.engine.approve_reply = {"id": "exp-1", "status": "approved", "layer": "team", "skill": {"published": False, "reason": "OSError: 磁盘已满"}}
        _status, body = self.call("POST", "/api/workspaces/alpha/experiences/exp-1/approve")
        self.assertEqual((body["status"], body["skill"]), ("approved", {"published": False, "reason": "OSError: 磁盘已满"}))
        self.assertIs(forwarded()[-1]["publishSkill"], True)

        # 版本较旧的记忆服务不认这个字段，回答里没有 skill：平台照常回 ok。
        self.engine.approve_reply = None
        _status, body = self.call("POST", "/api/workspaces/alpha/experiences/exp-1/approve")
        self.assertEqual(body["ok"], True)
        self.assertNotIn("skill", body)

    def test_engine_errors_become_502(self):
        _status, body = self.call("POST", "/api/setup", {"username": "admin", "password": "password-1"})
        self.token = body["token"]
        self.call("PUT", "/api/settings", {"engineUrl": "http://127.0.0.1:1", "adminToken": TOKEN})
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        status, body = self.call("GET", "/api/workspaces/alpha/experiences")
        self.assertEqual(status, 502)
        self.assertIn("连不上记忆服务", body["detail"])

    def signIn(self) -> None:
        _status, body = self.call("POST", "/api/setup", {"username": "admin", "password": "password-1"})
        self.token = body["token"]
        self.call("PUT", "/api/settings", {"engineUrl": f"http://127.0.0.1:{self.engine.server_address[1]}", "adminToken": TOKEN})

    def test_members_sign_in_to_see_their_own_memory_view(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        _s, member = self.call("POST", "/api/workspaces/alpha/members", {"person": "zhangsan", "display_name": "张三", "role": "member"})
        self.assertFalse(member["has_password"])
        # 没设密码不能登录；密码太短也不行。
        self.assertEqual(self.call("POST", "/api/member/login", {"workspace": "alpha", "person": "zhangsan", "password": "whatever-1"})[0], 401)
        self.assertEqual(self.call("PUT", f"/api/workspaces/alpha/members/{member['id']}/password", {"password": "short"})[0], 400)
        status, _body = self.call("PUT", f"/api/workspaces/alpha/members/{member['id']}/password", {"password": "password-1"})
        self.assertEqual(status, 200)
        _s, listed = self.call("GET", "/api/workspaces/alpha")
        self.assertTrue(listed["members"][0]["has_password"])
        self.assertEqual(self.call("POST", "/api/member/login", {"workspace": "alpha", "person": "zhangsan", "password": "wrong-pass"})[0], 401)
        self.assertEqual(self.call("POST", "/api/member/login", {"workspace": "alpha", "person": "nobody", "password": "password-1"})[0], 401)

        status, login = self.call("POST", "/api/member/login", {"workspace": "alpha", "person": "zhangsan", "password": "password-1"})
        self.assertEqual(status, 200)
        self.assertEqual(login["user"], {"kind": "member", "username": "zhangsan", "workspace": "alpha", "displayName": "张三", "role": "member"})
        operator, member_token = self.token, login["token"]
        self.token = member_token
        self.assertEqual(self.call("GET", "/api/member/me")[1]["username"], "zhangsan")
        # 平台签一把 60 秒的成员令牌去问记忆服务，身份来自会话而不是请求。
        status, overview = self.call("GET", "/api/member/overview")
        self.assertEqual((status, overview["person"], overview["total"]), (200, "zhangsan", 1))
        path, claims, _query = self.engine.member_calls[-1]
        self.assertEqual((path, claims["sub"], claims["ws"], claims["role"]), ("/member/overview", "zhangsan", "alpha", "member"))
        self.assertLessEqual(claims["exp"] - claims["iat"], 60)
        self.assertEqual(self.call("GET", "/api/member/memories?limit=20&offset=5&q=%E6%B7%B1%E8%89%B2")[1]["offset"], 5)
        _path, _claims, query = self.engine.member_calls[-1]
        self.assertEqual((query["limit"], query["offset"], query["q"]), (["20"], ["5"], ["深色"]))
        self.assertEqual(self.call("GET", "/api/member/memory?id=m-1")[1]["item"]["content"], "我喜欢深色主题")
        self.assertEqual(self.call("GET", "/api/member/memory?id=missing")[0], 404)
        self.assertEqual(self.call("GET", "/api/member/memory")[0], 400)
        self.assertEqual(self.call("GET", "/api/member/memories?limit=9999")[0], 400)
        self.assertEqual(self.call("POST", "/api/member/overview")[0], 405)
        # 成员令牌进不了管理接口。
        self.assertEqual(self.call("GET", "/api/overview")[0], 403)
        self.assertEqual(self.call("GET", "/api/workspaces")[0], 403)
        # 退出后成员令牌失效。
        self.assertEqual(self.call("POST", "/api/member/logout")[0], 200)
        self.assertEqual(self.call("GET", "/api/member/overview")[0], 401)
        self.assertEqual(self.call("GET", "/api/member/overview")[1]["detail"], "登录已失效，请重新登录")
        # 移出成员时，他还在的成员会话一起删掉。
        self.token = operator
        _s, second = self.call("POST", "/api/member/login", {"workspace": "alpha", "person": "zhangsan", "password": "password-1"})
        self.token = second["token"]
        self.assertEqual(self.call("GET", "/api/member/overview")[0], 200)
        self.token = operator
        self.assertEqual(self.call("DELETE", f"/api/workspaces/alpha/members/{member['id']}")[0], 200)
        self.token = second["token"]
        self.assertEqual(self.call("GET", "/api/member/overview")[0], 401)

    def test_team_proposals_materials_requests_and_libraries(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        status, body = self.call("GET", "/api/workspaces/alpha/team-proposals")
        self.assertEqual((status, body["state"], body["items"][0]["id"]), (200, "pending", "p-1"))
        self.assertEqual(self.engine.last_proposals_query["state"], ["pending"])
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/team-proposals?state=flagged")[1]["state"], "flagged")
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/team-proposals?state=nope")[0], 400)
        status, approved = self.call("POST", "/api/workspaces/alpha/team-proposals/p-1/approve", {"supersedes": "t-old", "validTo": "2027-01-01T00:00:00+00:00"})
        self.assertEqual((status, approved["superseded"], approved["ok"]), (200, "t-old", True))
        self.assertEqual(self.engine.calls[-1], ("/admin/team-proposals/approve",
                                                 {"workspace": "alpha", "id": "p-1", "supersedes": "t-old", "validFrom": "", "validTo": "2027-01-01T00:00:00+00:00"}))
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/team-proposals/p-conflict/approve", {})[0], 502)
        status, rejected = self.call("POST", "/api/workspaces/alpha/team-proposals/p-2/reject", {"reason": "重复"})
        self.assertEqual((status, rejected["reviewStatus"]), (200, "rejected"))
        self.assertEqual(self.engine.calls[-1], ("/admin/team-proposals/reject", {"workspace": "alpha", "id": "p-2", "reason": "重复"}))
        status, resolved = self.call("POST", "/api/workspaces/alpha/team-proposals/p-3/resolve-flag", {"action": "keep"})
        self.assertEqual((status, resolved["resolution"]), (200, "keep"))
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/team-proposals/p-3/resolve-flag", {"action": "delete"})[0], 400)

        status, materials = self.call("GET", "/api/workspaces/alpha/materials")
        self.assertEqual((status, materials["items"][0]["id"]), (200, "mat-1"))
        status, soft = self.call("POST", "/api/workspaces/alpha/materials/mat-1/withdraw", {})
        self.assertEqual((status, soft["hard"], soft["memories"]), (200, False, 1))
        self.assertEqual(self.engine.calls[-1], ("/admin/materials/withdraw", {"workspace": "alpha", "id": "mat-1", "hard": False}))
        status, hard = self.call("POST", "/api/workspaces/alpha/materials/mat-1/withdraw", {"hard": True})
        self.assertEqual((status, hard["hard"], hard["memories"]), (200, True, 2))
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/materials/missing/withdraw", {})[0], 502)

        # 请求追踪按维度转出去，筛选条件原样带上。
        status, trace = self.call("GET", "/api/workspaces/alpha/view/requests?tool=memory_recall&status=error&min_ms=50&page=2")
        self.assertEqual(status, 200)
        self.assertEqual(trace["dimension"], "requests")
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/view/requests")[0], 200)

        # 记忆服务上已有、平台没登记的库会提示出来。
        self.engine.libraries = ["alpha", "beta", "shared"]
        status, libs = self.call("GET", "/api/libraries")
        self.assertEqual(status, 200)
        self.assertEqual(libs["unregistered"], ["beta", "shared"])
        self.assertEqual([item for item in libs["items"] if item["name"] == "alpha"][0]["registered"], True)
        self.assertEqual(self.store.recent_audit(10)[0]["action"], "撤回资料")

    def test_groups_audience_and_perspective_resolution(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        _s, zhang = self.call("POST", "/api/workspaces/alpha/members", {"person": "zhangsan", "role": "member"})
        _s, lisi = self.call("POST", "/api/workspaces/alpha/members", {"person": "lisi", "role": "member"})
        # 小组：成员必须是这个团队的人。
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/groups", {"name": "cs", "members": ["nobody"]})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/groups", {"name": "", "members": []})[0], 400)
        status, group = self.call("POST", "/api/workspaces/alpha/groups", {"name": "cs", "members": ["zhangsan", "zhangsan"]})
        self.assertEqual((status, group["members"]), (201, ["zhangsan"]))
        status, listed = self.call("GET", "/api/workspaces/alpha")
        self.assertEqual([(item["name"], item["members"]) for item in listed["groups"]], [("cs", ["zhangsan"])])
        status, updated = self.call("PUT", "/api/workspaces/alpha/groups/cs", {"members": ["zhangsan", "lisi"]})
        self.assertEqual((status, updated["members"]), (200, ["lisi", "zhangsan"]))

        # 成员登录时，平台签给记忆服务的令牌带上所在小组。
        self.call("PUT", f"/api/workspaces/alpha/members/{zhang['id']}/password", {"password": "password-1"})
        _s, login = self.call("POST", "/api/member/login", {"workspace": "alpha", "person": "zhangsan", "password": "password-1"})
        operator = self.token
        self.token = login["token"]
        self.assertEqual(self.call("GET", "/api/member/overview")[0], 200)
        self.assertEqual(self.engine.member_calls[-1][1].get("groups"), ["cs"])
        self.token = operator

        # 审核通过时可以指定受众；面向全团队时不带 audience。
        status, approved = self.call("POST", "/api/workspaces/alpha/team-proposals/p-1/approve",
                                     {"supersedes": "t-old", "audience": {"persons": [], "groups": ["cs"]}})
        self.assertEqual((status, approved["audience"]), (200, {"persons": [], "groups": ["cs"]}))
        self.assertEqual(self.engine.calls[-1][1]["audience"], {"persons": [], "groups": ["cs"]})
        self.call("POST", "/api/workspaces/alpha/team-proposals/p-1/approve", {"audience": {"persons": [], "groups": []}})
        self.assertNotIn("audience", self.engine.calls[-1][1])

        # 成员的不同视角：合并或忽略。
        status, merged = self.call("POST", "/api/workspaces/alpha/team-proposals/p-1/resolve-perspective",
                                   {"perspectiveId": "p-view", "action": "merge", "content": "只针对主库"})
        self.assertEqual((status, merged["status"], merged["contentUpdated"]), (200, "merged", True))
        self.assertEqual(self.engine.calls[-1], ("/admin/team-proposals/resolve-perspective",
                                                 {"workspace": "alpha", "id": "p-1", "perspectiveId": "p-view", "action": "merge", "content": "只针对主库"}))
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/team-proposals/p-1/resolve-perspective",
                                   {"perspectiveId": "p-view", "action": "close"})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/team-proposals/p-1/resolve-perspective",
                                   {"perspectiveId": "missing", "action": "dismiss"})[0], 502)

        # 移出成员时，他从小组成员里拿掉；小组可以删除。
        self.assertEqual(self.call("DELETE", f"/api/workspaces/alpha/members/{lisi['id']}")[0], 200)
        self.assertEqual(self.call("GET", "/api/workspaces/alpha")[1]["groups"][0]["members"], ["zhangsan"])
        self.assertEqual(self.call("DELETE", "/api/workspaces/alpha/groups/cs")[0], 200)
        self.assertEqual(self.call("DELETE", "/api/workspaces/alpha/groups/cs")[0], 400)
        self.assertEqual(self.call("GET", "/api/workspaces/alpha")[1]["groups"], [])

    def test_member_sessions_follow_password_and_role_changes(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        _s, ingestor = self.call("POST", "/api/workspaces/alpha/members", {"person": "pipe", "role": "ingestor"})
        self.assertEqual(self.call("PUT", f"/api/workspaces/alpha/members/{ingestor['id']}/password", {"password": "password-1"})[0], 400)
        _s, member = self.call("POST", "/api/workspaces/alpha/members", {"person": "zhangsan", "role": "member"})
        self.call("PUT", f"/api/workspaces/alpha/members/{member['id']}/password", {"password": "password-1"})
        _s, first = self.call("POST", "/api/member/login", {"workspace": "alpha", "person": "zhangsan", "password": "password-1"})
        operator = self.token
        self.token = first["token"]
        self.assertEqual(self.call("GET", "/api/member/me")[0], 200)
        # 改密码后旧会话立即失效。
        self.token = operator
        self.assertEqual(self.call("PUT", f"/api/workspaces/alpha/members/{member['id']}/password", {"password": "password-2"})[0], 200)
        self.token = first["token"]
        self.assertEqual(self.call("GET", "/api/member/me")[0], 401)
        self.token = operator
        self.assertEqual(self.call("POST", "/api/member/login", {"workspace": "alpha", "person": "zhangsan", "password": "password-1"})[0], 401)
        _s, second = self.call("POST", "/api/member/login", {"workspace": "alpha", "person": "zhangsan", "password": "password-2"})
        # 改角色也会清掉成员会话。
        self.assertEqual(self.call("PUT", f"/api/workspaces/alpha/members/{member['id']}", {"role": "admin"})[0], 200)
        self.token = second["token"]
        self.assertEqual(self.call("GET", "/api/member/me")[0], 401)

    def test_member_routes_need_a_member_session_and_an_engine(self):
        self.assertEqual(self.call("GET", "/api/member/overview")[0], 401)
        self.assertEqual(self.call("GET", "/api/member/me")[0], 401)
        self.signIn()
        self.assertEqual(self.call("POST", "/api/workspaces", {"name": "alpha"})[0], 201)
        _s, member = self.call("POST", "/api/workspaces/alpha/members", {"person": "zhangsan"})
        self.call("PUT", f"/api/workspaces/alpha/members/{member['id']}/password", {"password": "password-1"})
        # 管理员令牌不能当成员视图用，成员令牌也不能当管理员用。
        self.assertEqual(self.call("GET", "/api/member/overview")[0], 401)
        self.call("PUT", "/api/settings", {"engineUrl": "http://127.0.0.1:1", "adminToken": TOKEN})
        _s, login = self.call("POST", "/api/member/login", {"workspace": "alpha", "person": "zhangsan", "password": "password-1"})
        self.token = login["token"]
        self.assertEqual(self.call("GET", "/api/member/overview")[0], 502)
        self.assertEqual(self.call("GET", "/api/overview")[0], 403)

    def test_views_are_proxied_for_teams_and_for_the_personal_library(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        for dimension in VIEWS:
            status, view = self.call("GET", f"/api/workspaces/alpha/view/{dimension}")
            self.assertEqual(status, 200, dimension)
            self.assertEqual(view["workspace"], "alpha", dimension)
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/view/overview")[1]["counts"]["tables"], 1)
        # 团队列表和总览里带着每个团队库的记忆数。
        self.assertEqual(self.call("GET", "/api/workspaces")[1]["items"][0]["memories"], 3)
        self.assertEqual(self.call("GET", "/api/overview")[1]["workspaces"][0]["memories"], 3)
        status, graph = self.call("GET", "/api/workspaces/alpha/view/graph?q=%E5%BC%A0&entity=e1")
        self.assertEqual((graph["dimension"], graph["q"], graph["entity"], graph["full"]), ("graph", "张", "e1", ""))
        # 画全图时要整张图的实体和关系；full 原样转给记忆服务，没传时不带这个参数。
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/view/graph?full=1")[1]["full"], "1")
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/view/nope")[0], 404)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/view/overview")[0], 404)
        self.assertEqual(self.call("GET", "/api/workspaces/nope/view/overview")[0], 404)
        self.assertEqual(self.call("GET", "/api/personal/view/overview")[0], 400)

        self.engine.mode = "personal"
        self.call("PUT", "/api/settings", {"engineUrl": f"http://127.0.0.1:{self.engine.server_address[1]}", "adminToken": TOKEN})
        status, knowledge = self.call("GET", "/api/personal/view/kb")
        self.assertEqual((status, knowledge["workspace"]), (200, "shared"))
        self.assertEqual(self.call("GET", "/api/personal/view/graph?full=1")[1]["full"], "1")
        self.assertEqual(self.call("GET", "/api/personal/view/nope")[0], 404)
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/view/kb")[0], 200)
        # 沉淀时机是进程级的设置，个人模式也能改，同样记进操作记录。
        self.engine.calls.clear()
        self.assertEqual(self.call("POST", "/api/personal/view/dream", {"idleSeconds": 30})[0], 200)
        self.assertEqual(self.engine.calls[-1], ("/admin/dream", {"idleSeconds": 30}))
        self.assertEqual(self.store.recent_audit(1)[0]["action"], "修改沉淀时机")

    def test_material_upload_edit_delete_and_audit_routes(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        self.engine.version = "0.6.1"
        status, body = self.call("POST", "/api/workspaces/alpha/kb/upload", {"filename": "a.md", "contentBase64": "aGk="})
        self.assertEqual(status, 409)
        self.assertIn("0.7.0", body["detail"])
        self.engine.version = "0.7.0"

        status, _ = self.call("POST", "/api/workspaces/alpha/kb/upload",
                              {"filename": "a.md", "contentBase64": "aGk=", "layer": "team", "workspace": "x"})
        self.assertEqual(status, 200)
        self.assertEqual(self.engine.calls[-1], ("/admin/kb/upload", {"workspace": "alpha", "filename": "a.md", "contentBase64": "aGk=", "layer": "team"}))
        self.assertEqual(self.store.recent_audit(1)[0]["action"], "上传文档")
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/kb/upload", {"filename": "a.md"})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/kb/upload", {"filename": "a.md", "contentBase64": "aGk=", "layer": "bad"})[0], 400)

        status, detail = self.call("GET", "/api/workspaces/alpha/kb/document?source=a.md")
        self.assertEqual((status, detail["source"]), (200, "a.md"))
        self.assertEqual(self.engine.material_query, ("/admin/kb/document", {"workspace": ["alpha"], "source": ["a.md"]}))
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/kb/document/update", {"source": "a.md"})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/kb/document/update", {"source": "a.md", "text": "新版"})[0], 200)
        self.assertEqual(self.store.recent_audit(1)[0]["action"], "更新文档")
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/kb/document/delete", {"source": "a.md"})[0], 200)
        self.assertEqual(self.store.recent_audit(1)[0]["action"], "删除文档")

        status, rows = self.call("GET", "/api/workspaces/alpha/db/rows?table=t1&limit=10")
        self.assertEqual((status, rows["table"]), (200, "t1"))
        self.assertEqual(self.engine.material_query, ("/admin/db/rows", {"workspace": ["alpha"], "table": ["t1"], "limit": ["10"]}))
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/db/rows")[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/db/rows", {"table": "t1", "action": "update", "rowid": "1", "values": {"a": 1}})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/db/rows", {"table": "t1", "action": "insert", "records": []})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/db/rows", {"table": "t1", "action": "update", "rowid": 1, "values": {"a": 1}})[0], 200)
        self.assertEqual(self.engine.calls[-1], ("/admin/db/rows", {"workspace": "alpha", "table": "t1", "action": "update", "rowid": 1, "values": {"a": 1}}))
        self.assertEqual(self.store.recent_audit(1)[0]["detail"], "alpha · t1/update")
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/db/upload", {"filename": "t.csv", "contentBase64": "aGk=", "if_exists": "nope"})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/db/upload", {"filename": "t.csv", "contentBase64": "aGk="})[0], 200)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/db/table/delete", {"table": "t1"})[0], 200)

        self.assertEqual(self.call("POST", "/api/workspaces/alpha/graph/triples", {"triples": [{"subject": "甲", "relation": "负责"}]})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/graph/triples", {"triples": [{"subject": "甲", "relation": "负责", "object": "乙"}]})[0], 200)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/graph/entity/delete", {"entity": "甲"})[0], 200)
        self.assertEqual(self.store.recent_audit(1)[0]["action"], "删除图谱实体")

        status, audit = self.call("GET", "/api/workspaces/alpha/audit?limit=5")
        self.assertEqual((status, audit["items"][0]["action"]), (200, "kb_upload"))
        self.assertEqual(self.engine.material_query, ("/admin/audit", {"workspace": ["alpha"], "limit": ["5"]}))

    def test_material_undo_versions_recycle_merge_and_pending_routes(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        self.engine.version = "0.7.0"

        status, versions = self.call("GET", "/api/workspaces/alpha/kb/versions?source=a.md")
        self.assertEqual((status, versions["source"]), (200, "a.md"))
        self.assertEqual(self.engine.material_query, ("/admin/kb/versions", {"workspace": ["alpha"], "source": ["a.md"]}))
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/kb/versions")[0], 400)
        status, recycle = self.call("GET", "/api/workspaces/alpha/recycle")
        self.assertEqual((status, recycle["items"]), (200, []))
        self.assertEqual(self.engine.material_query, ("/admin/recycle", {"workspace": ["alpha"]}))
        status, pending = self.call("GET", "/api/workspaces/alpha/materials/pending?state=all")
        self.assertEqual((status, pending["items"]), (200, []))
        self.assertEqual(self.engine.material_query, ("/admin/materials/pending", {"workspace": ["alpha"], "state": ["all"]}))
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/materials/pending?state=bad")[0], 400)

        self.assertEqual(self.call("POST", "/api/workspaces/alpha/audit/undo", {"auditId": "x"})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/audit/undo", {"auditId": 3})[0], 200)
        self.assertEqual(self.engine.calls[-1], ("/admin/audit/undo", {"workspace": "alpha", "auditId": 3}))
        self.assertEqual(self.store.recent_audit(1)[0]["action"], "撤销资料变更")
        self.assertEqual(self.store.recent_audit(1)[0]["detail"], "alpha · 审计 #3")

        self.assertEqual(self.call("POST", "/api/workspaces/alpha/materials/approve", {})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/materials/approve", {"id": 7})[0], 200)
        self.assertEqual(self.engine.calls[-1], ("/admin/materials/approve", {"workspace": "alpha", "id": 7}))
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/materials/reject", {"id": 8, "reason": "来源不明"})[0], 200)
        self.assertEqual(self.engine.calls[-1], ("/admin/materials/reject", {"workspace": "alpha", "id": 8, "reason": "来源不明"}))

        self.assertEqual(self.call("POST", "/api/workspaces/alpha/graph/entity/merge", {"source": "甲"})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/graph/entity/merge", {"source": "甲", "target": "甲"})[0], 400)
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/graph/entity/merge", {"from": "甲", "into": "乙"})[0], 200)
        self.assertEqual(self.engine.calls[-1], ("/admin/graph/entity/merge", {"workspace": "alpha", "source": "甲", "target": "乙"}))
        self.assertEqual(self.store.recent_audit(1)[0]["action"], "合并图谱实体")
        self.assertEqual(self.store.recent_audit(1)[0]["detail"], "alpha · 甲→乙")

        status, approved = self.call("POST", "/api/workspaces/alpha/team-proposals/x/approve", {"content": "改过的正文"})
        self.assertEqual(status, 200)
        self.assertEqual(self.engine.calls[-1][1].get("content"), "改过的正文")
        status, plain = self.call("POST", "/api/workspaces/alpha/team-proposals/x/approve", {})
        self.assertEqual(status, 200)
        self.assertNotIn("content", self.engine.calls[-1][1])

    def test_an_older_engine_is_reported_as_such(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        self.call("POST", "/api/workspaces/alpha/members", {"person": "zhangsan"})
        self.engine.old = True
        status, body = self.call("GET", "/api/workspaces/alpha/view/overview")
        self.assertEqual(status, 409)
        self.assertIn("版本较旧", body["detail"])
        # 老接口照常，别的页面不受影响；成员的个人记忆条数读不到时留空，不当成 0。
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/memories")[0], 200)
        self.assertEqual(self.call("GET", "/api/people")[1]["items"], [{"workspace": "alpha", "workspaceTitle": "alpha", "person": "zhangsan", "displayName": "zhangsan", "role": "member", "personal": None}])

    def test_people_list_members_with_their_personal_memory_counts(self):
        self.signIn()
        self.engine.people = {"alpha": [{"person": "zhangsan", "count": 2}, {"person": "lisi", "count": 1}]}
        for name, title, people in (("alpha", "产品组", (("zhangsan", "张三"), ("lisi", "李四"))), ("beta", "算法组", (("wangwu", "王五"),))):
            self.call("POST", "/api/workspaces", {"name": name, "title": title})
            for person, display in people:
                self.call("POST", "/api/workspaces/{name}/members".format(name=name), {"person": person, "display_name": display})
        status, listed = self.call("GET", "/api/people")
        self.assertEqual(status, 200)
        self.assertEqual(
            [(item["workspace"], item["displayName"], item["personal"]) for item in listed["items"]],
            [("alpha", "李四", 1), ("alpha", "张三", 2), ("beta", "王五", 0)],
        )
        self.assertEqual(listed["items"][0]["workspaceTitle"], "产品组")

    def test_dream_timing_is_audited_and_unknown_keys_are_dropped(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        status, changed = self.call("POST", "/api/workspaces/alpha/view/dream", {"idleSeconds": 120, "enabled": True, "workspace": "x"})
        self.assertEqual(status, 200)
        self.assertTrue(changed["ok"])
        self.assertEqual(self.engine.calls[-1], ("/admin/dream", {"idleSeconds": 120, "enabled": True}))
        self.assertEqual(self.store.recent_audit(1)[0]["action"], "修改沉淀时机")
        self.assertEqual(self.call("POST", "/api/workspaces/alpha/view/dream", {"workspace": "x"})[0], 400)
        self.assertEqual(self.call("GET", "/api/workspaces/alpha/view/dream")[1]["dimension"], "dream")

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

    def test_device_bound_clients_issue_tokens_with_locked_device_claims(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        _s, member = self.call("POST", "/api/workspaces/alpha/members", {"person": "linlan", "display_name": "林岚"})
        # 1. 登记一个绑定了手表的接入端
        status, watch_client = self.call("POST", "/api/workspaces/alpha/clients", {
            "member_id": member["id"], "name": "xiaoai-watch", "device_type": "watch",
            "device_id": "watch-linlan-01", "device_name": "林岚的手表", "device_platform": "vela",
        })
        self.assertEqual(status, 201)
        self.assertEqual((watch_client["device_type"], watch_client["device_id"], watch_client["device_layer"]), ("watch", "watch-linlan-01", "member"))
        # 不认识的设备类型归一为 unknown，不报错
        status, odd_client = self.call("POST", "/api/workspaces/alpha/clients", {
            "member_id": member["id"], "name": "glasses", "device_type": "smart-glasses", "device_id": "glass-01",
        })
        self.assertEqual((status, odd_client["device_type"]), (201, "unknown"))
        # 2. 不绑定设备的接入端照常登记
        status, plain_client = self.call("POST", "/api/workspaces/alpha/clients", {"member_id": member["id"], "name": "cursor"})
        self.assertEqual(status, 201)
        self.assertEqual(plain_client["device_type"], "")

        # 3. 绑定设备的接入端签出的令牌带 device 声明；设备 ID 没填时默认用接入端名称
        status, watch_token = self.call("POST", "/api/workspaces/alpha/tokens", {"client_id": watch_client["id"], "hours": 24})
        self.assertEqual(status, 201)
        claims = verify_rs256(self.app.private.public_key(), watch_token["token"])
        self.assertEqual(claims["device"], {"id": "watch-linlan-01", "type": "watch", "name": "林岚的手表", "layer": "member", "platform": "vela"})
        status, plain_token = self.call("POST", "/api/workspaces/alpha/tokens", {"client_id": plain_client["id"], "hours": 24})
        claims = verify_rs256(self.app.private.public_key(), plain_token["token"])
        self.assertNotIn("device", claims)

        # 4. 签发记录里带着设备，令牌页能看出这把令牌锁在哪台设备上
        status, detail = self.call("GET", "/api/workspaces/alpha")
        self.assertEqual(status, 200)
        by_client = {token["client_id"]: token for token in detail["tokens"]}
        self.assertEqual(by_client[watch_client["id"]]["device_id"], "watch-linlan-01")
        self.assertEqual(by_client[watch_client["id"]]["device_type"], "watch")
        self.assertEqual(by_client[plain_client["id"]]["device_id"], "")
        # 两次签发可能跨秒，不能假定手表令牌排在第一条。
        listed = {item["client_id"]: item for item in self.call("GET", "/api/tokens")[1]["items"]}
        self.assertEqual(listed[watch_client["id"]]["device_name"], "林岚的手表")
        # 接入端列表里带设备字段（按成员、名称排序：cursor、glasses、xiaoai-watch）
        self.assertEqual(
            [(c["name"], c["device_id"]) for c in detail["clients"]],
            [("cursor", ""), ("glasses", "glass-01"), ("xiaoai-watch", "watch-linlan-01")],
        )

        # 5. 团队机器人绑定团队共享设备时，device.layer 写成 team
        _s, bot = self.call("POST", "/api/workspaces/alpha/members", {"person": "meeting-bot", "role": "team_bot"})
        _s, bot_client = self.call("POST", "/api/workspaces/alpha/clients", {
            "member_id": bot["id"], "name": "room-screen", "device_type": "server", "device_id": "room-screen-01", "device_layer": "team",
        })
        _s, bot_token = self.call("POST", "/api/workspaces/alpha/tokens", {"client_id": bot_client["id"], "hours": 24})
        claims = verify_rs256(self.app.private.public_key(), bot_token["token"])
        self.assertEqual((claims["device"]["layer"], claims["device"]["type"]), ("team", "server"))

    def test_devices_view_and_device_filters_are_proxied(self):
        self.signIn()
        self.call("POST", "/api/workspaces", {"name": "alpha"})
        status, devices = self.call("GET", "/api/workspaces/alpha/view/devices")
        self.assertEqual(status, 200)
        self.assertEqual((devices["items"][0]["id"], devices["items"][0]["verified"]), ("watch-linlan", True))
        # 设备视图也属于只读汇总，个人模式下的库同样能看
        self.engine.mode = "personal"
        self.call("PUT", "/api/settings", {"engineUrl": f"http://127.0.0.1:{self.engine.server_address[1]}", "adminToken": TOKEN})
        self.assertEqual(self.call("GET", "/api/personal/view/devices")[0], 200)
        # 按设备筛选记忆：参数原样转给记忆服务
        self.engine.mode = "enterprise"
        self.call("PUT", "/api/settings", {"engineUrl": f"http://127.0.0.1:{self.engine.server_address[1]}", "adminToken": TOKEN})
        status, _body = self.call("GET", "/api/workspaces/alpha/memories?device=watch-linlan-01&device_type=watch")
        self.assertEqual(status, 200)
        self.assertEqual(self.engine.last_memories_query.get("device"), ["watch-linlan-01"])
        self.assertEqual(self.engine.last_memories_query.get("device_type"), ["watch"])
        self.engine.mode = "personal"
        self.call("PUT", "/api/settings", {"engineUrl": f"http://127.0.0.1:{self.engine.server_address[1]}", "adminToken": TOKEN})
        self.assertEqual(self.call("GET", "/api/personal/memories?device=watch-linlan-01")[0], 200)
        self.assertEqual(self.engine.last_memories_query.get("device"), ["watch-linlan-01"])


class tempfile_dir:
    def __enter__(self):
        import tempfile

        self._tmp = tempfile.TemporaryDirectory()
        return self._tmp.__enter__()

    def __exit__(self, exc_type, exc, tb):
        return self._tmp.__exit__(exc_type, exc, tb)


if __name__ == "__main__":
    unittest.main()
