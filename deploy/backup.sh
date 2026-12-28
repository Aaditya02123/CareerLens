#!/bin/sh
set -eu
umask 077
cd /var/lib/postgresql/data
while :; do
    file="career-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
    pg_dump --format=custom --no-owner --no-acl -f "$file.tmp"
    pg_restore --list "$file.tmp" >/dev/null
    mv "$file.tmp" "$file"
    echo "Backup completed $file"
    find . -name 'career-*.dump' -mtime +13 -delete
    if [ "${1:-}" = once ]; then break; fi
    sleep 86400
done
