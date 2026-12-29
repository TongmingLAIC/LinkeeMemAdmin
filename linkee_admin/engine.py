"""把管理操作推到 LinkeeMem 的 /admin。"""
from __future__ import annotations

import json
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlparse
from urllib.request import ProxyHandler, Request, build_opener, urlopen


# 管理台和记忆服务共享这份白名单；其余路径不能由浏览器拼接后转发。
GOVERNANCE_GET = frozenset({"tidy/status", "tidy/proposals", "conflicts", "conflict", "conflicts/stats", "departures/export"})
GOVERNANCE_POST = frozenset({"tidy/run", "tidy/proposals/apply", "tidy/proposals/dismiss", "tidy/proposals/undo",
                             "conflicts/resolve", "conflicts/dismiss", "conflicts/undo",
                             "departures", "departures/transfer", "departures/purge"})


class EngineError(Exception):
    pass


class EngineNotFound(EngineError):
    """记忆服务上没有这个接口：多半是它的版本比平台旧。"""


class EngineClient:
    def __init__(self, base_url: str, admin_token: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.admin_token = admin_token.strip()

    def version(self) -> str | None:
        """旧服务可能没有 /health 或未报告版本，仍可使用原有管理接口。"""
        try:
            version = self._send("GET", "/health").get("version")
        except (EngineError, TimeoutError):
            return None
        return version.strip() if isinstance(version, str) else None

    def status(self) -> dict[str, Any]:
        return self._send("GET", "/admin/status")

    def policy(self) -> dict[str, Any]:
        return self._send("GET", "/admin/policy")

    def replace_policy(self, revoked: list[dict[str, Any]], grants: list[dict[str, Any]]) -> dict[str, Any]:
        return self._send("PUT", "/admin/policy", {"revoked": revoked, "grants": grants})

    def revoke(self, jti: str, exp: int) -> None:
        self._send("POST", "/admin/revocations", {"jti": jti, "exp": exp})

    def grant(self, workspace: str, reader: str, subject: str, scope: dict[str, Any] | None = None) -> None:
        self._send("POST", "/admin/grants", {"workspace": workspace, "reader": reader, "subject": subject, **(scope or {})})

    def library_resource(
        self, method: str, resource: str, workspace: str, body: dict[str, Any],
        *, query: dict[str, list[str]] | None = None,
    ) -> dict[str, Any]:
        if resource not in GOVERNANCE_GET | GOVERNANCE_POST and resource not in {"projects", "terms", "terms/import", "terms/delete", "private-audit",
                            "records", "records/archive", "shares", "shares/approve", "shares/reject", "events", "event",
                            "kb/upload", "kb/document", "kb/document/update", "kb/document/delete", "kb/versions",
                            "db/upload", "db/rows", "db/table/delete", "graph/triples", "graph/triples/delete",
                            "graph/entity/delete", "graph/entity/merge", "audit", "audit/undo", "recycle",
                            "materials/pending", "materials/approve", "materials/reject"}:
            raise ValueError("不支持的管理接口")
        if method == "GET":
            params = {**(query or {}), "workspace": [workspace]}
            return self._send(method, f"/admin/{resource}?" + urlencode(params, doseq=True))
        return self._send(method, "/admin/" + resource, {**body, "workspace": workspace})

    def revoke_grant(self, workspace: str, reader: str, subject: str) -> None:
        self._send("DELETE", "/admin/grants", {"workspace": workspace, "reader": reader, "subject": subject})

    def library_settings(self, workspace: str, updates: dict[str, Any] | None = None) -> dict[str, Any]:
        if updates is None:
            return self._send("GET", f"/admin/settings?workspace={quote(workspace)}")
        return self._send("POST", "/admin/settings", {"workspace": workspace, "settings": updates})

    def pin_memory(self, workspace: str, item_id: str, pinned: bool) -> dict[str, Any]:
        return self._send("POST", "/admin/memories/pin", {"workspace": workspace, "id": item_id, "pinned": pinned})

    def rollback_experience(self, workspace: str, item_id: str) -> dict[str, Any]:
        return self._send("POST", "/admin/experiences/rollback", {"workspace": workspace, "id": item_id})

    def experiences(self, workspace: str) -> list[dict[str, Any]]:
        payload = self._send("GET", f"/admin/experiences?workspace={quote(workspace)}")
        items = payload.get("items")
        return items if isinstance(items, list) else []

    def experience(self, workspace: str, item_id: str) -> dict[str, Any]:
        return self._send("GET", f"/admin/experience?workspace={quote(workspace)}&id={quote(item_id)}")

    def approve(self, workspace: str, item_id: str, *, publish_skill: bool = True) -> dict[str, Any]:
        """评测通过。返回记忆服务的回答，其中 skill 说明有没有同时发布成团队技能、叫什么、没发布成的原因。

        publishSkill 缺省为 true。记忆服务的版本较旧时它不认这个字段，回答里也没有 skill。
        """
        return self._send(
            "POST",
            "/admin/experiences/approve",
            {"workspace": workspace, "id": item_id, "publishSkill": publish_skill},
        )

    def update_experience(self, workspace: str, item_id: str, content: str, name: str, description: str) -> dict[str, Any]:
        return self._send(
            "POST",
            "/admin/experiences/update",
            {"workspace": workspace, "id": item_id, "content": content, "name": name, "description": description},
        )

    def reject_experience(self, workspace: str, item_id: str) -> None:
        self._send("POST", "/admin/experiences/reject", {"workspace": workspace, "id": item_id})

    def team_proposals(self, workspace: str, state: str = "pending") -> list[dict[str, Any]]:
        """团队记忆候选与成员标记。state 取 pending、approved、rejected、flagged 或 all。"""
        payload = self._send("GET", f"/admin/team-proposals?{urlencode({'workspace': workspace, 'state': state})}")
        items = payload.get("items")
        return items if isinstance(items, list) else []

    def approve_proposal(
        self, workspace: str, item_id: str, *, supersedes: str = "", valid_from: str = "", valid_to: str = "",
        audience: dict[str, list[str]] | None = None,
        content: str = "",
    ) -> dict[str, Any]:
        """通过一条团队记忆候选。有冲突时必须给出 supersedes 替换哪条旧记忆。

        audience 给出这条记忆面向哪些人（persons）或小组（groups）；不传表示面向全团队。
        content 非空且与原候选不同时，先改正文再通过（审核行内编辑）。
        """
        payload: dict[str, Any] = {"workspace": workspace, "id": item_id, "supersedes": supersedes,
                                   "validFrom": valid_from, "validTo": valid_to}
        if audience is not None:
            payload["audience"] = audience
        if content.strip():
            payload["content"] = content
        return self._send("POST", "/admin/team-proposals/approve", payload)

    def reject_proposal(self, workspace: str, item_id: str, reason: str = "") -> dict[str, Any]:
        return self._send("POST", "/admin/team-proposals/reject", {"workspace": workspace, "id": item_id, "reason": reason})

    def resolve_flag(self, workspace: str, item_id: str, action: str) -> dict[str, Any]:
        """裁决成员对团队记忆的质疑：keep 保留并清掉标记，archive 归档。"""
        return self._send("POST", "/admin/team-proposals/resolve-flag", {"workspace": workspace, "id": item_id, "action": action})

    def resolve_perspective(self, workspace: str, item_id: str, perspective_id: str, action: str, content: str = "") -> dict[str, Any]:
        """处理成员对团队记忆写下的不同视角：merge 合并进正文（可同时改写 content），dismiss 忽略。"""
        return self._send(
            "POST",
            "/admin/team-proposals/resolve-perspective",
            {"workspace": workspace, "id": item_id, "perspectiveId": perspective_id, "action": action, "content": content},
        )

    def materials(self, workspace: str, limit: int = 200) -> list[dict[str, Any]]:
        """交给后台沉淀的资料：是什么、处理到哪一步、抽出了几条记忆。"""
        payload = self._send("GET", f"/admin/materials?{urlencode({'workspace': workspace, 'limit': str(int(limit))})}")
        items = payload.get("items")
        return items if isinstance(items, list) else []

    def withdraw_material(self, workspace: str, material_id: str, *, hard: bool = False) -> dict[str, Any]:
        """撤回一份资料。默认归档它抽出的记忆，hard 为真时彻底删除。"""
        return self._send(
            "POST",
            "/admin/materials/withdraw",
            {"workspace": workspace, "id": material_id, "hard": bool(hard)},
        )

    def libraries(self) -> dict[str, Any]:
        """记忆服务数据目录下已有的库，用来发现平台还没登记的库。"""
        return self._send("GET", "/admin/libraries")

    def memories(
        self,
        workspace: str,
        limit: int = 200,
        *,
        query: str = "",
        kind: str = "",
        person: str = "",
        layer: str = "",
        device: str = "",
        device_type: str = "",
        state: str = "active",
        since: float | None = None,
        until: float | None = None,
        sort: str = "",
    ) -> list[dict[str, Any]]:
        """库里的记忆。since、until 按创建时间（Unix 秒）筛；sort 取 created、updated、recall。"""
        params: dict[str, str] = {"workspace": workspace, "limit": str(int(limit)), "state": state or "active"}
        if query:
            params["q"] = query
        if kind:
            params["kind"] = kind
        if person:
            params["person"] = person
        if layer:
            params["layer"] = layer
        if device:
            params["device"] = device
        if device_type:
            params["device_type"] = device_type
        if since is not None:
            params["since"] = str(since)
        if until is not None:
            params["until"] = str(until)
        if sort:
            params["sort"] = sort
        payload = self._send("GET", "/admin/memories?" + urlencode(params))
        items = payload.get("items")
        return items if isinstance(items, list) else []

    def view(self, workspace: str, dimension: str, **filters: str) -> dict[str, Any]:
        """只读汇总接口。dimension 是 /admin 下的一个名字：overview、devices、shortcuts、kb、db、graph、skills、evolution、dream、requests。"""
        params = {"workspace": workspace, **{key: value for key, value in filters.items() if value}}
        return self._send("GET", f"/admin/{quote(dimension)}?{urlencode(params)}")

    def set_dream(self, updates: dict[str, Any]) -> dict[str, Any]:
        return self._send("POST", "/admin/dream", updates)

    def member_view(self, token: str, dimension: str, **params: str) -> dict[str, Any]:
        """成员视图的只读接口：用给这个成员签的短时令牌调记忆服务的 /member/*，按令牌身份过滤。"""
        query = urlencode({key: value for key, value in params.items() if value not in ("", None)})
        path = f"/member/{quote(dimension)}" + (f"?{query}" if query else "")
        return self._send_as("GET", path, token)

    def memory(self, workspace: str, item_id: str) -> dict[str, Any]:
        return self._send("GET", f"/admin/memory?workspace={quote(workspace)}&id={quote(item_id)}")

    def update_memory(self, workspace: str, item_id: str, content: str) -> dict[str, Any]:
        return self._send("POST", "/admin/memories/update", {"workspace": workspace, "id": item_id, "content": content})

    def set_memory_status(self, workspace: str, item_id: str, status: str) -> dict[str, Any]:
        route = "/admin/memories/archive" if status == "archived" else "/admin/memories/restore"
        return self._send("POST", route, {"workspace": workspace, "id": item_id})

    def delete_memory(self, workspace: str, item_id: str) -> dict[str, Any]:
        return self._send("POST", "/admin/memories/delete", {"workspace": workspace, "id": item_id})

    def call_tool(self, token: str, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        """以令牌持有人的身份调用记忆服务的 MCP 工具，返回工具结果。"""
        if not self.base_url:
            raise EngineError("还没有填写记忆服务地址")
        opened, session = self._mcp(token, "", {
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "linkee-admin", "version": "0.6.0"}},
        })
        if "error" in opened:
            raise EngineError(f"记忆服务拒绝连接：{opened['error'].get('message', '')}")
        reply, _ = self._mcp(token, session, {
            "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": name, "arguments": arguments},
        })
        if "error" in reply:
            raise EngineError(f"记忆服务返回错误：{reply['error'].get('message', '')}")
        result = reply.get("result") or {}
        if result.get("isError"):
            text = "".join(str(item.get("text") or "") for item in result.get("content") or [])
            raise EngineError(f"记忆服务拒绝了这次调用：{text[:200]}")
        value = result.get("structuredContent")
        return value if isinstance(value, dict) else {}

    def _mcp(self, token: str, session: str, payload: dict[str, Any]) -> tuple[dict[str, Any], str]:
        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }
        if session:
            headers["Mcp-Session-Id"] = session
        request = Request(self.base_url + "/mcp", data=json.dumps(payload).encode("utf-8"), method="POST", headers=headers)
        try:
            with _open_url(request, timeout=15) as response:
                raw = response.read().decode("utf-8", errors="replace")
                kind = response.headers.get("Content-Type", "")
                session_id = response.headers.get("Mcp-Session-Id", "") or session
        except HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise EngineError(f"记忆服务返回 {exc.code}：{detail[:200]}") from exc
        except URLError as exc:
            raise EngineError(f"连不上记忆服务：{exc.reason}") from exc
        if kind.startswith("text/event-stream"):
            raw = next((line[6:] for line in raw.splitlines() if line.startswith("data: ")), "")
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError as exc:
            raise EngineError("记忆服务返回的不是 JSON") from exc
        return (parsed if isinstance(parsed, dict) else {}), session_id

    def _send(self, method: str, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        if not self.base_url or not self.admin_token:
            raise EngineError("还没有填写记忆服务地址和管理令牌")
        return self._send_as(method, path, self.admin_token, payload)

    def _send_as(self, method: str, path: str, token: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        if not self.base_url:
            raise EngineError("还没有填写记忆服务地址")
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if path != "/health":
            headers["Authorization"] = f"Bearer {token}"
        request = Request(self.base_url + path, data=data, method=method, headers=headers)
        try:
            with _open_url(request, timeout=5) as response:
                raw = response.read()
                if path.startswith("/admin/departures/export?"):
                    return {"jsonl": raw.decode("utf-8")}
        except HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            error = EngineNotFound if exc.code == 404 else EngineError
            raise error(f"记忆服务返回 {exc.code}：{detail[:200]}") from exc
        except URLError as exc:
            raise EngineError(f"连不上记忆服务：{exc.reason}") from exc
        if not raw:
            return {}
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError as exc:
            raise EngineError("记忆服务返回的不是 JSON") from exc
        return parsed if isinstance(parsed, dict) else {}


_DIRECT_OPENER = build_opener(ProxyHandler({}))


def _open_url(request: Request, *, timeout: float):
    host = (urlparse(request.full_url).hostname or "").lower()
    if host in {"127.0.0.1", "localhost", "::1"}:
        return _DIRECT_OPENER.open(request, timeout=timeout)
    return urlopen(request, timeout=timeout)
