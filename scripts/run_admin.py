"""启动 LinkeeMem 管理平台。默认只监听本机 8780。"""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from linkee_admin.app import AdminApp, serve
from linkee_admin.store import Store


def main() -> None:
    data = Path(os.environ.get("LINKEE_ADMIN_DATA", ROOT / "data")).expanduser()
    host = os.environ.get("LINKEE_ADMIN_HOST", "127.0.0.1").strip() or "127.0.0.1"
    port = int(os.environ.get("LINKEE_ADMIN_PORT", "8780"))
    serve(AdminApp(Store(data / "admin.sqlite"), data / "keys"), host, port)


if __name__ == "__main__":
    main()
