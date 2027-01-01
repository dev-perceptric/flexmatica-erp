#!/usr/bin/env bash
# Runs on the server every 5 minutes (setup.sh adds it to cron). When GitHub has built a newer Flexmatica, it runs the new
# database files, then restarts the app on the new version. If the new version doesn't work, the one before comes back.
# It touches nothing else on the server. Log: ~/flexmatica-web/deploy.log
#   ./deploy.sh        does nothing when the newest version is already running. An app that was stopped is started again
#   ./deploy.sh now    goes through every step anyway, also for a version that was refused before
# To stay on one version, put FLEXMATICA_IMAGE=ghcr.io/dev-perceptric/flexmatica-erp:app-<commit> in .env.
set -euo pipefail
# The second half is the new version's own copy of this script, and works in the same folder.
cd "${HANDED_OVER:-$(dirname "$(readlink -f "$0")")}"
umask 077
export COMPOSE_PROGRESS=quiet
log() { echo "$(date -u +%FT%TZ) $*"; }
setting() { sed -n "s/^$1=//p" .env | tail -1 | sed "s/^'\(.*\)'\$/\1/"; }
db() { docker compose exec -T db psql -X -q -v ON_ERROR_STOP=1 -U postgres -d flexmatica "$@"; }

IMAGE=$(setting FLEXMATICA_IMAGE)
IMAGE=${IMAGE:-ghcr.io/dev-perceptric/flexmatica-erp:app}

if [ -z "${HANDED_OVER:-}" ]; then
  # backup.sh holds the lock already when it starts this. Someone who asks for it by hand waits for the one that runs.
  if [ -z "${LOCK_HELD:-}" ]; then
    exec 9> .deploy.lock
    if [ "${1:-}" = now ]; then flock -w 600 9 || { log "another update has been running for 10 minutes. Nothing was done"; exit 1; }; else flock -n 9 || exit 0; fi
  fi
  docker pull -q "$IMAGE" > /dev/null
fi
new=$(docker image inspect -f '{{.Id}}' "$IMAGE")
apps() { docker ps -aq --no-trunc --filter label=com.docker.compose.project=flexmatica-web --filter label=com.docker.compose.service=app; }
# Newest first. More than one means an update was cut off halfway: the one that was serving stays.
app=$(apps | tail -1)
others() { apps | { grep -vxF "${app:-none}" || true; } | xargs -r docker rm -f > /dev/null; }
others
old=$([ -z "$app" ] || docker inspect -f '{{.Image}}' "$app")
# Whether the app itself answers, and reaches its database. With "all" it must also have run every database file it brings.
works() { docker exec "$(apps | head -1)" node -e "fetch('http://127.0.0.1:3000/api/version').then((r) => r.json()).then((v) => process.exit(v.database && ('$1' !== 'all' || v.migrations.applied === v.migrations.shipped) ? 0 : 1), () => process.exit(1))"; }
answers() { for try in 1 2 3 4 5 6; do [ "$try" = 1 ] || sleep 3; if works "$1"; then return 0; fi; done; return 1; }
# The version before, with the files it came with.
start_before() {
  unset COMPOSE_FILE
  docker tag "$old" "$IMAGE"
  if docker compose up -d --wait --wait-timeout 180 && answers database; then log "the version before is running, and answers"; return 0; fi
  log "THE APP IS DOWN: the version before didn't start either. Read: docker compose ps, and docker compose logs --tail 100"
  return 1
}
running=$([ -z "$app" ] || docker inspect -f '{{.State.Running}}' "$app")
if [ "${1:-}" != now ]; then
  if [ "$new" = "$(cat .refused 2> /dev/null)" ]; then
    [ -n "$app" ] && [ "$running" != true ] && [ -f compose.yml ] || exit 0
    log "the app wasn't running"
    start_before || exit 1
    exit 0
  fi
  [ "$new" != "$old" ] || [ "$running" != true ] || exit 0
  [ -n "${HANDED_OVER:-}" ] || [ -z "$app" ] || [ "$running" = true ] || log "the app wasn't running"
fi

# Each version brings its own copy of the server's files. They run from .new, and only replace the ones here once the
# version works, so a mistake in them can't break the next update.
if [ -z "${HANDED_OVER:-}" ]; then
  log "updating to $(docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$IMAGE" | sed -n 's/^GIT_COMMIT=//p')"
  rm -rf .new && mkdir .new
  docker run --rm --entrypoint tar "$IMAGE" -C /app -cf - deploy db | tar -xf - -C .new
  HANDED_OVER=$PWD exec bash .new/deploy/deploy.sh "$@"
fi
export COMPOSE_FILE=.new/deploy/compose.yml COMPOSE_ENV_FILES=.env

refuse() {
  finished=1
  log "$1"
  echo "$new" > .refused
  if [ -n "$old" ] && [ -f compose.yml ]; then
    others
    start_before || true
  else
    log "THE APP IS DOWN: there's no version before to go back to"
  fi
  exit 1
}
finished=
trap '[ -n "$finished" ] || refuse "the update stopped halfway"' EXIT
# The version before keeps a name, so nothing on this server tidies it away while it may still be needed.
[ -z "$old" ] || docker tag "$old" flexmatica-web:before

docker compose up -d --wait --wait-timeout 180 db || refuse "the database didn't start. Read: docker compose logs --tail 100 db"
db -c "set client_min_messages = warning; create schema if not exists ops; create table if not exists ops.migrations (name text primary key, sha text not null, ran_at timestamptz not null default now())"
ran=$(db -At -F ' ' -c "select name, sha from ops.migrations")
waiting=()
for file in .new/db/*.sql; do
  name=${file##*/}
  sha=$(sha256sum "$file" | cut -d' ' -f1)
  before=$(awk -v n="$name" '$1 == n { print $2 }' <<< "$ran")
  [ -z "$before" ] || [ "$before" = "$sha" ] || refuse "$name was changed after it ran here. Put it back as it was, and make the change in a new file."
  [ -n "$before" ] || waiting+=("$name $sha")
done
if [ ${#waiting[@]} -gt 0 ] && [ -n "$ran" ]; then ./backup.sh before-update || refuse "couldn't make a backup, so the database wasn't changed"; fi

signin() { docker compose up -d --wait --wait-timeout 180 auth || refuse "sign-in didn't start. Read: docker compose logs --tail 100 auth"; }
# Sign-in needs its own database user, which the first file makes, and the other files need sign-in's tables.
[ -z "$ran" ] || signin
for item in "${waiting[@]}"; do
  read -r name sha <<< "$item"
  log "database: $name"
  # A file and the note that it ran are one step: both happen or neither does.
  {
    [ "$name" != 000_roles.sql ] || printf "\\\\set auth_password '%s'\n\\\\set rest_password '%s'\n" "$(setting AUTH_DB_PASSWORD)" "$(setting REST_DB_PASSWORD)"
    cat ".new/db/$name"
    printf "\n;insert into ops.migrations (name, sha) values ('%s', '%s');\n" "$name" "$sha"
  } | db -1 > /dev/null || refuse "$name failed, and nothing of it was kept"
  [ "$name" != 000_roles.sql ] || signin
done
db -c "notify pgrst, 'reload schema'"

docker compose up -d --wait --wait-timeout 180 db auth rest || refuse "the database services didn't start. Read: docker compose logs --tail 100"
# The new version starts beside the one that's serving, and takes over once it works. Traefik sends nobody to it before that.
count=1
[ -z "$app" ] || count=2
docker compose up -d --wait --wait-timeout 120 --no-deps --no-recreate --scale app=$count app || refuse "the new version didn't start: $(docker logs --tail 20 "$(apps | head -1)" 2>&1)"
answers all || refuse "the new version can't reach its database. Read: docker compose logs --tail 100 rest"
if [ -n "$app" ]; then
  # Traefik looks at a container's health when it changes, and needs a moment to add it.
  sleep 3
  docker stop "$app" > /dev/null
  docker rm "$app" > /dev/null
fi
docker compose up -d --wait --wait-timeout 180 --remove-orphans || refuse "the app stopped after the update"
answers all || refuse "the app stopped answering after the update"
for file in compose.yml backup.sh set.sh emails.sh deploy.sh; do
  cp ".new/deploy/$file" ".incoming" && chmod 755 .incoming && mv .incoming "$file"
done
rm -rf .new .refused
finished=1
log "live, and it answers"
