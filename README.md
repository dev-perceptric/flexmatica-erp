# Flexmatica

Client billing for agencies: your client signs once, and you get paid every month. The plan is `docs/build-plan.md`.

## Run it on your computer

You need Node 22 and Docker.

    npm install
    npm run db:reset    # starts the database and sign-in on an empty database, and prints what goes in .env.local
    npm run stripe      # a stand-in for Stripe, in its own window
    npm run mail        # a stand-in for Resend, in its own window. Read the emails at http://127.0.0.1:12113
    npm run dev         # http://localhost:3000

`npm run db:reset` deletes the local database first.

## Check it

    npm run typecheck && npm run lint && npm test
    npm run test:live              # two agencies on the real database: neither can reach the other's data
    npm run test:meet              # booking, 20 people after one time, and who can see what, through the running app
    npm run test:pay               # paying and monthly billing, through the running app and the stand-in for Stripe
    npm run test:mail              # who gets which email, once, and what happens when sending fails
    node dev/walk.mjs <folder>     # walks through the CRM in a browser and saves pictures
    node dev/walk-quotes.mjs <folder>  # one quote from both sides: the agency sends it, the client signs and pays on a phone
    node --env-file=.env.local dev/walk-meetings.mjs <folder> # booking from three time zones, moving, cancelling, and the quote after
    node --env-file=.env.local dev/walk-home.mjs <folder>     # setup, a busy day on Home, extra work, and a phone
    node --env-file=.env.local dev/walk-billing.mjs <folder>  # a failed card, a price change, a refund and the end of billing
    node --env-file=.env.local dev/walk-mail.mjs <folder>     # sent, reminded, undelivered, and the emails on a phone

## Real payments

Make a Stripe account, turn on Connect, and put its secret key in `STRIPE_SECRET_KEY` with `STRIPE_API` left out. Add a webhook for **connected accounts** at `<app address>/api/stripe/webhook`, and put its signing secret in `STRIPE_WEBHOOK_SECRET`. Its events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `refund.failed`, `charge.dispute.created`, `charge.dispute.closed`, `account.updated`, `account.application.deauthorized`.

## Real emails

Make a Resend account, verify a domain, and set `RESEND_API_KEY`, `EMAIL_FROM` (an address on that domain) and `APP_URL`, with `RESEND_API` left out. Add a webhook at `<app address>/api/mail/webhook`, and put its signing secret in `RESEND_WEBHOOK_SECRET`. Its events: `email.bounced`, `email.complained`, `email.failed`, `email.suppressed`. Without the first three settings the app sends nothing and hands out links instead.

## How it fits together

Every rule the app follows is in `docs/logic.md`. Other people's work we use is in `THIRD_PARTY_NOTICES.md`.

- `src/` is a Next.js app. Screens are in `src/components/screens`, shared parts in `src/components`.
- `db/` is the database, run in order. Row rules there decide who sees what, so every new table needs its own rules and a line in `tests/live/access.test.mjs`.
- `src/lib/server/billing.ts` charges every month. It starts with the app and looks every `BILLING_MINUTES` (15 when left out, 0 for never). A POST to `/api/jobs/billing` with `JOB_SECRET` as the bearer runs it once. The rules are in `db/004_billing.sql`.
- `src/lib/server/mail.ts` sends the emails the database lists in `db/006_emails.sql`, every few seconds. `src/lib/emails.ts` is what they say.
- `src/lib/server/pay.ts` talks to Stripe about signing payments. `pay_terms` in `db/003_payments.sql` decides every amount.
- `src/proxy.ts` puts sign-in (GoTrue) and the database API (PostgREST) behind the app's own address.
- The look is `twenty-ui` (MIT). Colors come only from its `--t-` variables, mapped in `src/app/globals.css`. Never copy code from Twenty's own app: its license (AGPL) would apply to ours.
