"""LinkeeMem 管理平台。独立进程，不提供 MCP 工具。"""
from __future__ import annotations

import html
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote, urlparse

from cryptography.hazmat.primitives import serialization

from linkee_admin import api
from linkee_admin.engine import EngineClient
from linkee_admin.store import Store
from linkee_admin.tokens import generate_keypair, sign_rs256

CONSOLE_DIR = Path(__file__).resolve().parents[1] / "console" / "dist"
CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".json": "application/json",
    ".woff2": "font/woff2",
}


class AdminApp:
    def __init__(self, store: Store, key_dir: Path, console_dir: Path = CONSOLE_DIR) -> None:
        self.store = store
        # 签发、成员变更、策略对账按次序完成，避免吊销后又签出旧角色。
        self.access_lock = threading.RLock()
        self.private, self.public_path = load_keys(key_dir)
        self.console_dir = console_dir

    def engine(self) -> EngineClient:
        return EngineClient(self.store.setting("engine_url", "http://127.0.0.1:8765"), self.store.setting("admin_token", ""))

    def mint(self, workspace: str, person: str, role: str, ttl: int = 300) -> str:
        """给演练用的临时令牌：几分钟有效，不登记签发记录，也不显示给任何人。"""
        now = int(time.time())
        claims: dict[str, Any] = {"sub": person, "ws": workspace, "role": role, "client": "admin-console",
                                  "jti": uuid.uuid4().hex, "iat": now, "exp": now + ttl}
        # 成员所在的小组写进令牌，记忆服务靠它判断 audience.groups 的团队记忆能否看到。
        groups = self.store.groups_for(workspace, person)
        if groups:
            claims["groups"] = groups
        return sign_rs256(self.private, claims)

    def issue(self, operator: str, workspace: str, client_id: int, hours: int) -> tuple[str, str, int]:
        """签发一把令牌，返回 (jti, 令牌, 到期时间)。"""
        client = self.store.client(client_id)
        if not client or client["workspace"] != workspace:
            raise ValueError("接入端不存在")
        return self._issue(operator, workspace, client, hours)

    def issue_cross(self, operator: str, person: str, client_id: int, workspace: str, hours: int) -> tuple[str, str, int]:
        """按接入端登记范围和当前成员关系签发。请求中的角色不参与决策。"""
        with self.access_lock:
            client = next((item for item in self.store.cross_clients(person) if item["id"] == client_id), None)
            if not client:
                raise ValueError("跨团队接入端不存在")
            teams = client["workspaces"]
            if workspace not in teams or not 2 <= len(teams) <= 20 or len(set(teams)) != len(teams):
                raise ValueError("请选择 2 到 20 个团队，并在其中指定默认团队")
            memberships = (self.store.person(person) or {}).get("memberships", [])
            current = {row["workspace"]: row["role"] for row in memberships}
            if not all(team in current for team in teams):
                raise ValueError("成员已移出部分团队，请重新选择接入端范围")
            client["roles"] = {team: current[team] for team in teams}
            client["role"] = current[workspace]
            return self._issue(operator, workspace, client, hours)

    def _issue(self, operator: str, workspace: str, client: dict[str, Any], hours: int) -> tuple[str, str, int]:
        if hours < 1 or hours > 24 * 30:
            raise ValueError("有效期要在 1 到 720 小时之间")
        now = int(time.time())
        jti = uuid.uuid4().hex
        exp = now + hours * 3600
        claims: dict[str, Any] = {
            "sub": client["person"],
            "ws": workspace,
            "role": client["role"],
            "client": client["name"],
            "jti": jti,
            "iat": now,
            "exp": exp,
        }
        cross_id = None
        if "roles" in client:
            claims.update(wss=client["workspaces"], roles=client["roles"])
            cross_id = client["id"]
        groups = self.store.groups_for(workspace, client["person"])
        if groups:
            claims["groups"] = groups
        has_device = any(
            str(client.get(k) or "").strip()
            for k in ("device_id", "device_type", "device_name", "device_platform")
        )
        device_id = ""
        device_type = ""
        device_name = ""
        if has_device:
            device_id = str(client.get("device_id") or "").strip() or client["name"]
            device_type = str(client.get("device_type") or "").strip() or "unknown"
            device_name = str(client.get("device_name") or "").strip() or device_id
            device_layer = str(client.get("device_layer") or "").strip() or (
                "team" if client["role"] == "team_bot" else "member"
            )
            device_claim: dict[str, str] = {
                "id": device_id,
                "type": device_type,
                "name": device_name,
                "layer": device_layer,
            }
            platform = str(client.get("device_platform") or "").strip()
            if platform:
                device_claim["platform"] = platform
            claims["device"] = device_claim
        token = sign_rs256(self.private, claims)
        self.store.remember_token(
            jti=jti,
            client_id=0 if cross_id else client["id"],
            cross_client_id=cross_id,
            workspace=workspace,
            person=client["person"],
            role=client["role"],
            client_name=client["name"],
            device_id=device_id,
            device_type=device_type,
            device_name=device_name,
            exp=exp,
            token=token,
        )
        scope = ",".join(client["workspaces"]) if cross_id else workspace
        self.store.audit(operator, "签发跨团队令牌" if cross_id else "签发令牌", f"{scope}/{client['person']}/{client['name']}")
        return jti, token, exp


class Handler(BaseHTTPRequestHandler):
    server: "AdminServer"
    protocol_version = "HTTP/1.1"

    def do_GET(self) -> None:
        self._dispatch()

    def do_POST(self) -> None:
        self._dispatch()

    def do_PUT(self) -> None:
        self._dispatch()

    def do_DELETE(self) -> None:
        self._dispatch()

    def _dispatch(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        if path == "/api" or path.startswith("/api/"):
            api.handle(self, self.command, path, parsed.query)
            return
        if path == "/console" or path.startswith("/console/"):
            self._console(parsed.path)
            return
        # 旧的服务端渲染页面会把管理令牌填进输入框，已经停用。一律进新控制台。
        if self.command == "GET":
            self._redirect("/console/")
            return
        self._send(405, page("不支持", "<p>请使用控制台。</p>"))

    def _console(self, raw_path: str) -> None:
        """提供构建好的控制台。找不到的路径交给前端路由，返回 index.html。"""
        root = self.server.app.console_dir
        index = root / "index.html"
        if self.command != "GET":
            self._send(405, page("不支持", "<p>控制台只接受 GET。</p>"))
            return
        if not index.is_file():
            body = "<p>控制台还没有构建。在 <code>console/</code> 目录执行 <code>npm install</code> 和 <code>npm run build</code>。</p>"
            self._send(404, page("控制台未构建", body))
            return
        if raw_path in {"/console", ""}:
            self._redirect("/console/")
            return
        relative = unquote(raw_path.removeprefix("/console/"))
        target = (root / relative).resolve() if relative else index
        if not target.is_relative_to(root.resolve()) or not target.is_file():
            target = index
        content_type = CONTENT_TYPES.get(target.suffix.lower(), "application/octet-stream")
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        # 带哈希的资源可以长缓存；index.html 每次都要重新取，才能拿到新版本。
        cache = "public, max-age=31536000, immutable" if "/assets/" in raw_path else "no-cache"
        self.send_header("Cache-Control", cache)
        self.end_headers()
        self.wfile.write(data)

    def _redirect(self, location: str, cookies: dict[str, str] | None = None) -> None:
        self._headers_buffer = []
        self.send_response(303)
        self.send_header("Location", quote(location, safe="/?&=%"))
        self.send_header("Content-Length", "0")
        for name, value in (cookies or {}).items():
            suffix = "; Max-Age=0" if value == "deleted" else "; Max-Age=43200"
            self.send_header("Set-Cookie", f"{name}={value}; HttpOnly; SameSite=Lax; Path=/{suffix}")
        self.end_headers()

    def _send(self, status: int, body: bytes, cookies: dict[str, str] | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        for name, value in (cookies or {}).items():
            self.send_header("Set-Cookie", f"{name}={value}; HttpOnly; SameSite=Lax; Path=/")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt: str, *args: object) -> None:
        return


class AdminServer(ThreadingHTTPServer):
    app: AdminApp


def load_keys(directory: Path) -> tuple[Any, Path]:
    directory.mkdir(parents=True, exist_ok=True)
    private_path = directory / "private.pem"
    public_path = directory / "public.pem"
    if not private_path.exists() or not public_path.exists():
        _private, private_pem, public_pem = generate_keypair()
        private_path.write_text(private_pem, encoding="ascii")
        public_path.write_text(public_pem, encoding="ascii")
    private = serialization.load_pem_private_key(private_path.read_bytes(), password=None)
    return private, public_path


def page(title: str, body: str) -> bytes:
    document = f"""<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<style>
body {{ margin: 0; font: 16px/1.5 "Segoe UI", sans-serif; background: #f6f4ef; color: #1d1a16; }}
main {{ width: min(920px, calc(100% - 32px)); margin: 24px auto; }}
code {{ background: #f3eee6; padding: 0 4px; }}
</style></head><body><main>{body}</main></body></html>"""
    return document.encode("utf-8")


def esc(value: Any) -> str:
    return html.escape(str(value), quote=True)


def serve(app: AdminApp, host: str = "127.0.0.1", port: int = 8780) -> None:
    httpd = AdminServer((host, port), Handler)
    httpd.app = app
    print(f"LinkeeMem 管理平台 http://{host}:{port}/console/", flush=True)
    httpd.serve_forever()
