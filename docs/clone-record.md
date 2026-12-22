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
- Added `LICENSE-open-mercato`, the MIT notice for the code we build on.

## Local setup note

On Linux, raise the file-watch limits before `yarn dev`. Without this, the app falls back to a build mode where `/login` returns an error:

`sudo sysctl -w fs.inotify.max_user_watches=4194304 fs.inotify.max_user_instances=4096 fs.inotify.max_queued_events=65536`
