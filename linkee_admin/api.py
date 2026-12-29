"""控制台用的 JSON 接口，挂在 /api 下。

鉴权用登录时拿到的会话令牌，放在 Authorization: Bearer 头里。
不走 Cookie，所以不需要 CSRF 字段。错误统一返回 {"detail": "..."}。
"""
from __future__ import annotations

import json
import re
import sqlite3
import time
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import TYPE_CHECKING, Any
from urllib.parse import parse_qs, unquote

from linkee_admin.engine import EngineError, EngineNotFound, GOVERNANCE_GET, GOVERNANCE_POST
from linkee_admin.store import ROLES

if TYPE_CHECKING:
    from linkee_admin.app import Handler

MAX_BODY = 30 * 1024 * 1024
TEAM_ACTOR = "@team"
WORKSPACE_ROUTE = re.compile(r"^/api/workspaces/([^/]+)(?:/(.*))?$")
# 记忆服务 /admin 下的只读汇总接口，页面按维度取数。
VIEWS = ("overview", "devices", "shortcuts", "kb", "db", "graph", "skills", "evolution", "dream", "requests")
DREAM_KEYS = ("enabled", "idleSeconds", "accumulateRounds", "accumulateMaxChars", "intervalSeconds")
TOO_OLD = "记忆服务的版本较旧，没有这个接口。更新 LinkeeMem 后重试"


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
    except EngineNotFound:
        # 记忆服务上没有这个接口。说清楚是版本问题，不把它当成连接故障。
        status, payload = 409, {"detail": TOO_OLD}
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
    if path == "/api/member/login" and method == "POST":
        return 200, _member_login(handler, body)
    if path == "/api/member/logout" and method == "POST":
        store.member_logout(_bearer(handler))
        return 200, {"ok": True}

    token = _bearer(handler)
    if path.startswith("/api/member/"):
        return _member_route(handler, method, path, query)

    session = store.session(token)
    if session is None:
        if store.member_session(token) is not None:
            raise ApiError(403, "成员账号只能查看自己的记忆")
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
    if path.startswith("/api/personal/"):
        parts = [unquote(part) for part in path.removeprefix("/api/personal/").split("/") if part]
        if _library_action(parts, method):
            return _library_route(handler, operator, method, None, parts, body, query)
        if parts[:1] == ["experiences"]:
            return _experience_route(handler, operator, method, None, parts, body)
    if path == "/api/personal/memories" and method == "GET":
        return 200, {"items": _personal_memories(handler, query)}
    if path.startswith("/api/personal/memories/") and method in {"GET", "PUT", "POST", "DELETE"}:
        return _personal_memory_route(handler, operator, method, path.removeprefix("/api/personal/memories/"), body)
    if path.startswith("/api/personal/view/"):
        return _personal_view(handler, operator, method, path.removeprefix("/api/personal/view/"), query, body)
    if path == "/api/people" and method == "GET":
        return 200, _people(handler)
    if path.startswith("/api/people/"):
        parts = [unquote(part) for part in path.removeprefix("/api/people/").split("/") if part]
        if parts:
            with app.access_lock:
                return _person_route(app, operator, method, parts[0], parts[1:], body)
    if path == "/api/libraries" and method == "GET":
        return 200, _libraries(handler)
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
        rest = matched.group(2) or ""
        if method != "GET" and unquote(rest.lstrip("/").split("/")[0]) in {"members", "clients", "tokens", "grants"}:
            with app.access_lock:
                return _workspace_route(handler, operator, method, found, rest, body, query)
        return _workspace_route(handler, operator, method, found, rest, body, query)
    raise ApiError(404, "没有这个接口")


def _workspace_route(
    handler: "Handler",
    operator: str,
    method: str,
    found: dict[str, Any],
    rest: str,
    body: dict[str, Any],
    query: dict[str, list[str]],
) -> tuple[int, Any]:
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
            "groups": store.groups(name),
        }
    if parts == ["members"] and method == "POST":
        role = _text(body, "role", required=False) or "member"
        if role not in ROLES:
            raise ApiError(400, "角色不正确")
        person = _text(body, "person")
        member_id = store.add_member(name, person, _text(body, "display_name", required=False), role)
        store.audit(operator, "添加成员", f"{name}/{person}")
        return 201, store.member(member_id)
    if len(parts) == 2 and parts[0] == "members" and method == "PUT":
        member = _member_in(store, name, _int(parts[1], "成员"))
        role = _text(body, "role")
        if role not in ROLES:
            raise ApiError(400, "角色不正确")
        if member["role"] != role:
            revoked = _revoke_live(app, store, store.live_issued(name, person=member["person"]))
            store.set_member_role(member["id"], role)
            sessions = store.clear_member_sessions(member["id"])
            store.audit(operator, "修改角色", f"{name}/{member['person']} {member['role']}->{role}，吊销 {revoked}，成员会话 {sessions}")
        return 200, store.member(member["id"])
    if len(parts) == 2 and parts[0] == "members" and method == "DELETE":
        member = _member_in(store, name, _int(parts[1], "成员"))
        revoked = _revoke_live(app, store, store.live_issued(name, person=member["person"]))
        dropped = _drop_grants(app, store, name, member["person"])
        engine = app.engine()
        if _supports(engine.version(), (0, 6, 0)):
            engine.library_resource("POST", "departures", name, {"person": member["person"]})
        for client in store.clients(name):
            if client["member_id"] == member["id"]:
                store.delete_client(client["id"])
        store.delete_member(member["id"])
        store.audit(operator, "移出成员", f"{name}/{member['person']}，吊销 {revoked}，取消授权 {dropped}")
        return 200, {"ok": True, "revoked": revoked, "grants": dropped}
    if len(parts) == 3 and parts[0] == "members" and parts[2] == "password" and method == "PUT":
        member = _member_in(store, name, _int(parts[1], "成员"))
        if member["role"] == "ingestor":
            raise ApiError(400, "只采集角色的成员不能查看记忆，不需要登录密码")
        store.set_member_password(member["id"], _text(body, "password", strip=False))
        store.audit(operator, "设置成员密码", f"{name}/{member['person']}")
        return 200, {"ok": True}
    if parts == ["groups"] and method == "POST":
        group = store.set_group(name, _text(body, "name"), body.get("members") if isinstance(body.get("members"), list) else [])
        store.audit(operator, "新建小组", f"{name}/{group['name']}（{len(group['members'])} 人）")
        return 201, group
    if len(parts) == 2 and parts[0] == "groups" and method == "PUT":
        group = store.set_group(name, parts[1], body.get("members") if isinstance(body.get("members"), list) else [])
        store.audit(operator, "修改小组", f"{name}/{group['name']}（{len(group['members'])} 人）")
        return 200, group
    if len(parts) == 2 and parts[0] == "groups" and method == "DELETE":
        store.delete_group(name, parts[1])
        store.audit(operator, "删除小组", f"{name}/{parts[1]}")
        return 200, {"ok": True}
    if parts == ["clients"] and method == "POST":
        member = store.member(_int(body.get("member_id"), "成员"))
        if not member or member["workspace"] != name:
            raise ApiError(400, "成员不存在")
        client_name = _text(body, "name")
        client_id = store.add_client(
            member["id"],
            client_name,
            device_id=_text(body, "device_id", required=False),
            device_type=_text(body, "device_type", required=False),
            device_name=_text(body, "device_name", required=False),
            device_platform=_text(body, "device_platform", required=False),
            device_layer=_text(body, "device_layer", required=False) or "member",
        )
        store.audit(operator, "添加接入端", f"{name}/{client_name}")
        return 201, store.client(client_id)
    if len(parts) == 2 and parts[0] == "clients" and method == "DELETE":
        client = store.client(_int(parts[1], "接入端"))
        if not client or client["workspace"] != name:
            raise ApiError(404, "接入端不存在")
        revoked = _revoke_live(app, store, store.live_issued(name, client_id=client["id"]))
        store.delete_client(client["id"])
        store.audit(operator, "删除接入端", f"{name}/{client['name']}，吊销 {revoked}")
        return 200, {"ok": True, "revoked": revoked}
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
            scope = {k: body[k] for k in ("projects", "kinds", "expires_at", "reason") if k in body and body[k] not in (None, [], "")}
            if scope:
                if not _supports(app.engine().version(), (0, 2, 0)):
                    raise ApiError(409, "请先更新到支持授权范围的 LinkeeMem 0.2.0")
                for key in ("projects", "kinds"):
                    if key in scope and (not isinstance(scope[key], list) or not all(
                        isinstance(v, str) and v.strip() for v in scope[key]
                    )):
                        raise ApiError(400, "项目和类型请传入名称列表")
                if "expires_at" in scope and (type(scope["expires_at"]) is not int or scope["expires_at"] <= time.time()):
                    raise ApiError(400, "授权到期时间必须晚于当前时间")
                if "reason" in scope:
                    scope["reason"] = _text(body, "reason")[:500]
            app.engine().grant(name, reader, subject, scope)
            store.add_grant(name, reader, subject, scope)
            store.audit(operator, "授权阅读", f"{name}:{reader}->{subject}")
        else:
            app.engine().revoke_grant(name, reader, subject)
            store.delete_grant(name, reader, subject)
            store.audit(operator, "取消授权", f"{name}:{reader}->{subject}")
        return 200, {"ok": True}
    if _library_action(parts, method):
        return _library_route(handler, operator, method, name, parts, body, query)
    if parts == ["memories"] and method == "GET":
        limit = _int((query.get("limit") or ["200"])[0], "条数", 1, 1000)
        return 200, {
            "items": app.engine().memories(
                name,
                limit,
                query=_query_text(query, "q"),
                kind=_query_text(query, "kind"),
                person=_query_text(query, "person"),
                layer=_query_text(query, "layer"),
                device=_query_text(query, "device"),
                device_type=_query_text(query, "device_type"),
                state=_query_text(query, "state") or "active",
                since=_number(query, "since"),
                until=_number(query, "until"),
                sort=_query_text(query, "sort"),
            )
        }
    if len(parts) == 2 and parts[0] == "memories" and method == "GET":
        return 200, app.engine().memory(name, parts[1])
    if len(parts) == 2 and parts[0] == "memories" and method == "PUT":
        updated = app.engine().update_memory(name, parts[1], _text(body, "content"))
        store.audit(operator, "修改记忆", f"{name}/{parts[1]}")
        return 200, updated
    if len(parts) == 2 and parts[0] == "memories" and method == "DELETE":
        deleted = app.engine().delete_memory(name, parts[1])
        store.audit(operator, "彻底删除记忆", f"{name}/{parts[1]}")
        return 200, deleted
    if len(parts) == 3 and parts[0] == "memories" and parts[2] in {"archive", "restore"} and method == "POST":
        status = "archived" if parts[2] == "archive" else "active"
        updated = app.engine().set_memory_status(name, parts[1], status)
        store.audit(operator, "归档记忆" if status == "archived" else "恢复记忆", f"{name}/{parts[1]}")
        return 200, updated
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
        jobs = []
        for person in people:
            member = _member(store, name, str(person))
            jobs.append(
                {
                    "person": member["person"],
                    "display_name": member["display_name"],
                    "role": member["role"],
                    "token": app.mint(name, member["person"], member["role"]),
                }
            )
        engine = app.engine()
        columns: list[dict[str, Any]] = [{} for _ in jobs]

        def _recall_one(index: int, job: dict[str, Any]) -> tuple[int, dict[str, Any]]:
            column: dict[str, Any] = {
                "person": job["person"],
                "display_name": job["display_name"],
                "role": job["role"],
            }
            try:
                found = engine.call_tool(job["token"], "memory_recall", {"query": query, "top_k": 10})
                column["results"] = [_hit(hit) for hit in found.get("results") or [] if isinstance(hit, dict)]
            except EngineError as exc:
                column["error"] = str(exc)
            return index, column

        with ThreadPoolExecutor(max_workers=min(6, len(jobs))) as pool:
            futures = [pool.submit(_recall_one, index, job) for index, job in enumerate(jobs)]
            for future in as_completed(futures):
                index, column = future.result()
                columns[index] = column
        return 200, {"query": query, "columns": columns}
    if parts[:1] == ["experiences"]:
        return _experience_route(handler, operator, method, name, parts, body)
    # 团队记忆候选（汇总提案）和成员对团队记忆的标记：管理员通过、驳回或裁决。
    if parts == ["team-proposals"] and method == "GET":
        state = _query_text(query, "state") or "pending"
        if state not in {"pending", "approved", "rejected", "flagged", "all"}:
            raise ApiError(400, "state 只能是 pending、approved、rejected、flagged 或 all")
        return 200, {"workspace": name, "state": state, "items": app.engine().team_proposals(name, state)}
    if len(parts) == 3 and parts[0] == "team-proposals" and parts[2] == "approve" and method == "POST":
        audience = _audience(body.get("audience"))
        approved = app.engine().approve_proposal(
            name,
            parts[1],
            supersedes=_text(body, "supersedes", required=False),
            valid_from=_text(body, "validFrom", required=False),
            valid_to=_text(body, "validTo", required=False),
            audience=audience,
            content=_text(body, "content", required=False, strip=False),
        )
        store.audit(operator, "通过团队提案", f"{name}/{parts[1]}" + (f"，替换 {approved.get('superseded')}" if approved.get("superseded") else "")
                    + (f"，受众 {_audience_label(audience)}" if audience else ""))
        return 200, {**approved, "ok": True}
    if len(parts) == 3 and parts[0] == "team-proposals" and parts[2] == "resolve-perspective" and method == "POST":
        action = _text(body, "action")
        if action not in {"merge", "dismiss"}:
            raise ApiError(400, "action 只能是 merge 或 dismiss")
        resolved = app.engine().resolve_perspective(
            name, parts[1], _text(body, "perspectiveId"), action, _text(body, "content", required=False),
        )
        store.audit(operator, "处理记忆视角", f"{name}/{parts[1]}/{resolved.get('perspectiveId')}：{action}")
        return 200, {**resolved, "ok": True}
    if len(parts) == 3 and parts[0] == "team-proposals" and parts[2] == "reject" and method == "POST":
        rejected = app.engine().reject_proposal(name, parts[1], _text(body, "reason", required=False))
        store.audit(operator, "驳回团队提案", f"{name}/{parts[1]}")
        return 200, {**rejected, "ok": True}
    if len(parts) == 3 and parts[0] == "team-proposals" and parts[2] == "resolve-flag" and method == "POST":
        action = _text(body, "action")
        if action not in {"keep", "archive"}:
            raise ApiError(400, "action 只能是 keep 或 archive")
        resolved = app.engine().resolve_flag(name, parts[1], action)
        store.audit(operator, "裁决记忆标记", f"{name}/{parts[1]}：{action}")
        return 200, {**resolved, "ok": True}
    if parts == ["materials"] and method == "GET":
        limit = _int((query.get("limit") or ["200"])[0], "条数", 1, 1000)
        return 200, {"workspace": name, "items": app.engine().materials(name, limit)}
    if len(parts) == 3 and parts[0] == "materials" and parts[2] == "withdraw" and method == "POST":
        withdrawn = app.engine().withdraw_material(name, parts[1], hard=body.get("hard") is True)
        store.audit(operator, "撤回资料", f"{name}/{parts[1]}" + ("，彻底删除" if withdrawn.get("hard") else ""))
        return 200, {**withdrawn, "ok": True}
    # 这个团队的各种维度：记忆统计、常用语、知识库、数据表、图谱、技能、沉淀。
    if parts[:1] == ["view"]:
        if parts[1:] == ["dream"] and method == "POST":
            return _set_dream(handler, operator, body)
        if len(parts) == 2 and method == "GET":
            return 200, _view(handler, name, parts[1], query)
    raise ApiError(404, "没有这个接口")


def _supports(version: str | None, minimum: tuple[int, int, int]) -> bool:
    if not version or not re.fullmatch(r"[0-9]{1,8}\.[0-9]{1,8}\.[0-9]{1,8}", version):
        return False
    return tuple(map(int, version.split("."))) >= minimum


def _library_action(parts: list[str], method: str) -> bool:
    resource = "/".join(parts)
    if (method == "GET" and resource in GOVERNANCE_GET) or (method == "POST" and resource in GOVERNANCE_POST):
        return True
    if (resource, method) in {
        ("terms", "GET"), ("terms", "POST"), ("terms/import", "POST"), ("terms/delete", "POST"),
        ("projects", "GET"), ("projects", "PUT"), ("private-audit", "GET"),
        ("events", "GET"), ("event", "GET"),
        ("records", "GET"), ("records/archive", "POST"), ("shares", "GET"),
        ("shares/approve", "POST"), ("shares/reject", "POST"),
        ("kb/document", "GET"), ("kb/upload", "POST"), ("kb/document/update", "POST"), ("kb/document/delete", "POST"),
        ("kb/versions", "GET"),
        ("db/rows", "GET"), ("db/rows", "POST"), ("db/upload", "POST"), ("db/table/delete", "POST"),
        ("graph/triples", "POST"), ("graph/triples/delete", "POST"), ("graph/entity/delete", "POST"),
        ("graph/entity/merge", "POST"), ("audit", "GET"), ("audit/undo", "POST"), ("recycle", "GET"),
        ("materials/pending", "GET"), ("materials/approve", "POST"), ("materials/reject", "POST"),
    }:
        return True
    if parts == ["settings"]:
        return method in {"GET", "POST"}
    return method == "POST" and len(parts) == 3 and (parts[0], parts[2]) in {
        ("experiences", "rollback"), ("memories", "pin"),
    }


MATERIAL_ACTIONS = {
    "kb/upload": "上传文档", "kb/document/update": "更新文档", "kb/document/delete": "删除文档",
    "db/upload": "上传数据表", "db/rows": "编辑数据行", "db/table/delete": "删除数据表",
    "graph/triples": "写入图谱关系", "graph/triples/delete": "删除图谱关系", "graph/entity/delete": "删除图谱实体",
    "graph/entity/merge": "合并图谱实体", "audit/undo": "撤销资料变更",
    "materials/approve": "通过待审资料", "materials/reject": "驳回待审资料",
}
MATERIAL_READS = {"kb/document", "db/rows", "audit", "kb/versions", "recycle", "materials/pending"}


def _material_payload(resource: str, body: dict[str, Any]) -> dict[str, Any]:
    """资料写接口的请求体：只放行这几个接口用到的字段，缺什么、类型不对在平台这层直接说清楚。"""
    if resource in {"kb/upload", "db/upload"}:
        payload: dict[str, Any] = {"filename": _text(body, "filename")}
        content = body.get("contentBase64") or body.get("content")
        if not isinstance(content, str) or not content.strip():
            raise ApiError(400, "缺少文件内容 contentBase64")
        payload["contentBase64"] = content
        if resource == "db/upload":
            if "table" in body and body["table"] is not None:
                payload["table"] = _text(body, "table")
            if_exists = _text(body, "if_exists", required=False) or "append"
            if if_exists not in {"append", "replace", "fail"}:
                raise ApiError(400, "if_exists 只能是 append、replace 或 fail")
            payload["if_exists"] = if_exists
        layer = _text(body, "layer", required=False) or "team"
        if layer not in {"team", "member"}:
            raise ApiError(400, "layer 只能是 team 或 member")
        payload["layer"] = layer
        if "project" in body and body["project"] is not None:
            payload["project"] = _text(body, "project", required=False)
        return payload
    if resource == "kb/document/update":
        return {"source": _text(body, "source"), "text": _text(body, "text", strip=False)}
    if resource == "kb/document/delete":
        return {"source": _text(body, "source")}
    if resource == "db/rows":
        action = _text(body, "action")
        if action not in {"insert", "update", "delete"}:
            raise ApiError(400, "action 只能是 insert、update 或 delete")
        payload = {"table": _text(body, "table"), "action": action}
        if action == "insert":
            records = body.get("records")
            if not isinstance(records, list) or not records or not all(isinstance(item, dict) for item in records):
                raise ApiError(400, "请提交要插入的记录列表 records")
            payload["records"] = records
        else:
            rowid = body.get("rowid")
            if type(rowid) is not int:
                raise ApiError(400, "rowid 要是整数")
            payload["rowid"] = rowid
            if action == "update":
                values = body.get("values")
                if not isinstance(values, dict) or not values:
                    raise ApiError(400, "请提交要修改的列 values")
                payload["values"] = values
        return payload
    if resource == "db/table/delete":
        return {"table": _text(body, "table")}
    if resource == "graph/triples":
        triples = body.get("triples")
        if not isinstance(triples, list) or not triples or not all(isinstance(item, dict) for item in triples):
            raise ApiError(400, "请提交要写入的三元组列表 triples")
        for item in triples:
            for key in ("subject", "relation", "object"):
                value = item.get(key)
                if not isinstance(value, str) or not value.strip():
                    raise ApiError(400, f"每条三元组都要有 {key}")
        return {"triples": triples}
    if resource == "graph/triples/delete":
        return {"memoryId": _text(body, "memoryId")}
    if resource == "graph/entity/merge":
        source = _text(body, "source", required=False) or _text(body, "from", required=False)
        target = _text(body, "target", required=False) or _text(body, "into", required=False)
        if not source or not target:
            raise ApiError(400, "请提供要合并的两个实体 source 和 target")
        if source == target:
            raise ApiError(400, "不能把实体合并到自己")
        return {"source": source, "target": target}
    if resource == "audit/undo":
        audit_id = body.get("auditId")
        if isinstance(audit_id, str) and audit_id.strip().isdigit():
            audit_id = int(audit_id.strip())
        if type(audit_id) is not int:
            raise ApiError(400, "auditId 要是整数")
        return {"auditId": audit_id}
    if resource in {"materials/approve", "materials/reject"}:
        pending_id = body.get("id")
        if isinstance(pending_id, str) and pending_id.strip().isdigit():
            pending_id = int(pending_id.strip())
        if type(pending_id) is not int:
            raise ApiError(400, "待审资料编号 id 要是整数")
        payload = {"id": pending_id}
        if resource == "materials/reject":
            payload["reason"] = _text(body, "reason", required=False)
        return payload
    return {"entity": _text(body, "entity")}


def _material_target(resource: str, payload: dict[str, Any]) -> str:
    if resource in {"kb/upload", "db/upload"}:
        return str(payload.get("filename") or "")
    if resource in {"kb/document/update", "kb/document/delete"}:
        return str(payload.get("source") or "")
    if resource == "db/table/delete":
        return str(payload.get("table") or "")
    if resource == "db/rows":
        return f"{payload.get('table', '')}/{payload.get('action', '')}"
    if resource == "graph/triples":
        return f"{len(payload.get('triples') or [])} 条"
    if resource == "graph/triples/delete":
        return str(payload.get("memoryId") or "")
    if resource == "graph/entity/merge":
        return f"{payload.get('source', '')}→{payload.get('target', '')}"
    if resource == "audit/undo":
        return f"审计 #{payload.get('auditId', '')}"
    if resource in {"materials/approve", "materials/reject"}:
        return f"待审 #{payload.get('id', '')}"
    return str(payload.get("entity") or "")


def _library_route(
    handler: "Handler", operator: str, method: str, name: str | None, parts: list[str], body: dict[str, Any],
    query: dict[str, list[str]],
) -> tuple[int, Any]:
    """团队和个人共用的库管理操作。版本、模式和库名都由服务端核对。"""
    app = handler.server.app
    engine = app.engine()
    version = engine.version()
    resource = "/".join(parts)
    governance = resource in GOVERNANCE_GET or resource in GOVERNANCE_POST
    if governance and not _supports(version, (0, 6, 0)):
        raise ApiError(409, "此操作需要 LinkeeMem 0.6.0 或以上版本")
    event_feature = parts[0] in {"events", "event"}
    if event_feature and not _supports(version, (0, 5, 0)):
        raise ApiError(409, "事件浏览需要 LinkeeMem 0.5.0 或以上版本")
    record_feature = parts[0] in {"records", "shares"}
    if record_feature and not _supports(version, (0, 4, 0)):
        raise ApiError(409, "记录管理与共享审批需要 LinkeeMem 0.4.0 或以上版本")
    project_feature = parts[0] in {"terms", "projects", "private-audit"}
    if project_feature and not _supports(version, (0, 2, 0)):
        raise ApiError(409, "此操作需要 LinkeeMem 0.2.0 或以上版本")
    material_feature = resource in MATERIAL_ACTIONS or resource in MATERIAL_READS
    if not _supports(version, (0, 1, 2)):
        raise ApiError(409, "此操作需要 LinkeeMem 0.1.2 或以上版本，请检查记忆服务连接")
    status = engine.status()
    if name is None:
        if parts[0] in {"projects", "private-audit", "shares", "departures"}:
            raise ApiError(404, "请在团队里管理此项目")
        if status.get("mode") != "personal":
            raise ApiError(400, "请在当前团队里管理记忆")
        name = str(status.get("profile") or "shared")
    elif status.get("mode") != "enterprise":
        raise ApiError(400, "请到当前记忆库操作")
    if governance:
        keys = ("kind", "layer", "project", "status", "cursor", "detector", "sort", "id", "person")
        filters = {key: query[key] for key in keys if key in query}
        if resource == "departures":
            # 离职必须走本地吊销与移出流程，同步到记忆服务后才删除本地成员。
            member = next((m for m in app.store.members(name) if m["person"] == _text(body, "person")), None)
            if not member:
                raise ApiError(404, "请选择当前团队中的成员")
            with app.access_lock:
                return _workspace_route(handler, operator, "DELETE", {"name": name}, f"/members/{member['id']}", {}, {})
        if resource == "departures/transfer":
            person, target = _text(body, "person"), _text(body, "to")
            if target == person or target not in {m["person"] for m in app.store.members(name)}:
                raise ApiError(400, "请将资料转交给当前团队另一位成员")
        payload = {key: body[key] for key in ("id", "action", "winner", "content", "to", "scopes", "person") if key in body}
        result = engine.library_resource(method, resource, name, payload, query=filters)
        if method == "POST" or resource == "departures/export":
            app.store.audit(operator, "资料治理 " + resource, name)
        return 200, result
    if material_feature:
        if not _supports(version, (0, 7, 0)):
            raise ApiError(409, "资料上传与编辑需要 LinkeeMem 0.7.0 或以上版本")
        if resource == "audit":
            params = {"limit": _query_text(query, "limit")} if _query_text(query, "limit") else {}
            return 200, engine.library_resource(method, resource, name, {}, query=params)
        if resource == "recycle":
            return 200, engine.library_resource("GET", resource, name, {}, query={})
        if resource == "materials/pending":
            state = _query_text(query, "state") or "pending"
            if state not in {"pending", "approved", "rejected", "all"}:
                raise ApiError(400, "state 只能是 pending、approved、rejected 或 all")
            return 200, engine.library_resource("GET", resource, name, {}, query={"state": state})
        if method == "GET":
            keys = ("source", "name") if resource in {"kb/document", "kb/versions"} else ("table", "limit", "offset")
            params = {key: _query_text(query, key) for key in keys if _query_text(query, key)}
            if resource == "db/rows" and not params.get("table"):
                raise ApiError(400, "缺少 table")
            if resource == "kb/versions" and not (params.get("source") or params.get("name")):
                raise ApiError(400, "缺少 source")
            return 200, engine.library_resource(method, resource, name, {}, query=params)
        payload = _material_payload(resource, body)
        result = engine.library_resource(method, resource, name, payload)
        target = _material_target(resource, payload)
        app.store.audit(operator, MATERIAL_ACTIONS[resource], f"{name} · {target}" if target else name)
        return 200, result
    if event_feature:
        keys = ("cursor", "between") if resource == "events" else ("id", "key", "cursor")
        params = {key: query[key] for key in keys if key in query}
        if resource == "event" and ("key" in params) == ("id" in params):
            raise ApiError(400, "请提供事件编号或单号")
        return 200, engine.library_resource(method, resource, name, {}, query=params)
    if record_feature:
        filters = {key: query[key] for key in ("person", "type", "between", "cursor") if key in query} if resource == "records" else {}
        if resource == "records/archive":
            ids = body.get("ids")
            if ids is not None:
                if not isinstance(ids, list) or not ids or not all(isinstance(item, str) and item.strip() for item in ids):
                    raise ApiError(400, "请选择要归档的记录")
                body = {"ids": ids}
            else:
                source_type = _text(body, "source_type")
                before = body.get("before")
                if type(before) not in (int, float, str) or not str(before).strip():
                    raise ApiError(400, "请指定归档截止时间")
                body = {"source_type": source_type, "before": before}
        elif resource in {"shares/approve", "shares/reject"}:
            body = {"id": _text(body, "id")}
        result = engine.library_resource(method, resource, name, body, query=filters)
        if method != "GET":
            action = {"records/archive": "归档记录", "shares/approve": "通过共享", "shares/reject": "拒绝共享"}[resource]
            app.store.audit(operator, action, name)
        return 200, result
    if project_feature:
        if resource == "terms/import" and "file" in body:
            from linkee_admin.term_import import read_terms

            rows = read_terms(_text(body, "filename"), _text(body, "file"))
            body = {"rows": rows, "pack": body.get("pack")}
        result = engine.library_resource(method, resource, name, body)
        if method != "GET":
            app.store.audit(operator, "更新项目" if resource == "projects" else "更新术语", name)
        if resource == "private-audit":
            for event in result.get("items", []):
                if isinstance(event.get("created_at"), str):
                    event["created_at"] = datetime.fromisoformat(event["created_at"]).timestamp()
                event["action"] = "管理员读取私有记忆"
        return 200, result
    if parts == ["settings"]:
        if method == "GET":
            return 200, engine.library_settings(name)
        settings = body.get("settings")
        if not isinstance(settings, dict):
            raise ApiError(400, "请提交 settings 对象")
        if "recall.include" in settings:
            if not _supports(version, (0, 5, 0)):
                raise ApiError(409, "默认召回内容需要 LinkeeMem 0.5.0 或以上版本")
            includes = settings["recall.include"]
            if not isinstance(includes, list) or not includes or not all(value in ("memory", "records", "events", "evidence") for value in includes):
                raise ApiError(400, "请至少选择一项有效的召回内容")
        if "recall.layer_quota" in settings:
            value = settings["recall.layer_quota"]
            if type(value) not in (int, float) or not 0 <= value <= 1:
                raise ApiError(400, "团队召回比例应在 0 到 1 之间")
        result = engine.library_settings(name, settings)
        app.store.audit(operator, "修改库设置", name)
        return 200, result
    item_id = parts[1]
    if parts[0] == "memories":
        pinned = body.get("pinned")
        if not isinstance(pinned, bool):
            raise ApiError(400, "请用布尔值指定 pinned")
        result = engine.pin_memory(name, item_id, pinned)
        app.store.audit(operator, "置顶记忆" if pinned else "取消置顶", f"{name}/{item_id}")
    else:
        result = engine.rollback_experience(name, item_id)
        app.store.audit(operator, "回滚经验", f"{name}/{item_id}")
    return 200, result


def _experience_route(
    handler: "Handler", operator: str, method: str, name: str | None, parts: list[str], body: dict[str, Any],
) -> tuple[int, Any]:
    """个人库由引擎确定。切换连接后，旧标签页里的团队操作也不能落到个人库。"""
    app = handler.server.app
    engine = app.engine()
    store = app.store
    version = engine.version() if name is None else None
    try:
        status = engine.status()
    except EngineNotFound:
        # 老版团队服务没有 /admin/status。
        status = {}
    if name is None:
        if status.get("mode") != "personal":
            raise ApiError(400, "当前记忆服务是团队模式，请到团队里审批经验")
        if not _supports(version, (0, 1, 1)):
            raise ApiError(409, "个人经验审批需要 LinkeeMem 0.1.1 或以上版本，请检查记忆服务连接")
        name = str(status.get("profile") or "shared")
    elif status.get("mode") == "personal":
        raise ApiError(400, "当前记忆服务是个人模式，请到记忆库审批经验")
    if parts == ["experiences"] and method == "GET":
        return 200, {"items": engine.experiences(name)}
    if len(parts) == 2 and parts[0] == "experiences" and method == "GET":
        return 200, engine.experience(name, parts[1])
    if len(parts) == 2 and parts[0] == "experiences" and method == "PUT":
        updated = engine.update_experience(
            name,
            parts[1],
            _text(body, "content"),
            _text(body, "name", required=False),
            _text(body, "description", required=False),
        )
        store.audit(operator, "修改经验", f"{name}/{parts[1]}")
        return 200, updated
    if len(parts) == 3 and parts[0] == "experiences" and parts[2] == "approve" and method == "POST":
        # 不带请求体（旧的控制台）或者明确写 true：通过的同时写进技能库；只有明确写 false 才只通过。
        approved = engine.approve(name, parts[1], publish_skill=body.get("publishSkill", True) is not False)
        store.audit(operator, "通过经验", f"{name}/{parts[1]}")
        return 200, {**approved, "ok": True}
    if len(parts) == 3 and parts[0] == "experiences" and parts[2] == "reject" and method == "POST":
        engine.reject_experience(name, parts[1])
        store.audit(operator, "驳回经验", f"{name}/{parts[1]}")
        return 200, {"ok": True}
    raise ApiError(404, "没有这个接口")


# ---- 页面数据 ----


def _login(handler: "Handler", body: dict[str, Any]) -> dict[str, Any]:
    session = handler.server.app.store.login(_text(body, "username"), _text(body, "password", strip=False))
    if session is None:
        raise ApiError(401, "用户名或密码不正确")
    return {"token": session["token"], "user": {"username": session["username"]}}


def _member_login(handler: "Handler", body: dict[str, Any]) -> dict[str, Any]:
    """成员用自己的团队标识、人员标识和密码登录，只能进成员记忆视图。"""
    workspace = _text(body, "workspace")
    person = _text(body, "person")
    password = _text(body, "password", strip=False)
    session = handler.server.app.store.member_login(workspace, person, password)
    if session is None:
        raise ApiError(401, "团队、成员或密码不正确，或者管理员还没有给这个成员设置登录密码")
    member = session["member"]
    handler.server.app.store.audit(f"成员:{workspace}/{person}", "成员登录", f"{workspace}/{person}")
    return {
        "token": session["token"],
        "user": {
            "kind": "member",
            "username": member["person"],
            "workspace": member["workspace"],
            "displayName": member["display_name"],
            "role": member["role"],
        },
    }


def _member_route(handler: "Handler", method: str, path: str, query: dict[str, list[str]]) -> tuple[int, Any]:
    """成员登录后的只读接口。平台用自己签的短时令牌去问记忆服务的 /member/*，按成员身份过滤。"""
    app = handler.server.app
    session = app.store.member_session(_bearer(handler))
    if session is None:
        raise ApiError(401, "登录已失效，请重新登录")
    if method != "GET":
        raise ApiError(405, "成员视图只读")
    if path == "/api/member/me":
        return 200, {
            "kind": "member",
            "username": session["person"],
            "workspace": session["workspace"],
            "displayName": session["display_name"],
            "role": session["role"],
        }
    token = app.mint(session["workspace"], session["person"], session["role"], ttl=60)
    engine = app.engine()
    if path == "/api/member/overview":
        return 200, engine.member_view(token, "overview")
    if path == "/api/member/memories":
        limit = _int((query.get("limit") or ["200"])[0], "条数", 1, 500)
        offset = _int((query.get("offset") or ["0"])[0], "偏移", 0, 100000)
        return 200, engine.member_view(
            token,
            "memories",
            limit=str(limit),
            offset=str(offset),
            q=_query_text(query, "q"),
            kind=_query_text(query, "kind"),
            layer=_query_text(query, "layer"),
            person=_query_text(query, "person"),
            sort=_query_text(query, "sort"),
        )
    if path == "/api/member/memory":
        item_id = _query_text(query, "id")
        if not item_id:
            raise ApiError(400, "缺少 id")
        try:
            return 200, engine.member_view(token, "memory", id=item_id)
        except EngineNotFound as exc:
            # 记忆服务对“没有这条”或“没有权限”都回 404，这里原样当 404 返回。
            raise ApiError(404, "没有这条记忆，或者你没有权限查看") from exc
    raise ApiError(404, "没有这个接口")


def _engine_status(handler: "Handler", *, include_version: bool = True) -> dict[str, Any]:
    app = handler.server.app
    url = app.store.setting("engine_url", "http://127.0.0.1:8765")
    has_token = bool(app.store.setting("admin_token", ""))
    engine = app.engine()
    version = engine.version() if include_version else None
    try:
        status = engine.status()
        mode = str(status.get("mode") or "enterprise")
        profile = str(status.get("profile") or "shared")
    except EngineError as exc:
        if "404" not in str(exc):
            return {"url": url, "hasToken": has_token, "ok": False, "message": str(exc)}
        # 兼容还没提供 /admin/status 的记忆服务进程。
        mode, profile = "enterprise", "shared"
    if mode == "personal":
        return {
            "url": url,
            "hasToken": has_token,
            "ok": True,
            "mode": "personal",
            "version": version,
            "libraryControls": _supports(version, (0, 1, 2)),
            "projectControls": _supports(version, (0, 2, 0)),
            "governanceControls": _supports(version, (0, 6, 0)),
            "eventControls": _supports(version, (0, 5, 0)),
            "recordControls": _supports(version, (0, 4, 0)),
            "materialControls": _supports(version, (0, 7, 0)),
            "personalExperiences": _supports(version, (0, 1, 1)),
            "profile": profile,
            "grants": 0,
            "revoked": 0,
            "reconciled": False,
        }
    try:
        policy, reconciled = _reconcile(app)
    except EngineError as exc:
        return {"url": url, "hasToken": has_token, "ok": False, "mode": mode, "profile": profile, "message": str(exc)}
    return {
        "url": url,
        "hasToken": has_token,
        "ok": True,
        "mode": mode,
        "version": version,
        "libraryControls": _supports(version, (0, 1, 2)),
        "projectControls": _supports(version, (0, 2, 0)),
        "governanceControls": _supports(version, (0, 6, 0)),
        "crossControls": _supports(version, (0, 3, 0)),
        "eventControls": _supports(version, (0, 5, 0)),
        "recordControls": _supports(version, (0, 4, 0)),
        "materialControls": _supports(version, (0, 7, 0)),
        "profile": profile,
        "grants": len(policy.get("grants") or []),
        "revoked": len(policy.get("revoked") or []),
        "reconciled": reconciled,
    }


def _personal_library(handler: "Handler") -> str:
    """个人模式下那个唯一的库。引擎没连通，或者运行在团队模式时，直接报错。"""
    status = _engine_status(handler, include_version=False)
    if not status.get("ok"):
        raise EngineError(str(status.get("message") or "连不上记忆服务"))
    if status.get("mode") != "personal":
        raise ApiError(400, "当前记忆服务是团队模式，请到团队里管理记忆")
    return str(status.get("profile") or "shared")


def _personal_memories(handler: "Handler", query: dict[str, list[str]]) -> list[dict[str, Any]]:
    limit = _int((query.get("limit") or ["200"])[0], "条数", 1, 1000)
    return handler.server.app.engine().memories(
        _personal_library(handler),
        limit,
        query=_query_text(query, "q"),
        kind=_query_text(query, "kind"),
        person=_query_text(query, "person"),
        layer=_query_text(query, "layer"),
        device=_query_text(query, "device"),
        device_type=_query_text(query, "device_type"),
        state=_query_text(query, "state") or "active",
        since=_number(query, "since"),
        until=_number(query, "until"),
        sort=_query_text(query, "sort"),
    )


def _personal_memory_route(handler: "Handler", operator: str, method: str, rest: str, body: dict[str, Any]) -> tuple[int, Any]:
    profile = _personal_library(handler)
    parts = [unquote(part) for part in rest.split("/") if part]
    store = handler.server.app.store
    if len(parts) == 1 and method == "GET":
        return 200, handler.server.app.engine().memory(profile, parts[0])
    if len(parts) == 1 and method == "PUT":
        updated = handler.server.app.engine().update_memory(profile, parts[0], _text(body, "content"))
        store.audit(operator, "修改个人记忆", parts[0])
        return 200, updated
    if len(parts) == 1 and method == "DELETE":
        deleted = handler.server.app.engine().delete_memory(profile, parts[0])
        store.audit(operator, "删除个人记忆", parts[0])
        return 200, deleted
    if len(parts) == 2 and parts[1] in {"archive", "restore"} and method == "POST":
        record_status = "archived" if parts[1] == "archive" else "active"
        updated = handler.server.app.engine().set_memory_status(profile, parts[0], record_status)
        store.audit(operator, "归档个人记忆" if record_status == "archived" else "恢复个人记忆", parts[0])
        return 200, updated
    raise ApiError(404, "没有这个接口")


def _personal_view(handler: "Handler", operator: str, method: str, rest: str, query: dict[str, list[str]], body: dict[str, Any]) -> tuple[int, Any]:
    """个人模式的库也有常用语、知识库、数据表、图谱和技能，和团队页用的是同一组接口。"""
    profile = _personal_library(handler)
    parts = [unquote(part) for part in rest.split("/") if part]
    if parts == ["dream"] and method == "POST":
        return _set_dream(handler, operator, body)
    if len(parts) == 1 and method == "GET":
        return 200, _view(handler, profile, parts[0], query)
    raise ApiError(404, "没有这个接口")


def _view(handler: "Handler", workspace: str, dimension: str, query: dict[str, list[str]]) -> dict[str, Any]:
    if dimension not in VIEWS:
        raise ApiError(404, "没有这个维度")
    # full=1 只对图谱有意义：记忆服务会多带一份整张图的实体和关系，供控制台画全图。
    filters = {
        "q": _query_text(query, "q"),
        "entity": _query_text(query, "entity"),
        "device_type": _query_text(query, "device_type"),
        "full": "1" if _query_text(query, "full") == "1" else "",
    }
    if dimension == "requests":
        # 请求追踪的筛选条件，按原样转给记忆服务。
        for key in ("trace_id", "tool", "caller", "status", "since", "until", "min_ms", "limit", "page", "sort"):
            filters[key] = _query_text(query, key)
    return handler.server.app.engine().view(workspace, dimension, **filters)


def _libraries(handler: "Handler") -> dict[str, Any]:
    """记忆服务上已有的库，标出哪些还没有在平台登记成团队。"""
    app = handler.server.app
    payload = app.engine().libraries()
    items = payload.get("items") if isinstance(payload.get("items"), list) else []
    registered = {row["name"] for row in app.store.workspaces()}
    current = str(payload.get("current") or "")
    return {
        "items": [{"name": str(name), "registered": str(name) in registered} for name in items],
        "current": current,
        "unregistered": [str(name) for name in items if str(name) not in registered],
    }


def _set_dream(handler: "Handler", operator: str, body: dict[str, Any]) -> tuple[int, Any]:
    """沉淀时机是记忆服务整个进程的设置，对所有库生效。"""
    updates = {key: body[key] for key in DREAM_KEYS if key in body}
    if not updates:
        raise ApiError(400, "没有可修改的沉淀时机")
    configured = handler.server.app.engine().set_dream(updates)
    handler.server.app.store.audit(operator, "修改沉淀时机", ", ".join(f"{key}={value}" for key, value in updates.items())[:300])
    return 200, configured


def _person_route(
    app: Any, operator: str, method: str, person: str, parts: list[str], body: dict[str, Any],
) -> tuple[int, Any]:
    store = app.store
    record = store.person(person)
    if not record:
        raise ApiError(404, "人员不存在")
    clients = store.cross_clients(person)
    if not parts and method == "GET":
        return 200, {**record, "clients": clients, "tokens": [_token_row(row) for row in store.cross_tokens(person)]}
    if parts == ["cross-clients"] and method == "GET":
        return 200, {"items": clients}
    if parts == ["cross-clients"] and method == "POST":
        engine = app.engine()
        if not _supports(engine.version(), (0, 3, 0)) or engine.status().get("mode") != "enterprise":
            raise ApiError(409, "请连接团队模式的 LinkeeMem 0.3.0 或以上版本")
        hours = _int(body.get("hours", 24), "有效期", 1, 24 * 30)
        if "client_id" in body:
            client_id = _int(body["client_id"], "接入端")
            client = next((item for item in clients if item["id"] == client_id), None)
            if not client:
                raise ApiError(404, "跨团队接入端不存在")
            teams = client["workspaces"]
        else:
            teams = body.get("workspaces")
        if (not isinstance(teams, list) or not 2 <= len(teams) <= 20
                or not all(isinstance(team, str) for team in teams) or len(set(teams)) != len(teams)):
            raise ApiError(400, "请选择 2 到 20 个不同的团队")
        workspace = _text(body, "workspace", required=False) or teams[0]
        if workspace not in teams:
            raise ApiError(400, "默认团队必须包含在所选团队内")
        if not set(teams).issubset({item["workspace"] for item in record["memberships"]}):
            raise ApiError(400, "只能选择此人当前所在的团队，请重新选择")
        if "client_id" not in body:
            device = {key: _text(body, key, required=False) for key in (
                "device_id", "device_type", "device_name", "device_platform", "device_layer",
            )}
            client_id = store.add_cross_client(person, _text(body, "name"), teams, device)
        jti, token, exp = app.issue_cross(operator, person, client_id, workspace, hours)
        return 201, {"client_id": client_id, "jti": jti, "token": token, "exp": exp}
    if method == "DELETE" and len(parts) == 2 and parts[0] == "cross-clients":
        client_id = _int(parts[1], "接入端")
        if not any(item["id"] == client_id for item in clients):
            raise ApiError(404, "跨团队接入端不存在")
        tokens = [row for row in store.cross_tokens(person, live=True) if row["cross_client_id"] == client_id]
        revoked = _revoke_live(app, store, tokens)
        store.delete_cross_client(person, client_id)
        store.audit(operator, "删除跨团队接入端", f"{person}/{client_id}，吊销 {revoked}")
        return 200, {"ok": True, "revoked": revoked}
    raise ApiError(404, "没有这个接口")


def _people(handler: "Handler") -> dict[str, Any]:
    """所有团队的成员，带上各自个人记忆的条数。"""
    app = handler.server.app
    workspaces = app.store.workspaces()
    items = []
    for workspace, overview in zip(workspaces, _library_overviews(app, workspaces)):
        counts = {str(item.get("person")): int(item.get("count") or 0) for item in ((overview or {}).get("memories") or {}).get("byPerson") or []}
        for member in app.store.members(workspace["name"]):
            items.append(
                {
                    "workspace": workspace["name"],
                    "workspaceTitle": workspace["title"],
                    "person": member["person"],
                    "displayName": member["display_name"],
                    "role": member["role"],
                    # None 表示读不到，和 0 条区分开。
                    "personal": None if overview is None else counts.get(member["person"], 0),
                }
            )
    return {"items": items}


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
    try:
        status = handler.server.app.engine().status()
        if str(status.get("mode") or "") != "personal":
            _reconcile(handler.server.app)
    except EngineError:
        # 地址已经记下。引擎暂时连不上时，下次检测连接会再把授权和吊销推过去。
        pass
    return _settings(handler)


def _library_overviews(app: Any, workspaces: list[dict[str, Any]]) -> list[dict[str, Any] | None]:
    """按团队并行问记忆服务每个库的统计。哪个团队读不到（版本旧、库出问题）就是 None，不影响别的团队。"""
    if not workspaces:
        return []

    def one(workspace: dict[str, Any]) -> dict[str, Any] | None:
        try:
            return app.engine().view(workspace["name"], "overview")
        except EngineError:
            return None

    with ThreadPoolExecutor(max_workers=min(8, len(workspaces))) as pool:
        return list(pool.map(one, workspaces))


def _memory_total(overview: dict[str, Any] | None) -> int | None:
    if not overview:
        return None
    try:
        return int((overview.get("memories") or {}).get("total") or 0)
    except (TypeError, ValueError):
        return None


def _workspace_summaries(handler: "Handler") -> list[dict[str, Any]]:
    app = handler.server.app
    store = app.store
    now = time.time()
    workspaces = store.workspaces()
    overviews = _library_overviews(app, workspaces)
    items = []
    for workspace, overview in zip(workspaces, overviews):
        name = workspace["name"]
        tokens = store.issued(name)
        items.append(
            {
                **workspace,
                "members": len(store.members(name)),
                "clients": len(store.clients(name)),
                "activeTokens": sum(1 for row in tokens if not row["revoked_at"] and row["exp"] > now),
                "grants": len(store.grants(name)),
                "memories": _memory_total(overview),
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


def _audience(raw: Any) -> dict[str, list[str]] | None:
    """审核通过时的受众范围。没传或两组都为空返回 None，表示面向全团队。"""
    if not isinstance(raw, dict):
        return None
    out: dict[str, list[str]] = {}
    for key in ("persons", "groups"):
        values = raw.get(key)
        out[key] = [str(name).strip()[:80] for name in values if isinstance(name, str) and name.strip()][:100] if isinstance(values, list) else []
    if not out["persons"] and not out["groups"]:
        return None
    return out


def _audience_label(audience: dict[str, list[str]]) -> str:
    parts = []
    if audience.get("persons"):
        parts.append("成员 " + "、".join(audience["persons"][:5]))
    if audience.get("groups"):
        parts.append("小组 " + "、".join(audience["groups"][:5]))
    return "；".join(parts)


def _member(store: Any, workspace: str, person: str) -> dict[str, Any]:
    found = next((item for item in store.members(workspace) if item["person"] == person), None)
    if not found:
        raise ApiError(400, f"{person} 不是这个团队的成员")
    return found


def _hit(hit: dict[str, Any]) -> dict[str, Any]:
    try:
        score = float(hit.get("score") or 0)
    except (TypeError, ValueError):
        score = 0.0
    result: dict[str, Any] = {
        "id": str(hit.get("id") or ""),
        "layer": str(hit.get("layer") or "member"),
        "person": str(hit.get("person") or hit.get("agent") or ""),
        "agent": str(hit.get("agent") or ""),
        "kind": str(hit.get("kind") or ""),
        "content": str(hit.get("content") or "")[:400],
        "createdAt": hit.get("createdAt"),
        "occurredAt": hit.get("occurredAt"),
        "score": score,
        "matchSource": str(hit.get("matchSource") or ""),
        "recallCount": int(hit.get("recallCount") or 0),
    }
    if isinstance(hit.get("device"), dict) and hit["device"].get("id"):
        result["device"] = hit["device"]
    return result


def _reconcile(app: Any) -> tuple[dict[str, Any], bool]:
    with app.access_lock:
        return _sync_policy(app)


def _sync_policy(app: Any) -> tuple[dict[str, Any], bool]:
    """引擎上的授权和未过期吊销跟平台记录不一致时，整份推过去。"""
    local = _local_policy(app.store)
    remote = app.engine().policy()
    scoped = any({"projects", "kinds", "expires_at", "reason"}.intersection(grant) for grant in local["grants"])
    if scoped and not _supports(app.engine().version(), (0, 2, 0)):
        raise EngineError("当前引擎不支持细粒度授权，已停止策略同步，请升级到 LinkeeMem 0.2.0")
    if _policy_key(local) == _policy_key(remote):
        return remote, False
    written = app.engine().replace_policy(local["revoked"], local["grants"])
    return written if written.get("grants") is not None or written.get("revoked") is not None else local, True


def _local_policy(store: Any) -> dict[str, Any]:
    now = time.time()
    revoked = [
        {"jti": row["jti"], "exp": int(row["exp"])}
        for row in store.issued_all()
        if row["revoked_at"] and int(row["exp"]) > now
    ]
    grants = [
        {key: value for key, value in row.items() if key != "created_at"}
        for row in store.all_grants() if not row.get("expires_at") or row["expires_at"] > now
    ]
    return {"revoked": revoked, "grants": grants}


def _policy_key(policy: dict[str, Any]) -> tuple[tuple[Any, ...], tuple[Any, ...]]:
    revoked = tuple(
        sorted(
            (str(item.get("jti") or ""), int(item.get("exp") or 0))
            for item in policy.get("revoked") or []
            if isinstance(item, dict)
        )
    )
    grants = tuple(
        sorted(
            (
                str(item.get("workspace") or ""),
                str(item.get("reader") or ""),
                str(item.get("subject") or ""),
                tuple(sorted(item.get("projects") or [])),
                tuple(sorted(item.get("kinds") or [])),
                int(item.get("expires_at") or 0),
                str(item.get("reason") or ""),
            )
            for item in policy.get("grants") or []
            if isinstance(item, dict)
        )
    )
    return revoked, grants


def _revoke_live(app: Any, store: Any, rows: list[dict[str, Any]]) -> int:
    count = 0
    for row in rows:
        app.engine().revoke(row["jti"], int(row["exp"]))
        store.mark_revoked(row["jti"])
        count += 1
    return count


def _drop_grants(app: Any, store: Any, workspace: str, person: str) -> int:
    count = 0
    for grant in store.grants(workspace):
        if grant["reader"] != person and grant["subject"] != person:
            continue
        app.engine().revoke_grant(workspace, grant["reader"], grant["subject"])
        store.delete_grant(workspace, grant["reader"], grant["subject"])
        count += 1
    return count


def _member_in(store: Any, workspace: str, member_id: int) -> dict[str, Any]:
    member = store.member(member_id)
    if not member or member["workspace"] != workspace:
        raise ApiError(404, "成员不存在")
    return member


def _query_text(query: dict[str, list[str]], key: str) -> str:
    return str((query.get(key) or [""])[0]).strip()


def _number(query: dict[str, list[str]], key: str) -> float | None:
    """查询串里的一个时间戳；没传就是 None，传了但不是数字就报错。"""
    raw = _query_text(query, key)
    if not raw:
        return None
    try:
        return float(raw)
    except ValueError as exc:
        raise ApiError(400, f"{key} 要是数字") from exc


def _token_row(row: dict[str, Any]) -> dict[str, Any]:
    keys = (
        "jti", "client_id", "workspace", "person", "role", "client_name",
        "device_id", "device_type", "device_name", "exp", "created_at", "revoked_at",
    )
    if row.get("cross_client_id") is not None:
        keys += ("cross_client_id",)
    return {key: row.get(key, "") for key in keys}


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
