# Architectural Decision Log

## Phase 13 - Reusable personal evidence

Keep per-version review metadata with the analysis and derive activity from owned records on demand. No additional skill score is inferred from completion. Institution results remain scoped to eligible members. Students decide whether to claim a newly practiced skill. Job tracking records reflect personal declarations. Removing one only deletes the tracking row. Recurring discovery uses configured public searches so personal documents and authentication sessions are unnecessary.

## Phase 12 - Institutional drives

Keep announcements out of the shared jobs catalog. Extract locally and publish only after officer review. Batch selection resolves to cohort IDs. Membership changes affect visibility immediately. Store drive assessment attempts independently of personal practice. Retain personal interview ownership and associate practice through a generated role title carrying the drive ID. Recheck the candidate and assigned cohort when resolving skills. A matching practice title is a preparation signal only and cannot certify a company result.

## Phase 11 - Student progress and enrollment

Academic batch, branch and semester are reusable labels on a department's custom cohorts. A primary mentor assignment is separate from assessment-specific review rights. Students opt into progress sharing independently for each institution. CSV confirmation uses a short-lived signed fingerprint of the reviewed file and server decisions. Revalidation occurs under the same organization lock as individual invitations. This avoids storing raw CSV files and prevents silent changes between review and confirmation.

## Phase 10 - Workspace navigation

Keep the existing React and Vite stack, session client, design tokens and Motion dependency. Use URL-backed workspace selection instead of saving roles or membership in browser storage. Revalidate on entry and replace the active tenant tree on a switch. The lens illustration follows cubic curves with a damped return to the same focal point. Reduced-motion mode renders a static composition.

## 2026-12-28 - Phase 9 tenant boundaries

Keep personal user ownership independent of institutional membership. Resolve role and scope from current database state on every request so session refresh is unnecessary after revocation. Single-role memberships allow different responsibilities in different institutions. Explicit invitations bind to verified email and require a decision in the account inbox. Pair tenant IDs with resource IDs in foreign keys. Serialize administrative mutations on the organization row to prevent last-admin races. Use separate assessment submissions to avoid exposing personal interview history. The trade-off is serialized writes within a single organization, which needs load testing before high-volume assessments.

## 2026-12-28 - Phase 8 deployment

Retain the existing durable PostgreSQL queue so deployments preserve leases, retries and accounting. Use Redis for bounded operational telemetry, with an explicit unavailable state. Serve the Vite build and API through a single TLS origin to preserve secure cookies. Reuse one backend image for preflight, migrations, workers and API. Require a separate VM for privileged execution because a container shares the host kernel. Keep local inbox capture restricted to loopback staging. These choices permit single-host rehearsals while keeping runner provisioning and public release separate.

Record durable decisions here as the project evolves. Each entry should include the context, decision, consequences, date, and any alternatives considered.

## 2026-12-26 - Phase 2 security boundaries

Keep a single public registration route and an explicit server-side publisher allowlist. Practice without a job stores a nullable job reference to prevent interview inputs from entering shared listings. Require a real job for roadmap sync. Keep GitHub OAuth profile grants on the backend, scoped to the CareerLens user and time limited. Avoid broad repository write scopes. Use a separate fine-grained token for private reads. See [operational constraints](security.md).

## 2026-12-26 - Baseline and maintenance

Keep the current React/Vite SPA and FastAPI monolith. Use Alembic as the schema upgrade path. Early revisions load live ORM metadata, so CI must exercise an empty PostgreSQL database as well as unit tests. Keep mounted legacy APIs until their consumers and data have a retirement plan. The [current architecture](architecture.md) and [verification ledger](implementation-status.md) take precedence over historical implementation notes, including older scoring strategies.

## D-000: First-party authentication and protected resources

- **Status:** Accepted
- **Date:** 2026-11-24
- **Context:** Career records and resumes were accessible through unprotected API identifiers.
- **Decision:** Use Argon2 password hashes and short-lived signed JWT access tokens. All application routes except health and authentication require a bearer token. User-owned resource routes must verify ownership before calling services.
- **Consequences:** Client applications must authenticate before calling protected APIs; new endpoints must use the shared current-user and ownership helpers.

## D-001: Start as a modular monolith

- **Status:** Accepted
- **Date:** 2026-09-02
- **Context:** CareerLens covers several distinct domains but is being built as a learning-oriented major project.
- **Decision:** Use one frontend (originally proposed as Next.js, implemented with React and Vite) and one FastAPI backend with internal module boundaries; do not begin with microservices.
- **Consequences:** Development and debugging stay simpler. Modules must still have clear responsibilities so that future extraction remains possible if justified.

## D-002: Keep existing systems external

- **Status:** Accepted
- **Date:** 2026-09-02
- **Context:** Plugs and Outreach Assistant already exist and serve specialized purposes.
- **Decision:** Preserve both systems and access them later through integration adapters.
- **Consequences:** CareerLens needs normalized contracts and error handling at integration boundaries, but avoids an unnecessary rewrite.

## D-003: Keep AI/NLP out of API routes

- **Status:** Accepted
- **Date:** 2026-09-02
- **Context:** Model-backed logic needs testing, evaluation, and iteration independent of HTTP concerns.
- **Decision:** Place AI/NLP logic behind service-facing interfaces rather than inside FastAPI route handlers.
- **Consequences:** Route handlers remain thin; model choices can evolve with less impact on the API.

## D-004: Persist interview blueprints as validated aggregates

- **Status:** Accepted
- **Date:** 2026-11-16
- **Context:** Interview practice needs a repeatable role-specific plan and
  rubric before a conversational session can begin.
- **Decision:** Store an `InterviewBlueprint` with child competency, ordered
  question, and rubric records. Generate it in a service through the existing
  provider-neutral LLM interface, validate structured output and grounding,
  then persist the aggregate atomically through a repository.
- **Consequences:** Blueprint retrieval is deterministic and auditable, and
  later sessions can reference a stable plan. Provider output that cannot be
  grounded is rejected; no candidate performance scores are generated at this
  stage. The development `init_db.py` registration remains the schema setup
  mechanism until migration tooling is introduced.
- **Alternatives considered:** Keeping blueprints only in memory would lose
  reproducibility; changing the existing `InterviewSession` question table
  would mix planning with execution and risk breaking current APIs.

## D-005: Isolate executable sessions from the legacy interview tables

- **Status:** Accepted
- **Date:** 2026-11-16
- **Context:** The repository already contains an older mock-interview
  session API with different lifecycle values and answer contracts.
- **Decision:** Implement J5.2 with `InterviewExecutionSession`, immutable
  `InterviewSessionQuestion` snapshots, and `InterviewSessionAnswer` records.
  Creation and answer/progress updates are transactional, and the next
  question is always derived from persisted question order and answers.
- **Consequences:** Existing interview APIs remain compatible while the new
  blueprint engine has explicit created/in-progress/completed lifecycle
  semantics. The source blueprint is never mutated; future evaluation can
  reference stable session snapshots.
- **Alternatives considered:** Altering the existing `interview_sessions`
  table would require a risky lifecycle migration and could break committed
  clients and tests.

## D-006: Make adaptivity an explicit idempotent operation

- **Status:** Accepted
- **Date:** 2026-11-16
- **Context:** LLM generation is slow and may fail, while answers must remain
  durable and repeatable interview decisions must not create duplicate
  follow-ups.
- **Decision:** Keep answer submission synchronous and deterministic. Expose a
  separate adaptive-decision request after a planned answer. Generate outside
  database locks, then use a short locked transaction plus a unique
  session/parent-question constraint to persist one `continue` or one
  follow-up decision. Follow-ups are session-question snapshots ordered
  immediately after their parent.
- **Consequences:** Provider failures are safely retryable and cannot lose a
  submitted answer. Concurrent requests may duplicate provider work, but only
  one persisted decision wins and subsequent requests return it. Adaptivity is
  bounded to one follow-up per planned question and three per session.
- **Alternatives considered:** Calling the provider while holding the session
  row lock would simplify serialization but would hold a database lock during
  network latency and increase contention.

## D-007: Persist rubric-grounded answer evaluations and scorecards

- **Status:** Accepted
- **Date:** 2026-11-16
- **Context:** Executed interview answers need explainable feedback and a
  repeatable aggregate without blocking answer submission or making hiring
  decisions.
- **Decision:** Evaluate answers in a separate service using the persisted
  blueprint rubric and provider-neutral structured JSON. Persist one
  criterion-level evaluation per answer and one derived scorecard per
  execution session. Provider calls occur before the short persistence
  transaction; uniqueness constraints make retries idempotent.
- **Consequences:** Scores are auditable and pending answers are explicit.
  Provider failures leave session answers unchanged. The scorecard is
  advisory only and does not alter progression or rank candidates. A future
  migration must create the evaluation tables and snapshot rubric criteria on
  execution questions.
- **Alternatives considered:** Recomputing evaluations on every read would
  lose reproducibility; adding scoring to answer submission would make
  provider availability a prerequisite for completing an interview.

## D-008: Constrain structured interview generation at the provider boundary

- **Status:** Accepted
- **Date:** 2026-11-17
- **Context:** Local Ollama models sometimes returned prose instead of the
  JSON required by blueprint and answer-evaluation schemas.
- **Decision:** Keep the existing provider abstraction, add native Ollama JSON
  schema requests for providers that support them, parse one unambiguous JSON
  object centrally, and validate it with the existing Pydantic models. Allow
  at most one corrective retry for output or grounding validation failures.
  Provider connectivity and timeout errors propagate without retry, and no
  invalid output is persisted.
- **Consequences:** Compatible models receive stronger structural guidance and
  malformed responses fail predictably. Model capability still matters; a
  model that cannot satisfy the schema remains an explicit provider failure.
- **Alternatives considered:** Relying only on prompt instructions was less
  reliable. Adding a second LLM framework would increase dependencies and
  obscure the replaceable provider boundary.

## D-009: Structured LLM generation observability and safe error classification

- **Status:** Accepted
- **Date:** 2026-11-20
- **Context:** Structured LLM workflows (blueprints, adaptive follow-ups, answer scorecards) require visibility into stage latencies, retries, and failure reasons without exposing candidate resume details, prompt contents, or evaluation text in logs.
- **Decision:** Introduce a lightweight LLM observability module with structured JSON event logging, explicit failure categorization (`GenerationFailureCategory`), per-attempt stage timing metrics (provider wait, JSON parsing, Pydantic validation, grounding checks), and scoped correlation contexts. Restrict logged fields strictly to safe telemetry and non-sensitive provider metadata.
- **Consequences:** Production and test environments gain traceable generation observability and error categorization without leaking candidate PII or evaluation text. Services log timings predictably and failure categories map cleanly to retry and monitoring semantics.
- **Alternatives considered:** Logging raw prompts and responses would compromise user privacy and leak candidate data; generic Python exception logging lacked structured telemetry and granular stage timings.

## D-010: Semantic CSS theme tokens and dark/light mode toggle

- **Status:** Accepted
- **Date:** 2026-11-20
- **Context:** Hardcoded dark arbitrary Tailwind values (`bg-[#0a0a0a]`, `text-white/35`) caused severe low-contrast readability defects (failing WCAG AA) and prevented light theme support across workspaces.
- **Decision:** Establish semantic CSS variables (`--cl-bg`, `--cl-surface`, `--cl-text`, `--cl-text-soft`, `--cl-muted`, `--cl-faint`, `--cl-border`, `--cl-accent`, `--cl-input-bg`) for both dark (`[data-theme="dark"]`) and light (`[data-theme="light"]`) themes. Persist the chosen mode in `localStorage` with OS color-scheme fallback and provide an accessible toggle in `Topbar`.
- **Consequences:** All components across Dashboard, Jobs, Resumes, Roadmaps, and Interviews adapt uniformly with high-contrast text and cohesive styling in both dark and light modes.
- **Alternatives considered:** Scoped per-page dark classes resulted in duplicated, divergent color rules and visual bugs.

## D-011: Audience persona lenses and light/dark theme contrast correction

- **Status:** Accepted
- **Date:** 2026-11-24
- **Context:** The Overview Page mixed disparate career metrics without distinguishing between the needs of students/freshers (entry roles, project proof, 8-week foundation roadmaps) and working professionals (commercial impact, senior/staff roles, architecture deltas). Additionally, arbitrary dark gradients (`linear-gradient(..., #0f1722)`), unreadable pastel status text (`text-red-100`, `text-emerald-100` on light backgrounds), and poor button contrast in light mode degraded visual legibility.
- **Decision:**
  1. Introduce an interactive Audience Persona Selector on the Overview Page (`student`, `professional`, and `unified`), tailoring the hero banner, KPI metrics, career journey blueprints, recommended opportunities, and skill gap radar to the active lens.
  2. Wire up top-level workspace navigation (`onNavigate`) across the Overview Page to provide a direct launchpad into Resume, Jobs, Roadmap, and Interview workspaces.
  3. Correct light and dark mode CSS tokens: replace hardcoded dark color stops with semantic CSS variables (`var(--cl-surface-muted)`), add `--cl-accent-contrast` (`#090d14` in dark, `#ffffff` in light) for crisp button text contrast, and replace low-contrast Tailwind text utilities with semantic status tokens (`var(--cl-danger)`, `var(--cl-success)`).
- **Consequences:** The overview experience is cleanly organized and immediately relevant to both early-career students and experienced professionals. Both light and dark modes achieve full WCAG AA contrast compliance without visual clipping or inverted gradients.
- **Alternatives considered:** Creating entirely separate page routes for students and professionals would duplicate workspace navigation and fragment the application monolith.

## D-012: Frontend authentication state integration and animated credential experience

- **Status:** Accepted
- **Date:** 2026-11-24
- **Context:** Following the backend first-party authentication milestone (D-000), the frontend lacked an authentication layer, login/registration UI, and token management, leaving client requests unauthenticated. Furthermore, the backend strictly requires >= 12 character passwords (hashed with Argon2), which needed clear user guidance and visual feedback.
- **Decision:**
  1. Install `lucide-react` for security and form iconography and `motion` for physics-based spring animations.
  2. Build a comprehensive authentication UI (`AuthPage` and `AuthModal`) featuring spring-animated tab switching between Sign In and Create Account, dynamic password strength meter with live validation of the 12-character requirement, password visibility toggle, error/success banners, and 1-click demo account quick-fill.
  3. Create `AuthContext` to manage authentication state, automatic session re-verification with `/auth/me`, and persistent local storage synchronization.
  4. Integrate `getAuthHeaders()` into frontend API services and update `Topbar` and `Sidebar` with authenticated user profiles, initials avatar, and sign-out controls.
  5. Add `OPTIONS` and `DELETE` methods to backend CORSMiddleware to prevent preflight blocking of custom `Authorization` headers.
- **Consequences:** Users can register and log in with immediate animated visual feedback. All frontend requests transmit bearer tokens when authenticated. The UI adapts seamlessly to dark and light modes.
- **Alternatives considered:** Relying purely on basic un-animated forms would result in high user friction and failed registrations due to the backend's 12-character password minimum.

## D-013: Grounded deterministic fallback for match explanations during LLM provider downtime

- **Status:** Accepted
- **Date:** 2026-11-24
- **Context:** The `/matching/resumes/{resume_id}/jobs/{job_id}/ai-explanation` endpoint relies on local LLM generation (Ollama) solely to formulate the candidate-facing `why_it_fits` text sentence, while `gap`, `next_step`, and underlying matching scores are already computed deterministically from verified resume evidence. When the local Ollama instance is not running, times out, or encounters errors, the API previously threw an uncaught provider error that mapped to HTTP 503 (`Service Unavailable`), breaking job intelligence in the UI and polluting client console logs. Additionally, generic `except Exception` blocks in the endpoint handler inadvertently masked `HTTPException` (such as 401 Unauthorized or 403 Forbidden from resume ownership checks) into 503 errors.
- **Decision:**
  1. Implement `build_deterministic_why_it_fits()` in `job_explanation_service.py` to deterministically synthesize candidate-facing alignment text directly from verified matched required skills, matched preferred skills, and evidence source types (projects, experience, education).
  2. Wrap LLM generation in `generate_job_explanation()` with graceful fallback: if the LLM provider fails or is unreachable, log a warning and fall back to the grounded deterministic `why_it_fits` text rather than failing the request.
  3. Explicitly re-raise `HTTPException` before generic exception handling in `match_explaination.py` to prevent security and validation exceptions from masking as 503 errors.
  4. Update `embedding_service.py` to attempt `local_files_only=True` for SentenceTransformer loading first, eliminating HuggingFace network retry timeouts during offline operation.
- **Consequences:** The job intelligence workspace remains fully operational and highly available even when local LLM services are offline or under heavy load. The resulting explanations strictly adhere to CareerLens grounding rules (never hallucinating skills or unverified experience). Authorization errors (403) and resource errors (404) are accurately reported with their true HTTP status codes.
- **Alternatives considered:** Failing the entire match intelligence endpoint with 503 whenever Ollama is offline degraded user experience for a supplementary feature whose underlying match data was already completely calculated and available.

## D-014: Berri MasterMind interactive interview room and Berri Proctor integrity verification

- **Status:** Accepted
- **Date:** 2026-11-25
- **Context:** The interview workspace was limited to static scorecard reviews of past sessions without a live, voice/face-enabled interactive interview taker. Furthermore, modern recruitment screening demands integrity verification (proctoring telemetry for tab switches, blur, and copy/paste) alongside hyper-actionable candidate coaching (exemplar STAR model answers, speech pacing/filler word analysis, and closed-loop roadmap synchronization).
- **Decision:**
  1. **Berri Proctor Integrity Layer:** Created `ProctoringEvent` model (`interview_proctoring_events` table) and `InterviewProctoringService` to capture telemetry events (`tab_switch`, `window_blur`, `paste_detected`, `no_face`, `multiple_faces`, `audio_anomaly`), computing an integrity trust score (0-100) and chronological timeline.
  2. **Interactive Audio/Video Interview Room:** Built `HardwareCheckScreen` (camera mirror, Web Audio RMS microphone volume meter, speaker test, and network latency check) and `LiveInterviewRoom` (pulsing AI waveform with state awareness, speech synthesis question playback, live Web Speech API speech-to-text, video mirror, and candidate code/scratchpad drawer).
  3. **MasterMind Exemplar Coaching Engine:** Built `InterviewModelAnswerService` and `ModelAnswerModal` to formulate staff-level STAR model answers, pinpoint exact missing technical nuances, calculate delivery metrics (WPM, filler words count/detected, clarity score), and compare candidate transcripts with benchmarks.
  4. **Closed-Loop Ecosystem Synergy:** Implemented `InterviewRoadmapSyncService` (`POST /sync-roadmap`) enabling 1-click provisioning of identified interview weaknesses directly into the candidate's CareerLens `LearningRoadmap`.
- **Consequences:** CareerLens delivers a complete, enterprise-ready AI interview and proctoring suite with dual modes (Practice Coaching vs Proctored Screening), operating at $0 external cost via browser-native Web Audio/Speech APIs and resilient local/free-tier LLM fallbacks.
- **Alternatives considered:** Relying on third-party paid interview APIs (e.g. Agora or proprietary proctoring platforms) would incur recurring per-minute cloud costs and vendor lock-in.

## D-015: Resume-Grounded AI Interview Generation and Modernized Candidate Studio UX

- **Status:** Accepted
- **Date:** 2026-11-27
- **Context:** Previously, starting an interview session in `InterviewWorkspace` required candidates to manually type an arbitrary numeric session ID (e.g. `10`), with no connection to the resumes uploaded in the "Resume" section. Candidates could not select their uploaded resume, preview the extracted skills/projects, or generate an interview specifically questioning them on their background. Furthermore, if Ollama was not running locally, blueprint generation failed with 503 Service Unavailable, and question responses lacked explicit resume evidence callouts.
- **Decision:**
  1. **Resume-Grounded Quick Start (`POST /interview-preparation/resumes/{resume_id}/quick-start`):** Created a unified endpoint that accepts a target role, interview mode, and question count, automatically resolves a matching job context, generates a resume-grounded blueprint, creates an execution session, and transitions it to `in_progress`.
  2. **Grounded Deterministic Fallback (`build_deterministic_interview_blueprint_payload`):** Implemented an offline-resilient generator that extracts verified projects (e.g. NagarSetu), frameworks, and experience substrings from `StructuredResume` and `CategorizedSkillResult`. Each question carries `supporting_resume_evidence` that strictly matches the candidate's resume text, ensuring zero 503 failures when Ollama is offline.
  3. **Resume Evidence in Execution Questions:** Extended `InterviewSessionQuestionResponse` with `supporting_resume_evidence` populated via `BlueprintQuestion` relationship, and populated `questions` array directly in `InterviewExecutionSessionResponse`.
  4. **Modernized Interview Workspace UI:** Redesigned `InterviewWorkspace.jsx` with uploaded resume selection cards, live resume intelligence snapshot (projects, core skills chips), target role selector chips, interview duration toggles, 1-click launch button, recent practice sessions history, and collapsible manual ID drawer.
  5. **Enhanced Live Interview Room UI:** Added prominent Grounded Resume badges in top HUD, dedicated `[Resume Grounding]` evidence callout pills on question cards, STAR delivery tips, and dynamic reactive visualizer orb states.
- **Consequences:** Candidates can start an AI interview on their uploaded resume with a single click. Every question directly probes claimed projects, technologies, and achievements. The module functions reliably with or without an active local LLM instance.
- **Alternatives considered:** Requiring users to first navigate to Jobs and manually generate a blueprint added unnecessary friction and prevented practicing directly against one's own uploaded resume.

## D-016: Resilient Live Media Stream Lifecycle, Realtime Voice Activity Visualizer, and Dual-Modal Answer Acceptance Architecture

- **Status:** Accepted
- **Date:** 2026-11-27
- **Context:** In `LiveInterviewRoom`, users encountered three critical UX blockers:
  1. The camera mirror rendered pitch black despite permissions being granted. This was caused by the unmount cleanup in `HardwareCheckScreen` calling `track.stop()` when proceeding into the interview room, while `LiveInterviewRoom` lacked automatic media track re-acquisition.
  2. Candidates had no visible confirmation that their voice was being heard. In Chromium/Edge, the Web Speech API automatically fires `onend` on brief pauses, permanently stopping listening without persistent intent. Additionally, the response display was a read-only container, preventing candidates from typing, editing typos, or dictating freely.
  3. Candidates were uncertain whether their response was actually accepted upon clicking "Submit Answer". The UI lacked visible state feedback, transition affirmations, and did not correctly pass the newly created answer ID to model answer comparisons.
- **Decision:**
  1. **Preserved Stream Handover & Auto-Recovery:** In `HardwareCheckScreen`, added `proceedingRef` to prevent track termination upon room entry. In `LiveInterviewRoom`, introduced automated media track validation and fallback re-acquisition via `navigator.mediaDevices.getUserMedia`, accompanied by an HD mirror HUD with corner framing guides, status badges, and device toggles.
  2. **Continuous Speech Recognition with Persistent Intent:** In `useSpeechRecognition`, implemented `isListeningIntendedRef` to automatically restart recognition across natural speech pauses while preserving deliberate stop events.
  3. **Real-Time Voice Activity Visualizer & Dynamic VU Meter:** In `useAudioMeter` and `LiveInterviewRoom`, engineered a 5-bar dynamic animated audio equalizer powered by Web Audio API frequency analysis, with explicit status pills: "🟢 Hearing Your Voice (Speaking)", "🟡 Mic Active • Dictate or Type", and "⚪ Mic Paused".
  4. **Dual-Modal Candidate Answer Editor:** Replaced the static read-only container with an interactive, responsive `<textarea>` synchronized in real-time with speech-to-text dictation, live interim preview, character and word counters, and direct keyboard editing.
  5. **Affirmative Answer Acceptance Transition:** Updated submission logic to extract the newly saved answer ID from `InterviewExecutionSessionResponse`, display a reassuring acceptance banner ("✅ Question X Accepted! Response recorded & evaluated successfully"), seamlessly transition to the next question with fresh timers, and trigger AI question speech synthesis.
- **Consequences:** Eliminates camera blackouts and silent microphone timeouts. Candidates enjoy enterprise-level visual certainty of voice capture, dual dictation and typing capabilities, and clear feedback throughout the interview lifecycle.
- **Alternatives considered:** Relying solely on voice dictation without manual typing was rejected because technical terms and system design names frequently require manual typing or quick correction.

## D-017: Resilient Deterministic Evaluation Fallback and Exemplar STAR Answer Presentation

- **Status:** Accepted
- **Date:** 2026-11-28
- **Context:** Calling `POST /interview-preparation/sessions/{session_id}/answers/{answer_id}/evaluate` triggered 503 Service Unavailable when the local Ollama LLM service was unconfigured, unreachable, or timed out. Furthermore, candidates reviewing their scorecards lacked an immediate view of the better answer they could have given (exemplar response) directly within each evaluated question card.
- **Decision:**
  1. **Deterministic Grounded Evaluation Fallback:** In `InterviewEvaluationScorecardService.evaluate_answer`, implemented `build_deterministic_answer_evaluation` to catch provider outages and timeouts when `provider is None`. The fallback scores answers across configured rubric criteria (1-5 scale based on technical depth, keyword overlaps, and STAR structure), ensures verbatim evidence excerpts from the answer, and derives grounded strengths, improvement areas, and actionable feedback without failing with 503.
  2. **Exemplar Better Answer Synthesis:** Enriched `AnswerEvaluationResponse` with `better_answer` (a staff-level STAR model answer) and `missing_nuances` (specific engineering gaps), dynamically generated via `build_deterministic_model_answer`.
  3. **Direct Scorecard Presentation:** Updated `QuestionEvaluationCard.jsx` to render a prominent "Better Answer You Could Have Given (STAR Exemplar)" block alongside "Key Nuances to Include Next Time" badges directly beneath the candidate's response.
- **Consequences:** Eliminates 503 errors during answer evaluation even when Ollama is completely offline. Candidates receive immediate, concrete coaching on how to structure a higher-scoring response for every question.
- **Alternatives considered:** Requiring an active Ollama instance for evaluations was rejected because offline resilience is essential for local development and reliable student practice sessions.

## D-018: Real-Time Spoken Dialogue Sync & Strict Proctoring Ejection Threshold

- **Status:** Accepted
- **Date:** 2026-11-28
- **Context:** In `LiveInterviewRoom`, candidates experienced two critical UX and integrity deficiencies:
  1. Spoken voice was captured by the underlying Web Speech API, but candidate words and letters only updated in the answer dialogue box on finalized sentences (`transcript`), leaving words and letters uttered in real time trapped in a separate interim container. Candidates perceived that their voice was not being heard or reflected in their response box. In addition, microphone listening was dependent on the `onEnd` callback of AI question speech synthesis, which failed to trigger if browser autoplay policies blocked or paused speech synthesis.
  2. In Proctored Mode, tab switching and external window blurring only recorded telemetry events in the background without candidate-facing friction. The interview presented no visible warning modal and permitted arbitrary tab switching without penalty. The candidate was not held accountable to integrity boundaries and could not be ejected upon repeated infractions.
- **Decision:**
  1. **Real-Time Voice Streaming in Answer Dialogue Box:** Linked `<textarea value={displayedAnswer}>` to dynamic composite state: `displayedAnswer = interimTranscript ? (candidateAnswer ? `${candidateAnswer.trim()} ${interimTranscript.trim()}` : interimTranscript.trim()) : candidateAnswer`. Words and letters appear instantly inside the response box as they are uttered. When speech chunks finalize (`onFinalChunk`), the text commits cleanly to `candidateAnswer` and clears `interimTranscript` without duplication or cursor thrashing.
  2. **Proactive Listening Lifecycle:** Ensured speech recognition starts proactively whenever the microphone is unmuted, independent of speech synthesis callbacks, with active fallback recovery.
  3. **Strict 3-Warning Integrity & Immediate Ejection Engine:** In `proctored` mode, `visibilitychange` and window `blur` events are debounced (1200ms) and mapped to integer violation counters:
     - Violations 1, 2, 3: Trigger an audible warning chime and an unignorable modal overlay detailing the specific violation ("Tab Switch Detected" or "Application Focus Lost / External App Opened"), timestamp, warning count ("Warning X of 3"), and rule reminder.
     - Violation > 3 (4th violation): Triggers an immediate disqualification event, plays a critical alert chime, halts all camera/mic tracks, terminates speech recognition/AI speech, and replaces the interview UI with an unequivocal full-screen Termination & Disqualification View detailing the exact violation audit trail and expulsion reason.
     - Practice Mode: Softly logs telemetry events without modal interruptions or disqualifications.
- **Consequences:** Provides candidates with instant visual certainty that their spoken words and letters are transcribed live into the response box, while delivering strict, enforceable integrity boundaries for proctored screening assessments.
- **Alternatives considered:** Relying solely on post-interview proctoring scorecards without real-time warnings failed to prevent active cheating and did not satisfy requirements for immediate disqualification.

## D-019: Tab-Switching Event-Loop Stabilization, Background Speech Pause, and Audio Meter Throttling

- **Status:** Accepted
- **Date:** 2026-11-28
- **Context:** During proctored interview testing in Chromium/Edge, switching browser tabs caused severe client-side performance degradation, unresponsiveness, and delayed warning modals. Profiling revealed three primary bottlenecks:
  1. Chromium immediately aborts Web Speech API (`webkitSpeechRecognition`) instances in background tabs. An eager auto-restart inside `recognition.onend` triggered an infinite synchronous restart loop in the background, saturating the JavaScript main thread.
  2. `useAudioMeter` dispatched React state updates (`setAudioLevel`, `setIsSpeaking`) on every animation frame (60-144fps), causing excessive component re-renders that delayed event handling upon tab switching.
  3. Side effects (nested `setState` calls, `AudioContext` re-instantiation, and network requests) were executed inside `setProctorViolations` functional updaters, leading to React scheduler thrashing.
- **Decision:**
  1. **Background Speech Pause & Debounced Re-engagement:** In `useSpeechRecognition`, recognition auto-restart is explicitly guarded with `!document.hidden` and debounced by 300ms. On `visibilitychange`, listening resumes cleanly once the tab is in the foreground.
  2. **Throttled & Gated Audio Metering:** In `useAudioMeter`, audio sampling skips frames while `document.hidden` is true, throttles state dispatches to ~25fps (40ms), and only triggers state updates if the audio level delta is $\ge 3\%$ or voice activity status changes.
  3. **Pure State Updates & Persistent Audio Context:** Extracted violation counters into a ref (`violationCountRef`), removed nested `setState` calls and side effects from state updaters, and reused a single persistent `AudioContext` (`chimeContextRef`) across warning chimes.
- **Consequences:** Tab switches in proctored mode now execute instantaneously with zero page lag or browser freeze, warning modals appear immediately upon tab blur or switch, and candidate response interactions remain smooth.
- **Alternatives considered:** Disabling speech recognition altogether during proctored sessions was rejected because voice-based candidate assessment is a core platform capability.

## D-020: Candidate Facial Registration Gating and Real-Time Multi-Face Integrity Detection

- **Status:** Accepted
- **Date:** 2026-11-28
- **Context:** In proctored interview scenarios, candidates could enter sessions without verifying that their face was framed according to interview standards. Additionally, the proctoring engine lacked authentic real-time detection for multiple faces or secondary individuals appearing in the camera view. Initial naive 1D column projection approaches were vulnerable to false alarms from background clutter (such as beige wall alcoves, folded clothes, or curtains with skin-like chromaticity).
- **Decision:**
  1. **Zero-Dependency Native & Canvas Face Detection Engine (`useFaceDetection`):** Engineered a lightweight computer vision hook utilizing the W3C Shape Detection API (`window.FaceDetector`) with an automatic HTML5 Canvas 2D block spatial clustering fallback.
  2. **Biometric Contrast & Spatial Blob Filtering:**
     - Divides 160x90 frames into a 16x9 grid of 10x10 blocks.
     - YCbCr skin tone detection is coupled with local standard deviation ($\sigma$) luminance contrast verification. Real human facial features (eyes, eyebrows, nostrils, mouth) exhibit $\sigma \ge 12$, whereas smooth background objects (fabrics, blankets, wall alcoves) have flat illumination ($\sigma < 9$) and are discarded.
     - 2D BFS flood-fill groups connected face blocks into spatial blobs.
     - Enforces anthropometric criteria: head top $y_{\min} \le 45\%$ of frame height (rejecting bottom-resting clutter), head aspect ratio $0.65 \le H/W \le 2.2$, minimum mass $\ge 180$ skin pixels, and secondary face mass ratio $\ge 35\%$ of primary candidate head with $\ge 35$px Euclidean center separation.
  3. **Temporal Persistence Hysteresis:** Requires sustained multi-face presence across at least 2 consecutive detection cycles ($\approx 1.5$s) before committing `faceCount > 1`, eliminating momentary lighting flickers, shadows, or autofocus artifacts.
  4. **Pre-Flight Face Identity Registration & Gating (`HardwareCheckScreen`):** Implemented mandatory facial identity registration before room entry. The candidate's face must be fully visible and centered as exactly one face. Clicking "Register & Verify Face" captures a timestamped identity snapshot thumbnail. "Enter AI Interview Room" remains disabled until `hasCamera && hasMic && isRegistered && faceCount === 1`.
  5. **Real-Time Multi-Face Proctoring Alerts (`LiveInterviewRoom`):** When `faceCount > 1` during a live interview:
     - Camera HUD brackets pulse red with an alert banner: `⚠️ MULTIPLE FACES DETECTED (${faceCount} Persons in View)`.
     - In proctored mode, debounces multi-face integrity violations (4.5s window), logs `multiple_faces` proctoring telemetry, sounds warning chimes, and presents an unignorable Integrity Warning modal.
     - Violations contribute to the 3-warning limit; exceeding 3 violations triggers immediate assessment termination and disqualification.
- **Consequences:** Guarantees that only properly framed, registered candidates can initiate interviews, eliminates false alarms from background furniture/clothes, and provides authentic, real-time enforcement whenever a secondary individual enters the camera view.
- **Alternatives considered:** Relying on third-party cloud face-detection APIs was rejected to avoid recurring per-minute streaming costs, external network latency, and vendor lock-in. 1D histogram column projection was superseded by 2D block spatial BFS clustering to eliminate false positives from background clutter.

## D-021: Fullscreen Lockdown Enforcement, Screen Shortening Detection, and Studio Interviewer UX

- **Status:** Accepted
- **Date:** 2026-11-29
- **Context:** In proctored interview examinations, candidates could exit fullscreen, minimize the assessment window, or shorten/tile the window into a split-screen configuration to consult unauthorized materials (e.g. LLMs, notes, or messaging apps) without tripping traditional tab-visibility listeners. Furthermore, the existing frontend relied on generic AI tropes (such as generic cartoon sparkles in a circle and cookie-cutter dark containers) rather than an authoritative, bespoke executive interview suite.
- **Decision:**
  1. **Fullscreen Lockdown & Automatic Browser Entry (`HardwareCheckScreen` & `LiveInterviewRoom`):**
     - Initiates `requestFullscreen()` directly on user confirmation when entering the live room from Hardware Check, and verifies/requests fullscreen upon room mount.
     - Subscribes to `fullscreenchange` and `webkitfullscreenchange`. If fullscreen is exited in proctored mode, immediately triggers a `fullscreen_exit` integrity violation, sounds an audio warning chime, presents a fullscreen security lockdown modal, and logs security telemetry.
  2. **Screen Shortening & Window Resize Detection:**
     - Subscribes to window `resize` events. If the window dimensions are shortened or tiled below assessment parameters ($< 82\%$ available display width, $< 72\%$ display height, or $< 1024 \times 600$ px while not in fullscreen), triggers `screen_resized` ("Window Shortened / Split-Screen Detected").
     - Violations contribute to the 3-warning proctoring budget; exceeding 3 violations terminates the assessment with immediate candidate disqualification.
  3. **Bespoke Executive Studio Redesign:**
     - Replaced generic AI sparkles with a 20-band dynamic Acoustic Neural Examiner visualizer reacting in real time to speech synthesis and microphone input.
     - Upgraded the camera feed to a broadcast studio monitor with laser-etched reticles, verified biometric identity certificate badges, and an audio VU meter with dB graduations.
     - Added an IDE/studio-grade answer console with real-time STAR framework hints, live streaming transcription ribbons, and `Ctrl + Enter` / `Cmd + Enter` quick-submission keyboard shortcuts.
- **Consequences:** Proctored interviews are completely secured against window minimization and split-screen browsing, while candidate experience is elevated to an authoritative, professional enterprise standard.
- **Alternatives considered:** Relying solely on `visibilitychange` was insufficient because window resizing and split-screen tiling retain document visibility while compromising proctoring integrity.

## D-022: Immersive Fullscreen Stage, Floating Corner PiP Camera, and Chakra AI-Inspired Dialogue

- **Status:** Accepted
- **Date:** 2026-11-30
- **Context:** During live interview sessions, the application's global sidebar and top navigation distracted candidates, and the camera feed occupied half the viewport, cramping the interviewer interaction stage. Candidates requested an immersive full-screen experience with no sidebar, a floating corner camera mirror (with toggles between bottom-right and bottom-left), and a production-grade conversational dialogue console inspired by HackerRank Chakra AI featuring word-level animated question reading.
- **Decision:**
  1. **Pure Fullscreen Stage Container:** Wrapped `LiveInterviewRoom` in a full-viewport fixed overlay (`fixed inset-0 z-50 h-screen w-screen bg-[#07090e]`) that completely covers the sidebar and top navigation bars, ensuring a dedicated, high-focus assessment environment.
  2. **Floating Picture-in-Picture (PiP) Candidate Studio Card:** Repositioned the candidate's camera mirror from a half-screen block to an unobtrusive floating PiP card (`fixed bottom-5 right-5 z-40` or `bottom-5 left-5`), complete with a 1-click swap toggle (`ArrowLeftRight`), biometric reticle overlay, calibrated 0-100% audio VU meter, and real-time face alignment badges.
  3. **HackerRank Chakra AI-Inspired Conversational Stage:**
     - Positioned the conversational interaction at center stage with glassmorphic cards, crisp typography, and an interactive Chakra AI indicator.
     - Provided structured STAR methodology guidance chips (`Situation`, `Task`, `Action`, `Result`), real-time speech stream visualization, live word pacing feedback, and `Ctrl + Enter` / `Cmd + Enter` quick keyboard submission.
  4. **Dynamic Word-by-Word Karaoke Reading Animation:**
     - Enhanced `useSpeechSynthesis` with `onBoundary` callbacks to track the active spoken word index in real time.
     - Animated each word with radiant gradient highlights and glow effects as the AI speaks, maintaining full screen-reader accessibility through hidden text nodes.
- **Consequences:** Eliminates UI clutter, maximizes candidate focus, elevates visual quality to modern enterprise standards, and provides an engaging, interactive interview experience for students and professionals.
- **Alternatives considered:** Keeping the sidebar visible in a collapsed state was considered but rejected because an authentic proctored interview demands zero external distractions.

## D-023: Multi-Provider Free LLM Routing and Static GitHub Code-Deep Interviewing

- **Status:** Accepted
- **Date:** 2026-12-01
- **Context:** CareerLens previously hardcoded `OllamaGenerationProvider` across interview services, causing local setups without a running Ollama daemon to rely heavily on deterministic templates. Additionally, project interview questions only saw one-line resume project summaries rather than actual implementation code, making project questions generic and preventing resume-vs-code authenticity checks.
- **Decision:**
  1. **Zero-Dependency Multi-Provider Free AI Router (`router_generator.py`):** Added `OpenAICompatibleGenerationProvider` and `FallbackChainGenerationProvider` supporting Google AI Studio Free Tier (`GEMINI_API_KEY`), Groq Free Tier (`GROQ_API_KEY`), custom OpenAI-compatible endpoints (`LLM_API_URL`), and local Ollama (`OllamaGenerationProvider`) with task-based `fast` vs `reasoning` model selection and deterministic fallback safety.
  2. **Static Read-Only GitHub Repository Inspector (`github_repo_service.py`):** Inspects public (or transient token/OAuth-ready private) GitHub repositories exclusively via read-only HTTPS REST calls to `api.github.com` with strict SSRF validation, commit-SHA DB caching (`github_repo_dossiers`), `.env`/key exclusion, regex secret redaction, and `<untrusted_repo_data>` prompt-injection isolation. Never clones or executes user code.
  3. **Balanced Question Mix & Live Code Context:** `interview_blueprint_service.py` pairs 20-line code snippets (`code_context` rendered read-only in `LiveInterviewRoom.jsx`) with broad resume skill verification (`unverified_resume_skills`) and debugging/STAR prompts.
  4. **Resume-vs-Code Authenticity & Adaptive Gap Loop:** `interview_evaluation_scorecard_service.py` computes an Ownership & Authenticity Audit ("Claimed on Resume" vs "Evidenced in Repository" vs "Defended Verbally"), `adaptive_interview_service.py` escalates strong architectural answers to concurrency/transaction internals, and `interview_roadmap_service.py` automatically syncs weak competencies and missing repository engineering practices into `LearningRoadmapItem`.
- **Consequences:** Works at $0 API cost across cloud free tiers or local models, transforms project interviews into deep code-anchored assessments, and prevents server-side code execution or prompt-injection risks.
- **Alternatives considered:** Cloning repositories locally or wrapping consumer web-cookie proxies was rejected due to execution/SSRF risks, cookie fragility, and Terms-of-Service exposure.

## D-024: Task-First Frontend Hierarchy, Native URL Routing, and WCAG-AA Teal Palette

- **Status:** Accepted
- **Date:** 2026-12-03
- **Context:** Usability and viewport inspection at `1440×900` and `390×844` showed excessive pre-content chrome, horizontal mobile navigation overflow, modal focus escaping the sign-in dialog, hardcoded overview readiness metrics for unauthenticated/new users, and planning panels pushing primary learning tasks below the first screen.
- **Decision:**
  1. **Measured Ink + Cool Neutral + Teal Theme Tokens (`index.css`):** Replaced high-glare accents and hardcoded pale colors with light/dark CSS variables meeting WCAG-AA contrast (`#006C70` / `#FFFFFF` in light; `#69D7D0` / `#102425` in dark), explicit `--cl-input-border`, and distinct `--cl-focus-ring`.
  2. **Zero-Dependency URL Routing & Compact Mobile Shell (`App.jsx`, `Sidebar.jsx`, `Topbar.jsx`):** Synchronized sections (`/`, `/resume`, `/jobs`, `/roadmap`, `/interviews`, `/account`) and role handoff query parameters (`?job=...`) with `window.history` and `popstate` scroll restoration. Added a 4-item fixed bottom mobile navigation (`Home`, `Roles`, `Practice`, `More`) eliminating mobile overflow and removing unfinished placeholder routes.
  3. **Accessible Focus Containment & Honest State (`AuthModal.jsx`, `AuthPage.jsx`, `Dashboard.jsx`):** Trapped `Tab`/`Shift+Tab` inside the modal dialog with trigger focus restoration, separated demo presets from sign-in/registration, removed hardcoded mock scores on Overview in favor of live new-user vs. returning-user states, and reordered Resume, Jobs, Roadmap, and Interview workspaces around primary actions and Type-before-Voice permissions.
- **Consequences:** Works without external router dependencies while keeping direct refreshes and browser Back/Forward functional; primary tasks fit within the first viewport across desktop and mobile.
- **Alternatives considered:** Adding `react-router-dom` was deferred per the minimal-dependency rule.

## Decision template

```markdown
## D-XXX: Short title

- **Status:** Proposed | Accepted | Superseded
- **Date:** YYYY-MM-DD
- **Context:** Why is a decision needed?
- **Decision:** What was chosen?
- **Consequences:** Benefits, trade-offs, and follow-up work.
- **Alternatives considered:** Optional.
```

## 2026-12-17 — Interview assessment evidence

Keep the existing five-point rubric for compatibility. Derive percentage scores and fit tiers in Python from persisted role thresholds. Use an isolated Piston instance for server-defined tests and optional Deepgram batch transcription for voice answers. Store code runs and speech evidence with their answer. Keep speaker counts and pauses informational. See [assessment setup](learning-notes/interview-assessment.md).

## 2026-12-17 — Local interview camera checks and interactive latency

A browser worker runs MediaPipe BlazeFace and EfficientDet Lite2. Video stays in the browser. Proctored sessions log a phone event after repeated detections and a no-face event after five continuous seconds outside the visible guide. Other objects only produce a workspace reminder. These detections can be wrong and should be reviewed in context.

Hardware checks overlap question generation. The room queues evaluations in answer order so writes to the aggregate scorecard do not race. The scorecard stores Llama’s example with the evaluation. Detailed coaching remains available on demand.

## 2026-12-17 — Live interview generation with local Llama

Use a dedicated Ollama model setting for the live interview, defaulting to `llama3.2:1b`. Keep the model loaded for 30 minutes after each call and cap generation at 960 tokens. Limit question batches to six. The model generates the content and ratings while Python supplies identifiers, verifies evidence and computes weighted totals. If AI generation fails, return an error and leave unfinished work retryable. Existing scores retain their original provenance. Allow 90 seconds for a blueprint, 25 for an adaptive decision and 75 for grading, including lock contention. These budgets apply per attempt and exclude database access and browser overhead.

## 2026-12-17 — Project evidence for interview grading

Quick start passes repository settings through the existing API. Reuse public repository snapshots for the same resume and repository for up to one hour. Save the selected snapshot on the blueprint so grading and follow-ups see consistent evidence without a second GitHub fetch. Generate the live example independently of the candidate response, then ask Llama for all criterion ratings together. Python maps the ordered labels to 0–5 and computes the weighted total. Keep existing blueprints on their saved rubrics.

## Live discovery and job-specific learning

CareerLens uses JobSpy for three India boards. Each board has a separate query and location cache in PostgreSQL. Unstop supplements the first search term for internship listings. Adzuna runs on an empty primary batch or explicit selection. Refresh respects a one-minute minimum interval. A failed request can reuse cached IDs for 14 days. Live ranking is restricted to the current batch, with the existing embedding cache. External board requests receive search terms and location only.

Use local Llama 3.2 3B by default for role suggestions and project planning. Keep gap membership and resources outside the model. Related evidence is advisory and contributes no new direct skill points. Persist the generated project and questions in learning_roadmaps.phases alongside existing trackable skill items. External application links never record an application without confirmation.

## 2026-12-18 — Isolate mixed interview questions

Mixed interviews reserve one slot per five for project evidence when available. The remaining slots rotate skill families, starting with role requirements. Each question gets a separate local model request so code from one prompt cannot dominate other questions. Non-project slots omit ownership and repository consistency from grading. Explicit project interviews retain their dedicated scope.

## 2026-12-18 — Source grounding for interview assessment

Use the existing official documentation catalog and bounded background retrieval for all interview skills. Select passages locally without sending candidate data to publishers. Keep project excerpts scoped to the original repository, including for follow-ups. Build the example before showing the model the candidate response. Use the same grading scale for all technologies and preserve the existing scorecard API.

## 2026-12-26 - Revocable JWT sessions and verified email

Keep signed access JWTs for the existing API. Bind them to a server-side session and require a verified active account. Store the access token in memory and rotate a random HttpOnly refresh cookie under row locks. This adds a database lookup per authorized request and allows immediate server revocation. A reused refresh token invalidates that device. Email actions use short-lived single-use digests. Use SMTP with TLS and a development-only local mailbox. See [authentication operations](authentication.md) for the upgrade path and deployment trade-offs.

## 2026-12-27 - Private storage, retention and consent

A resume row identifies a single immutable document version. Preserve existing resume IDs for downstream history. Select the storage adapter per record. Use authenticated Cloudinary raw assets and proxy authorized downloads through FastAPI. Record durable compensating work before uploads and remove expired or deleted documents through a retry queue. Keep generated reports and personal exports on demand. Require expiring opt-in for remote model processing, mixed repository prompts and speech. Scope repository caches to each resume. See [private document operations](private-storage.md).

## 2026-12-27 - Operation-based AI routing

Use the existing generation protocol with request-scoped routes, versioned prompts and schema validation before accepting output. Keep resume parsing, matching scores, skill gaps, scheduling and score aggregation independent of model uptime. Restrict fallback to configured adapters and check consent on every external call. Use observed availability instead of sending billable probes. Operational limits and configuration are documented in [AI routing](ai-routing.md).

## 2026-12-28 - PostgreSQL-backed background workers

Use the existing PostgreSQL cluster for durable work instead of adding a broker and a second result store. The queue supports transactional email submission, atomic domain writes with results, and horizontal consumers using SKIP LOCKED. A partial unique index bounds active work per account. This choice adds polling and database traffic. Monitor queue age, lock contention, connection count and retention before expanding concurrency. Keep SMTP at-least-once and protect retryable action links with encryption and expiry. See [operations](background-tasks.md).

## 2026-12-28 - Usage reservations and provider accounting

Use PostgreSQL transaction-scoped advisory locks per account, shared by API processes and workers. Logical service credits settle once for completed queue tasks. Keep physical AI attempts separate so a retry remains visible in capacity and provider costs. Use finite configurable limits independent of billing. Leave costs unknown without explicit rates. Measure retained document versions from stored bytes and decode browser audio locally with PyAV before authorizing transcription. See [usage controls](usage.md).

## Phase 14 · GitHub evidence

Use selected-repository GitHub App user authorization and short-lived encrypted Redis handles across queue workers. Keep public OAuth compatible. Separate discovery, selection and analysis to avoid implicit reuse of unrelated projects. Pin the existing JSON dossier to a commit and index version. Use bounded Tree-sitter parsing without installing dependencies from candidate repositories. Retain structural references for private code and expose sampling limitations. Treat fork and commit metadata as contextual information only.

## Phase 15 · Versioned programming assessments

Keep the existing private Piston gateway as the only execution path. Use one reviewed question revision per assessment with a single final submission and unlimited sample runs within existing usage limits. Store hidden tests and references separately from candidate-facing fields. Require reference checks on each supported runtime before publication. No secret test input or output enters an AI prompt. The execution percentage is independent of AI feedback. Staff can review and publish their own drafts. A separate second reviewer is optional.

Use CodeMirror for highlighted Python, JavaScript, Java and C++ editing in the Vite workspace. Load it on demand. Keep unfinished source in memory to avoid persisting personal code in browser storage.
