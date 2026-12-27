# Private documents and privacy controls

## Configuration and deployment

Install backend requirements and run `python -m alembic upgrade head` before starting the API. Revision `0010_private_documents` keeps existing document rows on the local adapter. The user menu opens **Account & privacy**. Choose **Files & privacy** to download, replace, delete or export data and review consent. The Security tab handles authenticated account deletion.

Set these values on the API and maintenance processes only. Use a dedicated Cloudinary product environment per deployment. Keep test and production assets separate. Never put credentials in Vite, URLs, screenshots, browser storage or Git.

- `DOCUMENT_STORAGE=cloudinary`
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET`

Without an explicit provider, configured Cloudinary or a non-development environment selects Cloudinary. Unconfigured development uses `local`. Set `DOCUMENT_STORAGE=local` explicitly for isolated local testing. A cloud error fails the operation without silently switching providers. Persist PostgreSQL, preserve Cloudinary configuration and keep persistent private disk storage for any remaining local files. Workers require a private temporary directory for validation and parsing.

Cloudinary stores raw assets with [authenticated delivery](https://cloudinary.com/documentation/control_access_to_media), opaque UUID filenames and overwrite disabled. Signed delivery URLs stay on the server. Do not log provider URLs or mount storage directories as static files. Restrict Cloudinary administration and unsigned upload presets. Confirm PDF and raw document delivery is enabled in your product environment. Interview reports remain owner-checked on-demand responses. The API builds the personal JSON export on demand, including sensitive application, resume, repository and interview data. Download originals separately. No public report or export bucket exists.

## Acceptance and migration

1. With dedicated test credentials, run `RUN_CLOUDINARY_INTEGRATION=1 python -m pytest -q tests/test_private_documents.py -k live` from backend (PowerShell uses `$env:RUN_CLOUDINARY_INTEGRATION="1"`). This uploads, reads and removes a generated DOCX. Also verify a PDF using a test account. Check that unsigned delivery fails. Restart the API and download the private file again. Test access with a different account.
2. For existing installations back up the database and local storage. Confirm that Cloudinary processing of existing personal data is authorized. Run `python -m app.services.personal_service migrate` from backend in a maintenance window on a host with the original files. This explicitly transfers local documents. Resume IDs stay stable. Refresh the client after migration to pick up new opaque storage filenames. Missing local files are counted and skipped with a nonzero exit status. It validates and compares the cloud copy before switching each row and queuing removal of the local original. Reruns skip migrated rows. Investigate provider failures before retrying. Switching the environment variable alone changes new uploads only.
3. Keep credentials available for every backend referenced by a row or cleanup ticket. Verify backups and provider deletion/retention settings separately. Restoring a database cannot restore missing blobs. A downgrade refuses to discard outstanding work or policy data.

## Lifecycle and maintenance

Each replacement is an immutable resume with a new ID. Normal selectors show the newest version per series. Previous analysis, interviews and roadmaps stay linked to their original IDs. Replacing a stale version returns 409. Deleting a version erases the corresponding activity graph. Removing the latest makes the previous one current. Files are limited to 10 MiB, with PDF and DOCX structure checks. This validation is not antivirus scanning.

Before a write, a committed cleanup ticket reserves the key. Publishing metadata cancels the ticket atomically. On failure a compensating operation checks for a live reference before deletion. Abandoned tickets mature after one hour. Account and version deletion queue removal in the same transaction as the database erasure. Failures leave a retry ticket without exposing private data via the API. The FastAPI lifespan runs maintenance every five minutes. Use `python -m app.services.personal_service maintain` for an explicit sweep or scheduled job if lifespan is disabled. Monitor overdue `pending_removals` rows and sanitized worker warnings. The worker drains up to 500 per sweep. Physical erasure is asynchronous and provider backups may have separate retention.

## Consent

All optional external AI permissions start off. Saving renews enabled permissions for 90 days. External model calls require HTTPS, a live session and consent. Interview, repository and roadmap prompts may mix evidence and require both text and repository permissions. Only trusted loopback model servers are exempt. Do not configure a loopback relay to a remote service. Browser speech recognition and Deepgram require voice consent. Spoken question playback uses local voices only. Browser revocation propagates on preference changes where BroadcastChannel is available, focus and periodic checks. Audio is processed transiently. Stored answers and timing metadata follow the resume. Existing submissions to third parties cannot be recalled by revoking permission.

Retention is independent of consent expiration. The default keeps documents until deletion. Optional 30, 90 and 365 day limits apply to original upload dates, including pre-existing versions. Expired documents and related data are removed by maintenance. Shared jobs and standalone account preferences survive individual resume removal. Review the provider contracts, data residency, consent language, access logging and backup retention before public deployment.
