"""控制台用的 JSON 接口，挂在 /api 下。

鉴权用登录时拿到的会话令牌，放在 Authorization: Bearer 头里。
不走 Cookie，所以不需要 CSRF 字段。错误统一返回 {"detail": "..."}。
"""
from __future__ import annotations

import json
import re
import sqlite3
import time
from typing import TYPE_CHECKING, Any
from urllib.parse import parse_qs, unquote

from linkee_admin.engine import EngineError
from linkee_admin.store import ROLES

if TYPE_CHECKING:
    from linkee_admin.app import Handler

MAX_BODY = 64 * 1024
TEAM_ACTOR = "@team"
WORKSPACE_ROUTE = re.compile(r"^/api/workspaces/([^/]+)(?:/(.*))?$")


class ApiError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


def handle(handler: "Handler", method: str, path: str, query: str) -> None:
    """处理一个 /api 请求。所有异常都在这里变成 JSON 错误。"""
    try:
        body = _body(handler) if method in {"POST", "PUT", "DELETE"} else {}
        status, payload = _route(handler, method, path, parse_qs(query), body)
    except ApiError as exc:
        status, payload = exc.status, {"detail": exc.detail}
    except EngineError as exc:
        status, payload = 502, {"detail": str(exc)}
    except sqlite3.IntegrityError:
        status, payload = 409, {"detail": "这个名称已经存在"}
    except ValueError as exc:
        status, payload = 400, {"detail": str(exc)}
    _json(handler, status, payload)


def _route(handler: "Handler", method: str, path: str, query: dict[str, list[str]], body: dict[str, Any]) -> tuple[int, Any]:
    app = handler.server.app
    store = app.store

    # 不需要登录的接口
    if path == "/api/status" and method == "GET":
        return 200, {"needsSetup": not store.has_operator()}
    if path == "/api/setup" and method == "POST":
        if store.has_operator():
            raise ApiError(409, "管理员账号已经存在，请直接登录")
        store.create_operator(_text(body, "username"), _text(body, "password", strip=False))
        return 200, _login(handler, body)
    if path == "/api/login" and method == "POST":
        return 200, _login(handler, body)

    token = _bearer(handler)
    session = store.session(token)
    if session is None:
        raise ApiError(401, "登录已失效，请重新登录")
    operator = session["username"]

    if path == "/api/logout" and method == "POST":
        store.logout(token)
        return 200, {"ok": True}
    if path == "/api/me" and method == "GET":
        return 200, {"username": operator}
    if path == "/api/overview" and method == "GET":
        return 200, _overview(handler)
    if path == "/api/settings":
        if method == "GET":
            return 200, _settings(handler)
        if method == "PUT":
            return 200, _save_settings(handler, operator, body)
    if path == "/api/engine/check" and method == "POST":
        return 200, _engine_status(handler)
    if path == "/api/audit" and method == "GET":
        limit = _int((query.get("limit") or ["100"])[0], "条数", 1, 500)
        return 200, {"items": store.recent_audit(limit)}
    if path == "/api/tokens" and method == "GET":
        return 200, {"items": [_token_row(row) for row in store.issued_all()]}
    if path == "/api/workspaces":
        if method == "GET":
            return 200, {"items": _workspace_summaries(handler)}
        if method == "POST":
            name = _text(body, "name")
            store.add_workspace(name, _text(body, "title", required=False))
            store.audit(operator, "新建团队", name)
            return 201, store.workspace(name.strip())

    matched = WORKSPACE_ROUTE.match(path)
    if matched:
        found = store.workspace(unquote(matched.group(1)))
        if not found:
            raise ApiError(404, "团队不存在")
        return _workspace_route(handler, operator, method, found, matched.group(2) or "", body)
    raise ApiError(404, "没有这个接口")


def _workspace_route(handler: "Handler", operator: str, method: str, found: dict[str, Any], rest: str, body: dict[str, Any]) -> tuple[int, Any]:
    app = handler.server.app
    store = app.store
    name = found["name"]
    parts = [unquote(part) for part in rest.split("/") if part]

    if not parts and method == "GET":
        return 200, {
            **found,
            "members": store.members(name),
            "clients": store.clients(name),
            "tokens": [_token_row(row) for row in store.issued(name)],
            "grants": store.grants(name),
        }
    if parts == ["members"] and method == "POST":
        role = _text(body, "role", required=False) or "member"
        if role not in ROLES:
            raise ApiError(400, "角色不正确")
        person = _text(body, "person")
        member_id = store.add_member(name, person, _text(body, "display_name", required=False), role)
        store.audit(operator, "添加成员", f"{name}/{person}")
        return 201, store.member(member_id)
    if parts == ["clients"] and method == "POST":
        member = store.member(_int(body.get("member_id"), "成员"))
        if not member or member["workspace"] != name:
            raise ApiError(400, "成员不存在")
        client_name = _text(body, "name")
        client_id = store.add_client(member["id"], client_name)
        store.audit(operator, "添加接入端", f"{name}/{client_name}")
        return 201, store.client(client_id)
    if parts == ["tokens"] and method == "POST":
        hours = _int(body.get("hours", 24), "有效期", 1, 24 * 30)
        jti, token, exp = app.issue(operator, name, _int(body.get("client_id"), "接入端"), hours)
        # 令牌直接交给控制台显示一次，不再留在服务端等待查看。
        store.drop_reveal(jti)
        return 201, {"jti": jti, "token": token, "exp": exp}
    if len(parts) == 3 and parts[0] == "tokens" and parts[2] == "revoke" and method == "POST":
        row = store.issued_one(parts[1])
        if not row or row["workspace"] != name:
            raise ApiError(404, "令牌不存在")
        if row["revoked_at"]:
            raise ApiError(409, "令牌已经吊销")
        app.engine().revoke(row["jti"], int(row["exp"]))
        store.mark_revoked(row["jti"])
        store.audit(operator, "吊销令牌", row["jti"])
        return 200, {"ok": True}
    if parts == ["grants"] and method in {"POST", "DELETE"}:
        reader, subject = _text(body, "reader"), _text(body, "subject")
        if reader == subject:
            raise ApiError(400, "成员本来就能看自己的个人记忆")
        if method == "POST":
            app.engine().grant(name, reader, subject)
            store.add_grant(name, reader, subject)
            store.audit(operator, "授权阅读", f"{name}:{reader}->{subject}")
        else:
            app.engine().revoke_grant(name, reader, subject)
            store.delete_grant(name, reader, subject)
            store.audit(operator, "取消授权", f"{name}:{reader}->{subject}")
        return 200, {"ok": True}
    if parts == ["memories"] and method == "GET":
        return 200, {"items": app.engine().memories(name)}
    if parts == ["playground", "save"] and method == "POST":
        content = _text(body, "content")
        if len(content) > 2000:
            raise ApiError(400, "内容不超过 2000 字")
        actor = _text(body, "as")
        if actor == TEAM_ACTOR:
            # 只有管理员角色能写团队层；用操作员的名字记来源。
            token = app.mint(name, operator, "admin")
            arguments = {"content": content, "kind": "fact", "layer": "team"}
            label = "团队"
        else:
            member = _member(store, name, actor)
            if member["role"] not in {"member", "admin", "ingestor"}:
                raise ApiError(400, "只读团队智能体不能写入")
            token = app.mint(name, member["person"], member["role"])
            arguments = {"content": content, "kind": "fact", "layer": "member"}
            label = member["person"]
        saved = app.engine().call_tool(token, "memory_save", arguments)
        store.audit(operator, "演练写入", f"{name}/{label}: {content[:60]}")
        return 201, saved
    if parts == ["playground", "recall"] and method == "POST":
        query = _text(body, "query")
        people = body.get("people")
        if not isinstance(people, list) or not people or len(people) > 6:
            raise ApiError(400, "选 1 到 6 个成员")
        columns = []
        for person in people:
            member = _member(store, name, str(person))
            column: dict[str, Any] = {"person": member["person"], "display_name": member["display_name"], "role": member["role"]}
            try:
                found = app.engine().call_tool(app.mint(name, member["person"], member["role"]), "memory_recall", {"query": query, "top_k": 10})
                column["results"] = [_hit(hit) for hit in found.get("results") or [] if isinstance(hit, dict)]
            except EngineError as exc:
                column["error"] = str(exc)
            columns.append(column)
        return 200, {"query": query, "columns": columns}
    if parts == ["experiences"] and method == "GET":
        return 200, {"items": app.engine().experiences(name)}
    if len(parts) == 3 and parts[0] == "experiences" and parts[2] == "approve" and method == "POST":
        app.engine().approve(name, parts[1])
        store.audit(operator, "通过经验", f"{name}/{parts[1]}")
        return 200, {"ok": True}
    raise ApiError(404, "没有这个接口")


# ---- 页面数据 ----


def _login(handler: "Handler", body: dict[str, Any]) -> dict[str, Any]:
    session = handler.server.app.store.login(_text(body, "username"), _text(body, "password", strip=False))
    if session is None:
        raise ApiError(401, "用户名或密码不正确")
    return {"token": session["token"], "user": {"username": session["username"]}}


def _engine_status(handler: "Handler") -> dict[str, Any]:
    app = handler.server.app
    url = app.store.setting("engine_url", "http://127.0.0.1:8765")
    has_token = bool(app.store.setting("admin_token", ""))
    try:
        policy = app.engine().policy()
    except EngineError as exc:
        return {"url": url, "hasToken": has_token, "ok": False, "message": str(exc)}
    return {
        "url": url,
        "hasToken": has_token,
        "ok": True,
        "grants": len(policy.get("grants") or []),
        "revoked": len(policy.get("revoked") or []),
    }


def _settings(handler: "Handler") -> dict[str, Any]:
    app = handler.server.app
    token = app.store.setting("admin_token", "")
    return {
        "engineUrl": app.store.setting("engine_url", "http://127.0.0.1:8765"),
        # 管理令牌不回传，只告诉控制台有没有、末尾几位，方便核对。
        "hasToken": bool(token),
        "tokenHint": token[-4:] if len(token) >= 16 else "",
        "publicKeyPath": str(app.public_path),
    }


def _save_settings(handler: "Handler", operator: str, body: dict[str, Any]) -> dict[str, Any]:
    store = handler.server.app.store
    url = _text(body, "engineUrl").rstrip("/")
    if not url.startswith(("http://", "https://")):
        raise ApiError(400, "记忆服务地址要以 http:// 或 https:// 开头")
    token = _text(body, "adminToken", required=False)
    if token and len(token) < 16:
        raise ApiError(400, "管理令牌至少 16 个字符，并与记忆服务的 LINKEE_ADMIN_TOKEN 相同")
    if not token and not store.setting("admin_token", ""):
        raise ApiError(400, "请填写管理令牌")
    store.save_setting("engine_url", url)
    if token:
        store.save_setting("admin_token", token)
    store.audit(operator, "保存连接", url)
    return _settings(handler)


def _workspace_summaries(handler: "Handler") -> list[dict[str, Any]]:
    store = handler.server.app.store
    now = time.time()
    items = []
    for workspace in store.workspaces():
        name = workspace["name"]
        tokens = store.issued(name)
        items.append(
            {
                **workspace,
                "members": len(store.members(name)),
                "clients": len(store.clients(name)),
                "activeTokens": sum(1 for row in tokens if not row["revoked_at"] and row["exp"] > now),
                "grants": len(store.grants(name)),
            }
        )
    return items


def _overview(handler: "Handler") -> dict[str, Any]:
    store = handler.server.app.store
    workspaces = _workspace_summaries(handler)
    tokens = store.issued_all()
    now = time.time()
    return {
        "engine": _engine_status(handler),
        "publicKeyPath": str(handler.server.app.public_path),
        "workspaces": workspaces,
        "totals": {
            "workspaces": len(workspaces),
            "members": sum(item["members"] for item in workspaces),
            "clients": sum(item["clients"] for item in workspaces),
            "activeTokens": sum(1 for row in tokens if not row["revoked_at"] and row["exp"] > now),
            "expiringTokens": sum(1 for row in tokens if not row["revoked_at"] and now < row["exp"] < now + 86400),
        },
        "audit": store.recent_audit(12),
    }


def _member(store: Any, workspace: str, person: str) -> dict[str, Any]:
    found = next((item for item in store.members(workspace) if item["person"] == person), None)
    if not found:
        raise ApiError(400, f"{person} 不是这个团队的成员")
    return found


def _hit(hit: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(hit.get("id") or ""),
        "layer": str(hit.get("layer") or "member"),
        "person": str(hit.get("person") or hit.get("agent") or ""),
        "kind": str(hit.get("kind") or ""),
        "content": str(hit.get("content") or "")[:400],
        "createdAt": hit.get("createdAt"),
    }


def _token_row(row: dict[str, Any]) -> dict[str, Any]:
    return {key: row[key] for key in ("jti", "client_id", "workspace", "person", "role", "client_name", "exp", "created_at", "revoked_at")}


# ---- 请求与响应 ----


def _bearer(handler: "Handler") -> str:
    header = handler.headers.get("Authorization", "")
    return header[7:].strip() if header.startswith("Bearer ") else ""


def _body(handler: "Handler") -> dict[str, Any]:
    length = int(handler.headers.get("Content-Length", "0") or "0")
    if length > MAX_BODY:
        raise ApiError(413, "请求太大")
    raw = handler.rfile.read(length) if length else b""
    if not raw:
        return {}
    try:
        parsed = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ApiError(400, "请求体要是 JSON") from exc
    if not isinstance(parsed, dict):
        raise ApiError(400, "请求体要是 JSON 对象")
    return parsed


def _text(body: dict[str, Any], key: str, required: bool = True, strip: bool = True) -> str:
    value = body.get(key, "")
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise ApiError(400, f"{key} 要是字符串")
    value = value.strip() if strip else value
    if required and not value:
        raise ApiError(400, f"缺少 {key}")
    return value


def _int(value: Any, label: str, low: int | None = None, high: int | None = None) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError) as exc:
        raise ApiError(400, f"{label}要是整数") from exc
    if (low is not None and number < low) or (high is not None and number > high):
        raise ApiError(400, f"{label}要在 {low} 到 {high} 之间")
    return number


def _json(handler: "Handler", status: int, payload: Any) -> None:
    raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(raw)))
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("X-Content-Type-Options", "nosniff")
    handler.end_headers()
    handler.wfile.write(raw)
