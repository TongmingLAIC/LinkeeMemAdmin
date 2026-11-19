"""把管理操作推到 LinkeeMem 的 /admin。"""
from __future__ import annotations

import json
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


class EngineError(Exception):
    pass


class EngineClient:
    def __init__(self, base_url: str, admin_token: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.admin_token = admin_token.strip()

    def policy(self) -> dict[str, Any]:
        return self._send("GET", "/admin/policy")

    def revoke(self, jti: str, exp: int) -> None:
        self._send("POST", "/admin/revocations", {"jti": jti, "exp": exp})

    def grant(self, workspace: str, reader: str, subject: str) -> None:
        self._send("POST", "/admin/grants", {"workspace": workspace, "reader": reader, "subject": subject})

    def revoke_grant(self, workspace: str, reader: str, subject: str) -> None:
        self._send("DELETE", "/admin/grants", {"workspace": workspace, "reader": reader, "subject": subject})

    def experiences(self, workspace: str) -> list[dict[str, Any]]:
        payload = self._send("GET", f"/admin/experiences?workspace={workspace}")
        items = payload.get("items")
        return items if isinstance(items, list) else []

    def approve(self, workspace: str, item_id: str) -> None:
        self._send("POST", "/admin/experiences/approve", {"workspace": workspace, "id": item_id})

    def _send(self, method: str, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        if not self.base_url or not self.admin_token:
            raise EngineError("还没有填写记忆服务地址和管理令牌")
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        request = Request(
            self.base_url + path,
            data=data,
            method=method,
            headers={"Authorization": f"Bearer {self.admin_token}", "Content-Type": "application/json"},
        )
        try:
            with urlopen(request, timeout=5) as response:
                raw = response.read()
        except HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise EngineError(f"记忆服务返回 {exc.code}：{detail[:200]}") from exc
        except URLError as exc:
            raise EngineError(f"连不上记忆服务：{exc.reason}") from exc
        if not raw:
            return {}
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError as exc:
            raise EngineError("记忆服务返回的不是 JSON") from exc
        return parsed if isinstance(parsed, dict) else {}
