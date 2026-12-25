#!/usr/bin/env bash
# Copies the database, every night from cron (setup.sh adds it) and before an update changes the database.
#   ./backup.sh                  makes a backup now
#   ./backup.sh list             shows the backups here, and the ones kept away from this server
#   ./backup.sh fetch            brings the newest one back from away
#   ./backup.sh restore <file>   puts one in a database beside the live one and compares them. The live one isn't touched
#   ./backup.sh use              makes that restored database the live one. The one before is kept under another name
# The last 14 nights stay in ~/flexmatica-web/backups. With BACKUP_REPOSITORY in .env (./set.sh BACKUP_REPOSITORY) each one
# is also encrypted and sent away, and kept for 14 days and then weekly for 4 weeks. Do that before real customers use the
# app: a copy on the same server is lost with the server.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
umask 077
export COMPOSE_PROGRESS=quiet
log() { echo "$(date -u +%FT%TZ) $*"; }
stop() { log "$*" >&2; exit 1; }
setting() { sed -n "s/^$1=//p" .env | tail -1 | sed "s/^'\(.*\)'\$/\1/"; }
pg() { docker compose exec -T db "$@"; }
ask() { pg psql -X -q -At -v ON_ERROR_STOP=1 -U postgres -d "$1" -c "$2" < /dev/null; }
mkdir -p backups

RESTIC_REPOSITORY=$(setting BACKUP_REPOSITORY)
RESTIC_PASSWORD=$(setting BACKUP_PASSWORD)
AWS_ACCESS_KEY_ID=$(setting BACKUP_KEY_ID)
AWS_SECRET_ACCESS_KEY=$(setting BACKUP_KEY_SECRET)
export RESTIC_REPOSITORY RESTIC_PASSWORD AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
away() { docker run --rm --network host --hostname flexmatica -v "$PWD/backups:/backups" -v flexmatica-web_restic:/root/.cache/restic -e RESTIC_REPOSITORY -e RESTIC_PASSWORD -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY restic/restic:0.18.1 "$@"; }

case "${1:-nightly}" in
  list)
    ls -lh backups
    [ -z "$RESTIC_REPOSITORY" ] || away snapshots
    ;;
  fetch)
    [ -n "$RESTIC_REPOSITORY" ] || stop "no backups are kept away from this server"
    away restore latest --target /
    ls -lh backups
    ;;
  restore)
    [ -f "${2:-}" ] || stop "which one? Run: ./backup.sh list"
    [ "$(ask postgres "select count(*) from pg_database where datname = 'flexmatica_restored'")" = 0 ] || stop "there's already a restored database. To drop it: docker compose exec db dropdb -U postgres flexmatica_restored"
    ask postgres "create database flexmatica_restored template template0"
    pg pg_restore -U postgres -d flexmatica_restored --exit-on-error < "$2" || { ask postgres "drop database flexmatica_restored"; stop "that backup couldn't be read"; }
    for t in auth.users public.workspaces public.companies public.quotes public.invoices public.payments; do
      printf '%-20s %8s in the backup %8s live\n' "$t" "$(ask flexmatica_restored "select count(*) from $t")" "$(ask flexmatica "select count(*) from $t")"
    done
    echo "The live one wasn't touched. To switch to the backup: ./backup.sh use"
    ;;
  use)
    [ "$(ask postgres "select count(*) from pg_database where datname = 'flexmatica_restored'")" = 1 ] || stop "restore one first: ./backup.sh restore <file>"
    kept=flexmatica_before_$(date -u +%Y%m%d%H%M%S)
    docker compose stop app auth rest
    ask postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname in ('flexmatica', 'flexmatica_restored')" > /dev/null
    ask postgres "alter database flexmatica rename to $kept"
    ask postgres "alter database flexmatica_restored rename to flexmatica"
    log "the backup is live. The database before is kept as $kept"
    # A backup from an older version still needs the newer database files.
    exec ./deploy.sh now
    ;;
  nightly | before-update)
    exec 8> .backup.lock
    flock -w 600 8 || stop "another backup is still running"
    kind=${1:-nightly}
    # Room for a whole copy with some to spare, so a backup never fills the disk the live apps need.
    need=$(($(ask flexmatica "select pg_database_size('flexmatica')") / 1024 + 1048576))
    [ "$(df -Pk . | awk 'NR == 2 { print $4 }')" -gt "$need" ] || stop "not enough free disk for a backup"
    file=backups/$kind-$(date -u +%Y-%m-%d-%H%M%S).dump
    pg pg_dump -U postgres -Fc flexmatica > backups/.part < /dev/null
    # One that was cut short, or has no agencies table in it, never counts as a backup.
    pg pg_restore --list < backups/.part | grep -c "TABLE DATA public workspaces " > /dev/null || stop "the copy isn't complete"
    mv backups/.part "$file"
    gone=false
    if [ -n "$RESTIC_REPOSITORY" ]; then
      away cat config > /dev/null 2>&1 || away init > /dev/null
      away backup --quiet --tag flexmatica "/$file"
      away forget --quiet --prune --group-by host,tags --tag flexmatica --keep-within-daily 14d --keep-within-weekly 28d
      gone=true
    fi
    for k in "nightly 14" "before-update 3"; do
      read -r name keep <<< "$k"
      find backups -name "$name-*.dump" | sort -r | tail -n +"$((keep + 1))" | xargs -r rm -f
    done
    # Shown at /api/version. Missing until the database has its first files.
    ask flexmatica "do \$\$ begin if to_regclass('ops.backups') is not null then insert into ops.backups (away) values ($gone); delete from ops.backups where at < now() - interval '60 days'; end if; end \$\$"
    log "backup $file, $(du -h "$file" | cut -f1)$([ "$gone" = true ] && echo ", also sent away" || true)"
    ;;
  *) stop "usage: ./backup.sh [list | fetch | restore <file> | use]" ;;
esac
