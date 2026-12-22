# CareerLens

CareerLens is an AI-powered, evidence-first career intelligence platform. It connects **résumé parsing and verification**, **live job discovery and hybrid matching**, **skill-gap learning roadmaps**, and **adaptive, rubric-grounded mock interviews** inside a modular monolith.

---

## Key Capabilities

### 1. Authentication & Career Profiles
- **JWT Authentication & Argon2 Security**: Registers and authenticates users with `PyJWT` (HS256 bearer tokens) and `pwdlib[argon2]` password hashing (minimum 12-character passwords).
- **Resource Ownership & Profiles**: Enforces per-user ownership checks across résumés, roadmaps, applications, and interview sessions, alongside editable career preferences.

### 2. Résumé Intelligence & Verification
- **Validated File Ingestion**: Accepts PDF (`pypdf`) and DOCX (`python-docx`) files up to 10 MB with MIME/file-signature validation and isolated local storage (`backend/storage/resumes`).
- **Editable Extraction**: Parses structured experience, projects, and categorized skills so candidates can inspect and verify every extracted fact before job matching or interviewing.

### 3. Live Job Discovery, Hybrid Matching & Skill Proof
- **Multi-Source Job Ingestion**: Discovers live roles across **JobSpy**, **Unstop**, and **Adzuna** with PostgreSQL-backed query/location caching and rate-limited refreshes.
- **Hybrid Semantic Scoring**: Ranks roles by combining required/preferred skill coverage with `sentence-transformers` (`all-MiniLM-L6-v2`) semantic similarity.
- **Verifiable Skill Proof & AI Fit Insights**: Pairs job requirements side-by-side with supporting résumé quotes (`skill_proof_service`), generates concise AI match explanations with resilient fallbacks, builds job-specific preparation phases, and tracks confirmed job applications.

### 4. Skill-Gap Analysis & Learning Roadmaps
- **Gap Prioritization & Effort Estimation**: Classifies missing and partial skills by priority and maps them against curated effort-hour estimates and learning resource catalogs.
- **Schedule-Aware Planning**: Calculates weekly study plans against each user's hours-per-week and target completion date, tracks per-skill progress (`not_started`, `in_progress`, `completed`), and generates job-specific study topics, portfolio project ideas, and practice questions.

### 5. Evidence-Grounded Mock Interviews & Proctoring
- **Grounded Interview Blueprints**: Builds up to 6 targeted questions from the candidate's résumé claims, target job criteria, optional **GitHub** repository snapshots (with automatic secret redaction and prompt-injection filtering), and cached official documentation passages.
- **Multi-Modal Candidate Responses**:
  - **Typed**: Direct structured text and scratchpad entry.
  - **Voice**: Browser speech dictation with filler cleanup (`cleanDictation.js`) plus optional server-side **Deepgram** (`nova-2`) batch transcription with word timestamps and diarization.
  - **Code Sandbox**: Optional isolated **Piston** execution (`backend/compose.piston.yaml`) evaluating candidate code against server-configured test cases.
- **Adaptive Follow-Ups & Deterministic Scoring**: Triggers targeted follow-up questions, evaluates responses with structured rubrics (`0–5` criterion ratings mapped deterministically in Python to weighted percentages and fit tiers), and provides exemplar coaching.
- **Multi-Provider AI Routing**: Supports local **Ollama** (`INTERVIEW_OLLAMA_MODEL=llama3.2:1b`, `INTERVIEW_ASSESSMENT_MODEL=llama3.2:3b`, `OLLAMA_MODEL=qwen3.5:4b`) and cloud free-tier/OpenAI-compatible fallbacks (**Google Gemini**, **Groq**, or custom endpoints) via `LLM_PROVIDER=auto`.
- **Browser-Local Camera Proctoring**: Optional proctored mode runs **MediaPipe** (`BlazeFace` + `EfficientDet Lite2`) inside a Web Worker (`cameraWorker.js`). Raw video stays strictly in the browser—only integrity telemetry events (no-face alerts, multiple faces, repeated phone detections, tab switches, fullscreen exits, and window resizing) are logged.

---

## Architecture & Request Flow

CareerLens follows a layered modular-monolith architecture keeping API routes thin, business logic in services, and persistence in repositories:

```text
React + Vite SPA (frontend/)
   │  History API routing (/ , /resume , /jobs , /roadmap , /interviews , /account)
   │  MediaPipe Web Worker (cameraWorker.js) + Audio/Dictation hooks
   ▼
FastAPI HTTP Layer (backend/app/api/)
   │  CORS, JWT auth dependencies, request/response schemas
   ▼
Domain Service Layer (backend/app/services/)
   │  Resume parsing · Hybrid semantic matching · Job ingestion · Roadmap scheduling
   │  Interview blueprints · Adaptive follow-ups · Evidence-grounded grading · LLM router
   ├──► External/AI Providers (Ollama / Gemini / Groq / GitHub / Deepgram / Piston / Job boards)
   ▼
Repository & ORM Layer (backend/app/repositories/ · backend/app/models/)
   ▼
PostgreSQL (production) or SQLite (local dev) via SQLAlchemy 2 + Alembic (0001–0007)
```

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, Tailwind CSS 4, Motion, Lucide React, `@mediapipe/tasks-vision`, Vitest 5, Testing Library, ESLint 9 |
| **Backend** | Python 3.12, FastAPI, Uvicorn, SQLAlchemy 2, Alembic, `psycopg`, `PyJWT`, `pwdlib[argon2]` |
| **NLP, Parsing & Scraping** | `sentence-transformers` (`all-MiniLM-L6-v2`), `pypdf`, `python-docx`, `beautifulsoup4`, `httpx`, `python-jobspy` |
| **AI & External Integrations** *(optional)* | Ollama, Google Gemini (`gemini-2.5-flash` / `gemini-2.5-flash-lite`), Groq (`llama-3.3-70b-versatile` / `llama-3.1-8b-instant`), GitHub API, Deepgram API, Adzuna, Piston |

---

## Repository Layout

```text
CareerLens/
├── frontend/
│   ├── public/
│   │   ├── assets/careerlens/      # Geometric SVG artwork & ambient glows
│   │   └── vision/                 # Local MediaPipe TFLite face/object models
│   ├── src/
│   │   ├── components/             # Auth, dashboard, editorial, resume, jobs, roadmap, interview, layout
│   │   ├── context/                # AuthContext & token state
│   │   ├── hooks/                  # Camera Web Worker, audio capture, dictation cleanup, speech hooks
│   │   ├── services/api/           # Centralized REST API clients
│   │   └── test/                   # Vitest + Testing Library suite
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── backend/
│   ├── alembic/versions/           # Schema migrations 0001 through 0007
│   ├── app/
│   │   ├── api/                    # Thin FastAPI routers (auth, resume, jobs, matching, roadmap, interview, github)
│   │   ├── core/                   # Database engine, Alembic init guard, JWT/Argon2 security
│   │   ├── data/                   # Learning resource & effort-hour catalogs
│   │   ├── models/                 # SQLAlchemy ORM models & Pydantic schemas
│   │   ├── repositories/           # Database access layer
│   │   └── services/               # Business logic, job_ingestion/, llm/ multi-provider routing
│   ├── tests/                      # Pytest unit & API test suite
│   ├── compose.piston.yaml         # Dedicated isolated Piston code-execution service
│   └── requirements.txt
├── integrations/                   # Reserved integration boundaries (Plugs, Outreach Assistant)
├── docs/                           # Architecture, requirements, decisions, and learning notes
├── .github/workflows/ci.yml        # Automated backend & frontend CI pipeline
└── .env.example                    # Environment configuration template
```

---

## Local Setup

### Prerequisites

- **Python** 3.12+
- **Node.js** 22+ and npm
- **PostgreSQL** (or SQLite via `DATABASE_URL` for single-developer local runs)
- *(Optional)* **Ollama** for local LLM inference, and **Docker** if running the isolated Piston code sandbox

### 1. Configure Environment Variables

Copy `.env.example` to `.env` in the repository root:

```sh
cp .env.example .env
```

Core variables:
- `CAREERLENS_ENV` — `development` locally; set to `production` in deployed environments
- `DATABASE_URL` — SQLAlchemy URL (e.g., `postgresql+psycopg://user:pass@localhost:5432/careerlens` or `sqlite:///./careerlens.db`)
- `JWT_SECRET` — high-entropy secret key (required outside `development`)
- `VITE_API_BASE_URL` — backend base URL read by the frontend build (default: `http://127.0.0.1:8000`)
- `CORS_ALLOW_ORIGINS` — comma-separated frontend origins allowed by FastAPI (default: `http://127.0.0.1:5173,http://localhost:5173`)

Optional AI, discovery, and integration variables:
- **LLM Routing**: `LLM_PROVIDER` (`auto` | `ollama` | `gemini` | `groq` | `openai_compatible`), `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `INTERVIEW_OLLAMA_MODEL`, `INTERVIEW_ASSESSMENT_MODEL`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `LLM_API_URL` / `LLM_API_KEY` / `LLM_MODEL`
- **Interview Grounding**: `INTERVIEW_DOCUMENTATION` (`1` to prefetch official docs, `0` for offline), `INTERVIEW_PREPARE_EXAMPLES` (`1` to pre-generate exemplars on local Ollama)
- **GitHub & Job Boards**: `GITHUB_TOKEN` (or `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`), `ENABLE_JOBSPY`, `ENABLE_UNSTOP`, `ENABLE_ADZUNA`, `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `JOB_DISCOVERY_MODEL`, `JOB_FIT_MODEL`
- **Optional Audio & Code Runner**: `DEEPGRAM_API_KEY` (batch speech transcription) and `PISTON_URL` (code execution against [backend/compose.piston.yaml](backend/compose.piston.yaml))

### 2. Start the Backend

```sh
cd backend
python -m venv .venv
# Activate virtual environment:
#   Windows PowerShell: .venv\Scripts\Activate.ps1
#   macOS / Linux:      source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload
```

Backend API runs at `http://127.0.0.1:8000` (`GET /health`).

### 3. Start the Frontend

```sh
cd frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:5173`.

### 4. *(Optional)* Start the Isolated Code Sandbox

Deploy Piston separately from the main repository checkout:

```sh
docker compose -f backend/compose.piston.yaml up -d
```

Then set `PISTON_URL=http://127.0.0.1:2000` in `.env`.

---

## Testing & Verification

Matches the CI checks in [.github/workflows/ci.yml](.github/workflows/ci.yml):

```sh
# Backend test suite
cd backend
pytest -q

# Frontend lint, unit/component tests, and production bundle
cd frontend
npm run lint
npm test
npm run build
```

---

## Deployment Notes

- **Frontend (`frontend/`)**: Build with `npm run build` (`VITE_API_BASE_URL` pointing to your public API) and serve `dist/` on any static CDN (Vercel, Cloudflare Pages, Nginx) with an SPA fallback rewrite (`/* -> /index.html`) so client-side routes resolve on page reload.
- **Backend (`backend/`)**: Deploy as a persistent service (Linux VPS or >=2 GB RAM container) rather than serverless functions—`sentence-transformers` requires ~1–2 GB RAM, and uploaded résumés require persistent storage mounted at `backend/storage/resumes` alongside managed PostgreSQL (`alembic upgrade head`). Set `CAREERLENS_ENV=production`, a strong `JWT_SECRET`, `CORS_ALLOW_ORIGINS`, and cloud LLM keys (`LLM_PROVIDER=gemini` or `groq`) when not running Ollama locally.

---

## Documentation

- [Architecture Overview](docs/architecture.md)
- [Functional Requirements](docs/requirements.md)
- [Architectural Decision Log](docs/decisions.md)
- Learning Notes: [Interview Assessment](docs/learning-notes/interview-assessment.md) · [Live Job Discovery](docs/learning-notes/live-discovery.md) · [All Notes](docs/learning-notes/)
