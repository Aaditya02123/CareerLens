# CareerLens

## Institutional placement

Open Student progress in the institution workspace. Manage academic groups in Departments and import candidates from Invitations. Students control activity sharing and support requests in Progress sharing. Apply Alembic head before deploying. See the [institution guide](docs/organizations.md) for CSV limits and metric definitions.

## Workspaces

Open /workspace after sign-in for personal activity and shortcuts. Use the workspace selector to enter a current institution, a mentor assignment queue or platform administration. Manage invitations at /account?tab=organizations. The public overview, existing candidate routes and account links remain available.

CareerLens is a career practice application. Sign in, upload a PDF or DOCX, compare extracted evidence with openings, track applications, plan learning and practice interviews. The frontend is a React 19 JavaScript SPA built by Vite. A FastAPI application uses PostgreSQL, private Cloudinary or local document storage and optional model and job providers.

[Architecture](docs/architecture.md) | [Implementation and verification](docs/implementation-status.md) | [API coverage](docs/api-inventory.md) | [Decisions](docs/decisions.md) | [Contributor guide](AGENTS.md)

## Organizations

Open **Account → Organizations** to register an institution, accept an invitation or switch memberships. Administrators manage departments, cohorts and roles. Placement officers can publish notices or open **Company drives** to review recruitment documents, set a practice assessment and assign cohorts. Students open **Opportunities** inside their institution. Mentors receive only assigned submissions. Personal files and interview history remain private. See the [organization guide](docs/organizations.md) for permissions and platform setup. Apply Alembic head before starting the API and worker.

## Deployment

See the [deployment and recovery guide](docs/deployment.md) for HTTPS staging, production secrets, migrations, monitoring, backups and rollback. For local Docker development run `python deploy/configure.py development` once and then `docker compose --env-file deploy/.env.development up -d --build --wait`. Open [CareerLens](http://localhost:8080). The first build downloads the embedding model. Keep generated environment files and private volumes out of source control.

## Local setup

Use Python 3.12, Node 22 with npm and a running PostgreSQL instance. Create an empty database and a dedicated role with schema privileges. Run the following from the checkout in PowerShell. On Unix use `source .venv/bin/activate` for activation and `cp` for copying.

1. Copy `.env.example` to `backend/.env` if you have no local configuration. Set `DATABASE_URL` to a SQLAlchemy URL such as `postgresql+psycopg://USER:PASSWORD@127.0.0.1/careerlens`. Generate a unique `JWT_SECRET` with `python -c "import secrets; print(secrets.token_urlsafe(32))"`. Shell variables override dotenv values. Avoid conflicting copies at the root and in backend.
2. Install the backend and apply migrations. Back up existing databases first. Use Alembic for upgrades, including existing installations.

~~~powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip setuptools
python -m pip install -r requirements-dev.txt
python -m alembic upgrade head
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
~~~

3. In another terminal at the repository root, start the client.

~~~powershell
cd frontend
npm ci
npm run dev
~~~

Open [the app](http://127.0.0.1:5173) and register with a password of at least 12 characters. [API docs](http://127.0.0.1:8000/docs) describe request bodies. [Health](http://127.0.0.1:8000/health) checks the process only. For another origin, set `CORS_ALLOW_ORIGINS` on the API and `VITE_API_BASE_URL` in `frontend/.env.local`. Vite exposes client settings publicly.

## Usage controls

Run Alembic through 0012 and install the updated backend requirements. Run `python -m app.services.personal_service measure` from backend to measure existing private files. Review **Account & privacy > Files & privacy > Usage and limits**. Configure USAGE_ADMIN_IDS, USAGE_PLANS and actual rates on the server. No account receives administrative access by default. See [usage controls and cost reporting](docs/usage.md).

## Background processing

For multi-user deployments follow the [worker setup and recovery guide](docs/background-tasks.md). Apply Alembic revision 0011, provision the same private TASK_QUEUE_KEY on the API and worker, start `python -m app.worker` from backend, then build the frontend with VITE_BACKGROUND_TASKS=true. A configured key also queues authentication email. Keep workers online before enabling it. Without either setting development retains the existing direct flows.

## Private documents

## Connected career profile

Apply migration 0016_career_evidence before deploying the API and worker. In Resume, select a document or upload a new version. Save reviewed skills and personal notes. In Jobs, open a comparison and choose **Set as career target**. Open Roadmap and Interviews to continue with that target. Return to Resume for completed activities, recent competency scores and next steps. In Jobs, **My applications** manages personal records. Status changes never contact the employer.

Assigned campus drives appear above job search. The default external source is Adzuna. Configure ADZUNA_APP_ID and ADZUNA_APP_KEY on the server. For recurring worker ingestion set ADZUNA_FEED_ROLES to up to five public role names separated by commas and ADZUNA_FEED_LOCATION to a location in India. Leave roles blank to disable. See [data flow and provider configuration](docs/architecture.md).

Use **Account & privacy > Files & privacy** for version history, replacement, downloads, erasure, exports and consent. External AI and voice processing start disabled. See [private storage and retention](docs/private-storage.md) for Cloudinary setup, migration of existing files and verification. Configure Cloudinary on the API before redeploying. Local development can keep files on disk.

## Security and compatibility

Run migrations through `0010_private_documents` before starting the API. Existing accounts need **Resend verification** or password recovery. Older JWTs expire on upgrade. Registration requires email confirmation before login. In development without SMTP, open the latest message in `backend/storage/mail` in an email reader. Use the link within 15 minutes. Keep the same hostname for the API and SPA. See [account setup and production mail](docs/authentication.md).

 Use `POST /auth/register` for account creation. The duplicate `POST /users` route was retired. Set `JOB_PUBLISHER_USER_IDS` to a comma-separated list of trusted existing account IDs if manual catalog publication is required. The empty default denies everyone. External job discovery is a separate provider-backed flow.

### Project Defence

In Interviews select a resume, choose **Project Defence**, enter public GitHub URLs or connect GitHub, and select up to three repositories. Choose **Inspect selection** to review indexed files, symbols and commit links before starting. If the default branch changes, inspect again. Mixed interviews still work without GitHub.

For private access create a [GitHub App](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) with read-only [Metadata](https://docs.github.com/en/rest/repos/repos#list-repositories-for-the-authenticated-user) and [Contents](https://docs.github.com/en/rest/repos/contents#get-repository-content). Install on selected repositories only. Use user authorization and set `GITHUB_AUTH_MODE=app`. The default `oauth` mode connects an OAuth app for public access. Both modes need server-side `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `GITHUB_REDIRECT_URI`. Register the exact frontend callback such as `http://127.0.0.1:5173/github-callback.html`. Use the same origin in your browser. Keep credentials out of Vite.

A fine-grained token restricted to selected repositories is also supported. Review [security and deployment limits](docs/security.md#github) before inspecting private work. Enable external AI and repository processing in Files & privacy if using a hosted model.

Role-only practice uses the resume and entered role without creating a job. Start from a specific job to sync weaknesses to its roadmap.

## Feature prerequisites

- See [AI routing and offline behavior](docs/ai-routing.md). For hosted inference set `LLM_PROVIDER=gemini,groq`, `OLLAMA_ENABLED=false` and configure the required API keys on the server. Enable the relevant permissions under **Account & privacy > Files & privacy**. For local inference set `LLM_PROVIDER=ollama` and install `llama3.2:1b` and `llama3.2:3b` in Ollama. Check observed availability under **AI service status**.
- Semantic comparison can require a sentence-transformers download. Discovery needs network access. JobSpy and Unstop depend on upstream availability. Adzuna needs an app ID and key. GitHub repository analysis is optional.
- Camera and microphone need permission and a secure browser context or localhost. For audio uploads set `VITE_INTERVIEW_ASR=deepgram` on the client and `DEEPGRAM_API_KEY` on the server. Review provider data handling before enabling cloud features.
- Open **Coding assessments** in a personal workspace for published practice problems or in a college workspace for assigned problems. Platform administrators maintain the personal bank under Platform. Organization administrators and placement officers manage institutional versions. Apply Alembic head (`0017_coding`) first.
- Execution defaults to disabled. Follow the [runner deployment procedure](docs/deployment.md) before enabling any runtime. Drafting and review work offline. See [assessment behavior](docs/learning-notes/interview-assessment.md#self-hosted-code-tests) for scoring, privacy and interview handoff.

## Verification

From backend with the virtual environment active, run `python -m pip check` and `python -m pytest -q -rs`. Use an isolated test environment. From frontend run `npm run lint`, `npm test` and `npm run build`. Serve `frontend/dist` with SPA history fallback. CI runs a fresh PostgreSQL migration and both test suites. See the [baseline](docs/implementation-status.md) for test boundaries and unresolved issues.

Keep credentials, database dumps, uploaded resumes and project archives out of Git. A historical archive included environment files. Rotate affected credentials before sharing or deploying. Use a non-development `CAREERLENS_ENV`, a unique signing key, TLS, restricted origins and persistent private storage for PostgreSQL and any remaining local files.
