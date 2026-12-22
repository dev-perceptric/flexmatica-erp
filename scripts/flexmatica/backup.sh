#!/usr/bin/env bash
# Saves everything needed to bring Flexmatica back: database, uploaded files and settings.
# Usage: scripts/flexmatica/backup.sh <folder>
# The settings file holds the encryption keys. Without them, customer details in the database can't be read.
# Keep the backup somewhere private, and never commit it.
set -euo pipefail
out="${1:?Give a folder for the backup}"
cd "$(dirname "$0")/../.."
url="$(sed -n 's/^DATABASE_URL=//p' .env | head -1)"
umask 077
mkdir -p "$out"
pg_dump --format=custom --no-owner --file="$out/database.dump" "$url"
tar czf "$out/storage.tar.gz" storage
cp .env "$out/settings.env"
echo "Backup saved in $out"
