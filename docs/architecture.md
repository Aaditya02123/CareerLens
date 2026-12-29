# CareerLens architecture

## Career evidence

The owner-only profile/evidence endpoints read and update the chosen resume_analysis row. A user lock serializes version selection and a revision check rejects stale skill edits. Each review retains the original extracted names, selected names, private supporting notes and an optional target job ID. Reanalysis reapplies the review. Newly added skills enter the categorized profile for matching without being fabricated as passages from the uploaded file. Notes stay out of model prompts. The versions query explicitly requests historical files. A new version can inherit the previous target when first selected. Edits and activity remain attributable to their own version.

The API recomputes the personal view on read from owned learning steps, latest evaluated answers per competency and currently accessible campus progress. Scores are separate from skill claims. Changes to reviewed skills refresh the affected version's saved roadmap gaps and invalidate generated phase text. Started work and interview additions are retained. Target selection supplies the existing comparison, roadmap and practice flows with the same job. A free-text role without a posting has no implied requirements.

## Company drives

CompanyDrives calls the authenticated organizations client under /organizations/{organization_id}/campaigns. The campus API validates commands. The campus service checks membership, approval, assignment and deadline. The repository scopes cohorts, analysts' evidence queries and attempt writes to the institution. The organization write lock serializes submissions. The next expected attempt number prevents retries from scoring twice.

A published spec stores the approved text and answer key. List and detail responses omit keys. Composite foreign keys bind targets and progress to the tenant. Students see their own current plan. Staff receive summaries for the targeted roster. The latest stored analysis drives direct matches. The personal view also checks related evidence with the skill gap service and uses the roadmap builder, effort catalog and resource links. When related evidence cannot be computed the plan uses direct matches only. As with student reporting, benchmark large rosters before deployment.

## Placement reporting

The placement API uses the same session and locked organization scope as staff actions. The placement repository selects a role-limited roster and joins consenting memberships to activity records. The service aggregates the authorized set, applies filters and sorts before pagination or export. All matching records are processed in application memory. Benchmark and move aggregation to SQL before rolling out to very large institutions.

## Workspace navigation

App.jsx retains the history-based candidate router and lazy-loads the workspace bundle. /workspace is personal, /workspace?org=<id> resolves an institution and /platform requires the platform flag. The view query selects a role-allowed panel. Changing context loads a new document and restores the HTTP-only session. Within a workspace the History API and useSyncExternalStore keep Back and Forward aligned. The selector uses verified memberships. Server checks remain authoritative. Session-bound API calls discard late responses from another login. The same institution forms and usage reports serve both account settings and focused views. Use Refresh to reload permissions or assignments.

Last reviewed 2026-12-28. See [security and deployment](security.md). [Implementation evidence](implementation-status.md) separates verified behavior from design intent. [API inventory](api-inventory.md) lists the actual routes.

## Institutional data

See [organization boundaries](organizations.md). The account workspace loads memberships and invitations via the authenticated organizations client. FastAPI resolves the actor and tenant, then the organizations service applies role and assignment policy. The scoped repository locks the organization, constrains nested operations and writes administrative events in the same transaction. Email tasks store only encrypted invitation references and recheck that the invitation is still valid at delivery. No personal resource accepts an organization grant.

## Runtime topology

Caddy serves the built SPA and strips /api before proxying same-origin requests to FastAPI. PostgreSQL owns application data, task leases and quotas. A migration container gates startup. API and worker use the same non-root image and private volume. The backup service has database access and a separate archive volume. Redis receives transient error metadata and heartbeats. The operations endpoint combines this with database queue counts for administrators. Readiness depends on the database revision. Optional providers and Redis can fail independently. Piston runs in a separate trust domain behind an authenticated HTTPS gateway. See the [runbook](deployment.md).

## Request and trust boundaries

~~~text
Browser   main.jsx -> App.jsx -> workspace -> services/api
                                      | HTTP, JSON or multipart, bearer JWT
FastAPI   app/main.py -> api -> services -> repositories -> PostgreSQL
                                  |         |
                                  |         +-- SQLAlchemy session per request
                                  +-- private file storage, local ML, provider adapters
~~~

The React SPA uses browser history. Selected jobs and retry topics travel through App state. AuthContext subscribes to an in-memory session. The API client coordinates refresh with an HttpOnly cookie. Theme and audience choices remain local preferences. See [authentication](authentication.md) for the full lifecycle.

FastAPI protects private operations with a current-user dependency. The auth router delegates to auth_service, auth_repository and email_service. The security module checks JWT signature and expiry, the active device session and account status on every authorized request. Development can use an ephemeral signing key. Configure trusted origins, a stable signing key and HTTPS in deployment.

User ID checks and resource lookups guard private data. Follow execution session to blueprint to resume to owner. Legacy sessions carry a user ID. Validate nested answer and question relationships within the authorized session. Applications check ownership and status transitions. Jobs form a shared catalog. Only configured publisher IDs can create postings manually. Some routers still perform orchestration and database queries directly, including quick start. Keep new behavior in services and queries in repositories.

## Storage map

PostgreSQL is the operational database. The application tables below exclude alembic_version. Names identify separate persistence boundaries even when screens combine their results.

| Domain | Tables and relationships |
| --- | --- |
| Usage | usage_entitlements selects the plan and tracks the current request window. usage_events records reservations, outcomes, provider counts and cost estimates. resumes.size_bytes records actual bytes for every retained version. |
| Background processing | background_tasks owns encrypted task inputs and transient results. User and resume deletion cascade. See [worker operations](background-tasks.md). |
| Authentication | login_sessions links users to refresh_tokens. email_actions stores one-time link digests. auth_limits holds shared attempt counters. Revision 0009 adds these tables and account timestamps. |
| Identity and files | users owns resumes and user_learning_preferences. resume_analysis holds extracted data. Each version selects an immutable object in local or authenticated Cloudinary storage. |
| Privacy and cleanup | privacy_preferences holds expiring consent and retention settings. pending_removals tracks recovery and erasure work. See [private storage](private-storage.md). |
| Search and tracking | jobs stores normalized postings. job_search_cache stores query results by ID. applications associates a user with a job and its tracked status. |
| Study | learning_roadmaps ties a resume to a role and stores phases. learning_roadmap_items stores skill progress. Resource links and effort ranges are source catalogs under app/data. |
| Preparation | github_repo_dossiers caches repository context. interview_blueprints stores configuration and context. interview_blueprint_competencies, interview_blueprint_questions and interview_blueprint_rubric_criteria describe assessment targets. |
| Active practice | interview_execution_sessions, interview_session_questions, interview_execution_answers and interview_adaptive_decisions hold session state and responses. interview_code_submissions and interview_proctoring_events store additional evidence. |
| Review | interview_answer_evaluations and interview_criterion_evaluations record feedback. interview_scorecards stores the aggregate. |
| Earlier API | interview_sessions, interview_questions and interview_answers belong to the older interview-sessions routes. Keep their data separate. |

Run Alembic from backend. Revisions 0001 and 0002 use current model metadata and therefore may already create later columns on an empty database. Revisions 0003 through 0005 cover interview evidence, camera events and exemplars. Revision 0008 makes the blueprint job foreign key nullable for role-only sessions. Revisions 0006 and 0007 check for existing job fields, cache and roadmap phases before adding them. Presence checks cannot correct wrong types or constraints. Test both empty and prior-version databases for future changes. SQLite test doubles do not exercise PostgreSQL JSONB, enums or full transaction semantics.

## Data provenance and execution

1. Resume upload checks file type and size (PDF/DOCX up to 10 MiB), saves a generated filename and associates metadata with the owner. Text extraction and skill matching supply evidence for comparisons. Browser-only edits do not change persisted analysis.
2. Job discovery normalizes board results and looks up cached IDs by provider, query and location. The normal window is eight hours, with a one-minute minimum on refresh. Failed providers may reuse older results with warnings. JobSpy covers LinkedIn, Indeed and Naukri. Unstop supplements internships. Adzuna requires credentials and runs first. JobSpy and Unstop run on explicit selection or as an empty-result fallback when ENABLE_DISCOVERY_FALLBACK=true. Disable adapters using ENABLE_JOBSPY, ENABLE_UNSTOP or ENABLE_ADZUNA. The idle worker polls configured Adzuna roles every 30 minutes with a PostgreSQL advisory lock and reuses the eight-hour cache. Only configured public terms and location are submitted. This is separate from delayed candidate searches. Ingested listings age out of discovery and ranking 14 days after posting or retrieval, whichever comes first. Saved records retain their job references.
3. Matching uses skill evidence and semantic similarity. Explanation and proof services can use local generation. Match explanations also have a deterministic path. Gaps drive study items. Saved preferences feed scheduling and resource selection. A job-specific plan can add generated project and practice phases.
4. The live client starts via quick-start. A blueprint captures role, resume and optional repository evidence, rubric and fit thresholds. The execution flow submits answers, requests adaptive decisions and grades answers separately. Stored answers support scorecard refresh and gap sync. Without an explicit job, practice uses the entered role with no employer requirements. Job-specific roadmap sync requires a linked job.
5. `services/llm/interview_llama.py` builds provider-independent prompts and response contracts. Python selects topics and checks structured outputs. Project claims, code excerpts and available public documentation inform generation. Background preparation is optional. The model can still make factual errors. A refusal check handles explicit non-answers. Python aggregates rubric scores on 0-5 and derives a 0-100 fit score with default strong/neutral boundaries of 70/50. Proctor events are separate evidence.
6. [AI routing](ai-routing.md) selects configured Gemini, Groq, OpenAI-compatible or Ollama adapters per operation. Policy versions, deadlines and output limits live in `services/llm/policies.py`. The router validates responses and tracks observed failures in each process. Requests to non-loopback models pass through the consent boundary. Local inference is serialized per backend process.

7. The optional task client submits heavy operations to /tasks. PostgreSQL holds the queue and results. Dedicated Python processes claim eligible work with row locking and commit domain changes and completion together. Immediate answer submission, authentication decisions, progress updates and existing result reads remain synchronous.

8. [Usage controls](usage.md) apply at authenticated admission, service operations and each provider attempt. Worker IDs preserve logical credits across retries. PostgreSQL per-account advisory locks serialize admission. Separate database transactions keep failed provider attempts observable.

## Operational boundaries

Browser camera analysis produces client-reported events. Optional Deepgram uploads send audio to an external service and can return word timing and speaker labels. Piston receives source and test input on a separate runner. Repository analysis can read public code. Treat all returned content as untrusted. Keep secrets server-side, bound requests and avoid logging raw inputs. A process health response does not establish database, file, model or provider readiness.

## Project Defence

InterviewWorkspace discovers suggestions separately from selection. The signed-in repository picker uses POST to keep connection handles out of URLs. Inspection and quick start accept selected URLs only. The browser supplies the preview commit map. The API rechecks GitHub access, visibility and the default branch commit before using a versioned cache entry. A changed commit invalidates the launch. The existing dossier, blueprint and question JSON fields retain the evidence snapshot and references. No schema change is required.

The static reader skips symlinks, sensitive paths and files above 120 KB. It ranks up to 16 files with a 24,000-character limit per file and a 160,000-character total budget. Tree-sitter indexes Python, JavaScript, JSX, TypeScript, TSX and Java. Each file is bounded to 18,000 visited nodes and 60 symbols. Tags are syntactic hints. Possible cross-file calls use unique name matches and can miss dynamic dispatch or confuse aliases. Inspect coverage before drawing conclusions. Repository code is never executed.

The existing project_based flow rotates question angles and repositories. The project_defence model writes questions against named symbols. Follow-ups rank references within the parent commit using the answer and attach server-selected evidence. A personal contribution claim can trigger a deeper question within existing session limits. Grading consumes project claims and references. Commit counts and fork status are context only.

## Coding assessments

The workspace loads the editor only when needed. The authenticated coding router delegates to Coding, the organization policy and Bank. Scope 0 is personal practice. Platform administrators curate it. Positive scopes check live tenant membership and suspension. Only organization administrators and placement officers can author, verify, publish or assign institutional problems. Candidates receive a projection of authored content and their own assignments. Reference programs and hidden suites are separate server-side JSON fields. Staff see scores without candidate source. Student work belongs to an enrollment and is removed on membership deletion. Personal coding work is included in account export and erasure.

Revision 0017 adds coding_versions and coding_work. A family and revision identify an immutable question definition. A new revision starts without verification. Verification records the passing exact runtime per language. One assessment covers one version of one problem. Cohort assignment snapshots membership and skips existing assignments. Finalization rechecks access after judging and takes a row lock. Concurrent attempts can consume capacity but only one final result is saved. Candidate editor buffers remain in component memory.

The synchronous gateway accepts at most two active suites per API process. Each suite is metered, starts up to ten independent executions and has a 50 second dispatch budget. Each case has a bounded network timeout, compile CPU and wall limits of 6 and 8 seconds, run CPU and wall limits of 2 and 3 seconds and compile and run memory limits of 512 and 256 MiB. Use a separate isolated VM, authenticated private TLS and external egress restrictions. Gateway failure leaves submission open. The API never evaluates the program locally. Hidden stdout and stderr are discarded. Test outcomes determine the immutable correctness percentage.

Coding interviews use existing personal blueprints, the routed question model, execution sessions, answer evaluation and scorecards. The final submission ID is linked to a personal session under a lock. Answer creation attaches measured evidence in the same transaction. Removing a resume deletes its interview and clears the link. The optional replay API requires the exact saved program and runtime. It cannot change the assessment score.
