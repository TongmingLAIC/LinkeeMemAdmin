"""LinkeeMem 管理平台。独立进程，不提供 MCP 工具。"""
from __future__ import annotations

import html
import sqlite3
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, unquote, urlparse

from cryptography.hazmat.primitives import serialization

from linkee_admin import api
from linkee_admin.engine import EngineClient, EngineError
from linkee_admin.store import ROLES, Store
from linkee_admin.tokens import generate_keypair, sign_rs256

ROLE_LABELS = {
    "member": "成员",
    "admin": "团队管理员",
    "team_bot": "只读团队智能体",
    "ingestor": "只采集",
}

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
        self.private, self.public_path = load_keys(key_dir)
        self.console_dir = console_dir

    def engine(self) -> EngineClient:
        return EngineClient(self.store.setting("engine_url", "http://127.0.0.1:8765"), self.store.setting("admin_token", ""))

    def mint(self, workspace: str, person: str, role: str, ttl: int = 300) -> str:
        """给演练用的临时令牌：几分钟有效，不登记签发记录，也不显示给任何人。"""
        now = int(time.time())
        return sign_rs256(
            self.private,
            {"sub": person, "ws": workspace, "role": role, "client": "admin-console",
             "jti": uuid.uuid4().hex, "iat": now, "exp": now + ttl},
        )

    def issue(self, operator: str, workspace: str, client_id: int, hours: int) -> tuple[str, str, int]:
        """签发一把令牌，返回 (jti, 令牌, 到期时间)。"""
        client = self.store.client(client_id)
        if not client or client["workspace"] != workspace:
            raise ValueError("接入端不存在")
        if hours < 1 or hours > 24 * 30:
            raise ValueError("有效期要在 1 到 720 小时之间")
        now = int(time.time())
        jti = uuid.uuid4().hex
        exp = now + hours * 3600
        token = sign_rs256(
            self.private,
            {
                "sub": client["person"],
                "ws": workspace,
                "role": client["role"],
                "client": client["name"],
                "jti": jti,
                "iat": now,
                "exp": exp,
            },
        )
        self.store.remember_token(
            jti=jti,
            client_id=client["id"],
            workspace=workspace,
            person=client["person"],
            role=client["role"],
            client_name=client["name"],
            exp=exp,
            token=token,
        )
        self.store.audit(operator, "签发令牌", f"{workspace}/{client['person']}/{client['name']}")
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
        if self.command not in {"GET", "POST"}:
            self._send(405, page("不支持", "<p>不支持这个请求方法。</p>", None))
            return
        form = self._form()
        session = self._session()
        try:
            if path == "/setup" and not self.server.app.store.has_operator():
                self._setup(form)
                return
            if path == "/login":
                self._login(form)
                return
            if path == "/logout" and self.command == "POST":
                self._logout(session, form)
                return
            if session is None:
                self._redirect("/setup" if not self.server.app.store.has_operator() else "/login")
                return
            self._check_csrf(session, form)
            if path == "/":
                self._home(session, form)
            elif path == "/workspaces" and self.command == "POST":
                self._create_workspace(session, form)
            elif path.startswith("/workspaces/"):
                self._workspace(session, form, path.removeprefix("/workspaces/"))
            elif path.startswith("/tokens/"):
                self._reveal(session, path.removeprefix("/tokens/"))
            else:
                self._send(404, page("没有这个页面", "<p>没有这个页面。</p>", session))
        except EngineError as exc:
            self._redirect(self._back(path, str(exc)))
        except (ValueError, sqlite3.IntegrityError) as exc:
            message = "这个名称已经存在" if isinstance(exc, sqlite3.IntegrityError) else str(exc)
            if session is None:
                self._send(400, page("没有完成", f"<p>{esc(message)}</p>", None))
                return
            self._redirect(self._back(path, message))

    def _setup(self, form: dict[str, str]) -> None:
        if self.command == "POST":
            self.server.app.store.create_operator(form.get("username", ""), form.get("password", ""))
            self._login(form)
            return
        body = """
        <form method="post">
          <label>管理员用户名<input name="username" required></label>
          <label>密码<input name="password" type="password" required></label>
          <button>创建并进入</button>
        </form>
        <p>第一次打开时创建平台账号。这个账号只用来管理，不会写进记忆。</p>
        """
        self._send(200, page("创建管理员", body, None))

    def _login(self, form: dict[str, str]) -> None:
        if self.command == "POST":
            session = self.server.app.store.login(form.get("username", ""), form.get("password", ""))
            if session is None:
                self._send(401, page("登录", _login_form("用户名或密码不正确"), None))
                return
            self._redirect("/", {"linkee_admin": session["token"]})
            return
        self._send(200, page("登录", _login_form(""), None))

    def _logout(self, session: dict[str, Any] | None, form: dict[str, str]) -> None:
        if session:
            self._check_csrf(session, form)
            token = _cookies(self.headers.get("Cookie", "")).get("linkee_admin", "")
            self.server.app.store.logout(token)
        self._redirect("/login", {"linkee_admin": "deleted"})

    def _home(self, session: dict[str, Any], form: dict[str, str]) -> None:
        store = self.server.app.store
        if self.command == "POST":
            url = form.get("engine_url", "").strip().rstrip("/")
            token = form.get("admin_token", "").strip()
            if not url.startswith(("http://", "https://")):
                raise ValueError("记忆服务地址要以 http:// 或 https:// 开头")
            if len(token) < 16:
                raise ValueError("管理令牌至少 16 个字符，并与记忆服务的 LINKEE_ADMIN_TOKEN 相同")
            store.save_setting("engine_url", url)
            store.save_setting("admin_token", token)
            store.audit(session["username"], "保存连接", url)
            self._redirect("/?notice=" + quote("已保存连接"))
            return
        status = "还没有检测"
        try:
            policy = self.server.app.engine().policy()
            status = f"已连通。引擎上有 {len(policy.get('grants') or [])} 条授权、{len(policy.get('revoked') or [])} 条吊销。"
        except EngineError as exc:
            status = str(exc)
        audits = "".join(
            f"<li>{esc(_when(row['created_at']))} {esc(row['operator'])} {esc(row['action'])} {esc(row['detail'])}</li>"
            for row in store.recent_audit()
        ) or "<li>还没有操作。</li>"
        workspaces = "".join(
            f"<li><a href=\"/workspaces/{esc(item['name'])}\">{esc(item['title'])}</a> <code>{esc(item['name'])}</code></li>"
            for item in store.workspaces()
        ) or "<li>还没有团队。</li>"
        body = f"""
        <section>
          <h2>连接记忆服务</h2>
          <p>{esc(status)}</p>
          <p>把公钥交给记忆服务：<code>LINKEE_AUTH_PUBLIC_KEY_FILE={esc(self.server.app.public_path)}</code></p>
          <form method="post">{_csrf(session)}
            <label>地址<input name="engine_url" value="{esc(store.setting('engine_url', 'http://127.0.0.1:8765'))}"></label>
            <label>管理令牌<input name="admin_token" value="{esc(store.setting('admin_token', ''))}"></label>
            <button>保存</button>
          </form>
        </section>
        <section>
          <h2>团队</h2>
          <ul>{workspaces}</ul>
          <form method="post" action="/workspaces">{_csrf(session)}
            <label>团队标识<input name="name" placeholder="alpha" required></label>
            <label>显示名<input name="title" placeholder="产品组"></label>
            <button>新建团队</button>
          </form>
        </section>
        <section><h2>最近操作</h2><ul>{audits}</ul></section>
        """
        self._send(200, page("总览", body, session, _notice(self.path)))

    def _create_workspace(self, session: dict[str, Any], form: dict[str, str]) -> None:
        self.server.app.store.add_workspace(form.get("name", ""), form.get("title", ""))
        self.server.app.store.audit(session["username"], "新建团队", form.get("name", ""))
        self._redirect(f"/workspaces/{form.get('name', '').strip()}")

    def _workspace(self, session: dict[str, Any], form: dict[str, str], rest: str) -> None:
        name, _, action = rest.partition("/")
        store = self.server.app.store
        found = store.workspace(name)
        if not found:
            self._send(404, page("没有这个团队", "<p>没有这个团队。</p>", session))
            return
        if self.command == "POST":
            self._workspace_post(session, form, found, action)
            return
        self._workspace_get(session, found)

    def _workspace_post(self, session: dict[str, Any], form: dict[str, str], found: dict[str, Any], action: str) -> None:
        name = found["name"]
        store = self.server.app.store
        engine = self.server.app.engine()
        if action == "members":
            store.add_member(name, form.get("person", ""), form.get("display_name", ""), form.get("role", "member"))
            store.audit(session["username"], "添加成员", f"{name}/{form.get('person', '')}")
        elif action == "clients":
            member = store.member(int(form.get("member_id") or "0"))
            if not member or member["workspace"] != name:
                raise ValueError("成员不存在")
            store.add_client(member["id"], form.get("name", ""))
            store.audit(session["username"], "添加接入端", f"{name}/{form.get('name', '')}")
        elif action == "tokens":
            self._issue(session, form, name)
            return
        elif action == "revoke":
            row = store.issued_one(form.get("jti", ""))
            if not row or row["workspace"] != name or row["revoked_at"]:
                raise ValueError("令牌不存在或已经吊销")
            engine.revoke(row["jti"], int(row["exp"]))
            store.mark_revoked(row["jti"])
            store.audit(session["username"], "吊销令牌", row["jti"])
        elif action == "grants":
            reader = form.get("reader", "")
            subject = form.get("subject", "")
            engine.grant(name, reader, subject)
            store.add_grant(name, reader, subject)
            store.audit(session["username"], "授权阅读", f"{name}:{reader}->{subject}")
        elif action == "grants-delete":
            reader = form.get("reader", "")
            subject = form.get("subject", "")
            engine.revoke_grant(name, reader, subject)
            store.delete_grant(name, reader, subject)
            store.audit(session["username"], "取消授权", f"{name}:{reader}->{subject}")
        elif action == "approve":
            engine.approve(name, form.get("id", ""))
            store.audit(session["username"], "通过经验", f"{name}/{form.get('id', '')}")
        else:
            raise ValueError("不支持的操作")
        self._redirect(f"/workspaces/{name}?notice=" + quote("已保存"))

    def _issue(self, session: dict[str, Any], form: dict[str, str], workspace: str) -> None:
        try:
            hours = int(form.get("hours") or "24")
        except ValueError as exc:
            raise ValueError("有效期要是整数") from exc
        jti, _token, _exp = self.server.app.issue(session["username"], workspace, int(form.get("client_id") or "0"), hours)
        self._redirect(f"/tokens/{jti}")

    def _workspace_get(self, session: dict[str, Any], found: dict[str, Any]) -> None:
        store = self.server.app.store
        name = found["name"]
        members = store.members(name)
        member_options = "".join(
            f"<option value=\"{item['id']}\">{esc(item['display_name'])}（{esc(item['person'])}，{esc(ROLE_LABELS[item['role']])}）</option>"
            for item in members
        )
        client_options = "".join(
            f"<option value=\"{item['id']}\">{esc(item['display_name'])} / {esc(item['name'])}</option>"
            for item in store.clients(name)
        )
        person_options = "".join(f"<option value=\"{esc(item['person'])}\">{esc(item['display_name'])}</option>" for item in members)
        role_options = "".join(f"<option value=\"{role}\">{esc(ROLE_LABELS[role])}</option>" for role in ROLES)
        tokens = "".join(
            f"<li><code>{esc(item['person'])}</code> / {esc(item['client_name'])} / {esc(ROLE_LABELS.get(item['role'], item['role']))} / "
            f"{'已吊销' if item['revoked_at'] else '到期 ' + esc(_when(item['exp']))}"
            + (
                ""
                if item["revoked_at"]
                else f"<form method=\"post\" action=\"/workspaces/{esc(name)}/revoke\">{_csrf(session)}<input type=\"hidden\" name=\"jti\" value=\"{esc(item['jti'])}\"><button>吊销</button></form>"
            )
            + "</li>"
            for item in store.issued(name)
        ) or "<li>还没有令牌。</li>"
        grants = "".join(
            f"<li>{esc(item['reader'])} 可以看 {esc(item['subject'])} 的个人记忆 "
            f"<form method=\"post\" action=\"/workspaces/{esc(name)}/grants-delete\">{_csrf(session)}"
            f"<input type=\"hidden\" name=\"reader\" value=\"{esc(item['reader'])}\">"
            f"<input type=\"hidden\" name=\"subject\" value=\"{esc(item['subject'])}\"><button>取消</button></form></li>"
            for item in store.grants(name)
        ) or "<li>没有额外授权。成员默认可看团队记忆和自己的个人记忆。</li>"
        try:
            experiences = self.server.app.engine().experiences(name)
            experience_html = "".join(
                f"<li><strong>{esc(item.get('name') or '')}</strong> {esc(item.get('person') or '')} {esc(item.get('status') or '')} "
                f"{esc(item.get('excerpt') or '')}"
                + (
                    f"<form method=\"post\" action=\"/workspaces/{esc(name)}/approve\">{_csrf(session)}<input type=\"hidden\" name=\"id\" value=\"{esc(item.get('id') or '')}\"><button>通过并放入团队记忆</button></form>"
                    if item.get("status") != "approved"
                    else ""
                )
                + "</li>"
                for item in experiences
            ) or "<li>没有待评测经验。</li>"
        except EngineError as exc:
            experience_html = f"<li>{esc(exc)}</li>"
        body = f"""
        <p><a href="/">返回总览</a></p>
        <h2>{esc(found['title'])} <code>{esc(name)}</code></h2>
        <section><h3>成员</h3>
          <ul>{''.join(f"<li>{esc(item['display_name'])} <code>{esc(item['person'])}</code> {esc(ROLE_LABELS[item['role']])}</li>" for item in members) or '<li>还没有成员。</li>'}</ul>
          <form method="post" action="/workspaces/{esc(name)}/members">{_csrf(session)}
            <label>人员标识<input name="person" required></label>
            <label>显示名<input name="display_name"></label>
            <label>角色<select name="role">{role_options}</select></label>
            <button>添加成员</button>
          </form>
        </section>
        <section><h3>接入端</h3>
          <form method="post" action="/workspaces/{esc(name)}/clients">{_csrf(session)}
            <label>成员<select name="member_id">{member_options}</select></label>
            <label>端名称<input name="name" placeholder="cursor" required></label>
            <button>添加接入端</button>
          </form>
          <form method="post" action="/workspaces/{esc(name)}/tokens">{_csrf(session)}
            <label>给这个端签发<select name="client_id">{client_options}</select></label>
            <label>有效小时<input name="hours" value="24"></label>
            <button>签发令牌</button>
          </form>
          <ul>{tokens}</ul>
        </section>
        <section><h3>跨人阅读</h3><ul>{grants}</ul>
          <form method="post" action="/workspaces/{esc(name)}/grants">{_csrf(session)}
            <label>谁可以看<select name="reader">{person_options}</select></label>
            <label>看谁的个人记忆<select name="subject">{person_options}</select></label>
            <button>授权</button>
          </form>
        </section>
        <section><h3>待评测经验</h3><ul>{experience_html}</ul></section>
        """
        self._send(200, page(found["title"], body, session, _notice(self.path)))

    def _reveal(self, session: dict[str, Any], jti: str) -> None:
        token = self.server.app.store.take_reveal(jti)
        if not token:
            body = "<p>令牌只显示一次。如果没复制下来，请吊销后重新签发。</p>"
        else:
            body = f"<p>把下面这整段放进智能体的 Authorization 头。关闭页面后不再显示。</p><textarea readonly rows=\"8\">{esc(token)}</textarea>"
        self._send(200, page("令牌", body + "<p><a href=\"/\">返回</a></p>", session))

    def _console(self, raw_path: str) -> None:
        """提供构建好的控制台。找不到的路径交给前端路由，返回 index.html。"""
        root = self.server.app.console_dir
        index = root / "index.html"
        if self.command != "GET":
            self._send(405, page("不支持", "<p>控制台只接受 GET。</p>", None))
            return
        if not index.is_file():
            body = "<p>控制台还没有构建。在 <code>console/</code> 目录执行 <code>npm install</code> 和 <code>npm run build</code>。</p>"
            self._send(404, page("控制台未构建", body, None))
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

    def _session(self) -> dict[str, Any] | None:
        token = _cookies(self.headers.get("Cookie", "")).get("linkee_admin", "")
        return self.server.app.store.session(token)

    def _check_csrf(self, session: dict[str, Any], form: dict[str, str]) -> None:
        if self.command == "POST" and form.get("csrf") != session["csrf"]:
            raise ValueError("页面已过期，请刷新后再提交")

    def _form(self) -> dict[str, str]:
        if self.command != "POST":
            return {}
        length = int(self.headers.get("Content-Length", "0") or "0")
        raw = self.rfile.read(length).decode("utf-8") if length else ""
        parsed = parse_qs(raw, keep_blank_values=True)
        return {key: values[-1] for key, values in parsed.items()}

    def _back(self, path: str, message: str) -> str:
        parts = urlparse(path).path.strip("/").split("/")
        if len(parts) >= 2 and parts[0] == "workspaces" and parts[1]:
            return f"/workspaces/{parts[1]}?error={quote(message)}"
        return f"/?error={quote(message)}"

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


def page(title: str, body: str, session: dict[str, Any] | None, notice: str = "") -> bytes:
    account = ""
    if session:
        account = (
            f"<form method=\"post\" action=\"/logout\">{_csrf(session)}<button>{esc(session['username'])} 退出</button></form>"
        )
    banner = f"<p class=\"notice\">{esc(notice)}</p>" if notice else ""
    document = f"""<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<style>
body {{ margin: 0; font: 16px/1.5 "Segoe UI", sans-serif; background: #f6f4ef; color: #1d1a16; }}
header, main {{ width: min(920px, calc(100% - 32px)); margin: 0 auto; }}
header {{ display: flex; justify-content: space-between; align-items: center; padding: 20px 0; }}
h1 {{ font-size: 22px; margin: 0; }}
a {{ color: #0b57d0; }}
section {{ background: white; border: 1px solid #e4ddd2; border-radius: 12px; padding: 16px 18px; margin: 0 0 16px; }}
label {{ display: block; margin: 8px 0; }}
input, select, textarea, button {{ font: inherit; }}
input, select, textarea {{ width: min(420px, 100%); padding: 8px; box-sizing: border-box; }}
textarea {{ width: 100%; }}
button {{ margin-top: 8px; padding: 8px 12px; }}
code {{ background: #f3eee6; padding: 0 4px; }}
.notice {{ background: #e8f6ee; border-radius: 8px; padding: 8px 12px; }}
li form {{ display: inline; }}
</style></head><body>
<header><h1><a href="/">LinkeeMem 管理平台</a></h1>{account}</header>
<main>{banner}{body}</main></body></html>"""
    return document.encode("utf-8")


def esc(value: Any) -> str:
    return html.escape(str(value), quote=True)


def _csrf(session: dict[str, Any]) -> str:
    return f"<input type=\"hidden\" name=\"csrf\" value=\"{esc(session['csrf'])}\">"


def _login_form(message: str) -> str:
    banner = f"<p>{esc(message)}</p>" if message else ""
    return f"{banner}<form method=\"post\"><label>用户名<input name=\"username\" required></label><label>密码<input name=\"password\" type=\"password\" required></label><button>登录</button></form>"


def _cookies(header: str) -> dict[str, str]:
    found = {}
    for part in header.split(";"):
        if "=" not in part:
            continue
        key, value = part.strip().split("=", 1)
        found[key] = value
    return found


def _notice(path: str) -> str:
    query = parse_qs(urlparse(path).query)
    return (query.get("notice") or query.get("error") or [""])[0]


def _when(timestamp: int | None) -> str:
    if not timestamp:
        return ""
    return time.strftime("%Y-%m-%d %H:%M", time.localtime(int(timestamp)))


def serve(app: AdminApp, host: str = "127.0.0.1", port: int = 8780) -> None:
    httpd = AdminServer((host, port), Handler)
    httpd.app = app
    print(f"LinkeeMem 管理平台 http://{host}:{port}/console/ （简版页面 http://{host}:{port}/ ）", flush=True)
    httpd.serve_forever()
