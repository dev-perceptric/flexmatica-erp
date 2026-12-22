#!/usr/bin/env bash
# Puts Flexmatica on the server, once. Run it on the server as the user that runs docker (ubuntu). It is safe to run
# again: it keeps the keys, the data and the admin login that are already there.
# It works only in ~/flexmatica, and adds two lines to this user's cron (nightly backup, update check).
set -euo pipefail
SERVER_IP=${SERVER_IP:-149.56.19.140}
NEED_MB=${NEED_MB:-4000}
NEED_GB=${NEED_GB:-10}
IMAGE=ghcr.io/dev-perceptric/flexmatica-erp:latest
DIR=$HOME/flexmatica
say() { printf '\n%s\n' "$*"; }
stop() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }

say "1/5 Checking the server"
docker compose version > /dev/null 2>&1 || stop "Docker Compose isn't available to this user."
free -h
df -h /
if [ -z "$(docker ps -q --filter label=com.docker.compose.project=flexmatica)" ]; then
  mb=$(awk '/^MemAvailable/{print int($2/1024)}' /proc/meminfo)
  [ "$mb" -ge "$NEED_MB" ] || stop "only $mb MB of memory is free, and Flexmatica needs $NEED_MB MB. Nothing was changed."
  gb=$(df -BG --output=avail / | tail -1 | tr -dc 0-9)
  [ "$gb" -ge "$NEED_GB" ] || stop "only $gb GB of disk is free, and Flexmatica needs $NEED_GB GB. Nothing was changed."
fi
docker ps --format '{{.Names}} {{.Image}}' | grep -qi traefik || stop "Traefik isn't running, so nothing could reach the app."

say "2/5 Checking the domain"
# Traefik asks for the HTTPS certificate as soon as the app starts, and too many failed tries get blocked for an hour.
for host in app.flexmatica.com flexmatica.com www.flexmatica.com; do
  curl -fsS -m 15 "https://dns.google/resolve?name=$host&type=A" | grep -qF "\"$SERVER_IP\"" ||
    stop "$host doesn't point to $SERVER_IP yet. Add the DNS record, wait a few minutes, then run this again."
  echo "$host points here"
done

say "3/5 Downloading Flexmatica"
docker pull -q "$IMAGE" || stop "the Flexmatica image couldn't be downloaded."
umask 077
mkdir -p "$DIR"
cd "$DIR"
for file in compose.yml backup.sh deploy.sh; do
  docker run --rm --entrypoint cat "$IMAGE" "/app/deploy/$file" > .incoming
  case "$file" in *.sh) chmod 755 .incoming ;; *) chmod 644 .incoming ;; esac
  mv .incoming "$file"
done
if [ ! -f .env ]; then
  key() { openssl rand -hex 32; }
  {
    echo "# Flexmatica's private keys. Keep a copy somewhere safe: without them, the customer data can't be read."
    for name in POSTGRES_PASSWORD JWT_SECRET AUTH_SECRET NEXTAUTH_SECRET CONSENT_INTEGRITY_SECRET \
      TENANT_DATA_ENCRYPTION_FALLBACK_KEY LOOKUP_HASH_PEPPER OM_THREAD_TOKEN_SECRET OM_HUB_OAUTH_STATE_KEY \
      DOMAIN_CHECK_SECRET DOMAIN_RESOLVE_SECRET; do
      echo "$name=$(key)"
    done
  } > .incoming
  mv .incoming .env
fi

say "4/5 Starting it"
# Compose reads this folder's settings from compose.yml, so plain "docker compose" works here.
if [ ! -f first-login.txt ]; then
  email=${ADMIN_EMAIL:-}
  while ! printf '%s' "$email" | grep -Eq '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]+$'; do
    read -r -p "Your email, for the admin login: " email < /dev/tty
  done
  {
    echo "Address:  https://app.flexmatica.com/login"
    echo "Email:    $email"
    echo "Password: Fx-$(openssl rand -hex 12)-9A!"
  } > .incoming
  mv .incoming first-login.txt
fi
if [ ! -f .admin-created ]; then
  echo "Creating the database and your login. This takes a few minutes."
  OM_INIT_SUPERADMIN_EMAIL=$(sed -n 's/^Email: *//p' first-login.txt)
  OM_INIT_SUPERADMIN_PASSWORD=$(sed -n 's/^Password: *//p' first-login.txt)
  export OM_INIT_SUPERADMIN_EMAIL OM_INIT_SUPERADMIN_PASSWORD
  if ! docker compose run --rm -T -e OM_INIT_SUPERADMIN_EMAIL -e OM_INIT_SUPERADMIN_PASSWORD \
    app sh docker/scripts/init-or-migrate.sh > setup.log 2>&1 < /dev/null; then
    tail -30 setup.log
    stop "the first start failed. The full log is $DIR/setup.log"
  fi
  touch .admin-created
fi
docker compose up -d --wait --wait-timeout 900 || stop "the app didn't become healthy. Read: cd $DIR && docker compose logs --tail 100 app"

say "5/5 Turning on nightly backups and automatic updates"
{
  crontab -l 2> /dev/null | grep -v 'flexmatica/\(backup\|deploy\)\.sh' || true
  echo "17 3 * * * $DIR/backup.sh >> $DIR/backup.log 2>&1"
  echo "*/5 * * * * $DIR/deploy.sh >> $DIR/deploy.log 2>&1"
} > .cron
crontab .cron
./backup.sh

for _ in $(seq 1 24); do
  if curl -fsS -m 10 -o /dev/null https://app.flexmatica.com/api/healthz 2> /dev/null; then
    say "Flexmatica is live. Your first login (also in $DIR/first-login.txt):"
    cat first-login.txt
    say "Change the password after you sign in."
    exit 0
  fi
  sleep 5
done
stop "the app runs, but https://app.flexmatica.com doesn't answer yet. Traefik may still be getting the certificate. Try the address in a few minutes."
