# Running Flexmatica on the OVH server

The ERP runs at https://app.flexmatica.com, in `~/flexmatica` on the server. `flexmatica.com` and `www.flexmatica.com`
forward to it until there is a landing page.

## How an update goes live

1. A push to `main` builds the image on GitHub (`.github/workflows/build-images.yml`). Changes to docs alone don't.
2. The server checks for a new image every 5 minutes (`deploy.sh`, from cron). When there is one, it saves a backup,
   restarts Flexmatica on it and runs any database changes. The app is down for a minute or two while it restarts.

GitHub holds no key to the server. The log is `~/flexmatica/deploy.log`.

Old versions stay on the disk until something clears them. The other apps' deploys on this server already run
`docker image prune -f`, which does.

## First setup

Point `@`, `app` and `www` at the server first. Then, from your own computer:

```bash
ssh -t ubuntu@149.56.19.140 'curl -fsSL https://raw.githubusercontent.com/dev-perceptric/flexmatica-erp/main/deploy/setup.sh -o flexmatica-setup.sh && bash flexmatica-setup.sh'
```

It checks memory, disk, Traefik and DNS before it changes anything, makes new private keys, creates the first login and
starts the app. It is safe to run again. The first login is a super admin, which sees every company, so don't give it to
a customer.

## What to keep safe

`~/flexmatica/.env` holds the private keys. Customer details in the database can't be read without them, so keep a copy
in a password manager. The backups don't include it.

## Backups

`backup.sh` runs every night at 03:17 server time and keeps 7 days in `~/flexmatica/backups`, plus one from just before
the last update. They are on the same server as the app, so copy them somewhere else before real customers use it.

To put Friday's backup back (this replaces what is there now):

```bash
cd ~/flexmatica && docker compose stop app && docker compose exec -T postgres pg_restore -U flexmatica -d flexmatica --clean --if-exists --no-owner --single-transaction < backups/Friday.database.dump && docker compose run --rm -T --no-deps --entrypoint tar app xzf - -C /app/storage < backups/Friday.files.tar.gz && docker compose up -d --wait
```

## Going back to an earlier version

Add `FLEXMATICA_TAG=<commit>` to `~/flexmatica/.env`, then run `~/flexmatica/deploy.sh`. Remove the line to follow `main`
again. If the newer version changed the database, put the `before-update` backup back as well.

## Not set up yet

- Email. Password resets and invitations need a sender such as Resend (`RESEND_API_KEY` and `EMAIL_FROM` in `.env`).
- AI features, Stripe and shipping carriers, which each need their own account.

## Search tables (once, when it suits you)

Open Mercato 0.11 has a smaller table for searching. After the upgrade the app fills both the old and the new one, so
nothing needs to happen right away. To finish the move, run these in the app container, one after the other, and go on
only when the one before says it is complete:

1. `yarn mercato query_index search-tokens:backfill --batch 500`
2. `yarn mercato query_index search-tokens:status`
3. `yarn mercato query_index search-tokens:swap`

In our rehearsal 3.8 million rows took three minutes, and the app kept running.
