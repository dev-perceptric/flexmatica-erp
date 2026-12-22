# Clone record

| Item | Value |
|---|---|
| Base | Open Mercato 0.10.1, made with `create-mercato-app@0.10.1`, preset `classic` |
| Source reference | tag `v0.10.1`, commit `cafc9dec247e197830224e4ee8fd025a2c9171c7` |
| Node | 24.24.0 |
| Yarn | 4.17.1 |
| Database | PostgreSQL 16, local |

## Changes from the generated app

- Removed `@open-mercato/enterprise`, its switches in `src/modules.ts`, and the `agent_examples` module that depends on it. Enterprise packages need a commercial license.
- Added `@open-mercato/web-research` 0.10.1 directly. It's MIT, and the Enterprise package used to bring it in. The type check fails without it.
- Added `LICENSE-open-mercato`, the MIT notice for the code we build on.

## Checks before any Flexmatica code

| Check | Result |
|---|---|
| Production build | Pass |
| Type check | Pass |
| Lint | 1 error, in Open Mercato's own `scripts/dev-service-connections.mjs`, line 127 |
| Unit tests | None ship with the generated app |

## Super admins

`yarn mercato auth setup` always makes the first user a super admin, even with `--roles admin`. A super admin can see **every** company on the platform. Never give that login to a customer. Create the company, then add its people with `yarn mercato auth add-user --roles admin`.

## Local setup note

On Linux, raise the file-watch limits before `yarn dev`. Without this, the app falls back to a build mode where `/login` returns an error:

`sudo sysctl -w fs.inotify.max_user_watches=4194304 fs.inotify.max_user_instances=4096 fs.inotify.max_queued_events=65536`
