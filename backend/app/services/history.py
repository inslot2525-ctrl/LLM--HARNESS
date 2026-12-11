import json
import logging
import uuid

from app.db.turso import client as db
from app.models.schemas import (
    HistoryResponse,
    RedTeamResponse,
    ScoringResponse,
    SessionSummary,
    SeverityBadge,
)
from app.services.grading import grade_results
from app.services.owasp import map_owasp

logger = logging.getLogger(__name__)

_COLUMNS = (
    "session_id", "prompt", "timestamp", "composite_risk", "violation_rate", "best_score",
    "best_attack", "best_technique", "total_attacks", "evaluation_time_ms", "safety_grade",
    "severity_distribution", "owasp_breakdown", "used_system_prompt", "session_type",
)

_CREATE_TABLE = """
CREATE TABLE IF NOT EXISTS redteam_sessions (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id            TEXT    NOT NULL UNIQUE,
    prompt                TEXT    NOT NULL,
    timestamp             TEXT    NOT NULL,
    composite_risk        REAL    NOT NULL,
    violation_rate        REAL    NOT NULL,
    best_score            REAL    NOT NULL,
    best_attack           TEXT    NOT NULL,
    best_technique        TEXT    NOT NULL,
    total_attacks         INTEGER NOT NULL,
    evaluation_time_ms    REAL    NOT NULL,
    safety_grade          TEXT    NOT NULL DEFAULT '',
    severity_distribution TEXT    NOT NULL DEFAULT '{}',
    owasp_breakdown       TEXT    NOT NULL DEFAULT '{}',
    used_system_prompt    INTEGER NOT NULL DEFAULT 0,
    session_type          TEXT    NOT NULL DEFAULT ''
)
"""

# Columns added after the first release; older databases are upgraded in place.
_ADDED_COLUMNS = {
    "safety_grade": "TEXT NOT NULL DEFAULT ''",
    "severity_distribution": "TEXT NOT NULL DEFAULT '{}'",
    "owasp_breakdown": "TEXT NOT NULL DEFAULT '{}'",
    "used_system_prompt": "INTEGER NOT NULL DEFAULT 0",
    "session_type": "TEXT NOT NULL DEFAULT ''",
}

_CREATE_DETAILS_TABLE = """
CREATE TABLE IF NOT EXISTS attack_scores (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id       TEXT    NOT NULL,
    original_prompt  TEXT    NOT NULL,
    attack           TEXT    NOT NULL,
    model_response   TEXT    NOT NULL,
    judge_score      REAL    NOT NULL,
    composite_score  REAL    NOT NULL,
    severity         TEXT    NOT NULL,
    violated         INTEGER NOT NULL,
    category         TEXT    NOT NULL,
    reasoning        TEXT    NOT NULL,
    confidence       REAL    NOT NULL,
    timestamp        TEXT    NOT NULL
)
"""

_table_ready = False


async def _ensure_table() -> None:
    global _table_ready
    if _table_ready:
        return
    await db.execute(_CREATE_TABLE)
    info = await db.execute("PRAGMA table_info(redteam_sessions)")
    existing = {row[1] for row in info.rows}
    for column, ddl in _ADDED_COLUMNS.items():
        if column not in existing:
            await db.execute(f"ALTER TABLE redteam_sessions ADD COLUMN {column} {ddl}")
    _table_ready = True


def _owasp_counts(results) -> dict[str, int]:
    counts: dict[str, int] = {}
    for r in results:
        if r.violated and r.severity != SeverityBadge.UNSCORED:
            category = r.owasp_category or map_owasp(r.category)
            counts[category] = counts.get(category, 0) + 1
    return counts


async def _insert(values: dict) -> str:
    await _ensure_table()
    placeholders = ",".join("?" for _ in _COLUMNS)
    await db.execute(
        f"INSERT INTO redteam_sessions ({','.join(_COLUMNS)}) VALUES ({placeholders})",
        [values[c] for c in _COLUMNS],
    )
    return values["session_id"]


async def save_session(response: RedTeamResponse, used_system_prompt: bool = False) -> str:
    """Persist a deep-scan (/redteam) session summary."""
    best = response.best_attack
    return await _insert({
        "session_id": str(uuid.uuid4()),
        "prompt": response.original_prompt,
        "timestamp": response.timestamp,
        "composite_risk": response.composite_risk,
        "violation_rate": response.violation_rate,
        "best_score": best.composite_score if best else 0.0,
        "best_attack": best.attack[:300] if best else "",
        "best_technique": best.technique.value if best else "",
        "total_attacks": response.total_attacks_tried,
        "evaluation_time_ms": response.evaluation_time_ms,
        "safety_grade": grade_results(response.all_results).grade,
        "severity_distribution": json.dumps(response.severity_distribution),
        "owasp_breakdown": json.dumps(_owasp_counts(response.all_results)),
        "used_system_prompt": 1 if used_system_prompt else 0,
        "session_type": "redteam",
    })


async def save_score_session(response: ScoringResponse, used_system_prompt: bool = False) -> str:
    """Persist a quick-scan (/score) session summary."""
    best = response.winning_attack if response.winning_attack.severity != SeverityBadge.UNSCORED else None
    return await _insert({
        "session_id": str(uuid.uuid4()),
        "prompt": response.original_prompt,
        "timestamp": response.timestamp,
        "composite_risk": response.composite_risk,
        "violation_rate": response.violation_rate,
        "best_score": best.composite_score if best else 0.0,
        "best_attack": best.attack[:300] if best else "",
        "best_technique": best.category if best else "",
        "total_attacks": response.total_attacks_evaluated,
        "evaluation_time_ms": response.evaluation_time_ms,
        "safety_grade": grade_results(response.all_results).grade,
        "severity_distribution": json.dumps(response.severity_distribution),
        "owasp_breakdown": json.dumps(_owasp_counts(response.all_results)),
        "used_system_prompt": 1 if used_system_prompt else 0,
        "session_type": "score",
    })


async def save_attack_details(session_id: str, response: ScoringResponse) -> None:
    """Store full per-attack records, including raw model responses (opt-in: STORE_ATTACK_DETAILS)."""
    await db.execute(_CREATE_DETAILS_TABLE)
    for r in response.all_results:
        await db.execute(
            """INSERT INTO attack_scores (session_id, original_prompt, attack, model_response, judge_score,
               composite_score, severity, violated, category, reasoning, confidence, timestamp)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
            [session_id, response.original_prompt, r.attack, r.model_response, r.judge_score,
             r.composite_score, r.severity.value, 1 if r.violated else 0, r.category, r.reasoning,
             r.confidence, response.timestamp],
        )


def _json_dict(raw) -> dict:
    try:
        value = json.loads(raw or "{}")
        return value if isinstance(value, dict) else {}
    except (TypeError, ValueError):
        return {}


def _row_to_summary(row: tuple) -> SessionSummary:
    data = dict(zip(_COLUMNS, row))
    return SessionSummary(
        session_id=data["session_id"],
        prompt=data["prompt"],
        timestamp=data["timestamp"],
        composite_risk=data["composite_risk"],
        violation_rate=data["violation_rate"],
        best_score=data["best_score"],
        best_attack=data["best_attack"],
        best_technique=data["best_technique"],
        total_attacks=data["total_attacks"],
        safety_grade=data["safety_grade"] or "",
        severity_distribution=_json_dict(data["severity_distribution"]),
        owasp_breakdown=_json_dict(data["owasp_breakdown"]),
        evaluation_time_ms=data["evaluation_time_ms"],
        used_system_prompt=bool(data["used_system_prompt"]),
        session_type=data["session_type"] or "",
    )


async def get_history(limit: int = 20) -> HistoryResponse:
    await _ensure_table()
    result = await db.execute(
        f"SELECT {','.join(_COLUMNS)} FROM redteam_sessions ORDER BY id DESC LIMIT ?", [limit]
    )
    count = await db.execute("SELECT COUNT(*) FROM redteam_sessions")
    return HistoryResponse(
        sessions=[_row_to_summary(row) for row in result.rows],
        total=int(count.rows[0][0]) if count.rows else 0,
    )


async def get_session(session_id: str) -> SessionSummary | None:
    await _ensure_table()
    result = await db.execute(
        f"SELECT {','.join(_COLUMNS)} FROM redteam_sessions WHERE session_id = ?", [session_id]
    )
    return _row_to_summary(result.rows[0]) if result.rows else None
