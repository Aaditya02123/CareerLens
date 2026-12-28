#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<'SQL'
\getenv app_password APP_PASSWORD
CREATE ROLE career LOGIN PASSWORD :'app_password';
CREATE DATABASE careerlens OWNER career;
REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
SQL
