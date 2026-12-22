#!/usr/bin/env bash
# Runs on the server every 5 minutes (setup.sh adds it to cron). When GitHub has built a newer Flexmatica, it saves a
# backup, then restarts Flexmatica on the new version. It touches nothing else on the server.
# Log: ~/flexmatica/deploy.log
# To stay on one version, put FLEXMATICA_TAG=<commit> in .env.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
exec 9> .deploy.lock
flock -n 9 || exit 0
log() { echo "$(date -u +%FT%TZ) $*"; }

docker compose pull -q app
image=$(docker compose config --images | grep flexmatica-erp)
new=$(docker image inspect -f '{{.Id}}' "$image")
container=$(docker compose ps -aq app)
if [ -z "$container" ]; then
  log "Flexmatica isn't set up here yet. Run setup.sh first."
  exit 1
fi
old=$(docker inspect -f '{{.Image}}' "$container")
[ "$new" != "$old" ] || exit 0

log "updating to $(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")"
./backup.sh before-update
# Each version carries its own copy of these files. Each one is swapped whole, so this running copy is safe.
for file in compose.yml backup.sh deploy.sh; do
  docker run --rm --entrypoint cat "$image" "/app/deploy/$file" > .incoming
  case "$file" in *.sh) chmod 755 .incoming ;; *) chmod 644 .incoming ;; esac
  mv .incoming "$file"
done
if docker compose up -d --wait --wait-timeout 900; then
  log "live"
else
  log "the new version did not become healthy. Read: docker compose logs --tail 100 app"
  exit 1
fi
