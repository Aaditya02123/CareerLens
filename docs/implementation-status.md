# Implementation and verification ledger

Phase 15 is under review. [Security controls](security.md), [deployment and recovery](deployment.md), [organizations](organizations.md) and [API coverage](api-inventory.md) describe the current implementation. The API exposes 147 operations with 117 client paths. Earlier results below are historical.

## Phase 15 verification

The coding workspace covers platform and institutional question banks, version review, assignments, samples, one final attempt, staff score review and optional personal solution interviews. See [coding assessments](architecture.md#coding-assessments). Execution is disabled on local staging. No separate runner VM was available. Python, C++, Java and JavaScript execution, live reference validation and real execution-to-AI timing remain unverified.

795 backend tests passed with PostgreSQL. Hosted inference, Ollama and Cloudinary opt-in tests were skipped. All 123 frontend tests, lint and the production build passed. Vite reported large chunks for the main bundle and lazy editor. Controlled Piston responses exercised weighted and all-or-nothing scoring, reference failure, cross-tenant denial, hidden diagnostic suppression, assignments and interview evidence. A separate local Llama 3.2 3B check used synthetic input and counts, producing questions on an actual expression, complexity and debugging.

Local HTTPS staging reached 0017_coding. Browser checks covered personal empty state, real CodeMirror editing, saved draft reload, disabled publication and layout at 375 and 1280 pixels. The temporary account and institution were removed. The authentication, queue, file and account deletion smoke checks passed.

## Phase 14 verification

GitHub App user authorization, explicit repository selection, commit-pinned syntax indexes and Project Defence use the existing interview and task pipelines. See [the static analysis limits](architecture.md#project-defence) and [GitHub setup](../README.md#project-defence). Historical snapshots are unchanged. No new database columns are required.

780 backend tests passed with PostgreSQL. Hosted inference, Ollama and Cloudinary opt-in tests were skipped. All 121 frontend tests passed. Lint and the production build passed with the existing large chunk warning. Local HTTPS staging passed service readiness, migration, account, queue, document and privacy smoke checks. A temporary browser account passed the Project Defence launch guard and selection checks at widths of 375 and 1280 pixels with no page overflow. The API and worker shared and removed a synthetic Redis grant, with cross-account access denied.

A separate warm local Llama 3.2 3B run generated five questions from synthetic multi-language fixtures in 4.3 seconds. Two required separate source citations after the model omitted the symbol on retry. Some wording remained broad. A JWT implementation claim triggered a follow-up about token validation in login_user. This measured generation only. No live GitHub App installation, real private repository or hosted end-to-end interview was tested.

## Phase 13 verification

Migration 0016_career_evidence was tested on disposable PostgreSQL and backed-up local Docker staging. Backend suite passed 771 tests with three opt-in checks skipped (provider, Ollama and Cloudinary). All 120 frontend tests, lint and build passed. The main bundle size warning remains. Staging HTTPS verified profile synchronization and stale review rejection. Headless Chrome uploaded a temporary DOCX, removed a skill, saved and reloaded the review, and opened an empty tracker at 375px. The temporary account was erased. PostgreSQL tests covered roadmap changes, retained progress, campus results, listing expiry, ownership and tracking. Provider timeout tests exercised the cache age limit. External board availability, recurring production ingestion and live AI scoring remain unverified.

## Phase 12 verification

Local Docker staging was backed up and upgraded to 0015_company_drives. HTTPS smoke tests passed. Chrome verified announcement upload, extracted skills, review and student opportunities at 360px. Publication, privacy boundaries, partial evidence, scoring, duplicate attempts, deadlines and officer decisions were tested with disposable PostgreSQL data. Backend tests passed 764 with live provider, Ollama and Cloudinary checks skipped. Frontend lint, 118 tests and production build passed with a bundle-size warning. No live AI interview or real employer outcome was tested. See [company drives](organizations.md#company-drives-and-opportunities) for template limits and manual review requirements.

## Phase 11 verification

Local Docker staging was backed up and upgraded to 0014_placement. The personal HTTPS smoke test passed. Backend review passed 758 tests with three external integrations skipped. PostgreSQL coverage includes isolation, mentor assignment, consent withdrawal, duplicate and stale import rejection, learning progress, filtering and spreadsheet-safe report fields. All 116 frontend tests passed serially. After isolating test session channels, 11 focused tests passed concurrently. Lint and production build passed with a bundle-size warning. Chrome verified filtering, private student activity, downloaded CSV contents and duplicate and enrolled preview rows on staging. The preview fit a 360-pixel viewport. Bulk confirmation was tested in disposable PostgreSQL schemas only.

## Phase 10 verification

- Frontend lint, all 113 tests and the Vite production build passed. The main bundle still triggers the size warning. The backend suite passed 750 tests with the same three opt-in integrations skipped.
- Chrome on local HTTPS staging verified personal to institution switching, keyboard department creation, browser Back, a 360-pixel dark layout with reduced motion and platform denial. The final image served both workspace routes and returned 401 for anonymous platform directory access. Mentor navigation and authorized platform monitoring were exercised with component fixtures. Privileged platform mutations were not performed in a live browser.

## Phase 9 verification

- Two separate Chrome sessions verified institution and department registration, invitation, candidate acceptance, restricted student controls and the administrator roster. Both synthetic accounts were erased after the run.

- 750 backend tests passed, including real PostgreSQL constraint checks, cross-tenant reads and writes, invitation replay, recovery, private files, deletion and audit access. Hosted LLM, Ollama and Cloudinary remain opt-in. Frontend lint, 109 tests and the production build passed.
- Local Docker staging upgraded from 0012_usage to 0013_organizations after a backup. Existing personal authentication, upload, asynchronous analysis, download and erasure passed. Platform governance is API-only. No external SMTP, public institution verification or production load testing was performed.

## Phase 8 verification

- Backend review with disposable PostgreSQL schemas passed 726 tests. Three opt-in tests for hosted LLM, Ollama and Cloudinary were skipped. Frontend lint, 108 tests with two workers and the production build passed. Local pip-audit and npm audit found no known vulnerabilities in the scanned packages.
- Isolated loopback staging used a separate database, Redis container, private files and captured verification email. Chrome verified registration, verification, login, reload and usage. The HTTPS smoke test covered anonymous and administrator denial, token refresh, asynchronous DOCX analysis, profile, usage, private download, deletion, logout and erasure. A separate PostgreSQL restore matched revision 0012_usage, 36 public tables and five authentication limit rows.
- Public environment and runner manifests were syntax checked. Public DNS, production TLS, real SMTP, provider credentials, remote alert delivery, off-site storage and privileged runner execution require separate infrastructure. No institutional features were started.

- Both Docker images built locally. Fresh PostgreSQL 16 bootstrap, migration, private Redis, two worker heartbeats, Chrome and the full HTTPS smoke journey passed on Compose. A container backup restored into a new database with 36 public tables and revision 0012_usage. Readiness stayed healthy while Redis was stopped. The image audit initially flagged setuptools 78.1.0. The rebuilt image passed with 84.2.1. Torch advisory matching uses the upstream release version for CPU builds.

## Phase 7 verification

[Usage controls](usage.md) cover finite monthly limits, stored bytes, plan assignment, expensive-request throttling, provider attempt accounting and price configuration. Migration 0012 and the document measurement command are deployment steps. Administration requires a server-side allowlist. Prices remain unknown until configured. Subscription billing, shared institutional pools and vendor invoice reconciliation are outside this release.

719 backend tests passed. Three opt-in tests were skipped for hosted inference, Ollama and Cloudinary. All 108 frontend tests passed. Lint and the queue-enabled production build passed with the existing bundle-size warning. PostgreSQL tests exercised 20 simultaneous reservations competing for two credits, authorization, queue cancellation and retry, rate limits, document versions, release after deletion and speech preflight. A separate local Llama 3.2 1B smoke test with synthetic evidence returned API Developer and recorded 98 input plus 11 output tokens in an isolated ledger. No price was configured. Hosted provider pricing arithmetic used controlled responses. A real WebM was decoded locally. Deepgram, hosted LLMs, live code runners, GitHub inspection, live Cloudinary storage and production rollout remain unverified in this phase.

## Phase 6 verification

[Background processing](background-tasks.md) is opt-in. Apply revision 0011 and provision a shared private key and supervised workers before enabling the frontend build flag. Existing direct callers remain supported. Candidate scheduling is a single delayed search. Phase 13 adds a recurring operator-configured feed. Batch grading covers the signed-in student's answers. Staff administration is outside the current authorization model.

709 backend tests passed with PostgreSQL, including a separate worker interpreter processing a real DOCX and a migration from the pre-queue schema. Eight concurrent consumers initially claimed 205 jobs for 200 owners. After adding an owner recheck and a partial unique index, they claimed exactly one job per owner from 400 entries. This measures claim safety only. Tests cover retrying email using an isolated transport, private task access, cancellation, revoked sessions and stale attempts. Live remote LLM, Ollama and Cloudinary tests were skipped. SMTP, live third-party job boards, GitHub, production AI throughput, watchdog termination and a browser walkthrough remain unverified. All 106 frontend tests passed. Lint and a queue-enabled build passed with the existing bundle-size warning.

## Phase 5 verification

[AI routing](ai-routing.md) covers provider selection, grounding inputs, privacy and deployment. The backend suite passed 699 tests including PostgreSQL anonymous and authenticated status requests. Three opt-in tests were skipped (remote LLM, Ollama and Cloudinary). All 103 frontend tests passed, along with lint and production build. Vite still warns about the 690 kB main chunk. No schema changes.

In a separate live local check with synthetic Python, FastAPI and PostgreSQL evidence, an intentionally unavailable OpenAI-compatible model returned HTTP 404. Ollama llama3.2:1b returned API Developer in 5.7 seconds including failover. Status recorded degraded and ready respectively. Hosted provider tests used controlled responses. Live hosted credentials, cross-provider production latency, grading quality and a deployed browser walkthrough remain unverified.

## Phase 4 verification

689 backend tests passed, including PostgreSQL versioning, ownership, retention, export and deletion. Offline tests covered authenticated Cloudinary SDK options and URL signing, failed publication and cleanup retry. Migration and read-back used an isolated test adapter. The live Cloudinary, Ollama and remote LLM checks were skipped. All 102 frontend tests passed on rerun after a dashboard timing failure. Lint and production build passed with the existing bundle-size warning. A real Cloudinary deployment and live browser walkthrough remain release checks. See [private storage](private-storage.md).

## Phase 3 verification

675 backend tests passed. Two optional live model tests were skipped. The PostgreSQL suite exercised upgrades, account isolation, deletion and simultaneous refresh replay with two connections. Local mail rendering passed. External SMTP delivery and a live multi-browser walkthrough remain release checks. All 100 frontend tests, lint and the Vite production build passed. The main chunk still exceeds the default size warning threshold.

## Findings for review

| Area | Evidence and behavior | Boundary or gap |
| --- | --- | --- |
| Account | PostgreSQL checks cover registration, login and profile isolation. Profile uses the account name and selected analyzed resume skills. | Target role is empty without a stored preference. Session revocation, password recovery and account controls are connected. [Mail delivery](authentication.md) requires production SMTP. Resume includes the evidence editor. |
| Overview and navigation | History, theme, audience, filters, expansion and navigation are browser actions. Health uses the API. | Editorial content and example values are static. Audience selection does not save a career profile. |
| Resume | Upload, list and analysis are connected to stored user files. Tests cover service and request behavior. | Skill selection, additions and supporting notes are saved per version. Original files remain unchanged. Editing entire employment or education sections requires uploading a revised file. |
| Discovery | JobsWorkspace calls role suggestion, discovery, listing, detail and recommendation APIs. Persisted and cached jobs can appear without a new network fetch. | Availability depends on boards, model and keys. Listings can be stale. Manual publication is limited to configured account IDs. |
| Comparison | Resume evidence and job requirements feed ranking, gaps, proof and fit explanations. | Some explanations are rule-generated when inference fails. Proof generation can return no summaries. Relevance and model accuracy require review. |
| Applications | Tracking supports saved, applied, interview, offer, rejected, withdrawn, accepted and declined states and removing owned records. List ownership verified in PostgreSQL. | Opening the employer link leaves the app. The tracker cannot prove an external application was submitted. |
| Roadmap | Saved plans, progress, scheduling and preference requests are connected. Preference reads verified in PostgreSQL. Retry topic preselects interview input. | Estimates are authored ranges by skill and gap type. Links are curated, with some shared across related skills. Neither represents measured time or live link validation. |
| Practice setup | Quick-start requires ownership. It uses the linked job or a resume-only role. Local Llama generated and evaluated a role-only interview against PostgreSQL. | Only job-linked interviews support roadmap sync. Existing historical synthetic postings were not deleted. |
| Interview and review | Answer submission, adaptive decisions, evaluation, scorecard, exemplar, history and roadmap sync have API paths. Tests exercise contracts and scoring. | A live provider smoke test only checks generation. It does not validate grading quality, response time or a complete practice run. Documentation can be unavailable. Technical answers need independent review. |
| Media and integrity | Voice mode can use browser recognition or optional audio upload. Deepgram transcription supports word timing. Filler removal uses pattern matching. Camera and browser events can be persisted and summarized. | Text cleanup does not infer missing facts. Device permission, browser support and detector errors matter. Client reports cannot establish cheating. No live device trial in this review. |
| Integrations | Public OAuth, GitHub App user authorization, fine-grained tokens, static Project Defence inspection and the Piston API exist. | GitHub consent needs configured credentials. The coding workspace requires a separate verified runtime gateway for execution. Plugs and Outreach Assistant remain external. |
| Older APIs | Legacy interview routes and separate tables remain mounted. Individual match variants, blueprint management and raw extraction endpoints are available separately. | No active UI callers for these standalone operations. External callers and historical data cannot be ruled out. |

## Historical baseline verification before Phase 2

- Initial backend run had 440 passes, 56 failures and two skips. Stale unauthenticated requests returned 401 before mocked services ran. A shared signed owner fixture now exercises bearer validation with an isolated database double. Updated the roadmap response assertion and added a foreign-user denial test. The fixture changes preserve production authentication. A separate fix enforces the owner ID before personalized resource lookup, with a regression test that verifies the service is never called for another account.
- Clean Git index export with the existing Python environment, dotenv disabled and offline model downloads gave **499 passed, 2 skipped**. Both opt-in provider tests skip by default. Python dependency consistency passed. Starlette warned about the TestClient HTTP transport. The inventory test checks verb and path changes only.
- Local Llama 3.2 3B chat integration passed in isolation. Two attempts alongside full test collection returned HTTP 500. Direct local generation responded on 1B and 3B. The cause of the intermittent failure is unresolved. No remote LLM test was run.
- An empty PostgreSQL schema initially failed at 0006 with a duplicate salary_text column. Corrected presence checks in 0006 and 0007. The isolated upgrade now reaches 0007_job_phases with 26 application tables and matching ORM column names. The local database was already at head. No new schema revision was needed. Previous-version data upgrades and downgrade paths remain untested.
- In a rolled-back fresh PostgreSQL schema, FastAPI TestClient returned 401 for missing credentials, 201 on two registrations, 200 on login and identity, 200 for owner resume, preference, personalized resource and application reads, and 403 for the other account on each. This smoke check used real SQLAlchemy sessions.
- Frontend tests passed before and after cleanup. A clean offline npm install, lint, **88 tests in 17 files** and production build passed with two test workers after an earlier memory failure. Vite warned about the 693 kB minified main chunk. npm flagged ESLint 9 as deprecated. jsdom lacks full canvas support.
- Static client and service tracing plus component and API tests do not certify every browser interaction. No live job board, external link, GitHub, Deepgram, Piston, cloud provider or full browser-to-database interview test was performed. CI configuration was reviewed locally. Hosted CI has not been observed.

## Historical cleanup and priorities at baseline

1. **Credential exposure.** CareerLens.zip contained root and backend environment files. Untracking and ignoring the local archive prevents normal future staging. Existing history and copies still contain it. Rotate affected keys and passwords, invalidate exposed signing secrets and coordinate any shared history cleanup before distribution. Do not publish old snapshots.
2. **Identity and provenance.** Phase 2 removed the ID 3 fallback, static profile and synthetic job selection and added email validation. Phase 13 persists skill corrections and supporting notes. Verify deployment limits, TLS and retention before release.
3. **Reliability.** Test two-account write isolation, a full saved workflow, real devices and model behavior under load. Review application-specific migrations against populated snapshots. The CI job now installs declared test requirements and applies migrations to disposable PostgreSQL before unit tests.
4. **Scope.** Removed the superseded frontend-old tracked tree and four unreachable dashboard/layout components after checking entry points, imports and repository references. Restored the ignored resource_links.py catalog to version control. Retained declared runtime dependencies with import, driver or tooling evidence. Historical SQL and legacy APIs require a compatibility decision. Use Alembic for new installs. Review this baseline before beginning feature work.
