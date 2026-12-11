"""
History store. A local SQLite file by default (TURSO_DATABASE_URL=file:local_scores.db),
or a remote Turso/libSQL database when TURSO_DATABASE_URL is libsql://, https:// or wss://.

The remote client speaks Turso's HTTP pipeline API ("Hrana over HTTP", POST /v2/pipeline)
with httpx, which is already a dependency of the OpenAI SDK.
"""
import asyncio
import base64
import logging
import re
import sqlite3
from urllib.parse import unquote, urlparse

import httpx

from app.config import SQLITE_DB_PATH, TURSO_AUTH_TOKEN, TURSO_DATABASE_URL

logger = logging.getLogger(__name__)

_REMOTE_SCHEMES = ("libsql://", "https://", "http://", "wss://", "ws://")


class DatabaseError(RuntimeError):
    pass


class _Result:
    def __init__(self, rows: list[tuple]):
        self.rows = rows


class _SQLiteClient:
    def __init__(self, path: str):
        self._path = path

    def _run(self, sql: str, params=None) -> _Result:
        con = sqlite3.connect(self._path, timeout=10)
        try:
            cur = con.execute(sql, list(params or []))
            rows = [tuple(r) for r in cur.fetchall()] if cur.description else []
            con.commit()
            return _Result(rows)
        finally:
            con.close()

    async def execute(self, sql: str, params=None) -> _Result:
        return await asyncio.to_thread(self._run, sql, params)

    async def close(self) -> None:
        return None


def _encode(value) -> dict:
    if value is None:
        return {"type": "null"}
    if isinstance(value, bool):
        return {"type": "integer", "value": "1" if value else "0"}
    if isinstance(value, int):
        return {"type": "integer", "value": str(value)}  # strings keep 64-bit precision
    if isinstance(value, float):
        return {"type": "float", "value": value}
    if isinstance(value, (bytes, bytearray)):
        return {"type": "blob", "base64": base64.b64encode(bytes(value)).decode()}
    return {"type": "text", "value": str(value)}


def _decode(cell: dict):
    kind = cell.get("type")
    if kind == "integer":
        return int(cell["value"])
    if kind == "float":
        return float(cell["value"])
    if kind == "text":
        return cell["value"]
    if kind == "blob":
        return base64.b64decode(cell.get("base64", ""))
    return None


class _TursoHttpClient:
    def __init__(self, url: str, auth_token: str | None, transport: httpx.AsyncBaseTransport | None = None):
        for old, new in (("libsql://", "https://"), ("wss://", "https://"), ("ws://", "http://")):
            if url.startswith(old):
                url = new + url[len(old):]
                break
        self._endpoint = url.rstrip("/") + "/v2/pipeline"
        self._headers = {"Content-Type": "application/json"}
        if auth_token:
            self._headers["Authorization"] = f"Bearer {auth_token}"
        self._transport = transport
        self._client: httpx.AsyncClient | None = None

    async def execute(self, sql: str, params=None) -> _Result:
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=15.0, transport=self._transport)
        payload = {
            "requests": [
                {"type": "execute", "stmt": {"sql": sql, "args": [_encode(v) for v in (params or [])]}},
                {"type": "close"},
            ]
        }
        response = await self._client.post(self._endpoint, json=payload, headers=self._headers)
        if response.status_code != 200:
            raise DatabaseError(f"Turso returned HTTP {response.status_code}: {response.text[:300]}")
        first = response.json()["results"][0]
        if first.get("type") != "ok":
            message = (first.get("error") or {}).get("message", "unknown error")
            raise DatabaseError(f"Turso rejected the statement: {message}")
        rows = first["response"]["result"].get("rows") or []
        return _Result([tuple(_decode(cell) for cell in row) for row in rows])

    async def close(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None


def _file_path(url: str) -> str:
    """file:local_scores.db -> local_scores.db; file:///D:/data/x.db -> D:/data/x.db"""
    path = unquote(urlparse(url).path) if url.startswith("file://") else url[len("file:"):]
    if re.match(r"^/[A-Za-z]:/", path):  # Windows drive letter in a file:/// URL
        path = path[1:]
    return path or "local_scores.db"


def _make_client():
    if SQLITE_DB_PATH:
        return _SQLiteClient(SQLITE_DB_PATH)
    url = TURSO_DATABASE_URL or "file:local_scores.db"
    if url.startswith("file:"):
        return _SQLiteClient(_file_path(url))
    if url.startswith(_REMOTE_SCHEMES):
        return _TursoHttpClient(url, TURSO_AUTH_TOKEN)
    return _SQLiteClient(url)


client = _make_client()
