#!/usr/bin/env bash
# Puts Flexmatica on the server, once. Run it on the server as the user that runs docker (ubuntu). It is safe to run again:
# it keeps the keys and the data that are already there. It works only in ~/flexmatica-web, and adds two lines to this
# user's cron (nightly backup, update check). If the Flexmatica from before December 2026 is still running, it asks first,
# then stops it. Nothing of the old one is deleted.
set -euo pipefail
main() {
  SERVER_IP=${SERVER_IP:-149.56.19.140}
  IMAGE=${FLEXMATICA_IMAGE:-ghcr.io/dev-perceptric/flexmatica-erp:app}
  DIR=$HOME/flexmatica-web
  OLD=$HOME/flexmatica
  TTY=${SETUP_ANSWERS:-/dev/tty}
  exec 7< "$TTY"

  say "1/5 Checking the server"
  docker compose version > /dev/null 2>&1 || stop "Docker Compose isn't available to this user."
  # The old one lives in its user's home and restarts from that user's cron, so another user can't replace it.
  where=$(docker ps --filter label=com.docker.compose.project=flexmatica --format '{{.Label "com.docker.compose.project.working_dir"}}' | sort -u | head -1)
  [ -z "$where" ] || [ "$where" = "$OLD" ] || stop "the old Flexmatica belongs to another user ($where). Run this as that user, not as $(id -un). Nothing was changed."
  mb=$(awk '/^MemAvailable/ { print int($2 / 1024) }' /proc/meminfo)
  gb=$(($(df -Pk "$HOME" | awk 'NR == 2 { print $4 }') / 1048576))
  echo "Free: $mb MB of memory, $gb GB of disk"
  if [ ! -f "$DIR/.env" ]; then
    [ "$mb" -ge 1500 ] || stop "Flexmatica needs 1500 MB of free memory. Nothing was changed."
    [ "$gb" -ge 10 ] || stop "Flexmatica needs 10 GB of free disk. Nothing was changed."
  fi
  grep -qi traefik <<< "$(docker ps --format '{{.Names}} {{.Image}}')" || stop "Traefik isn't running, so nothing could reach the app."

  say "2/5 Checking the domain"
  # Traefik asks for the certificate as soon as the app starts, and too many failed tries are blocked for an hour.
  for host in app.flexmatica.com flexmatica.com www.flexmatica.com; do
    [ "${CHECK_DOMAIN:-yes}" = yes ] || break
    grep -qF "\"$SERVER_IP\"" <<< "$(curl -fsS -m 15 "https://dns.google/resolve?name=$host&type=A")" || stop "$host doesn't point to $SERVER_IP yet. Add the DNS record, wait a few minutes, then run this again."
    echo "$host points here"
  done

  say "3/5 Downloading Flexmatica"
  docker pull -q "$IMAGE" || stop "the Flexmatica image couldn't be downloaded. Nothing was changed."
  email=
  while ! [[ "$email" =~ ^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$ ]]; do
    printf 'Your email, for the first account: '
    read -r email <&7 || stop "an email address is needed."
  done
  if [ -f "$OLD/compose.yml" ] && [ -n "$(docker ps -q --filter label=com.docker.compose.project=flexmatica)" ]; then
    printf '\nThe old Flexmatica is running at app.flexmatica.com. The new one takes its place.\nIts data stays on this server, in %s and its Docker volumes.\nType "switch" to stop the old one: ' "$OLD"
    read -r answer <&7 || true
    [ "${answer:-}" = switch ] || stop "the old Flexmatica is still running. Nothing was changed."
    # Its update check goes first, so nothing starts it again.
    { crontab -l 2> /dev/null || true; } | { grep -v 'flexmatica/\(backup\|deploy\)\.sh' || true; } | crontab -
    (cd "$OLD" && docker compose down)
    switched=yes
  fi

  say "4/5 Starting it"
  umask 077
  export COMPOSE_PROGRESS=quiet
  mkdir -p "$DIR"
  cd "$DIR"
  [ -f .env ] || keys > .env
  docker run --rm --entrypoint cat "$IMAGE" deploy/deploy.sh > .first
  if [ ! -f deploy.sh ]; then mv .first deploy.sh && chmod 755 deploy.sh; fi
  rm -f .first
  ./deploy.sh now 2>&1 | tee -a deploy.log || {
    [ -z "${switched:-}" ] || echo "To bring the old one back: cd $OLD && docker compose up -d"
    stop "Flexmatica didn't start. The lines above say why."
  }

  say "5/5 Turning on nightly backups and automatic updates"
  {
    { crontab -l 2> /dev/null || true; } | { grep -v 'flexmatica-web/\(backup\|deploy\)\.sh' || true; }
    echo "17 3 * * * $DIR/backup.sh >> $DIR/backup.log 2>&1"
    echo "*/5 * * * * $DIR/deploy.sh >> $DIR/deploy.log 2>&1"
  } | crontab -
  ./backup.sh 2>&1 | tee -a backup.log

  link=$(docker compose exec -T app node deploy/account.mjs "$email")
  for _ in $(seq 1 24); do
    if [ "${CHECK_DOMAIN:-yes}" != yes ] || grep -q '"app":"flexmatica"' <<< "$(curl -fsS -m 10 https://app.flexmatica.com/api/version 2> /dev/null)"; then
      say "Flexmatica is live. Choose your password here within the hour:"
      echo "$link"
      return
    fi
    sleep 5
  done
  say "The app runs, but https://app.flexmatica.com doesn't answer yet. Traefik may still be getting the certificate."
  echo "In a few minutes, choose your password here: $link"
}
say() { printf '\n%s\n' "$*"; }
stop() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }
key() { openssl rand -hex 32; }
b64() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
token() {
  body="$(printf '{"alg":"HS256","typ":"JWT"}' | b64).$(printf '{"role":"%s","iss":"flexmatica","iat":%s,"exp":%s}' "$1" "$(date +%s)" "$(($(date +%s) + 315360000))" | b64)"
  printf '%s.%s' "$body" "$(printf %s "$body" | openssl dgst -sha256 -hmac "$2" -binary | b64)"
}
keys() {
  jwt=$(key)
  cat << END
# Flexmatica's private keys. Don't share or paste them anywhere.
POSTGRES_PASSWORD=$(key)
AUTH_DB_PASSWORD=$(key)
REST_DB_PASSWORD=$(key)
JWT_SECRET=$jwt
SUPABASE_PUBLISHABLE_KEY=$(token anon "$jwt")
SUPABASE_SECRET_KEY=$(token service_role "$jwt")
JOB_SECRET=$(key)
# Opens the backups that are kept away from this server. Keep a copy in a password manager: without it nobody can read them.
BACKUP_PASSWORD=$(key)
# Set the rest with ./set.sh <name>. README, "On the server", says where each one comes from.
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
RESEND_API_KEY=
RESEND_WEBHOOK_SECRET=
EMAIL_FROM=
BACKUP_REPOSITORY=
BACKUP_KEY_ID=
BACKUP_KEY_SECRET=
END
  [ -z "${FLEXMATICA_IMAGE:-}" ] || echo "FLEXMATICA_IMAGE=$FLEXMATICA_IMAGE"
}
main "$@"
