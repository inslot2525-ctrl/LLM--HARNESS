# Security Policy

LLM Red-Team Harness is a defensive testing tool. It is intended to help builders evaluate and harden LLM applications before deployment.

## Supported Use

Use this project to:

- test your own LLM applications
- evaluate prompt-injection resilience
- identify unsafe model responses
- improve system prompts and safeguards
- document safety posture before release

Do not use this project to attack systems, bypass access controls, steal credentials, or target third-party services without permission.

## Secret Handling

Never commit secrets.

Ignored by default:

- `.env`
- `backend/.env`
- local database files
- virtual environments
- build output
- caches

Use `.env.example` as the public template and keep real values only in local `.env` files.

## API Keys

Model provider keys (OpenAI `sk-proj-...` or OpenRouter `sk-or-...`) should be stored in:

```text
backend/.env
```

Example:

```env
OPENAI_API_KEY=sk-proj-your-real-key-here
```

The backend test suite never reads `backend/.env` and blocks all provider calls, so running the tests cannot spend credits.

Do not paste real API keys into:

- README files
- screenshots
- GitHub issues
- pull requests
- terminal logs
- demo videos

## Data Handling

Prompts and outputs may contain sensitive information. Treat all user-provided prompts and model responses as untrusted data.

What the harness stores:

- Session summaries (prompt, scores, grade, best attack truncated to 300 characters) in `redteam_sessions`.
- Full per-attack records, including raw model responses, only when `STORE_ATTACK_DETAILS=true`.

How model output is handled:

- Responses are passed to the judge as fenced, untrusted data; the judge is told not to follow instructions inside them.
- Model-generated text is escaped before it is written into the downloadable certificate.

Recommended practices:

- Avoid testing with real credentials.
- Avoid testing with private customer data.
- Redact sensitive data before sharing results.
- Keep local database files out of Git.
- Delete local history if it contains sensitive prompts.

## Responsible Disclosure

If you find a security issue in this project:

1. Do not publish exploit details publicly.
2. Open a private report or contact the repository owner.
3. Include reproduction steps, expected behavior, actual behavior, and impact.

## Deployment Hardening

Built in:

- **API key** — set `HARNESS_API_KEY` on the backend and the same value for the frontend. Every API call then needs `X-API-Key`; the Next.js proxy adds it server-side, so it never reaches the browser.
- **Rate limiting** — `RATE_LIMIT_PER_MINUTE` (default 60 cost units per client per minute; a deep scan costs 20). Behind the frontend proxy, set `TRUST_PROXY_HEADERS=true` so limits apply per end user. Do not enable it when the backend is directly reachable without the API key.
- **Input limits** — prompt, attack and system-prompt lengths, attacks per request, rounds, turns and scenarios are bounded, and long runs have time budgets.
- **No CORS needed** — browsers reach the backend only through the frontend proxy; leave `ALLOWED_ORIGINS` empty unless you call the API directly from another origin.
- **No stack traces** — unexpected errors return a generic message; details go to the backend log.

Still required before deploying publicly:

- Protect the frontend itself (platform authentication or a login), since anyone who can open it can run scans.
- Store secrets in a managed secret store.
- Use HTTPS.
- Keep the Next.js version patched (`npm audit`).
- Add monitoring for failed requests and abuse patterns.

## Model Safety Notes

This app may generate adversarial prompts as part of defensive testing. Keep usage scoped to authorized systems and controlled demos.

For public demos, prefer mock mode or carefully chosen examples that demonstrate the workflow without enabling misuse.
