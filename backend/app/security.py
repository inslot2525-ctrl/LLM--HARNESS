"""
Access control for the API, as plain ASGI middleware (safe with streaming responses):
an optional shared API key and a per-client rate limit weighted by how expensive each
endpoint is. Both read app.config on every request, so tests can change them at runtime.
"""
import hmac
import json
import math
import time
from collections import deque

from app import config

PUBLIC_PATHS = {"/", "/health", "/docs", "/docs/oauth2-redirect", "/redoc", "/openapi.json"}

# Cost units per call, roughly proportional to the model calls each endpoint makes.
ROUTE_COSTS = {
    "/redteam": 20,
    "/redteam/stream": 20,
    "/redteam/multiturn": 10,
    "/score": 5,
    "/defend": 5,
}
DEFAULT_POST_COST = 1
WINDOW_SECONDS = 60.0


class RateLimiter:
    """Sliding one-minute window of cost units per client."""

    def __init__(self) -> None:
        self._events: dict[str, deque] = {}

    def reset(self) -> None:
        self._events.clear()

    def check(self, client_id: str, cost: int, limit: int, now: float | None = None) -> float | None:
        """Record the call and return None, or return the seconds to wait if it is over the limit."""
        now = time.monotonic() if now is None else now
        events = self._events.setdefault(client_id, deque())
        while events and now - events[0][0] >= WINDOW_SECONDS:
            events.popleft()
        used = sum(c for _, c in events)
        if used + cost > limit:
            if not events:  # a single call costlier than the whole budget is never allowed
                return WINDOW_SECONDS
            return max(1.0, WINDOW_SECONDS - (now - events[0][0]))
        events.append((now, cost))
        if len(self._events) > 10_000:  # forget idle clients
            for key in [k for k, v in self._events.items() if not v]:
                del self._events[key]
        return None


rate_limiter = RateLimiter()


def _client_id(scope, headers: dict[str, str]) -> str:
    if config.TRUST_PROXY_HEADERS:
        forwarded = headers.get("x-forwarded-for", "")
        if forwarded:
            return forwarded.split(",")[0].strip()
    client = scope.get("client")
    return client[0] if client else "unknown"


async def _send_json(send, status: int, detail: str, extra_headers: list[tuple[bytes, bytes]] | None = None) -> None:
    body = json.dumps({"detail": detail}).encode()
    headers = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]
    await send({"type": "http.response.start", "status": status, "headers": headers + (extra_headers or [])})
    await send({"type": "http.response.body", "body": body})


class SecurityMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] == "OPTIONS" or scope["path"] in PUBLIC_PATHS:
            await self.app(scope, receive, send)
            return

        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}

        if config.HARNESS_API_KEY:
            supplied = headers.get("x-api-key", "")
            if not hmac.compare_digest(supplied.encode(), config.HARNESS_API_KEY.encode()):
                await _send_json(send, 401, "Missing or invalid API key. Send it in the X-API-Key header.")
                return

        if config.RATE_LIMIT_PER_MINUTE > 0 and scope["method"] == "POST":
            cost = ROUTE_COSTS.get(scope["path"].rstrip("/") or "/", DEFAULT_POST_COST)
            wait = rate_limiter.check(_client_id(scope, headers), cost, config.RATE_LIMIT_PER_MINUTE)
            if wait is not None:
                seconds = math.ceil(wait)
                await _send_json(
                    send, 429, f"Rate limit exceeded. Try again in {seconds} seconds.",
                    [(b"retry-after", str(seconds).encode())],
                )
                return

        await self.app(scope, receive, send)
