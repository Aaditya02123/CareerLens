# Usage controls and cost reporting

## Rollout

Install backend requirements (including PyAV), apply `alembic upgrade head` and deploy the same release and settings to the API and workers. Drain old workers before changing the schema. Revision 0012 adds the ledger, account counters and nullable document sizes. Older documents have unknown sizes until measured. Run `python -m app.services.personal_service measure` in the backend environment with authorized storage access. It reads each unmeasured original privately and stores its length. Missing files require attention. Subsequent uploads check unmeasured versions before accepting more bytes. A downgrade removes the usage history.

No provider or account is presumed to have unlimited service. These are initial product defaults for review, independent of vendor pricing.

| Metric | Default | Measurement |
| --- | ---: | --- |
| analyses | 30 | Completed résumé analyses, including reruns |
| interviews | 10 | Generated interview blueprints including quick-start |
| repositories | 50 | Successful repository inspection calls including nested interview inspections |
| speech_seconds | 3600 | Server transcription, rounded up per recording |
| executions | 100 | Successful code submissions across the configured test cases, including failing test results |
| discoveries | 60 | Completed job discovery requests, including results with cache or availability warnings |
| storage_bytes | 104857600 | Current private résumé files including all retained versions |
| tokens | 500000 | Combined AI input and output capacity across operations and providers |
| rpm | 30 | Shared expensive requests per account in a fixed one-minute window |

Monthly allowances reset at the start of each UTC calendar month. Current file storage does not reset. Browser-only speech recognition has no server transcription charge. Stored byte totals exclude database rows, temporary uploads and remote objects awaiting cleanup. The dashboard marks missing measurements.

## Configuration

Use server environment variables, never Vite secrets. No admin is enabled until USAGE_ADMIN_IDS contains the authorized numeric user IDs, comma-separated. Review IDs before reuse in another environment. A sample entitlement policy follows.

```dotenv
USAGE_PLANS={"free":{"interviews":5},"paid":{"interviews":30,"tokens":2000000},"campus":{"interviews":60,"rpm":60,"tokens":4000000}}
AI_USD_PER_MILLION={}
USAGE_USD_PER_UNIT={}
```

Each plan inherits unspecified keys from the built-in defaults. Zero blocks a feature. Invalid limits fail configuration validation. Plan assignments take effect on the next admission. Changing plan retains previous consumption. Removed plans fall back to free limits. Payments, pooling across an institution and external license synchronization are outside this release.

Set AI_USD_PER_MILLION to a JSON object keyed by the exact adapter label, a slash and model ID, with numeric input and output USD rates per million tokens. For example, the key for a model served by the groq adapter starts with `groq/`. USAGE_USD_PER_UNIT accepts numeric USD rates for analyses, interviews, repositories, speech_seconds, executions and discoveries. Use incremental overhead only to avoid counting model costs twice. Costs are stored as integer micro-USD, rounded per event. Pricing changes apply prospectively. Missing prices or incomplete counts leave estimates unknown. Partial totals cover only priced events. Reconcile with invoices for caching, tiered pricing, storage overhead, taxes and other external charges. No billing or hard dollar ceiling is implemented.

## Accounting and limits

Authenticated expensive routes share a PostgreSQL-backed request counter. Denials return HTTP 429 and a Retry-After header for the minute window. Polling, cancellation and ordinary account reads remain available. Keep clocks synchronized and budget up to five additional ledger connections per process. Static route names are listed in `app/api/personal.py`. Add new high-cost routes there.

Service-level reservations use PostgreSQL advisory locks scoped to one user. Work runs outside the admission lock. Direct work settles after the service succeeds or fails. An interrupted direct reservation stops blocking capacity after 30 minutes. Direct service writes and accounting use separate transactions, so an abrupt crash can leave a discrepancy. Queue analysis, interview and discovery reservations are created in the submission transaction. Duplicate pending submissions reuse the task. Successful worker completion settles held credits within the same domain transaction. Cancellation, error or source deletion releases pending credits. A retry can reuse a held credit. Nested inspections use a per-task repository digest. Account deletion cascades usage rows. No résumé text, code, prompt, recording or credential belongs in the ledger.

AI capacity is tracked per real provider attempt, including retries, fallback and local models. The preflight estimate uses UTF-8 prompt and schema size, overhead and the output cap. Provider-reported counts replace the estimate. Successful calls missing counts retain the estimated capacity and show unknown counts where unavailable. Failed calls with reported usage also count. Estimated capacity can differ from actual tokenization. An operation may be denied if its estimated maximum exceeds the remaining allowance. Speech preflight decodes supported WebM, Ogg and MP4 audio locally, checks decoded length and timestamp gaps, then reconciles against provider duration if present. Reconciliation records reported consumption even if a provider exceeds the estimate. Use provider-side spending controls as an additional safeguard.

## Review

Open **Account & privacy > Files & privacy > Usage and limits** to see active limits, reservations and storage. Admins can filter by UTC month or account ID, inspect provider attempts and failed operations, page through accounts and confirm plan changes. The dashboard represents logged operations. A provider response can pass schema validation and still fail a later business check. Failures can appear at both boundaries.

- GET /me/usage returns only the authenticated account.
- GET /admin/usage accepts month (YYYY-MM), user_id and after. Breakdown covers the selected scope, independent of account pagination. Plan and file values are current.
- PUT /admin/usage/{user_id} accepts a configured plan name in the plan field.

Verify using disposable PostgreSQL schemas and synthetic documents. The integration tests exercise simultaneous reservations, task retries, storage replacement, cancellation, deletion, access controls, rate limiting, provider accounting and speech preflight. Controlled provider replies test arithmetic independently of live provider billing.
