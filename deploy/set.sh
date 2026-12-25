#!/usr/bin/env bash
# Saves one private setting in .env and restarts what uses it. What you type isn't shown, and isn't kept in the shell's history.
#   ./set.sh RESEND_API_KEY
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
umask 077
export COMPOSE_PROGRESS=quiet
NAMES="STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET RESEND_API_KEY RESEND_WEBHOOK_SECRET EMAIL_FROM BACKUP_REPOSITORY BACKUP_KEY_ID BACKUP_KEY_SECRET"
name=${1:-}
case " $NAMES " in *" $name "*) [ -n "$name" ] ;; *) false ;; esac || { printf 'Usage: ./set.sh <name>\n  %s\n' "${NAMES// /$'\n'  }"; exit 2; }
read -rsp "$name: " value
echo
# Pasted text often brings a space or a line end with it.
value=$(printf %s "$value" | tr -d '\r' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
case "$value" in *"'"*) echo "A quote mark can't be part of it." >&2; exit 1 ;; esac
{ grep -v "^$name=" .env || true; printf "%s='%s'\n" "$name" "$value"; } > .env.incoming
mv .env.incoming .env
docker compose up -d --wait --wait-timeout 180
echo "$name is $([ -n "$value" ] && echo saved || echo empty)."
