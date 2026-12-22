#!/usr/bin/env bash
# Restores a backup into an EMPTY database. Refuses to touch one that already has tables.
# Usage: scripts/flexmatica/restore.sh <backup folder> <database url>
set -euo pipefail
from="${1:?Give the backup folder}"
url="${2:?Give the address of an empty database}"
cd "$(dirname "$0")/../.."
tables="$(psql "$url" -Atc "select count(*) from information_schema.tables where table_schema='public'")"
if [ "$tables" != "0" ]; then
  echo "This database already has $tables tables. Nothing was changed." >&2
  exit 1
fi
if [ -e .env ]; then
  echo "A .env file is already here. Nothing was changed." >&2
  exit 1
fi
pg_restore --no-owner --no-comments --exit-on-error --dbname="$url" "$from/database.dump"
tar xzf "$from/storage.tar.gz"
umask 077
awk -v url="$url" '/^DATABASE_URL=/ && !done { print "DATABASE_URL=" url; done=1; next } { print }' "$from/settings.env" > .env
echo "Restored. Run: yarn install && yarn build && yarn start"
