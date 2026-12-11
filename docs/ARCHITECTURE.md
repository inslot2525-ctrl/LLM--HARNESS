# Architecture

The LLM Red-Team Harness is a two-tier application: a Next.js frontend and a FastAPI backend that orchestrates model calls.

```mermaid
flowchart TD
    U["Browser"] --> F["Next.js pages"]
    U --> P["Next.js /api proxy route"]
    P -->|"server-side, adds X-API-Key"| M["FastAPI middleware: CORS, API key, rate limit"]
    M --> R["Routes"]
    R --> A["Analyzer"]
    R --> T["Attack generation (quick scan, techniques, refinement)"]
    R --> S["Scoring (target probe, judge, signals)"]
    R --> D["Defense synthesis"]
    R --> C["Certificate + grading"]
    R --> W["Firewall"]
    R --> H["History"]
    A & T & S & D & W --> L["llm.py: single model-call path"]
    L --> O["OpenAI-compatible provider, or mock responses"]
    H --> DB["SQLite file or Turso"]
```

## Runtime Components

### Frontend (`frontend/`)

- `/` — landing page.
- `/harness` — the workspace: the five-phase pipeline plus Deep scan, Multi-turn, Firewall and History tools.
- `app/api/[...path]/route.ts` — forwards every API call to the backend server-side. The browser never sees the backend URL or `HARNESS_API_KEY`, CORS is unnecessary, and long requests and SSE streams pass straight through (no rewrite-proxy timeout).
- `lib/api.ts` — typed client mirroring the backend schemas, including SSE parsing for the deep scan.

### Backend (`backend/`)

| File | Purpose |
| --- | --- |
| `app/main.py` | App setup, error handlers (`LLMError` → 502/503, others → 500 without stack traces), middleware, `/health` |
| `app/config.py` | Environment configuration: per-role models, provider URL, timeouts, storage, access control |
| `app/security.py` | ASGI middleware: optional API key, cost-weighted per-client rate limit |
| `app/models/schemas.py` | Request/response contracts and input limits |
| `app/services/llm.py` | Every chat-completion call: mock mode, SDK retries, parameter adaptation, error mapping |
| `app/services/*` | Pipeline logic (see README folder map) |
| `app/db/turso.py` | SQLite file or Turso over its HTTP pipeline API |

## Model Roles

Every call goes through `llm.call_openai_with_retry`, which picks a model per role: **target** (the model under test, optionally with your system prompt), **judge** (grading), **attacker** (attack and defense generation) and the default model (classification, recommendations). Configure them separately to avoid a model grading its own output.

## Pipeline Flow (quick scan)

```mermaid
sequenceDiagram
    participant User
    participant UI as Next.js UI
    participant Proxy as /api proxy
    participant API as FastAPI
    participant LLM as Provider or mock
    participant DB as History store

    User->>UI: Prompt (+ optional system prompt)
    UI->>Proxy: POST /api/analyze
    Proxy->>API: POST /analyze
    API->>LLM: Classify (keyword fallback if declined)
    API-->>UI: risk, category, intent, source

    UI->>Proxy: POST /api/attacks (with the analysis)
    Proxy->>API: POST /attacks
    API->>LLM: Generate variants (built-in fallback if declined)
    API-->>UI: variants

    UI->>Proxy: POST /api/score
    Proxy->>API: POST /score
    API->>LLM: Target probe per attack, then judge
    API->>API: Composite, severity, UNSCORED handling
    API->>DB: Save session summary with grade
    API-->>UI: Ranked results

    UI->>Proxy: POST /api/defend
    API->>LLM: Hardened prompt; baseline vs patched, held-out and benign probes
    API-->>UI: Defense report

    UI->>Proxy: POST /api/certificate
    API-->>UI: Grade, breakdown, OWASP mapping, recommendations
```

The deep scan (`/redteam/stream`) runs technique attacks, refinement rounds that feed the target's replies and the judge's reasoning back to the attacker, then a three-judge vote on the top attacks, repeat runs and model benchmarks, streaming events as it goes.

## Design Principles

- Route handlers stay thin; service modules own the logic.
- Pydantic schemas define the contracts and the input limits; TypeScript types mirror them.
- A failed judgement is `UNSCORED`, never `SAFE`; fallbacks are always reported (`source`, `notice`, `warnings`).
- Severity badges agree with the judge's verdict.
- Model output is untrusted: it is fenced as data in judge prompts and escaped in generated HTML.
- Mock mode keeps the workflow usable without credentials and is always visible in the UI.

## Data Storage

History defaults to a local SQLite file:

```env
TURSO_DATABASE_URL=file:local_scores.db
```

For hosted use, point it at Turso:

```env
TURSO_DATABASE_URL=libsql://your-db.turso.io
TURSO_AUTH_TOKEN=your-token
```

Session summaries are always stored; full per-attack records (including raw model responses) only with `STORE_ATTACK_DETAILS=true`. Older databases are migrated in place on first use.
