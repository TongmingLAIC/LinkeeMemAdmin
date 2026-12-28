"""管理平台自己的账号、团队和签发记录。不存放记忆正文。"""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

PROFILE_RE = re.compile(r"[A-Za-z0-9_.-]+")
ROLES = ("member", "admin", "team_bot", "ingestor")
DEVICE_TYPES = ("", "phone", "watch", "pc", "tablet", "speaker", "car", "server", "unknown")
DEVICE_LAYERS = ("member", "team")
PBKDF2_ROUNDS = 200_000


class Store:
    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._db.executescript(
            """
            CREATE TABLE IF NOT EXISTS operators (
              id INTEGER PRIMARY KEY,
              username TEXT UNIQUE NOT NULL,
              password_hash TEXT NOT NULL,
              created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
              token TEXT PRIMARY KEY,
              operator_id INTEGER NOT NULL,
              csrf TEXT NOT NULL,
              expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS settings (
              key TEXT PRIMARY KEY,
              value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS workspaces (
              name TEXT PRIMARY KEY,
              title TEXT NOT NULL,
              created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS members (
              id INTEGER PRIMARY KEY,
              workspace TEXT NOT NULL,
              person TEXT NOT NULL,
              display_name TEXT NOT NULL,
              role TEXT NOT NULL,
              created_at INTEGER NOT NULL,
              UNIQUE(workspace, person)
            );
            CREATE TABLE IF NOT EXISTS member_sessions (
              token TEXT PRIMARY KEY,
              member_id INTEGER NOT NULL,
              expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS clients (
              id INTEGER PRIMARY KEY,
              member_id INTEGER NOT NULL,
              name TEXT NOT NULL,
              created_at INTEGER NOT NULL,
              UNIQUE(member_id, name)
            );
            CREATE TABLE IF NOT EXISTS issued (
              jti TEXT PRIMARY KEY,
              client_id INTEGER NOT NULL,
              workspace TEXT NOT NULL,
              person TEXT NOT NULL,
              role TEXT NOT NULL,
              client_name TEXT NOT NULL,
              exp INTEGER NOT NULL,
              created_at INTEGER NOT NULL,
              revoked_at INTEGER
            );
            CREATE TABLE IF NOT EXISTS reveals (
              jti TEXT PRIMARY KEY,
              token TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS grants (
              workspace TEXT NOT NULL,
              reader TEXT NOT NULL,
              subject TEXT NOT NULL,
              created_at INTEGER NOT NULL,
              PRIMARY KEY (workspace, reader, subject)
            );
            CREATE TABLE IF NOT EXISTS audit (
              id INTEGER PRIMARY KEY,
              operator TEXT NOT NULL,
              action TEXT NOT NULL,
              detail TEXT NOT NULL,
              created_at INTEGER NOT NULL
            );
            """
        )
        self._add_columns(
            "clients",
            {
                "device_id": "TEXT NOT NULL DEFAULT ''",
                "device_type": "TEXT NOT NULL DEFAULT ''",
                "device_name": "TEXT NOT NULL DEFAULT ''",
                "device_platform": "TEXT NOT NULL DEFAULT ''",
                "device_layer": "TEXT NOT NULL DEFAULT 'member'",
            },
        )
        self._add_columns(
            "issued",
            {
                "device_id": "TEXT NOT NULL DEFAULT ''",
                "device_type": "TEXT NOT NULL DEFAULT ''",
                "device_name": "TEXT NOT NULL DEFAULT ''",
            },
        )
        self._add_columns("members", {"password_hash": "TEXT NOT NULL DEFAULT ''"})
        self._db.commit()

    def _add_columns(self, table: str, columns: dict[str, str]) -> None:
        present = {row["name"] for row in self._db.execute(f"PRAGMA table_info({table})")}
        for col, ddl in columns.items():
            if col not in present:
                self._db.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")

    def close(self) -> None:
        self._db.close()

    def has_operator(self) -> bool:
        return self._one("SELECT COUNT(*) AS n FROM operators")["n"] > 0

    def create_operator(self, username: str, password: str) -> None:
        name = _username(username)
        _password(password)
        with self._lock:
            self._db.execute(
                "INSERT INTO operators (username, password_hash, created_at) VALUES (?, ?, ?)",
                (name, hash_password(password), int(time.time())),
            )
            self._db.commit()

    def login(self, username: str, password: str) -> dict[str, Any] | None:
        row = self._one("SELECT * FROM operators WHERE username = ?", (_username(username),))
        if not row or not verify_password(password, row["password_hash"]):
            return None
        token = secrets.token_urlsafe(32)
        csrf = secrets.token_urlsafe(24)
        expires = int(time.time()) + 12 * 3600
        with self._lock:
            self._db.execute(
                "INSERT INTO sessions (token, operator_id, csrf, expires_at) VALUES (?, ?, ?, ?)",
                (token, row["id"], csrf, expires),
            )
            self._db.commit()
        return {"token": token, "csrf": csrf, "username": row["username"]}

    def session(self, token: str) -> dict[str, Any] | None:
        if not token:
            return None
        row = self._one(
            """
            SELECT sessions.csrf, sessions.expires_at, operators.username
            FROM sessions JOIN operators ON operators.id = sessions.operator_id
            WHERE sessions.token = ?
            """,
            (token,),
        )
        if not row or int(row["expires_at"]) < time.time():
            return None
        return {"csrf": row["csrf"], "username": row["username"]}

    def logout(self, token: str) -> None:
        with self._lock:
            self._db.execute("DELETE FROM sessions WHERE token = ?", (token,))
            self._db.commit()

    def setting(self, key: str, default: str = "") -> str:
        row = self._one("SELECT value FROM settings WHERE key = ?", (key,))
        return str(row["value"]) if row else default

    def save_setting(self, key: str, value: str) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, value),
            )
            self._db.commit()

    def add_workspace(self, name: str, title: str) -> None:
        workspace = _workspace(name)
        with self._lock:
            self._db.execute(
                "INSERT INTO workspaces (name, title, created_at) VALUES (?, ?, ?)",
                (workspace, title.strip()[:80] or workspace, int(time.time())),
            )
            self._db.commit()

    def workspaces(self) -> list[dict[str, Any]]:
        return [dict(row) for row in self._all("SELECT name, title, created_at FROM workspaces ORDER BY name")]

    def workspace(self, name: str) -> dict[str, Any] | None:
        row = self._one("SELECT name, title FROM workspaces WHERE name = ?", (name,))
        return dict(row) if row else None

    def add_member(self, workspace: str, person: str, display_name: str, role: str) -> int:
        if role not in ROLES:
            raise ValueError("角色不正确")
        who = _person(person)
        with self._lock:
            cursor = self._db.execute(
                """
                INSERT INTO members (workspace, person, display_name, role, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (workspace, who, display_name.strip()[:80] or who, role, int(time.time())),
            )
            self._db.commit()
            return int(cursor.lastrowid)

    def members(self, workspace: str) -> list[dict[str, Any]]:
        return [
            dict(row)
            for row in self._all(
                """
                SELECT id, person, display_name, role, created_at,
                       CASE WHEN password_hash <> '' THEN 1 ELSE 0 END AS has_password
                FROM members WHERE workspace = ? ORDER BY person
                """,
                (workspace,),
            )
        ]

    def set_member_password(self, member_id: int, password: str) -> None:
        """给成员设置或重置控制台登录密码。成员没有密码就不能登录成员视图。改密码后旧会话立即失效。"""
        _password(password)
        with self._lock:
            cursor = self._db.execute(
                "UPDATE members SET password_hash = ? WHERE id = ?",
                (hash_password(password), member_id),
            )
            if cursor.rowcount == 1:
                self._db.execute("DELETE FROM member_sessions WHERE member_id = ?", (member_id,))
            self._db.commit()
        if cursor.rowcount != 1:
            raise ValueError("成员不存在")

    def clear_member_sessions(self, member_id: int) -> int:
        """清掉一个成员的全部控制台登录会话，返回清了几条。改角色时用。"""
        with self._lock:
            cursor = self._db.execute("DELETE FROM member_sessions WHERE member_id = ?", (member_id,))
            self._db.commit()
        return cursor.rowcount

    def member_login(self, workspace: str, person: str, password: str) -> dict[str, Any] | None:
        row = self._one(
            "SELECT * FROM members WHERE workspace = ? AND person = ?",
            (workspace.strip(), person.strip()),
        )
        if not row or not row["password_hash"] or not verify_password(password, row["password_hash"]):
            return None
        token = secrets.token_urlsafe(32)
        expires = int(time.time()) + 12 * 3600
        with self._lock:
            # 顺手清掉过期会话，免得表越积越多。
            self._db.execute("DELETE FROM member_sessions WHERE expires_at < ?", (int(time.time()),))
            self._db.execute(
                "INSERT INTO member_sessions (token, member_id, expires_at) VALUES (?, ?, ?)",
                (token, row["id"], expires),
            )
            self._db.commit()
        return {"token": token, "member": dict(row)}

    def member_session(self, token: str) -> dict[str, Any] | None:
        if not token:
            return None
        row = self._one(
            """
            SELECT members.id, members.workspace, members.person, members.display_name, members.role,
                   member_sessions.expires_at
            FROM member_sessions JOIN members ON members.id = member_sessions.member_id
            WHERE member_sessions.token = ?
            """,
            (token,),
        )
        if not row or int(row["expires_at"]) < time.time():
            return None
        return {key: row[key] for key in ("id", "workspace", "person", "display_name", "role")}

    def member_logout(self, token: str) -> None:
        with self._lock:
            self._db.execute("DELETE FROM member_sessions WHERE token = ?", (token,))
            self._db.commit()

    def member(self, member_id: int) -> dict[str, Any] | None:
        row = self._one(
            """
            SELECT id, workspace, person, display_name, role, created_at,
                   CASE WHEN password_hash <> '' THEN 1 ELSE 0 END AS has_password
            FROM members WHERE id = ?
            """,
            (member_id,),
        )
        return dict(row) if row else None

    def add_client(
        self,
        member_id: int,
        name: str,
        *,
        device_id: str = "",
        device_type: str = "",
        device_name: str = "",
        device_platform: str = "",
        device_layer: str = "member",
    ) -> int:
        client = _person(name)
        did = _opt_text(device_id, 80)
        dtype = _device_type(device_type)
        dname = _opt_text(device_name, 80)
        dplatform = _opt_text(device_platform, 40)
        dlayer = device_layer.strip().lower() if device_layer else "member"
        if dlayer not in DEVICE_LAYERS:
            dlayer = "member"
        with self._lock:
            cursor = self._db.execute(
                """
                INSERT INTO clients (
                  member_id, name, device_id, device_type, device_name, device_platform, device_layer, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (member_id, client, did, dtype, dname, dplatform, dlayer, int(time.time())),
            )
            self._db.commit()
            return int(cursor.lastrowid)

    def clients(self, workspace: str) -> list[dict[str, Any]]:
        return [
            dict(row)
            for row in self._all(
                """
                SELECT clients.id, clients.name, clients.member_id, clients.created_at,
                       clients.device_id, clients.device_type, clients.device_name,
                       clients.device_platform, clients.device_layer,
                       members.person, members.role, members.display_name
                FROM clients JOIN members ON members.id = clients.member_id
                WHERE members.workspace = ?
                ORDER BY members.person, clients.name
                """,
                (workspace,),
            )
        ]

    def client(self, client_id: int) -> dict[str, Any] | None:
        row = self._one(
            """
            SELECT clients.id, clients.name, clients.device_id, clients.device_type,
                   clients.device_name, clients.device_platform, clients.device_layer,
                   members.person, members.role, members.workspace, members.display_name
            FROM clients JOIN members ON members.id = clients.member_id
            WHERE clients.id = ?
            """,
            (client_id,),
        )
        return dict(row) if row else None

    def remember_token(self, **fields: Any) -> None:
        with self._lock:
            self._db.execute(
                """
                INSERT INTO issued (
                  jti, client_id, workspace, person, role, client_name,
                  device_id, device_type, device_name, exp, created_at, revoked_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
                """,
                (
                    fields["jti"],
                    fields["client_id"],
                    fields["workspace"],
                    fields["person"],
                    fields["role"],
                    fields["client_name"],
                    str(fields.get("device_id") or ""),
                    str(fields.get("device_type") or ""),
                    str(fields.get("device_name") or ""),
                    fields["exp"],
                    int(time.time()),
                ),
            )
            self._db.execute("INSERT INTO reveals (jti, token) VALUES (?, ?)", (fields["jti"], fields["token"]))
            self._db.commit()

    def take_reveal(self, jti: str) -> str:
        row = self._one("SELECT token FROM reveals WHERE jti = ?", (jti,))
        if not row:
            return ""
        with self._lock:
            self._db.execute("DELETE FROM reveals WHERE jti = ?", (jti,))
            self._db.commit()
        return str(row["token"])

    def issued(self, workspace: str) -> list[dict[str, Any]]:
        return [
            dict(row)
            for row in self._all(
                """
                SELECT jti, client_id, workspace, person, role, client_name,
                       device_id, device_type, device_name, exp, created_at, revoked_at
                FROM issued WHERE workspace = ? ORDER BY created_at DESC
                """,
                (workspace,),
            )
        ]

    def issued_all(self) -> list[dict[str, Any]]:
        return [
            dict(row)
            for row in self._all(
                """
                SELECT jti, client_id, workspace, person, role, client_name,
                       device_id, device_type, device_name, exp, created_at, revoked_at
                FROM issued ORDER BY created_at DESC
                """
            )
        ]

    def drop_reveal(self, jti: str) -> None:
        with self._lock:
            self._db.execute("DELETE FROM reveals WHERE jti = ?", (jti,))
            self._db.commit()

    def issued_one(self, jti: str) -> dict[str, Any] | None:
        row = self._one("SELECT * FROM issued WHERE jti = ?", (jti,))
        return dict(row) if row else None

    def mark_revoked(self, jti: str) -> None:
        with self._lock:
            self._db.execute("UPDATE issued SET revoked_at = ? WHERE jti = ?", (int(time.time()), jti))
            self._db.commit()

    def set_member_role(self, member_id: int, role: str) -> None:
        if role not in ROLES:
            raise ValueError("角色不正确")
        with self._lock:
            cursor = self._db.execute("UPDATE members SET role = ? WHERE id = ?", (role, member_id))
            self._db.commit()
        if cursor.rowcount != 1:
            raise ValueError("成员不存在")

    def delete_member(self, member_id: int) -> None:
        with self._lock:
            self._db.execute("DELETE FROM clients WHERE member_id = ?", (member_id,))
            self._db.execute("DELETE FROM member_sessions WHERE member_id = ?", (member_id,))
            cursor = self._db.execute("DELETE FROM members WHERE id = ?", (member_id,))
            self._db.commit()
        if cursor.rowcount != 1:
            raise ValueError("成员不存在")

    def delete_client(self, client_id: int) -> None:
        with self._lock:
            cursor = self._db.execute("DELETE FROM clients WHERE id = ?", (client_id,))
            self._db.commit()
        if cursor.rowcount != 1:
            raise ValueError("接入端不存在")

    def live_issued(self, workspace: str, *, person: str = "", client_id: int | None = None) -> list[dict[str, Any]]:
        now = time.time()
        rows = []
        for row in self.issued(workspace):
            if row["revoked_at"] or int(row["exp"]) <= now:
                continue
            if person and row["person"] != person:
                continue
            if client_id is not None and int(row["client_id"]) != client_id:
                continue
            rows.append(row)
        return rows

    def add_grant(self, workspace: str, reader: str, subject: str) -> None:
        with self._lock:
            self._db.execute(
                "INSERT OR IGNORE INTO grants (workspace, reader, subject, created_at) VALUES (?, ?, ?, ?)",
                (workspace, _person(reader), _person(subject), int(time.time())),
            )
            self._db.commit()

    def delete_grant(self, workspace: str, reader: str, subject: str) -> None:
        with self._lock:
            self._db.execute(
                "DELETE FROM grants WHERE workspace = ? AND reader = ? AND subject = ?",
                (workspace, reader, subject),
            )
            self._db.commit()

    def grants(self, workspace: str) -> list[dict[str, Any]]:
        return [
            dict(row)
            for row in self._all(
                "SELECT reader, subject, created_at FROM grants WHERE workspace = ? ORDER BY reader, subject",
                (workspace,),
            )
        ]

    def all_grants(self) -> list[dict[str, Any]]:
        return [
            dict(row)
            for row in self._all(
                "SELECT workspace, reader, subject, created_at FROM grants ORDER BY workspace, reader, subject"
            )
        ]

    def audit(self, operator: str, action: str, detail: str) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO audit (operator, action, detail, created_at) VALUES (?, ?, ?, ?)",
                (operator, action, detail[:300], int(time.time())),
            )
            self._db.commit()

    def recent_audit(self, limit: int = 20) -> list[dict[str, Any]]:
        return [dict(row) for row in self._all("SELECT operator, action, detail, created_at FROM audit ORDER BY id DESC LIMIT ?", (limit,))]

    def _one(self, sql: str, params: tuple[Any, ...] = ()) -> sqlite3.Row | None:
        with self._lock:
            return self._db.execute(sql, params).fetchone()

    def _all(self, sql: str, params: tuple[Any, ...] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._db.execute(sql, params).fetchall()


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ROUNDS)
    return f"pbkdf2${PBKDF2_ROUNDS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _kind, rounds, salt_hex, digest_hex = stored.split("$", 3)
        digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), int(rounds))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(digest.hex(), digest_hex)


def _username(value: str) -> str:
    name = value.strip()
    if not PROFILE_RE.fullmatch(name) or len(name) < 3:
        raise ValueError("用户名用 3 位以上字母、数字、点、下划线或减号")
    return name


def _password(value: str) -> None:
    if len(value) < 8:
        raise ValueError("密码至少 8 位")


def _workspace(value: str) -> str:
    name = value.strip()
    if name in {".", ".."} or not PROFILE_RE.fullmatch(name):
        raise ValueError("团队名用字母、数字、点、下划线或减号")
    return name


def _person(value: str) -> str:
    name = value.strip()
    if not name or len(name) > 80 or any(ord(char) < 32 for char in name):
        raise ValueError("名称不能为空，且不超过 80 个字符")
    return name


def _opt_text(value: str, limit: int = 80) -> str:
    text = str(value or "").strip()
    if any(ord(char) < 32 for char in text):
        raise ValueError("内容包含非法控制字符")
    return text[:limit]


def _device_type(value: str) -> str:
    text = str(value or "").strip().lower()
    if not text:
        return ""
    return text if text in DEVICE_TYPES else "unknown"
