# Deploying CareerLens

Use Docker Compose v2 on a dedicated Linux host with persistent encrypted volumes. Use separate hosts, DNS names, credentials, storage accounts and projects for public staging and production. Keep generated environment files private, including in CI. The generator refuses to overwrite an existing file. Run commands from the repository root with a clean shell because exported variables override Compose settings.

## Local environments

Run either sequence with Python 3.12. The first build downloads CPU PyTorch and the embedding model. Allow several GB of disk. Development uses http://localhost:8080 and a private test mailbox.

```sh
python deploy/configure.py development
docker compose --env-file deploy/.env.development up --build -d --wait
```

Local staging serves https://localhost:8443. Use a disposable environment and synthetic data only. Never expose the captured mailbox or copy its contents into CI artifacts. The local CA is scoped to the smoke client.

```sh
python deploy/configure.py staging
dc() { docker compose --env-file deploy/.env.staging "$@"; }
dc build api web
dc up -d --no-build --wait --wait-timeout 240
umask 077
scratch=$(mktemp -d)
export STAGING_CA="$scratch/root.crt" MAIL_DIRECTORY="$scratch/mail" COMPOSE_SMOKE=1
mkdir "$MAIL_DIRECTORY"
dc cp web:/data/caddy/pki/authorities/local/root.crt "$STAGING_CA"
curl --cacert "$STAGING_CA" https://localhost:8443/api/ready
# Run with httpx and python-docx installed
python deploy/smoke.py
```

The probe checks the SPA, TLS, authorization, registration, email delivery to disk, verification, refresh, upload, queued analysis, usage, private download, deletion, logout and erasure. Delete the private scratch directory after testing. For manual testing, open the captured verification link only in a browser profile configured to trust this staging CA. Stop with `dc down` to retain volumes. The CI script destroys its disposable volumes and is restricted to GitHub Actions.

## Public release

1. Point public DNS at the host. Allow inbound 80 and 443 to Caddy. Keep all data services, Docker and administration ports private. Preserve the TLS volume for [automatic HTTPS](https://caddyserver.com/docs/automatic-https).
2. Run `python deploy/configure.py production --origin https://careers.example.org` with your actual origin. Substitute staging and its own domain for public rehearsal. Set IMAGE_TAG to the reviewed commit, SMTP_HOST, MAIL_FROM, SMTP credentials and all three Cloudinary values in the generated private file. Use URL-safe database passwords. Escrow the database and task keys separately. Changing bootstrap passwords in the file alone does not rotate initialized PostgreSQL roles.
3. Set optional provider variables listed in compose.yaml. Keep secrets out of Vite. Set USAGE_ADMIN_IDS to trusted user IDs only. Configure repository consent, a model provider and any applicable quotas before advertising those features. Missing AI credentials can prevent generation. The API and worker share PostgreSQL and TASK_QUEUE_KEY. Back up before migration and pause incoming traffic and workers during incompatible upgrades.
4. Use the public override for both public environments. The following commands assume production. Build from a reviewed checkout or load previously tested images with the same tags. Retain image IDs and archive the previous images before upgrading.

```sh
dc() { docker compose --env-file deploy/.env.production -f compose.yaml -f compose.public.yaml "$@"; }
dc config -q
dc build api web
dc up -d postgres redis
dc run --rm migrate
dc up -d --no-build --wait --wait-timeout 240
dc ps -a
```

The one-shot migration runs preflight and Alembic upgrade head. Startup repeats the idempotent upgrade before API and worker start. Use one release process per database. On failure inspect migration output privately and keep traffic drained. Check /api/ready and register a controlled test account on public staging before promotion. Verify SMTP, document retrieval, consent and each enabled integration there. CI builds and tests each push and PR, including disposable staging, backup recovery and dependency scans. Promotion remains manual.

## Operations

- Probe GET /api/health for process liveness and GET /api/ready for PostgreSQL connectivity and Alembic head. The latter returns 503 during database failure or revision mismatch. Monitor both externally. Check authenticated GET /api/admin/operations for queue counts, worker heartbeats and the latest 50 errors. Alert on sustained backlog, no workers, failed backups or repeated 5xx responses. Monitor provider status independently through /api/me/ai-status.
- Redis holds a bounded error list (100 entries, expires after 24 idle hours) and expiring worker signals. An unavailable monitor reports unknown workers. Durable tasks stay in PostgreSQL. Configure host log collection from Docker JSON logs, rotated at 4 files of 10 MB per container. Use `dc logs --since 10m api worker` and X-Request-ID to trace failures. Restrict access to logs and apply a retention policy. External paging and long-term log export require an operator-managed destination.
- For additional capacity use `dc up -d --scale worker=2` after sizing memory and database connections. TASK_WORKERS controls concurrency per container. This single-host deployment has no automatic failover.

## Backups, restore and rollback

The backup service takes a PostgreSQL custom archive at startup and daily, validates its catalog, then renames it atomically. Local retention is approximately 14 days. Monitor the last success and copy each archive to encrypted, access-controlled off-host storage. Schedule restore rehearsals. A local volume alone cannot survive host loss. Protect private documents, Cloudinary versions, TLS data and secrets separately. Drain writes for a consistent document snapshot.

```sh
dc exec -T backup sh /backup.sh once
dc exec -T backup ls -lt /var/lib/postgresql/data
# Substitute an actual archive name and a new recovery database name
dc exec -T postgres createdb -U postgres -O career recovery_trial
dc exec -T backup sh /restore.sh recovery_trial career-YYYYMMDDTHHMMSSZ-PID.dump
dc exec -T postgres psql -U postgres -d recovery_trial -c 'select count(*) from users'
```

For an external archive, copy it into the backup volume with postgres ownership and mode 0600. The [restore](https://www.postgresql.org/docs/16/app-pgrestore.html) script requires an empty recovery database and runs in one transaction. Check the revision, row counts, ownership and document availability. Reconcile privacy deletions, revoke restored sessions, and quarantine pending email and jobs before reconnecting workers.

If a release fails, drain traffic, stop web, API and worker, then restore the previous checkout, configuration and image tags. If the database remains compatible, restart the previous stack with --no-build. Otherwise preserve the failed database, restore a known compatible archive into a fresh isolated cluster, and switch the application and backup database settings together. Account for writes since the snapshot before cutover. Verify readiness, authentication, private file access and worker processing before reopening. Never automatically downgrade a live schema.

## Isolated code execution

Leave PISTON_URL empty until a separate disposable VM is available. Never run privileged [Piston](https://github.com/engineer-man/piston) on the application or CI host. Give the VM no access to cloud metadata, sensitive networks, application credentials or Docker sockets. Enforce network rules outside the VM. Permit only application ingress to private TCP 443. Deny outbound connections during execution.

Copy backend/compose.piston.yaml as compose.yaml and deploy/piston/{Caddyfile,provision.yaml} into one directory on that VM. Set PISTON_IMAGE to a reviewed digest, RUNNER_PRIVATE_IP, RUNNER_HOST and a random 32-byte hex PISTON_TOKEN in a private .env. Mount valid certificates as certs/fullchain.pem and certs/privkey.pem. During maintenance only, stop the gateway, enable restricted package downloads and run `docker compose -f compose.yaml -f provision.yaml up -d piston`. Install the required language runtimes with the upstream CLI on VM loopback. Run `docker compose -f compose.yaml -f provision.yaml down`, close egress and start `docker compose up -d`. Confirm no direct port 2000, denied unauthenticated execution, valid TLS and a benign authorized test. Only POST /api/v2/execute is proxied.

Keep the application disabled throughout provisioning. From a trusted operations environment in backend, set PISTON_URL to the isolated HTTPS origin and PISTON_TOKEN to the private gateway token. Run `python -m app.verify_piston LANGUAGE EXACT_VERSION` separately for python, c++, java and javascript with versions installed on the VM. The probe checks the returned version, standard input, a correct result and an intentional mismatch under the same limits as assessments. It never changes configuration. Check gateway access, network isolation, process and memory limits and cleanup separately. If a runtime cannot work under these limits, leave it off.

Combine only passing key/version pairs into a JSON object in PISTON_VERIFIED_RUNTIMES on the API alongside the URL and token. Restart, verify each question reference, then publish. An empty object disables execution. Remove a language to suspend it. After runtime changes create and verify a new question revision. Suite definitions live in PostgreSQL. Migrate any previous environment-defined tests manually into reviewed drafts. Roll back the API before downgrading revision 0017 and back up first because downgrade drops the bank and submissions.
