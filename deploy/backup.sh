#!/usr/bin/env bash
# Runs on the server: saves the database and the uploaded files to ~/flexmatica/backups.
# Every night (setup.sh adds it to cron) it writes one pair of files named after the weekday, so the last 7 days are
# kept. deploy.sh runs "backup.sh before-update" ahead of every update, which keeps one more pair.
# The .env file is not in here. It holds the encryption keys, and customer details can't be read without them, so keep
# a copy of it somewhere else.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
umask 077
name=${1:-$(LC_ALL=C date -u +%A)}
mkdir -p backups
# A backup only replaces the older one with the same name once it is complete.
docker compose exec -T postgres pg_dump -U flexmatica --format=custom --no-owner flexmatica > backups/database.part
docker compose run --rm -T --no-deps --entrypoint tar app czf - -C /app/storage . > backups/files.part
mv backups/database.part "backups/$name.database.dump"
mv backups/files.part "backups/$name.files.tar.gz"
echo "$(date -u +%FT%TZ) backup $name saved"
