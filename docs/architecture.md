# CareerLens architecture

Last reviewed 2026-12-26. See [security and deployment](security.md). [Implementation evidence](implementation-status.md) separates verified behavior from design intent. [API inventory](api-inventory.md) lists the actual routes.

## Request and trust boundaries

~~~text
Browser   main.jsx -> App.jsx -> workspace -> services/api
                                      | HTTP, JSON or multipart, bearer JWT
FastAPI   app/main.py -> api -> services -> repositories -> PostgreSQL
                                  |         |
                                  |         +-- SQLAlchemy session per request
                                  +-- private file storage, local ML, provider adapters
~~~

The React SPA uses browser history. Selected jobs and retry topics travel through App state. Refresh can lose that context. AuthContext reads the locally cached user and token and requests /auth/me. Logout clears browser state. Theme and audience choices are client preferences. Navigation or a hidden button provides no server authorization.

FastAPI mounts the domain routers with a current-user dependency. Health and the auth router are separate. The me endpoint authenticates individually. `core/security.py` hashes passwords with Argon2 and verifies token expiry, subject and user existence. Defaults are HS256 and 30 minutes. Development uses a random process-local key if the configured key is missing or weak. Restarts invalidate these sessions. Other environments require a strong signing key of at least 32 characters. Configure both variables explicitly outside local use. Default allowed origins are localhost and 127.0.0.1 on port 5173.

User ID checks and resource lookups guard private data. Follow execution session to blueprint to resume to owner. Legacy sessions carry a user ID. Validate nested answer and question relationships within the authorized session. Applications check ownership and status transitions. Jobs form a shared catalog. Only configured publisher IDs can create postings manually. Some routers still perform orchestration and database queries directly, including quick start. Keep new behavior in services and queries in repositories.

## Storage map

PostgreSQL is the operational database. The 26 application tables below exclude alembic_version. Names identify separate persistence boundaries even when screens combine their results.

| Domain | Tables and relationships |
| --- | --- |
| Identity and files | users owns resumes and user_learning_preferences. resume_analysis holds extracted data. Uploaded bytes live separately under backend/storage/resumes. |
| Search and tracking | jobs stores normalized postings. job_search_cache stores query results by ID. applications associates a user with a job and its tracked status. |
| Study | learning_roadmaps ties a resume to a role and stores phases. learning_roadmap_items stores skill progress. Resource links and effort ranges are source catalogs under app/data. |
| Preparation | github_repo_dossiers caches repository context. interview_blueprints stores configuration and context. interview_blueprint_competencies, interview_blueprint_questions and interview_blueprint_rubric_criteria describe assessment targets. |
| Active practice | interview_execution_sessions, interview_session_questions, interview_execution_answers and interview_adaptive_decisions hold session state and responses. interview_code_submissions and interview_proctoring_events store additional evidence. |
| Review | interview_answer_evaluations and interview_criterion_evaluations record feedback. interview_scorecards stores the aggregate. |
| Earlier API | interview_sessions, interview_questions and interview_answers belong to the older interview-sessions routes. Keep their data separate. |

Run Alembic from backend. Revisions 0001 and 0002 use current model metadata and therefore may already create later columns on an empty database. Revisions 0003 through 0005 cover interview evidence, camera events and exemplars. Revision 0008 makes the blueprint job foreign key nullable for role-only sessions. Revisions 0006 and 0007 check for existing job fields, cache and roadmap phases before adding them. Presence checks cannot correct wrong types or constraints. Test both empty and prior-version databases for future changes. SQLite test doubles do not exercise PostgreSQL JSONB, enums or full transaction semantics.

## Data provenance and execution

1. Resume upload checks file type and size (PDF/DOCX up to 10 MiB), saves a generated filename and associates metadata with the owner. Text extraction and skill matching supply evidence for comparisons. Browser-only edits do not change persisted analysis.
2. Job discovery normalizes board results and looks up cached IDs by provider, query and location. The normal window is eight hours, with a one-minute minimum on refresh. Failed providers may reuse older results with warnings. JobSpy covers LinkedIn, Indeed and Naukri. Unstop supplements internships. Adzuna requires credentials and runs on explicit selection or empty primary results in default search.
3. Matching uses skill evidence and semantic similarity. Explanation and proof services can use local generation. Match explanations also have a deterministic path. Gaps drive study items. Saved preferences feed scheduling and resource selection. A job-specific plan can add generated project and practice phases.
4. The live client starts via quick-start. A blueprint captures role, resume and optional repository evidence, rubric and fit thresholds. The execution flow submits answers, requests adaptive decisions and grades answers separately. Stored answers support scorecard refresh and gap sync. Without an explicit job, practice uses the entered role with no employer requirements. Job-specific roadmap sync requires a linked job.
5. `services/llm/interview_llama.py` uses dedicated Ollama settings (1B questions, 3B assessment). Python selects topics and checks structured outputs. Project claims, code excerpts and available public documentation inform generation. Background preparation is optional. The model can still make factual errors. A refusal check handles explicit non-answers. Python aggregates rubric scores on 0-5 and derives a 0-100 fit score with default strong/neutral boundaries of 70/50. Proctor events are separate evidence.
6. The generic model layer supports Ollama and configured remote providers. Its unset Ollama model fallback is qwen3.5:9b. The example environment explicitly selects Llama. Check the actual call site before enabling cloud processing. Local inference is serialized per backend process, so multiple attempts can queue.

## Operational boundaries

Browser camera analysis produces client-reported events. Optional Deepgram uploads send audio to an external service and can return word timing and speaker labels. Piston receives source and test input on a separate runner. Repository analysis can read public code. Treat all returned content as untrusted. Keep secrets server-side, bound requests and avoid logging raw inputs. A process health response does not establish database, file, model or provider readiness.
