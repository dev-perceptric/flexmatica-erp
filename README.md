# Flexmatica

Client billing for agencies: your client signs once, and you get paid every month. The plan is `docs/build-plan.md`.

## Run it on your computer

You need Node 22 and Docker.

    npm install
    npm run db:reset    # starts the database and sign-in on an empty database, and prints what goes in .env.local
    npm run stripe      # a stand-in for Stripe, in its own window
    npm run ai          # a stand-in for the AI that writes proposals, in its own window
    npm run accounting  # a stand-in for Composio, for connecting QuickBooks, Xero and Slack, in its own window
    npm run mail        # a stand-in for Claritia, in its own window. Read the emails at http://127.0.0.1:12113
    npm run dev         # http://localhost:3000

`npm run db:reset` deletes the local database first.

## Check it

    npm run typecheck && npm run lint && npm test
    npm run test:live              # two agencies on the real database: neither can reach the other's data
    npm run test:projects          # who sees a private project, and what follows when tasks, columns, clients and people move or go
    npm run test:meet              # booking, 20 people after one time, and who can see what, through the running app
    npm run test:forms             # what a form submission becomes, spam, limits, files and private links
    npm run test:brand             # a website becomes a brand, and our own network stays out of reach
    npm run test:renewals          # raising many clients at once, renewals signed early and late, yearly increases, the Monday email
    npm run test:periods           # quarterly and yearly services: each day one invoice, packages, renewals, pauses and the end
    npm run test:events            # webhooks and Slack: signed, tried again, turned off, and never to a private address
    npm run test:reports           # the five reports, next to what Home says
    npm run test:usage             # variable prices: the minimum, the number after the month, the maximum and an approval
    npm run test:moves             # 25 clients from a sheet to their first charge, and one who never confirms
    npm run test:accounting        # QuickBooks and Xero: connecting, cancelling, two organizations, an expired sign-in, disconnecting
    npm run test:books             # what goes to the books: a month with fees, refunds, disputes and payouts ends at zero, and nothing twice
    npm run test:ai                # a template becomes a proposal, what's made up is taken out, stop, undo, limits and folders
    npm run test:pay               # paying, monthly billing and written invoices, through the running app and the stand-in for Stripe
    npm run test:mail              # who gets which email, once, and what happens when sending fails
    node dev/walk.mjs <folder>     # walks through the CRM in a browser and saves pictures
    node dev/walk-sheet.mjs <folder>   # typing and pasting into the empty lists, like a spreadsheet
    node --env-file=.env.local dev/walk-projects.mjs <folder>  # a project from its first task to done, a private one, a phone, 1,000 tasks
    node --env-file=.env.local dev/walk-planning.mjs <folder>  # cycles, modules, milestones, updates, repeating tasks and templates
    node --env-file=.env.local dev/walk-time.mjs <folder>      # the timer, logged time, a project's Time tab and the report
    node --env-file=.env.local dev/walk-clients.mjs <folder>   # the client page, requests and their answers, guests, and tasks from services
    node --env-file=.env.local dev/walk-care.mjs <folder>   # client care: a paste sent twice, same names, archiving, late tasks on Home, setup hours
    node --env-file=.env.local dev/walk-rules.mjs <folder>     # types, fields, a formula, allowed moves, an approval, automations and a project's Slack channel
    node --env-file=.env.local dev/walk-analytics.mjs <folder> # reports on tasks and workload, dashboards with their editor, link and paper
    node --env-file=.env.local dev/walk-pages.mjs <folder>     # pages and the wiki: two people in one text, comments, versions, links
    node --env-file=.env.local dev/walk-above.mjs <folder>     # above projects: stages, labels, goals, releases and teams
    node --env-file=.env.local dev/walk-moving.mjs <folder>    # moving in from other apps: the file, a stop halfway, undo
    node --env-file=.env.local dev/walk-setup.mjs <folder>   # the setup guide: every step, left halfway, on a phone
    node --env-file=.env.local dev/walk-brand.mjs <folder>   # sign-up with a website, a dark site, one that can't be read
    node --env-file=.env.local dev/walk-forms.mjs <folder>   # building a form, a visitor on another website, a client on a phone
    node --env-file=.env.local dev/walk-studio.mjs <folder>  # templates, folders, and the AI writing a proposal while you watch
    node dev/walk-quotes.mjs <folder>  # one quote from both sides: the agency sends it, the client signs and pays on a phone
    node --env-file=.env.local dev/walk-editor.mjs <folder>      # the quote editor: what Send asks for, one list of services, packages, a phone
    node --env-file=.env.local dev/walk-contract.mjs <folder> # a proposal and a contract PDF, drawn on a computer, typed on a phone
    node --env-file=.env.local dev/walk-packages.mjs <folder>  # a quote with packages, from the editor to the client's choice and payment
    node --env-file=.env.local dev/walk-signers.mjs <folder>  # a contract without a quote, two people signing, and both businesses on an invoice
    node --env-file=.env.local dev/walk-meetings.mjs <folder> # booking from three time zones, moving, cancelling, and the quote after
    node --env-file=.env.local dev/walk-home.mjs <folder>     # setup, a busy day on Home, extra work, and a phone
    node --env-file=.env.local dev/walk-empty.mjs <folder>    # every list of a new agency
    node --env-file=.env.local dev/walk-screens.mjs <folder>  # Home, a client, settings, and the phone search
    EMAIL=<owner> WS=<agency id> node --env-file=.env.local dev/walk-align.mjs <folder>  # every screen starts on one line
    node --env-file=.env.local dev/walk-renewals.mjs <folder>    # price increases for many clients, and a renewal from Home to the client's phone
    node --env-file=.env.local dev/walk-periods.mjs <folder>     # quarterly and yearly services, from a saved one to the scheduled payments
    node --env-file=.env.local dev/walk-events.mjs <folder>      # webhooks and Slack, from setting them up to a failed delivery
    node --env-file=.env.local dev/walk-reports.mjs <folder>     # the reports, for a new agency and one with two years behind it
    node --env-file=.env.local dev/walk-usage.mjs <folder>       # variable prices from the saved service to the invoice
    node --env-file=.env.local dev/walk-moves.mjs <folder>       # a sheet with strange titles, the rows to fix, and a client's yes on a phone
    node --env-file=.env.local dev/walk-accounting.mjs <folder>  # QuickBooks and Xero in Settings, as an owner and an admin
    node --env-file=.env.local dev/walk-books.mjs <folder>       # setting the sync up, picking a customer, retrying, and Home
    node --env-file=.env.local dev/walk-bank.mjs <folder>     # bank payments: days of waiting, a refused one, one taken back
    node --env-file=.env.local dev/bank.mjs paid              # the bank's answer to the newest payment by hand: paid, failed <code> or returned <reason>
    node --env-file=.env.local dev/walk-invoice.mjs <folder>  # an invoice in two payments, one that repeats, one paid by check, and what's scheduled
    node --env-file=.env.local dev/walk-plans.mjs <folder>    # payment plans: milestones, twelve months, a later date, the rest at once
    node --env-file=.env.local dev/walk-quote-plan.mjs <folder> # a payment plan on a quote: editor, contract, signing, payment and its invoice
    node --env-file=.env.local dev/walk-invoice-states.mjs <folder> # overdue, a failed card, a bank payment on its way, a cancelled invoice, Home
    node --env-file=.env.local dev/walk-billing.mjs <folder>  # a failed card, a price change, a refund and the end of billing
    node --env-file=.env.local dev/walk-mail.mjs <folder>     # sent, reminded, undelivered, and the emails on a phone
    node --env-file=.env.local dev/walk-plan.mjs <folder>     # the trial, paying us, switching plans and the end of one
    node dev/walk-site.mjs <folder>                           # the website on four screens, its links, fonts and pictures
    node --env-file=.env.local dev/walk-account.mjs <folder>  # a forgotten password, a used link, an address to confirm

## On the server

The app runs at https://app.flexmatica.com, in `~/flexmatica-web` on the server, behind the Traefik that serves the other apps there. The website at https://flexmatica.com is in `public/site` and ships with the app. The homepage is `index.html`. The other pages, the menus and the sitemap are written by `node dev/build-site.mjs`: their words are in `dev/site/pages.mjs`, and the menus and building blocks in `dev/site/parts.mjs`. Run it after every change there or in `site.css` and `site.js`. Their pictures come from `dev/site-pictures-pages.mjs`. `www.flexmatica.com` and every other address on the main domain forward.

**First time.** Point `app`, `@` and `www` at the server, wait until the last push to `main` is green on GitHub, then run this from your own computer:

```bash
ssh -t ubuntu@149.56.19.140 'curl -fsSL https://raw.githubusercontent.com/dev-perceptric/flexmatica-erp/main/deploy/setup.sh -o flexmatica-setup.sh && bash flexmatica-setup.sh'
```

It checks memory, disk, Traefik and the domain before it changes anything, makes new private keys, starts the app, turns on updates and nightly backups, and prints a link where you choose your password. It's safe to run again. If the Flexmatica from before December 2026 is still running, it asks before it stops it, and deletes nothing of it.

**Updates.** A push to `main` is checked, built and published by `.github/workflows/app.yml`. The server looks for a new version every 5 minutes (`deploy/deploy.sh`), backs up the database if it has to change, runs the new files in `db/`, and starts the new version beside the old one. It takes over once it works. If it doesn't, the one before keeps running, and the push turns red on GitHub. An app that was stopped is started again at the next look. The script says "live" only once the app answers, and "THE APP IS DOWN" when nothing does. The log is `~/flexmatica-web/deploy.log`.

- A file in `db/` runs once. **Never change one that is live**: the update is refused. Add a new file.
- During an update the version before still runs for a few seconds on the new database, so a file in `db/` must not break it.
- Never publish this image as `latest`: a server with the old Flexmatica follows that tag.

**Settings.** `./set.sh <name>` in `~/flexmatica-web` asks for one value and restarts the app with it: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `CLARITIA_API_KEY`, `CLARITIA_WEBHOOK_SECRET`, `ANTHROPIC_API_KEY`, `AI_MODEL`. Where each comes from is under "Real payments", "Real emails" and "AI proposals". Until emails are on, nobody can make an account by themselves. This makes one, or a new password link for someone who has one:

    docker compose exec app node deploy/account.mjs <email>

**Plans.** Once `STRIPE_SECRET_KEY` is a live key, agencies can pay us: the 14-day trials start, and the three prices appear in Stripe by themselves. No extra webhook is needed. This gives an agency a plan for free, by its owner's address, such as our own. `none` takes it back. It refuses while the agency pays at Stripe, and says what to do first:

    docker compose exec app node deploy/plan.mjs <email> studio

**Backups.** Every night at 03:17 server time, and before an update changes the database. The last 14 nights stay on the server. After `./backup.sh away` each night is also encrypted and sent to storage somewhere else, kept for 14 days and then weekly for 4 weeks, and partly read back every Sunday. Losing the server then costs a day of data at most.

To turn that on, make a private bucket with another company than the server's. On Cloudflare R2: create a bucket, copy its **S3 API** address from the bucket's settings, then make an API token with **Object Read & Write** for that bucket only. Then, from your own computer:

```bash
ssh -t ubuntu@149.56.19.140 '~/flexmatica-web/backup.sh away'
```

It asks for the address and the two keys, tries them before it saves anything, sends a backup, brings it back and compares. At the end it shows the backup password. Keep that in a password manager: without it nobody can open the backups.

To put one back:

    ./backup.sh list
    ./backup.sh restore backups/<file>   # beside the live database, with a count of what's in each
    ./backup.sh use                      # switches to it, and keeps the one before. Charging and emails are off
    ./backup.sh resume                   # says what to check, and turns them on again

`use` waits for an update that is running, and ends with "the backup is live, and the app answers". Anything else means it isn't: the lines above say why.

**The server is gone.** On a new one: run the setup above, then `./backup.sh away` with the same address, keys and the saved backup password. It brings the newest backup back. Then `restore`, `use` and `resume` as above. Everyone's password still works, and everyone signs in again. Add the Stripe and Claritia settings again with `./set.sh`.

https://app.flexmatica.com/api/version shows the running commit, whether the database is up to date, and the last backup. `.github/workflows/watch.yml` looks at it four times a day, and GitHub emails you when something is wrong.

## Real payments

Make a Stripe account, turn on Connect, and put its secret key in `STRIPE_SECRET_KEY` with `STRIPE_API` left out. Add a webhook for **connected accounts** at `<app address>/api/stripe/webhook`, and put its signing secret in `STRIPE_WEBHOOK_SECRET`. Its events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `refund.failed`, `charge.dispute.created`, `charge.dispute.closed`, `account.updated`, `account.application.deauthorized`, `capability.updated`.

**Bank payments** need nothing of their own. An agency in the United States with prices in US dollars gets them once Stripe has switched ACH Direct Debit on for its account, which we ask for when it connects. Settings shows the state, and `db/019_bank.sql` holds the rules (`docs/logic.md`, section 6).

## Real emails

Claritia sends them, from a workspace of its own. On the server:

    ./emails.sh

It asks which Claritia account owns the workspace and which address the emails come from. Then it makes the workspace, the sender, the domain, the key and the webhook, lists the DNS records to add, waits until they're found, turns emails on and sends one to try. It also asks where replies go and for the company's postal address, and puts the onboarding workflows in Claritia as drafts, under Emails › Workflows › Sign-up. They start once you press Publish there. Stop it and run it again whenever you like. `./emails.sh new-keys` replaces the key and the webhook secret.

By hand it's Emails › Domains, Settings › Sender, Settings › API keys (`CLARITIA_API_KEY`) and Settings › Webhooks (`<app address>/api/mail/webhook` with Bounced, Marked as spam, Blocked address and Failed; its secret is `CLARITIA_WEBHOOK_SECRET`), on the Pro plan or higher. Without the key the app sends nothing and hands out links instead. Claritia stops a whole workspace when 4% of its emails bounce, so nothing else should send from this one.

## Requests by email

Off until the server has both settings below. Then each project with requests can have its own address, and what's sent there becomes a request.

1. In Resend, add a domain only for this, like `requests.flexmatica.com`, turn on **Receiving**, and add the MX record it shows.
2. Make a webhook to `<app address>/api/mail/received` for `email.received`.
3. On the server: `./set.sh REQUESTS_DOMAIN` (the domain) and `./set.sh RESEND_API_KEY` (a key that can read received emails).

The app only takes an email's id from the webhook and reads the email from Resend itself, so a made-up message brings nothing in.

## AI proposals

Off until the server has a key and a model. Make a key at https://platform.claude.com with a monthly spending limit, and pick a model from https://platform.claude.com/docs/en/about-claude/models that supports structured outputs and adaptive thinking. Then on the server:

```bash
cd ~/flexmatica-web && ./set.sh AI_MODEL=<model> ANTHROPIC_API_KEY
```

It asks for the key and doesn't show it. Emptying the key turns AI off again. What the AI reads and what it can't do is in `docs/logic.md`, section 19.

## Accounting

Connects an agency's own QuickBooks Online or Xero through Composio. Off until the server has a key, and Settings doesn't show it before that.

1. **Composio:** make a project for Flexmatica alone at https://dashboard.composio.dev, and an API key in it. That is enough for QuickBooks, with Composio's own app: the sign-in page then names Composio, not Flexmatica.
2. **Xero** needs an app of ours. Make a web app at https://developer.xero.com/app/manage with the redirect address `https://backend.composio.dev/api/v1/auth-apps/add`. In Composio, add an auth config for Xero with your own credentials. Keep `offline_access`, and of the accounting scopes only contacts, invoices, payments, settings and bank transactions. Its id starts with `ac_`.
3. **QuickBooks under our own name** (optional): an app at https://developer.intuit.com with the same redirect address and only the scope `com.intuit.quickbooks.accounting`, then an auth config in Composio. Intuit gives keys for real companies only after its questionnaire, and by its support only to developers in the United States, United Kingdom, Canada and Australia. With development keys, `QUICKBOOKS_SANDBOX=1` connects Intuit's practice companies.

Then on the server:

```bash
cd ~/flexmatica-web && ./set.sh COMPOSIO_API_KEY COMPOSIO_AUTH_CONFIG_XERO
```

Add `COMPOSIO_AUTH_CONFIG_QUICKBOOKS` once there is one. The rules are in `docs/logic.md`, section 27, and `src/lib/composio.ts` is the only file that talks to Composio.

The same key turns on Slack under Settings, Integrations, with Composio's own app. Webhooks there need no key: only `APP_URL`, for the links in an event.

## How it fits together

Every rule the app follows is in `docs/logic.md`. Other people's work we use is in `THIRD_PARTY_NOTICES.md`.

- `src/` is a Next.js app. Screens are in `src/components/screens`, shared parts in `src/components`.
- `db/` is the database, run in order. Row rules there decide who sees what, so every new table needs its own rules and a line in `tests/live/access.test.mjs`.
- `src/lib/server/billing.ts` charges every month. It starts with the app and looks every `BILLING_MINUTES` (15 when left out, 0 for never). A POST to `/api/jobs/billing` with `JOB_SECRET` as the bearer runs it once. The rules are in `db/004_billing.sql`.
- `src/lib/server/mail.ts` sends the emails the database lists in `db/006_emails.sql`, every few seconds. `src/lib/emails.ts` is what they say.
- `src/lib/server/told.ts` tells Claritia what happened to an account (`db/021_told.sql`), which starts the onboarding workflows there.
- `src/lib/server/pay.ts` talks to Stripe about signing payments. `pay_terms` in `db/003_payments.sql` decides every amount.
- `db/008_accounts.sql` puts the emails for a new password and a new address in the same list. The sign-in service calls it instead of sending its own.
- `src/proxy.ts` puts sign-in (GoTrue) and the database API (PostgREST) behind the app's own address.
- The look is `twenty-ui` (MIT). Colors come only from its `--t-` variables, mapped in `src/app/globals.css`, where our text is also set a step darker and heavier than theirs. Slides, contracts, forms and brands with another font keep the usual weights. Never copy code from Twenty's own app: its license (AGPL) would apply to ours.
