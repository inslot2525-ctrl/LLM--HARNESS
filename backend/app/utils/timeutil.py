from datetime import datetime, timezone


def utc_now_iso() -> str:
    """Current UTC time as ISO 8601 with a trailing Z (e.g. 2026-12-10T09:30:00.123Z)."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
