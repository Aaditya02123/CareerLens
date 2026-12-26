# CareerLens development guide

CareerLens is a B.Tech career intelligence project. Read [setup](README.md), [architecture](docs/architecture.md), [implementation status](docs/implementation-status.md) and the [route inventory](docs/api-inventory.md) before changing the affected flow. Requirements describe intent. Confirm current behavior against source and tests.

## Working architecture

- `frontend/` is the active Vite, React and JavaScript application. Follow existing workspace components, CSS tokens, Tailwind styles, keyboard behavior and light/dark themes. Keep HTTP clients in `src/services/api`.
- `backend/app/` is a FastAPI modular monolith. Use the router, service, repository and SQLAlchemy model boundaries. Keep prompts, provider calls and scoring independently testable.
- PostgreSQL and private file storage hold state. Include an Alembic revision for schema changes. Check fresh installs and upgrades with disposable databases. Never reset a developer database to make a test pass.
- Protect routes with the current user dependency and resource ownership checks, including nested IDs. Validate payloads and uploads. Keep credentials, resumes, recordings and archives out of commits and client bundles.
- Trace controls through the API to stored or computed results. Identify static content, offline behavior and provider failures explicitly. Never present fixtures as live results.

## Existing components

- **Plugs** is an existing LinkedIn job-scraping application built with FastAPI, Playwright, MongoDB, and Flutter. Do not rewrite it. Integrate it later through a dedicated adapter or integration layer.
- **Outreach Assistant** is an existing C#/.NET executable. Treat it as an external, user-approved integration; do not rewrite it without explicit instruction.

## Working rules

1. Work incrementally. Keep each implementation small, focused, and understandable.
2. Before a significant feature, explain the intended change, files affected, and why they are needed. Pause for developer direction when requirements or architecture are ambiguous.
3. Do not add dependencies unless they are needed for the current approved change.
4. Do not rewrite working components or make major architectural decisions without explicit instruction.
5. Keep API routes thin. Put business logic in services and database access in repositories.
6. Keep AI/NLP modules independent of route handlers so they can be evaluated and changed safely.
7. Treat outreach as opt-in and user-approved. Never design automated outreach that bypasses user control.
8. After each change, run proportionate checks and summarize what changed, why, and how it was verified.
9. Record durable architectural choices in `docs/decisions.md`.
10. Add learning-oriented explanations and, where useful, future notes under `docs/learning-notes/`.

## Review gate

Run backend tests from backend with the virtual environment active (`python -m pytest -q -rs`). Run `npm run lint`, `npm test` and `npm run build` from frontend. Check both authorized and unauthorized requests and use synthetic inputs for provider smoke tests. Report skipped integrations and unverified paths. Update the API inventory and status with changes. Keep commits focused and wait for review before beginning another phase.
