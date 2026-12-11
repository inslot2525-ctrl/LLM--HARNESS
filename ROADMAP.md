# Roadmap

This roadmap lists practical improvements that would make the LLM Red-Team Harness stronger for real teams and future hackathon judging.

## Done

- Scoring that can reach every severity band, badges that agree with the judge, and `UNSCORED` instead of silently safe results.
- Grades driven by the violation rate, with caps for critical and high-severity breaks.
- Test your own system prompt in every scan; deep scan and multi-turn attacks available in the UI.
- Defense re-testing on the judge scale, with held-out attacks and an over-refusal check.
- Route-level pytest suite with deterministic mock fixtures; CI for backend tests and frontend lint/build.
- Optional API key, per-client rate limiting, input limits and time budgets.
- Turso support and in-place history migrations.
- Server-side frontend proxy (no CORS, no browser-visible secrets).

## Now

- Keep README, SDLC, API docs, and demo script aligned with the actual app.
- Add screenshots to `assets/screenshots/`.

## Next

### Product

- Add downloadable JSON reports for completed runs.
- Add PDF export for safety certificates.
- Save named target profiles (system prompts) for repeat testing.
- Add saved prompt sets for repeatable evaluations.
- Add comparison mode between two system prompts.

### Evaluation

- Add Playwright tests for the full `/harness` workflow.
- Add regression suites of known risky prompts with expected outcomes.
- Add configurable scoring weights in the UI.
- Calibrate the embedding drift threshold per embedding model.

### Security

- Add user authentication for the frontend before sharing with teams.
- Add prompt/output redaction options for sensitive data.
- Add a clear public responsible-use notice in the UI.

### Infrastructure

- Add deployment instructions for common hosts.
- Add Dockerfile and docker-compose setup.
- Add CI artifacts for test results.

## Later

- Multi-model side-by-side benchmark dashboard.
- Team workspaces and shared red-team sessions.
- Scheduled safety regression checks.
- Integration with issue trackers for discovered failures.
- Custom policy packs for organization-specific risk categories.
- Support for uploaded system prompts and policy documents.

## Success Criteria

The project is moving in the right direction when:

- A judge can understand it in under one minute.
- A developer can run it locally in under five minutes.
- The app can complete the full Analyze -> Attack -> Score -> Defend -> Certify workflow.
- Every risky result gives a clear next action.
- Docs stay accurate as the code changes.
