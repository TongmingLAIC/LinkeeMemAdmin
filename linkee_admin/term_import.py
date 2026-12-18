"""从用户选中的 UTF-8 CSV 或 Excel 工作簿读取术语，不执行公式。"""
from __future__ import annotations

import base64
import csv
import io
import re
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

COLUMNS = ("术语", "别名", "类型", "英文名", "释义", "项目")


def _worksheet(raw: bytes) -> list[list[str]]:
    with ZipFile(io.BytesIO(raw)) as book:
        if sum(item.file_size for item in book.infolist()) > 16 * 1024 * 1024:
            raise ValueError("工作簿解压后超过 16 MB，请分批导入")
        def xml(path: str) -> ElementTree.Element:
            blob = book.read(path)
            if b"<!DOCTYPE" in blob or b"<!ENTITY" in blob:
                raise ValueError("请使用标准 Excel 文件")
            return ElementTree.fromstring(blob)
        shared = []
        if "xl/sharedStrings.xml" in book.namelist():
            shared = ["".join(item.itertext()) for item in xml("xl/sharedStrings.xml")]
        sheets = sorted(key for key in book.namelist() if re.fullmatch(r"xl/worksheets/sheet[0-9]+\.xml", key))
        if not sheets:
            raise ValueError("没有找到可读取的工作表")
        rows = []
        for line in xml(sheets[0]).iterfind(".//{*}row"):
            fields = [""] * len(COLUMNS)
            for cell in line.findall("{*}c"):
                address = re.fullmatch("([A-F])[0-9]+", cell.get("r", ""))
                if not address:
                    continue
                value = cell.findtext("{*}v", "")
                if cell.get("t") == "s":
                    value = shared[int(value)]
                elif cell.get("t") == "inlineStr":
                    value = "".join(cell.itertext())
                fields[ord(address[1]) - 65] = value
            rows.append(fields)
        return rows


def read_terms(name: str, encoded: str) -> list[dict[str, str]]:
    try:
        raw = base64.b64decode(encoded, validate=True)
        if name.lower().endswith(".xlsx"):
            rows = _worksheet(raw)
        elif name.lower().endswith(".csv"):
            rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))
        else:
            raise ValueError("请选择 .xlsx 或 UTF-8 CSV")
    except (BadZipFile, ElementTree.ParseError, IndexError, csv.Error, UnicodeError, RuntimeError) as exc:
        raise ValueError("无法解析文件，请检查工作表或 CSV 编码") from exc
    if not rows or not rows[0] or rows[0][0].strip() != "术语":
        raise ValueError("请用“术语”作为首列表头")
    keys = [field.strip() for field in rows[0]]
    return [{key: value.strip() for key, value in zip(keys, row) if key in COLUMNS}
            for row in rows[1:] if any(value.strip() for value in row)]
