#!/usr/bin/env bash
# Turns Flexmatica's emails on. Claritia runs on this server too, so this makes everything there: a workspace of its own, the
# sender, the sending domain, the key and the webhook. It lists the DNS records to add, waits until they're found, then
# switches emails on and sends one to try. The onboarding workflows go in there as drafts, to look over and publish. Safe to stop and run again: it goes on where it was.
#   ./emails.sh
set -euo pipefail
main() {
  cd "$(dirname "$(readlink -f "$0")")"
  umask 077
  export COMPOSE_PROGRESS=quiet
  exec 7< "${EMAILS_ANSWERS:-/dev/tty}"
  SITE=${SITE:-https://app.flexmatica.com}
  worker=$(claritia)
  [ -n "$worker" ] || stop "Claritia isn't running on this server (no claritia-intel container)."
  docker exec "$worker" test -f worker-intel/product.ts || stop "Claritia here is too old for this. Update it, then run this again."

  account=$(setting CLARITIA_ACCOUNT)
  [ -n "$account" ] || account=$(ask "Email you sign in to Claritia with")
  from=$(setting CLARITIA_FROM)
  [ -n "$from" ] || from=$(ask "Address the emails come from" notifications@flexmatica.com)
  # Claritia from before the workflows has none of this.
  flows=
  if docker exec "$worker" test -f worker-intel/products/flexmatica.ts; then
    flows=1
    reply=$(setting CLARITIA_REPLY)
    [ -n "$reply" ] || reply=$(ask "Address that receives replies to onboarding emails" "$account")
    save CLARITIA_REPLY "$reply"
    address=$(setting CLARITIA_ADDRESS)
    if [ -z "$address" ]; then
      printf 'Company postal address, shown at the bottom of onboarding emails as the law requires (Enter to add it later): ' >&2
      read -r address <&7 || address=
      address=$(sed "s/'/’/g; s/^ *//; s/ *$//" <<< "$address")
      [ -z "$address" ] || save CLARITIA_ADDRESS "$address"
    fi
  fi

  say "Setting up Claritia"
  shown=
  started=$SECONDS
  while :; do
    # A moment without an answer is no reason to stop waiting, but the first answer has to come.
    if ! told=$(docker exec "$worker" node worker-intel/product.ts connect Flexmatica "$account" "$from" 2>&1 7<&-); then
      [ -n "$shown" ] || stop "$(tail -1 <<< "$told")"
      told=
    fi
    [ -z "$told" ] || { save CLARITIA_ACCOUNT "$account"; save CLARITIA_FROM "$from"; }
    [ "$(one ready)" != yes ] || break
    now=$(grep -P '^(record|error)\t' <<< "$told" || true)
    if [ -n "$now" ] && [ "$now" != "$shown" ]; then
      shown=$now
      records
    fi
    [ $((SECONDS - started)) -lt "${LIMIT:-7200}" ] || stop "the records weren't found within two hours. New ones can take a day. Run ./emails.sh again later: it goes on from here."
    sleep "${EVERY:-20}"
  done
  echo "Verified: $(one domain)"

  key=$(one key)
  if [ -n "$flows" ]; then
    told=$(docker exec "$worker" node worker-intel/product.ts workflows Flexmatica "$account" "$reply" "$address" 2>&1 7<&-) || stop "$(tail -1 <<< "$told")"
    [ "$(one workflows)" = kept ] || echo "Added $(one workflows) workflows, as drafts: Claritia, Emails, Workflows, Sign-up"
    [ -n "$address" ] || echo "Onboarding follow-ups aren't sent without a company address. Run ./emails.sh again to add it."
  fi
  # A key from before the workflows can only send emails, not start them.
  if [ "$key" = no ] || [ -z "$(setting CLARITIA_API_KEY)" ] || [ -z "$(setting CLARITIA_WEBHOOK_SECRET)" ] || [ "${1:-}" = new-keys ]; then
    say "Turning emails on"
    told=$(docker exec "$worker" node worker-intel/product.ts keys Flexmatica "$account" "$SITE/api/mail/webhook" 2>&1 7<&-) || stop "$(tail -1 <<< "$told")"
    [ -n "$(one key)" ] && [ -n "$(one secret)" ] || stop "Claritia gave no key. Run this again."
    save CLARITIA_WEBHOOK_SECRET "$(one secret)"
    save CLARITIA_API_KEY "$(one key)"
  fi
  docker compose up -d --wait --wait-timeout 180 7<&-

  say "Sending an email to $account"
  docker compose exec -T app node deploy/mailtest.mjs "$account" < /dev/null || stop "emails are on, but the test didn't go. The line above says why."
  say "Emails are on. If the test isn't in your inbox within a few minutes, look in spam."
}
# The records as a registrar asks for them, with how each one is doing.
records() {
  problem=$(one error)
  [ -z "$problem" ] || say "Claritia says: $problem"
  grep -q '^record' <<< "$now" || return 0
  servers=$(one nameservers)
  say "Add these DNS records for $(one zone)${servers:+ (its DNS is run by $servers)}:"
  while IFS=$'\x1f' read -r _ state type name value priority seen; do
    case "$state" in verified) state=found ;; wrong) state="wrong, now: $seen" ;; *) state="not found yet" ;; esac
    printf '\n  %-9s %s\n  %-9s %s\n' Type "$type" Name "$name"
    [ -z "$priority" ] || printf '  %-9s %s\n' Priority "$priority"
    printf '  %-9s %s\n  %-9s %s\n' Value "$value" Status "$state"
  done < <(grep '^record' <<< "$now" | tr '\t' '\037')
  case "$servers" in *cloudflare*) printf '\nIn Cloudflare, set each CNAME to "DNS only" (grey cloud).\n' ;; esac
  printf '\nLooking for them every %s seconds. Leave this open, or press Ctrl+C and run ./emails.sh again later.\n' "${EVERY:-20}"
}
claritia() {
  docker ps -q | xargs -r docker inspect -f '{{.Id}} {{.Config.Image}}' | awk '$2 ~ /(^|\/)claritia-intel([:@]|$)/ { print $1; exit }'
}
one() { sed -n "s/^$1\t//p" <<< "$told" | head -1; }
setting() { sed -n "s/^$1=//p" .env | tail -1 | sed "s/^'\(.*\)'\$/\1/"; }
save() {
  [ "$(setting "$1")" != "$2" ] || return 0
  case "$2" in *"'"*) stop "a quote mark can't be part of $1." ;; esac
  { grep -v "^$1=" .env || true; printf "%s='%s'\n" "$1" "$2"; } > .env.incoming
  mv .env.incoming .env
}
ask() {
  while :; do
    printf '%s%s: ' "$1" "${2:+ [$2]}" >&2
    read -r answer <&7 || stop "an answer is needed."
    answer=$(tr -d '[:space:]' <<< "${answer:-${2:-}}")
    [[ "$answer" =~ ^[^@\']+@[^@\']+[.][^@\']+$ ]] && { echo "$answer"; return; }
    echo "That isn't an email address." >&2
  done
}
say() { printf '\n%s\n' "$*"; }
stop() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }
main "$@"
