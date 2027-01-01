#!/usr/bin/env bash
# Saves private settings in .env and restarts what uses them. What you type isn't shown, and isn't kept in the shell's history.
#   ./set.sh CLARITIA_API_KEY
#   ./set.sh AI_MODEL=<model> ANTHROPIC_API_KEY     several at once. Only AI_MODEL can be written on the line: it isn't secret.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
umask 077
export COMPOSE_PROGRESS=quiet
NAMES="STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET CLARITIA_API_KEY CLARITIA_WEBHOOK_SECRET REQUESTS_DOMAIN RESEND_API_KEY ANTHROPIC_API_KEY AI_MODEL COMPOSIO_API_KEY COMPOSIO_AUTH_CONFIG_QUICKBOOKS COMPOSIO_AUTH_CONFIG_XERO BACKUP_REPOSITORY BACKUP_KEY_ID BACKUP_KEY_SECRET"
usage() { printf 'Usage: ./set.sh <name>\n  %s\n' "${NAMES// /$'\n'  }"; exit 2; }
[ $# -gt 0 ] || usage
for arg in "$@"; do
  name=${arg%%=*}
  case " $NAMES " in *" $name "*) [ -n "$name" ] || usage ;; *) usage ;; esac
  [ "$name" = "$arg" ] || [ "$name" = AI_MODEL ] || { echo "Leave the value out: ./set.sh $name asks for it." >&2; exit 2; }
done
for arg in "$@"; do
  name=${arg%%=*}
  if [ "$name" != "$arg" ]; then value=${arg#*=}; else
    read -rsp "$name: " value
    echo
  fi
  # Pasted text often brings a space or a line end with it.
  value=$(printf %s "$value" | tr -d '\r' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
  case "$value" in *"'"*) echo "A quote mark can't be part of it." >&2; exit 1 ;; esac
  { grep -v "^$name=" .env || true; printf "%s='%s'\n" "$name" "$value"; } > .env.incoming
  mv .env.incoming .env
  echo "$name is $([ -n "$value" ] && echo saved || echo empty)."
done
docker compose up -d --wait --wait-timeout 180 || { echo "Saved, but the app didn't start with it. Read: docker compose logs --tail 50 app" >&2; exit 1; }
docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/version').then((r) => r.json()).then((v) => process.exit(v.database ? 0 : 1), () => process.exit(1))" < /dev/null || { echo "Saved, but the app doesn't answer. Read: docker compose logs --tail 50 app" >&2; exit 1; }
echo "The app is running with it, and answers."
