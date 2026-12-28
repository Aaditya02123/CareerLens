#!/usr/bin/env bash
# Only for a fresh GitHub-hosted runner with an isolated Compose project.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
python deploy/configure.py staging
dc() { docker compose --env-file deploy/.env.staging "$@"; }
trap 'dc down --volumes --remove-orphans' EXIT
dc config -q
dc build api web
dc up -d --no-build --wait --wait-timeout 240
export STAGING_CA="$RUNNER_TEMP/local.crt" MAIL_DIRECTORY="$RUNNER_TEMP/mail" COMPOSE_SMOKE=1
mkdir -p "$MAIL_DIRECTORY"
for i in {1..30}; do
    if dc cp web:/data/caddy/pki/authorities/local/root.crt "$STAGING_CA" 2>/dev/null; then break; fi
    sleep 2
done
curl --retry 15 --retry-all-errors --retry-delay 2 -fsS --cacert "$STAGING_CA" https://localhost:8443/api/ready
python deploy/smoke.py
dc exec -T backup sh /backup.sh once
dc exec -T postgres createdb -U postgres -O career recovery_ci
dc exec -T backup sh -ec 'sh /restore.sh recovery_ci "$(cd /var/lib/postgresql/data && ls -t career-*.dump | head -1)"'
dc stop redis
curl -fsS --cacert "$STAGING_CA" https://localhost:8443/api/ready
