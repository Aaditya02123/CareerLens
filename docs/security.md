# Security and deployment

See [private storage and consent](private-storage.md) for authenticated Cloudinary delivery, retention and deployment checks.

Reviewed 2026-12-26. Use the [route inventory](api-inventory.md) to identify API consumers and the [architecture map](architecture.md) to trace ownership.

## Access and data integrity

- Health, registration, sign-in, email link requests and confirmations are public. Refresh requires the cookie and a custom header. See [authentication operations](authentication.md) for migration and deployment.
- The server checks JWT signatures, expiry, user ID, account status and device sessions. A configured secret must be unique, high entropy and at least 32 characters. Access tokens stay in memory. Logout revokes the server session and expires the refresh cookie.
- Resource handlers verify the signed-in account against the requested user, stored filename, resume, application, legacy session or parent resume through the roadmap or blueprint. The API tests enumerate protected operations and foreign resource paths. A 403 can disclose that a record exists. IDs do not grant access.
- Manual POST /jobs requires `JOB_PUBLISHER_USER_IDS`. Keep the list empty unless a publisher is needed. Configure only existing trusted IDs and review after database restoration. Catalog listing is shared. Provider ingestion remains available to signed-in owners of the resume being matched.
- Migration 0008 allows a null blueprint job ID for independent practice. Existing records are unchanged. Downgrade refuses to discard role-only sessions. Choose a job for automatic roadmap sync. Historical synthetic jobs require a separate review before removal.
- Session advancement refreshes the row under a lock. The client sends `session_question_id` to reject stale answers. Older clients omitting this field cannot receive this protection. Scorecard updates lock the session after generation. Application status updates compare owner and previous status, returning 409 on conflicting writes. Resume analysis and interview gap sync serialize on the resume. Exceptions leaving the DB dependency trigger rollback. Separate committed operations and external calls do not form a single distributed transaction.

## Files, errors and model inputs

Request size is bounded before body parsing, including chunked uploads. Default limit is 1 MiB, with 11 MiB for resume requests and 13 MiB for audio including multipart overhead. File limits remain 10 and 12 MiB respectively. A reverse proxy should also enforce request limits and timeouts.

PDF checks cover the header, readable structure, encryption and up to 50 pages. DOCX checks cover the binary ZIP signature, the Word package, paths, XML, unsupported content, duplicate entries, CRC and limits of 512 entries and 32 MiB expanded. Some embedded or unusual documents will be rejected. This is not malware scanning. Use isolated workers with resource limits for untrusted public uploads. Store originals outside the web root. Restrict backup access and define deletion and retention procedures.

Validation and unhandled failures use safe responses. SQLAlchemy suppresses parameter values in exception output. Keep API debug mode off and restrict server logs. Redact callback queries and credentials at the proxy. External listing links receive syntax and host checks only. They can still lead to third-party pages. Model and repository clients reject HTTP redirects and bound responses. Keep model and execution URLs under administrator control. Model inputs belong in the evidence message. Output structure and evidence checks reduce risk but cannot ensure factual accuracy or immunity to prompt injection.

## GitHub

For setup see the [README](../README.md). The registered callback must match the configured frontend origin and /github-callback.html. Use HTTPS outside localhost. The popup sends the code to the original same-origin tab through a state-specific BroadcastChannel. That tab posts it through the authenticated API. State is account-bound, single use and valid for five minutes. The server exchanges the code with PKCE and checks the returned profile. The browser receives a ten-minute opaque handle. Disconnect removes the local grant. Revoke the application at GitHub to withdraw provider consent.

Public OAuth requests `read:user`. GitHub App mode omits scope and rejects nonempty returned scopes. Administrators must configure the app and installation permissions and users must restrict fine-grained tokens at issuance. CareerLens only issues GitHub API reads for inspection. It cannot establish all permissions of a supplied credential from its prefix. Classic PATs are rejected.

With `REDIS_URL` and `TASK_QUEUE_KEY`, API and worker share encrypted time-limited credentials. Queue inputs use opaque handles. Without both settings, use a single API process for synchronous authorization. Authenticated GitHub queue requests fail closed without shared storage. A restarted Redis, eviction, expiry or disconnect may require reconnecting. Clearing a handle does not revoke the upstream GitHub authorization.

The backend temporarily reads selected file bodies. New private snapshots persist derived metadata including paths, function names, calls, framework tags and line ranges. These can themselves be sensitive. Private file bodies, route literals and README content are excluded. Public samples may include redacted excerpts. Redaction is best effort. Previous saved interviews and historical snapshots are unchanged. Disconnect does not erase saved evidence. Use personal data controls for deletion. Hosted inference remains subject to repository and external AI consent.

## Coding assessment boundary

The application host never executes a submission or reference program. Follow [the isolated runner procedure](deployment.md) before configuring languages. Empty runtime settings disable execution. Runtime version matching and reference tests are functional checks. The operator must verify VM isolation, firewall policy and resource enforcement separately.

The signed-in candidate projection omits reference programs, hidden inputs and expected outputs. Only sample cases return stdout and stderr. A single final produces aggregate counts, timing and score. Such aggregates can still leak information through inference, so use generated test data without secrets or personal identifiers. Restrict production bank authoring to trusted users. A person with prior author access may already know a solution. Keep reviewer and examinee duties separate. A scope change does not erase information already viewed.

Candidates elect to start a personal interview after submission. Hosted models receive excerpts and results under AI privacy checks. Avoid including secrets in source. Institutional scores and candidate code are tied to membership. A personal interview copy persists under the candidate's resume until they remove it.

## Verification and remaining work

Run the commands in the README. Set `TEST_POSTGRES_URL` to a disposable PostgreSQL instance to include the migration and two-user integration test. It creates a temporary schema inside a rolled-back transaction. CI supplies this variable. Opt-in model tests use separate flags. Run `npm audit` against the frontend lockfile and use pip-audit against the resolved backend environment after dependency updates. Advisory results are specific to the versions and database at scan time.

The historical Phase 2 staged backend suite passed 662 tests with the PostgreSQL integration enabled. Two optional provider tests were skipped. The web client passed 91 tests, lint and production build. npm audit and pip-audit reported no known advisories after updates. The main JavaScript bundle still exceeds the Vite warning threshold.

This review included a real local PostgreSQL and Ollama workflow using a generated test DOCX, role-only interview, answer, evaluation and scorecard. A second account was denied private reads, regrading and blueprint deletion. OAuth tests substitute the provider. No live consent, cloud model, job-board, Piston, Deepgram or real-device proctoring run was performed. Before public exposure, rotate credentials from the historical archive, enforce ingress rate limits, verify production cookie settings, exercise concurrent load and test live providers in an approved environment.
