# Flexmatica

Client billing for agencies: your client signs once, and you get paid every month. The plan is `docs/build-plan.md`.

## Run it on your computer

You need Node 22 and Docker.

    npm install
    npm run db:reset    # starts the database and sign-in on an empty database, and prints what goes in .env.local
    npm run dev         # http://localhost:3000

`npm run db:reset` deletes the local database first.

## Check it

    npm run typecheck && npm run lint && npm test
    npm run test:live              # two agencies on the real database: neither can reach the other's data
    node dev/walk.mjs <folder>     # walks through the app in a browser and saves pictures

## How it fits together

- `src/` is a Next.js app. Screens are in `src/components/screens`, shared parts in `src/components`.
- `db/` is the database, run in order. Row rules there decide who sees what, so every new table needs its own rules and a line in `tests/live/access.test.mjs`.
- `src/proxy.ts` puts sign-in (GoTrue) and the database API (PostgREST) behind the app's own address.
- The look is `twenty-ui` (MIT). Colors come only from its `--t-` variables, mapped in `src/app/globals.css`. Never copy code from Twenty's own app: its license (AGPL) would apply to ours.
