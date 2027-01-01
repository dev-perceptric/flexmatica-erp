#!/usr/bin/env bash
# Copies the database, every night from cron (setup.sh adds it) and before an update changes the database.
#   ./backup.sh                  makes a backup now
#   ./backup.sh list             shows the backups here, and the ones kept away from this server
#   ./backup.sh away             keeps a copy away from this server too: asks for the storage's address and keys, tries them
#   ./backup.sh fetch [<id>]     brings one back from away: the newest, or an ID from the list
#   ./backup.sh check            reads part of what is kept away, to see that it isn't damaged. Sundays do this by themselves
#   ./backup.sh restore <file>   puts one in a database beside the live one and compares them. The live one isn't touched
#   ./backup.sh use              makes that restored database the live one. The one before is kept under another name.
#                                Charging and emails stay off until the next command
#   ./backup.sh resume           says what to check first, and after a typed yes turns charging and emails on again
# The last 14 nights stay in ~/flexmatica-web/backups. After "away" each night is also encrypted and sent to that storage,
# and kept there for 14 days and then weekly for 4 weeks. A copy on the same server is lost with the server. Copies made
# before an update stay here, so storage that doesn't answer never holds an update back.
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
away() { timeout "${LIMIT:-3600}" docker run --rm --network host --hostname flexmatica -v "$PWD/backups:/backups" -v flexmatica-web_restic:/root/.cache/restic -e RESTIC_REPOSITORY -e RESTIC_PASSWORD -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY restic/restic:0.18.1 "$@" < /dev/null; }
# One kept away is written here by this user, whoever owned it on the server it came from.
back() {
  name=$(away ls "$1" | grep -o '/backups/[^/]*\.dump$' | tail -1)
  [ -n "$name" ] || stop "there's no backup in $1"
  away dump "$1" "$name" > "$2/.part"
  mv "$2/.part" "$2/${name##*/}"
}
# The storage's own words for what's wrong, out of all that restic says around them.
why() { { sed -n 's/^.*retrying after [^:]*: //p' <<< "$1"; grep -a 'Fatal:' <<< "$1"; } | head -1 | cut -c1-300; }
typed() {
  read -r ${3:+-s} -p "$1: " value
  [ -z "${3:-}" ] || echo
  value=$(printf %s "$value" | tr -d "\r'" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
  [ -n "$value" ] || stop "nothing was typed. Nothing was changed."
  printf -v "$2" %s "$value"
}

case "${1:-nightly}" in
  list)
    ls -lh backups
    [ -z "$RESTIC_REPOSITORY" ] || away snapshots
    ;;
  fetch)
    [ -n "$RESTIC_REPOSITORY" ] || stop "no backups are kept away from this server"
    back "${2:-latest}" backups
    echo "Fetched backups/${name##*/}. To look inside it: ./backup.sh restore backups/${name##*/}"
    ;;
  check)
    [ -n "$RESTIC_REPOSITORY" ] || stop "no backups are kept away from this server"
    away check --quiet --read-data-subset 20% || stop "what is kept away is damaged, or the storage didn't answer"
    log "what is kept away is fine"
    ;;
  away)
    address=
    echo "The storage's address ends with the bucket's name: https://<storage>/<bucket>"
    typed "Address" address
    [[ "$address" =~ ^(https://|http://127\.0\.0\.1:)[^/[:space:]]+/[^/[:space:]]+/?$ ]] || stop "that isn't an address with a bucket at the end. Nothing was changed."
    typed "Access key ID" AWS_ACCESS_KEY_ID
    typed "Secret access key (hidden)" AWS_SECRET_ACCESS_KEY hidden
    RESTIC_REPOSITORY=s3:${address%/}
    docker image inspect restic/restic:0.18.1 > /dev/null 2>&1 || docker pull -q restic/restic:0.18.1 > /dev/null
    echo "Trying the storage..."
    earlier=
    while true; do
      code=0
      said=$(LIMIT=20 away cat config 2>&1) || code=$?
      # restic's own numbers: 10 is an empty bucket, 12 is backups that open with another password.
      case $code in
        0) break ;;
        10) said=$(LIMIT=20 away init 2>&1) || stop "nothing can be written there. Nothing was changed. The storage said: $(why "$said")"; break ;;
        12)
          if [ -n "$earlier" ]; then echo "That password doesn't open them."; else echo "This bucket holds backups from another server. Their password opens them."; fi
          typed "Backup password (hidden)" RESTIC_PASSWORD hidden
          earlier=yes
          ;;
        *) stop "the storage didn't accept that. Nothing was changed. It said: $(why "$said")" ;;
      esac
    done
    {
      grep -v '^BACKUP_\(REPOSITORY\|KEY_ID\|KEY_SECRET\|PASSWORD\)=' .env
      printf "%s='%s'\n" BACKUP_REPOSITORY "$RESTIC_REPOSITORY" BACKUP_KEY_ID "$AWS_ACCESS_KEY_ID" BACKUP_KEY_SECRET "$AWS_SECRET_ACCESS_KEY" BACKUP_PASSWORD "$RESTIC_PASSWORD"
    } > .env.incoming
    mv .env.incoming .env
    # A new server has nothing worth sending yet. Its first job is to get the old data back.
    [ -z "$earlier" ] || exec ./backup.sh fetch
    ./backup.sh
    # The proof: what comes back is the same file, byte for byte.
    try=$(mktemp -d)
    trap 'rm -rf "$try"' EXIT
    back latest "$try"
    cmp "$try/${name##*/}" "backups/${name##*/}" || stop "what came back from the storage isn't what was sent"
    printf '\nBackups now also go to the storage every night. One was sent, brought back and compared: it is the same.\n\n'
    printf 'Backup password, for your password manager. Without it nobody can open the backups. Do not share it:\n\n  %s\n\n' "$RESTIC_PASSWORD"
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
    # The update check runs every 5 minutes. One in the middle of its work would leave the app stopped.
    exec 9> .deploy.lock
    flock -w 600 9 || stop "an update has been running for 10 minutes. Nothing was changed. Try again when it's done"
    # Clients may have been charged and emailed since the backup, and it doesn't know. So it goes live with both held.
    ask flexmatica_restored "create schema if not exists ops; create table if not exists ops.hold (one boolean primary key default true check (one), since timestamptz not null default now()); insert into ops.hold default values on conflict do nothing" > /dev/null
    kept=flexmatica_before_$(date -u +%Y%m%d%H%M%S)
    docker compose stop app auth rest
    ask postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname in ('flexmatica', 'flexmatica_restored')" > /dev/null
    ask postgres "alter database flexmatica rename to $kept"
    ask postgres "alter database flexmatica_restored rename to flexmatica"
    log "the backup is in place, and the app starts now. The database before is kept as $kept"
    log "charging, client payments and emails are off. To check and turn them on: ./backup.sh resume"
    # A backup from an older version still needs the newer database files.
    LOCK_HELD=yes ./deploy.sh now || stop "the backup is in place, but the app didn't start as it should. The lines above say why. Then run: ./deploy.sh now"
    log "the backup is live, and the app answers"
    ;;
  resume)
    since=$(ask flexmatica "select to_char(since at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC' from ops.hold")
    [ -n "$since" ] || stop "nothing is held. Charging and emails are on"
    last=$(ask flexmatica "select coalesce(to_char(max(paid_at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC', 'none') from public.payments")
    cat << EOF
Charging, client payments and emails have been off since $since, when a backup was put back.
The last payment in it: $last. Everything after that is only in Stripe.

Please check first:
  - Quotes that were signed or paid after the backup are open again here. Ask those clients not to pay twice.
  - Cards and bank accounts saved after the backup are not here.
  - Refunds and invoices recorded by hand after the backup have to be entered again.
  - Accounting entries and messages to other apps from after the backup can be sent a second time.

Before each charge the app looks in Stripe for payments of that client it doesn't know. The same invoice counts as paid.
Anything else is written down, and that client's invoices go on hold for the agency to decide.
Emails that were waiting in the backup are not sent.

EOF
    yes=
    typed "To turn charging and emails on, type: resume" yes
    [ "$yes" = resume ] || stop "nothing was changed"
    log "charging and emails are on. Emails left out: $(ask flexmatica "select ops.resume()")"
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
    failed=
    if [ -n "$RESTIC_REPOSITORY" ] && [ "$kind" = nightly ]; then
      # A run that was cut off leaves a lock behind.
      away unlock --quiet || true
      if away backup --quiet --tag flexmatica "/$file"; then
        gone=true
        away forget --quiet --prune --group-by host,tags --tag flexmatica --keep-within-daily 14d --keep-within-weekly 28d || log "old ones kept away couldn't be tidied up"
        # A damaged store counts as not sent, so the watch on GitHub sees it.
        [ "$(date -u +%u)" != 7 ] || ./backup.sh check || gone=false
      fi
      [ "$gone" = true ] || failed=yes
    fi
    for k in "nightly 14" "before-update 3"; do
      read -r name keep <<< "$k"
      find backups -name "$name-*.dump" | sort -r | tail -n +"$((keep + 1))" | xargs -r rm -f
    done
    # Shown at /api/version. Missing until the database has its first files.
    ask flexmatica "do \$\$ begin if to_regclass('ops.backups') is not null then insert into ops.backups (away) values ($gone); delete from ops.backups where at < now() - interval '60 days'; end if; end \$\$"
    log "backup $file, $(du -h "$file" | cut -f1)$([ "$gone" = true ] && echo ", also sent away" || true)"
    [ -z "$failed" ] || stop "this backup is only on this server: the copy away from it failed"
    ;;
  *) stop "usage: ./backup.sh [list | away | fetch [<id>] | check | restore <file> | use | resume]" ;;
esac
