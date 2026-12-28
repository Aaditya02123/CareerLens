#!/bin/sh
# Run in the backup container against a freshly created, empty recovery database.
set -eu
target=${1:?Specify the new recovery database}
file=${2:?Specify a backup file name}
case "$target" in recovery_[a-zA-Z0-9_]*) ;; *) exit 2;; esac
case "$target" in *[!a-zA-Z0-9_]*) exit 2;; esac
case "$file" in */*|*..*) exit 2;; career-*.dump) ;; *) exit 2;; esac
cd /var/lib/postgresql/data
test "$(psql -XAt -v ON_ERROR_STOP=1 -d "$target" -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'")" = 0
pg_restore --single-transaction --exit-on-error --no-owner --no-acl -d "$target" "$file"
psql -XAt -v ON_ERROR_STOP=1 -d "$target" -c "SELECT version_num FROM alembic_version"
