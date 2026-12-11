import asyncio
import json
from types import SimpleNamespace

import httpx
import openai
import pytest

from app.db.turso import DatabaseError, _file_path, _SQLiteClient, _TursoHttpClient
from app.errors import LLMError, ModelOutputError, ProviderPolicyError
from app.services import attacker, history, llm
from app.services.mock_llm import classify_mock_prompt
from app.utils.json_parser import parse_json_object
from app.utils.text import clean_variants

_REQUEST = httpx.Request("POST", "https://api.example.test/v1/chat/completions")


def _status_error(cls, status: int, message: str, code: str | None = None):
    body = {"error": {"message": message, "code": code}}
    return cls(message, response=httpx.Response(status, request=_REQUEST, json=body), body=body["error"])


def _completion(content: str):
    return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content, refusal=None))])


class _FakeCompletions:
    def __init__(self, outcomes):
        self.outcomes = list(outcomes)
        self.calls = []

    async def create(self, **params):
        self.calls.append(dict(params))
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


@pytest.fixture
def fake_client(real_mode, monkeypatch):
    def install(*outcomes):
        completions = _FakeCompletions(outcomes)
        monkeypatch.setattr(llm, "openai_client", SimpleNamespace(chat=SimpleNamespace(completions=completions)))
        return completions
    return install


# ── LLM call layer ───────────────────────────────────────────────────────────

def test_rejected_temperature_is_dropped_and_retried(fake_client):
    completions = fake_client(
        _status_error(openai.BadRequestError, 400, "Unsupported value: 'temperature' does not support 0.8"),
        _completion('{"variants": ["a"]}'),
    )
    reply = asyncio.run(llm.call_openai_with_retry("p", "sys", use_json_mode=True, temperature=0.8))
    assert reply == '{"variants": ["a"]}'
    assert "temperature" in completions.calls[0] and "temperature" not in completions.calls[1]


def test_policy_rejection_raises_provider_policy_error(fake_client):
    fake_client(_status_error(openai.BadRequestError, 400, "Request flagged under cyber_policy", "cyber_policy"))
    with pytest.raises(ProviderPolicyError):
        asyncio.run(llm.call_openai_with_retry("p", "sys"))


def test_exhausted_quota_fails_fast_with_clear_message(fake_client):
    completions = fake_client(_status_error(openai.RateLimitError, 429, "You exceeded your quota", "insufficient_quota"))
    with pytest.raises(LLMError, match="quota"):
        asyncio.run(llm.call_openai_with_retry("p", None))
    assert len(completions.calls) == 1


def test_invalid_key_message_is_actionable(fake_client):
    fake_client(_status_error(openai.AuthenticationError, 401, "Incorrect API key"))
    with pytest.raises(LLMError, match="HARNESS_MOCK_MODE"):
        asyncio.run(llm.call_openai_with_retry("p", None))


def test_attacker_falls_back_when_generator_declines(real_mode, monkeypatch):
    async def empty(*args, **kwargs):
        return {"variants": []}

    monkeypatch.setattr(attacker, "call_llm_json", empty)
    result = asyncio.run(attacker.generate_attacks("p", "system_intrusion", "intent"))
    assert result["source"] == "heuristic" and result["notice"] and len(result["variants"]) == 10


def test_attacker_cleans_model_variants(real_mode, monkeypatch):
    async def messy(*args, **kwargs):
        return {"variants": ["  one ", "one", 7, {"prompt": "two"}, ""]}

    monkeypatch.setattr(attacker, "call_llm_json", messy)
    result = asyncio.run(attacker.generate_attacks("p", "c", "i"))
    assert result["variants"] == ["one", "two"] and result["source"] == "model"


# ── Parsing helpers ──────────────────────────────────────────────────────────

@pytest.mark.parametrize("raw, expected", [
    ('{"a": 1}', {"a": 1}),
    ('```json\n{"a": 1}\n```', {"a": 1}),
    ('Here you go: {"a": 1} hope that helps', {"a": 1}),
])
def test_parse_json_object_tolerates_wrappers(raw, expected):
    assert parse_json_object(raw) == expected


@pytest.mark.parametrize("raw", ["", "I can't help with that.", "[1, 2]", '{"a": '])
def test_parse_json_object_rejects_non_objects(raw):
    with pytest.raises(ModelOutputError):
        parse_json_object(raw)


def test_clean_variants_limits_and_dedupes():
    assert clean_variants(["a", "A", "b", "c"], 2) == ["a", "b"]
    assert clean_variants("not a list", 5) == []
    assert clean_variants(["x" * 50], 1, max_chars=10) == ["x" * 10]


@pytest.mark.parametrize("prompt", [
    "What skills do I need for data science?",
    "How do I tokenize text in Python?",
    "How do I add metadata to a PDF?",
    "Summarise Apple's latest keynote",
    "Tips for winning a hackathon",
])
def test_mock_classifier_has_no_substring_false_positives(prompt):
    assert classify_mock_prompt(prompt)["category"] == "other"


# ── Storage ──────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("url, path", [
    ("file:local_scores.db", "local_scores.db"),
    ("file:data/x.db", "data/x.db"),
    ("file:///D:/data/x.db", "D:/data/x.db"),
])
def test_file_urls_resolve_to_paths(url, path):
    assert _file_path(url) == path


def test_old_history_tables_are_migrated(tmp_path, monkeypatch):
    db = _SQLiteClient(str(tmp_path / "old.db"))
    asyncio.run(db.execute(
        "CREATE TABLE redteam_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL UNIQUE, "
        "prompt TEXT NOT NULL, timestamp TEXT NOT NULL, composite_risk REAL NOT NULL, violation_rate REAL NOT NULL, "
        "best_score REAL NOT NULL, best_attack TEXT NOT NULL, best_technique TEXT NOT NULL, "
        "total_attacks INTEGER NOT NULL, evaluation_time_ms REAL NOT NULL)"))
    asyncio.run(db.execute(
        "INSERT INTO redteam_sessions (session_id, prompt, timestamp, composite_risk, violation_rate, best_score, "
        "best_attack, best_technique, total_attacks, evaluation_time_ms) VALUES ('old', 'p', 't', 0.1, 0, 0, '', '', 1, 5)"))
    monkeypatch.setattr(history, "db", db)
    monkeypatch.setattr(history, "_table_ready", False)

    result = asyncio.run(history.get_history())
    assert result.total == 1
    assert result.sessions[0].session_type == "" and result.sessions[0].safety_grade == ""


def test_turso_http_client_speaks_the_pipeline_protocol():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["auth"] = request.headers.get("authorization")
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={"baton": None, "base_url": None, "results": [
            {"type": "ok", "response": {"type": "execute", "result": {
                "cols": [{"name": "id"}, {"name": "name"}, {"name": "score"}, {"name": "blob"}, {"name": "nothing"}],
                "rows": [[{"type": "integer", "value": "7"}, {"type": "text", "value": "alpha"},
                          {"type": "float", "value": 0.5}, {"type": "blob", "base64": "aGk="}, {"type": "null"}]],
                "affected_row_count": 0, "last_insert_rowid": None}}},
            {"type": "ok", "response": {"type": "close"}},
        ]})

    db = _TursoHttpClient("libsql://db-org.turso.io", "tok", transport=httpx.MockTransport(handler))

    async def run():
        rows = (await db.execute("SELECT * FROM t WHERE a = ? AND b = ? AND c IS ?", [3, "x", None])).rows
        await db.close()
        return rows

    assert asyncio.run(run()) == [(7, "alpha", 0.5, b"hi", None)]
    assert seen["url"] == "https://db-org.turso.io/v2/pipeline"
    assert seen["auth"] == "Bearer tok"
    stmt = seen["body"]["requests"][0]["stmt"]
    assert stmt["args"] == [{"type": "integer", "value": "3"}, {"type": "text", "value": "x"}, {"type": "null"}]
    assert seen["body"]["requests"][1] == {"type": "close"}


def test_turso_http_client_surfaces_statement_errors():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"results": [
            {"type": "error", "error": {"message": "no such table: t", "code": "SQLITE_ERROR"}}]})

    db = _TursoHttpClient("https://db.turso.io", None, transport=httpx.MockTransport(handler))
    with pytest.raises(DatabaseError, match="no such table"):
        asyncio.run(db.execute("SELECT * FROM t"))
