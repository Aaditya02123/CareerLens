# Background processing

## Deployment

The API, PostgreSQL and a supervised Python worker are separate services. Keep PostgreSQL at READ COMMITTED. Configure the same backend release, database URL, provider settings, mail settings, private storage and secrets in each service. Local development can mount one private directory at RESUME_DIRECTORY on both hosts. Use Cloudinary for deployments without a shared volume.

1. Install backend requirements and run `alembic upgrade head` from backend. Revision 0011 creates background_tasks. Downgrading drops task history and pending jobs. Drain workers first.
2. Generate a key once using `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`. Store as TASK_QUEUE_KEY in the server secret manager only. Preserve across restarts. Changing keys while work or saved results exist makes them unreadable. Drain and let results expire before replacement.
3. Start `python -m app.worker` in the backend virtual environment. TASK_WORKERS sets the number of concurrent child processes per supervisor, default 2 and range 1 to 16. Use one on a memory-constrained local model host. The supervisor restarts failed children. Supervise the parent with the deployment platform. `python -m app.worker --once` claims at most one due task for diagnostics and can perform real work.
4. Set the same key on the API. This also enables the authentication mail outbox for registration, verification and recovery. Without a running worker links may expire before delivery. With the key unset these emails retain the existing in-process path and submissions return 503.
5. Set VITE_BACKGROUND_TASKS=true in the frontend build environment and rebuild. Existing direct API calls remain available to older clients. Only expose public settings to Vite. A successful /health response alone does not establish worker readiness.

## What runs where

| Task | Input | Worker limit |
| --- | --- | --- |
| analysis | filename of an owned uploaded resume | 120 seconds |
| github | resume resource and GitHub inspection options | 180 seconds |
| interview | resume resource and quick-start settings, including optional repository references | 240 seconds |
| roadmap | resume resource and job ID as item for generated practice phases | 120 seconds |
| discovery | resume resource, search options and optional delay in seconds up to 86400 | 180 seconds |
| assessment | execution session resource and answer ID as item | 150 seconds |
| scorecard | execution session resource for final review | 90 seconds |
| report | legacy interview session resource | 90 seconds |
| email | internal transactional mail only | 45 seconds |

Upload validation and persistence, direct reads of saved scorecards, deterministic roadmap views, progress edits, answer recording and login remain immediate. Job discovery supports one scheduled run from the Jobs page in one hour. Existing search warnings and cache rules apply. Scheduled results can be downloaded as JSON from Tasks. There is no recurring subscription.

## API and privacy

Send an authenticated POST to /tasks with JSON such as `{"kind":"discovery","resource":12,"delay":3600,"options":{"custom_query":"Python"}}`. The 202 body includes id, state, attempts, created and due. Times are Unix seconds. GET /tasks lists up to 50 recent entries with pending ones first. GET /tasks/{task_id} includes the completed result. DELETE /tasks/{task_id} cancels queued or retrying work. A processing job may already have external effects and returns 409 on cancellation. The client polls and passes results to the existing view. After a reload, Tasks shows recent operations and JSON downloads. The client stops waiting after 15 minutes without cancelling the job.

POST /tasks/assessments accepts session_id and 1 to 30 answer_ids. It validates the whole batch before commit and returns separate tasks. A failed answer can be retried independently. Each student submits their own work. Many accounts share the pool. The application has no staff role or cross-student roster authorization.

Submissions require authentication and source ownership. Workers recheck the originating session, ownership and permissions. Revoking the session prevents queued personal operations from completing. External AI calls use the current consent policy. Resolved GitHub credentials remain encrypted in the pending input. Once queued, disconnecting a browser grant alone does not cancel a job. Cancel pending tasks or revoke the session. No login bearer token is stored. Email jobs are invisible to task clients. An action must still be valid when delivery starts.

## Recovery and capacity

The owner lock serializes duplicate checks. Identical pending requests from the same session reuse their ID. Completion permits an intentional rerun. There are at most 30 outstanding user tasks per owner and one processing task per owner across workers. Claims use FOR UPDATE SKIP LOCKED with a second owner check and a partial unique index. Email takes priority. Worker service commits use savepoints inside a transaction that also publishes the encrypted result. An attempt number fences stale completions. Remote effects such as SMTP or billed AI requests may repeat after a crash.

A job moves from queued to processing and then completed, failed or retrying. Retry delays are 5 and 25 seconds with three attempts total for unexpected or server errors and HTTP 429. Invalid input and authorization errors terminate. Each child has a timeout watchdog. Workers reclaim expired leases after a ten-second grace period during periodic cleanup. Tasks more than an hour past their scheduled start can expire. Terminal tasks discard inputs and release the duplicate key. Running workers purge terminal records after 24 hours. Resume and account deletion cascade. Domain records follow normal retention rules.

Monitor due queue depth, oldest overdue job, failed counts by kind, database connections, idle transaction age, worker memory and provider rate limits. Use aggregate queries without payloads. Increase replicas only after measuring provider and PostgreSQL capacity. Example query for operations staff follows.

```sql
SELECT kind, state, count(*), min(due) AS earliest_deadline
FROM background_tasks
WHERE finished IS NULL
GROUP BY kind, state;
```

Run `python -m pytest -q tests/integration/test_tasks.py` with TEST_POSTGRES_URL pointing to a disposable PostgreSQL database. Tests cover independent worker startup, real document analysis, encrypted output, lease recovery, concurrent claims and an isolated mail transport. Queue contention tests do not measure AI throughput or commercial placement capacity.
