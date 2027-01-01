# Flexmatica build plan

Every rule the app follows is in [logic.md](logic.md). Where the two disagree, `logic.md` wins.

**Where we are (25 December 2026):** the app skeleton, sign-in, the CRM and quotes (Phase 4) are built in this repo, and a client can sign a quote. Nothing is live yet. Paying (Phase 5) comes next. Paying and billing exist only in a clickable demo with sample data.

---

## 1. What we're building

**Promise:** "Your client signs once, and you get paid every month."

**For:** the owner of a 2 to 10 person SEO agency with roughly 10 to 40 clients on monthly retainers and nobody in finance. Google and Meta ads agencies come next. This is our best guess. No agency owner has confirmed it yet.

**The one flow that matters.** If a choice makes this flow slower, choose differently.

1. The owner makes a quote: "SEO retainer, $1,800 every month" plus "Setup, $500 once".
2. The owner attaches their own service agreement and sends **one link**.
3. The client reads the quote, signs the agreement and pays the first invoice, all from that link.
4. The card is saved, with the client's written consent.
5. Every month an invoice is made, charged and emailed. Nobody touches it.
6. A failed card is tried again on its own, and the client gets a link to update it.
7. Extra work: the owner sends "Landing page, $600", the client approves it, and it's billed.

**In version 1:** CRM, quotes, contracts, invoices and automatic billing, extra work, scheduling, settings.

**Not in version 1:** AI, email inbox or sync, LinkedIn, WhatsApp, texts, calls, lead finding, visitor tracking, workflows, bookkeeping screens, bills, expenses, bank feeds, projects, timesheets, custom objects, PayPal, Square, mobile app, public API.

### How the app is laid out (learned from Ignition and HoneyBook, December 2026)

**One record runs the whole thing.** A quote, once signed, becomes the client's billing. Nobody retypes anything. Its path: Draft, Sent, Viewed, Signed. Signing and paying makes the client Active, moves the deal to Signed and starts the monthly charge.

**Menu:** Home. Clients: Clients, People, Deals. Billing: Quotes, Invoices. Calls: Schedule. Settings holds services, the agreement text and Stripe. There is no Contracts page and no Invoices page: the agreement lives on its quote, and payments live in Billing and on the client.

| Screen | How it works | From |
|---|---|---|
| Home | Money coming in every month, this month as paid, still to come and failed, then **Needs you**, each row with one button | Ours |
| Quote editor | One page, no steps. Left: client, intro, a **Monthly services** section and a **One-time services** section, each with its own subtotal. Right: a live preview of the client's page | Ignition groups prices by when they're billed. It takes 7 or 8 steps, we take one |
| Extras | An **Optional** switch on a service. The client presses Add | Ignition |
| Client's page | Three steps: Review, Sign, Pay. One button at the bottom says what comes next. The price card shows the monthly price, the one-time price and what's due today | HoneyBook's "Amount due", autopay box and button with the exact amount. Ignition takes up to 7 steps |
| Billing | Every client's monthly amount, next charge and card. Failed cards come first | Ours |
| Extra work | A small quote for a client who already has a card saved, so they sign and pay without typing it again | Ours |

**Later, not version 1:** letting the client pick between 2 or 3 packages (Ignition calls them options). **Never:** a block or page builder like HoneyBook's.

### Decisions already made

| Decision | Why |
|---|---|
| New code goes on `main` of the existing repo | The owner chose this. The repo is public, so never commit a key or a customer's data |
| Copy from Omniscient, remove the rest | It's our code, and its tests already pass |
| Twenty's look through the `twenty-ui` npm package | MIT licence. Checked: it installs and renders outside Twenty |
| Omniscient's own signing engine, no Documenso | No second app to run, no Documenso branding, and signing and paying share one page |
| Our own monthly billing on Stripe PaymentIntents, not Stripe Billing | It's already built, and it avoids Stripe Billing's extra fee on subscription volume |
| Money goes straight to the agency's own Stripe account | We never hold client money and take no cut |
| Keep Omniscient's table names (`companies`, `books_*`) | Code and tests move over with fewer changes. Screens still say Clients, Quotes, Invoices |

If the owner changes one of these, update this table first.

---

## 2. Rules for the build

1. **Omniscient is read-only.** A push to its `main` goes live on its own.
2. **This repo is public.** Never commit keys, real customer data or anything from an `.env` file.
3. **Never copy these from Omniscient:**
   - `src/components/workflows/Canvas.tsx`. Its own header says it was copied from Twenty's front end, which is AGPL.
   - `src/lib/freeMail.ts`. Its list comes from Twenty. `src/lib/match.ts` imports it, so write our own short list (gmail.com, outlook.com, yahoo.com, icloud.com and so on).
4. **From Twenty, only use the `twenty-ui` npm package.** Never copy from `twenty-front` or `twenty-server`. Don't use Twenty's name or logo.
5. **Copy a file only when a screen needs it.** Before copying, list its imports. If it pulls in `jobs.ts`, `ai.ts`, `claude.ts`, `mailboxSend.ts` or `sync.ts`, cut that import first (section 4).
6. **Line drawings on empty screens come from Hairline** (`@lucasmarkes/hairline`, MIT) and motion follows `logic.md`. Keep Hairline's licence notice.
7. **Copy the tests with the code.** A copied part is done when its tests pass in the new repo.
8. **Money rules:** whole cents only, never decimals. Every charge has a unique key. The Stripe webhook decides what's paid, never the browser's return page.
9. **Every table has workspace rules (RLS)**, and a test proves one agency can't read another's data.
10. **No AI and no ready-made legal text.** Agencies bring their own agreement. We never claim a contract is legally valid.
11. **Screens:** short labels, no help paragraphs, text wraps and is never cut off, no browser pop-ups or browser dropdowns, dialogs and menus are never clipped.
12. **Every phase states its monthly running cost** as a total (section 7).
13. **Report honestly.** Say what was tested, what wasn't, and what only works in Stripe test mode.

---

## 3. What the owner needs ready

- [ ] **Before Phase 5:** a Stripe account, in a country where Stripe lets a business run a Connect platform. **This can block the whole product, so check it first.**
- [ ] **Before going live:** Claritia set up as the README says, and the old app cleared off the server.

This plan was written against Omniscient commit `7cc364b`.

---

## 4. What to copy from Omniscient

Sizes were measured on `7cc364b` by following imports.

### The trick that makes this small

A few files drag in almost the whole app. `src/lib/jobs.ts` alone pulls in 264 files. **Replace these, don't copy them:**

| Omniscient file | Replace with |
|---|---|
| `src/lib/jobs.ts` | A small job queue on the `jobs` table: add, claim, retry with growing waits |
| `src/lib/mailboxSend.ts`, `src/lib/contracts/outbox.ts` | One sender through Claritia, with replies going to the agency |
| `src/lib/ai.ts`, `src/lib/claude.ts` | Nothing. Remove the calls |
| `src/lib/composio/*`, `src/lib/content/*` | Nothing |
| `src/lib/plans.ts`, `*Addon.ts` | One plan check: trial, active, past due |

With them cut:

| Part | Size to bring over |
|---|---|
| List and board | About 54 files, 10,700 lines, including the design kit |
| Billing core | About 118 files, 20,000 lines. Much of it can still be trimmed |
| Signing core | About 30 files, 6,300 lines |
| Booking | 7 files of its own, but it reaches 64 more through calendar and mail sync. Trim in Phase 8 |

### CRM

| Take | Notes |
|---|---|
| `src/components/ListTools.tsx`, `Records.tsx`, `FilterGroups.tsx` | Table, columns, filters, saved views |
| `src/components/BoardView.tsx`, `src/lib/boardOrder.ts`, `Pipelines.tsx` | Drag-and-drop board and stages |
| `views/CompaniesView.tsx`, `ContactsView.tsx`, `DealsView.tsx` | Use as a guide and write slimmer ones. `DealsView` alone reaches 297 files |
| `views/RecordView.tsx` | **Don't copy.** It's 1,959 lines and reaches 271 files. Build a new client page, reusing `EditableField.tsx` and `RecordParts.tsx` where they come over cleanly |
| `ui.tsx`, `Overlay.tsx`, `Floating.tsx`, `Select.tsx`, `Dialogs.tsx`, `Undo.tsx` | Keep their names and props, and swap the insides for `twenty-ui` (Phase 2) |

### Quotes, invoices and billing

| Take | Leave |
|---|---|
| `src/lib/books/`: `documents.ts`, `docServer.ts`, `docMail.ts`, `money.ts`, `ledger.ts`, `payments.ts`, `recurring.ts`, `autoBooks.ts`, `connect.ts`, `publicDoc.ts`, `docTalk.ts`, `acceptStamp.ts`, `pdf.ts`, `pdfFonts.ts`, `print*.ts`, `portal*.ts`, `tax.ts`, `rates.ts`, and from `actions/`: core, documents, lists, payments, recurring, portal, print | `bank/`, `bills.ts`, `projects*.ts`, `receiptRead.ts`, `askBooks.ts`, `ottoBooks.ts`, `sweep.ts`, `importer.ts`, `gateway*.ts`, `reports/`, and from `actions/`: banking, expenses, projects, gateways, move |
| `src/components/books/`: `DocSheet`, `DocumentsTab`, `ItemsTab`, `PaymentsTab`, `RecurringTab`, `PublicDoc`, `Portal`, `PayButton`, `SignaturePad`, `MoneyInput`, `TaxesSection` | Banking, expenses, journal, projects, timesheets, reviews, move |
| Pages `/q/[token]`, `/i/[token]`, `/p/[token]` and `/api/books/public`, `/api/books/stripe`, `/api/books/portal` | PayPal and Square routes |

Keep the ledger (`books_accounts`, `books_journal_entries`) running underneath, because payments and tests depend on it. It gets no screen.

### Contract signing

Take the signing core (`signing.ts`, `seal.ts`, `fields.ts`, `core.ts`, `pdf.ts`, `flow.ts`, `signers.ts`, `trail.ts`, `verify.ts` and what they need), `SignPage.tsx`, `SignSteps.tsx`, `AdoptSignature.tsx`, `PdfPages.tsx`, `/s/[token]` and `/api/contracts/signing`. Leave PandaDoc, cloud drives, import, OCR, redlining, review and bulk send.

### Sign-in and settings

`src/lib/serverAuth.ts`, `permissionServer.ts`, `authLimits.ts`, `google.ts` (only its `seal` and `unseal`), `src/components/auth/*`, invites, members, `src/lib/experiences/brand.ts` (logo and colours for client pages).

### Database

Omniscient has **325 tables, 775 functions and 383 access rules**. We need at most **69 tables**. All 69 names below were checked against a real copy of the database.

- **Team:** `workspaces workspace_members workspace_roles invites brand_kits`
- **CRM:** `companies contacts deals pipelines pipeline_stages views notes note_targets tasks task_targets activities activity_contacts events field_history files file_targets file_trash attributes object_settings` (drop `objects records links` unless custom fields turn out to need them)
- **Billing:** `books_settings books_items books_tax_rates books_tax_groups books_tax_group_rates books_documents books_document_lines books_payments books_allocations books_recurring books_connect books_checkouts books_cards books_signatures books_doc_events books_notices books_reviews books_audit books_accounts books_journal_entries books_lines books_rates books_portal_codes books_portal_customers stripe_events`
- **Signing:** `contracts contract_versions contract_fields contract_roles contract_sign_requests contract_signers contract_sign_links contract_sign_codes contract_sign_reminders contract_events contract_send_settings contract_templates jobs`
- **Meetings (Phase 8):** `hours meeting_types meetings booking_ips calendar_accounts`

**How to make the new schema:**
1. Load `tests/db/supabase_stub.sql`, `supabase/schema.sql` and all migrations into a throwaway Postgres 16 with `pgvector`. This took a few seconds and loads without errors.
2. `pg_dump --schema-only` it, and write a clean `db/001_start.sql` holding only our tables, functions and rules. Never bring the 229 migrations.
3. Drop these five links to tables we don't keep: `contracts.folder_id`, `contracts.group_id`, `books_recurring.expense_id`, `books_documents.project_id`, `books_recurring.project_id`.
4. The kept tables carry about 280 triggers, many for workflows and AI. Keep one only if a test or a kept feature needs it.
5. Bring over `tests/db/books.sql`, `books_portal.sql`, `contracts.sql`, `contract_fields.sql`, `contract_signing.sql`, `leaks.sql` and `access.sql`, trimmed to our tables. They're the proof that the cut is safe.

**New tables:**

| Table | Holds |
|---|---|
| `agreements` | The one client link: company, contact, deal, quote, contract, schedule, public token, status, start date, billing day, minimum months, notice days, consent text and time |
| `charge_attempts` | Each try at a card: invoice, try number, result, decline reason, Stripe payment id, next try |
| `extra_work` | Title, amount, status, token, who approved and when, and whether to bill now or on the next invoice |

`agreements.status`: draft, sent, viewed, signed, active, declined, expired, ended. Also add `billing` (`once` or `monthly`) to `books_document_lines`.

---

## 5. Build phases

Do them in order. Each phase ends with something the owner can open and try, and one commit per finished piece. One phase per session is a good size.

### Phase 1: remove the old Flexmatica

**This can't be undone, so the owner runs or confirms each step.** The commands were written from the old repo's `deploy/` files and haven't been run. The other apps on the server must not be touched, so never use `docker system prune` or `docker volume prune`.

What exists today:

| Thing | Where |
|---|---|
| Live app | `app.flexmatica.com` (it answered on 25 December) |
| Server folder | `~/flexmatica`, with `.env` and `backups/` |
| Containers and volumes | Compose project `flexmatica`: app, postgres, redis, and volumes `postgres`, `redis`, `storage` |
| Two cron lines | `flexmatica/backup.sh` and `flexmatica/deploy.sh` |
| Image | `ghcr.io/dev-perceptric/flexmatica-erp` |
| Public repo | `dev-perceptric/flexmatica-erp`, 11 branches |
| Preview page | Claude artifact "Flexmatica homepage preview" |

**Step 1. Check whether anyone real is using it.** This lists the fullest tables:

```bash
ssh -t ubuntu@149.56.19.140 'cd ~/flexmatica && docker compose exec postgres psql -U flexmatica -d flexmatica -c "select relname, n_live_tup from pg_stat_user_tables order by 2 desc limit 30"'
```

**STOP.** If there are real customers, real invoices or people other than the team, tell the owner and wait.

**Step 2. Keep one last copy.** It includes `.env`, because customer details can't be read without its keys. Store it somewhere private.

```bash
ssh -t ubuntu@149.56.19.140 'cd ~/flexmatica && ./backup.sh final && umask 077 && tar czf ~/flexmatica-final.tar.gz .env backups/final.database.dump backups/final.files.tar.gz && ls -lh ~/flexmatica-final.tar.gz'
```

```bash
scp ubuntu@149.56.19.140:flexmatica-final.tar.gz .
```

```bash
git clone --mirror https://github.com/dev-perceptric/flexmatica-erp.git flexmatica-old.git
```

**STOP.** Check that both copies are on the owner's computer and that the archive opens (`tar tzf flexmatica-final.tar.gz`). Then ask for a clear yes to delete.

**Step 3. Remove it from the server.** Cron goes first, so nothing restarts it.

```bash
ssh -t ubuntu@149.56.19.140 'crontab -l | grep -v "flexmatica/\(backup\|deploy\)\.sh" | crontab - ; crontab -l'
```

```bash
ssh -t ubuntu@149.56.19.140 'cd ~/flexmatica && docker compose down --volumes --remove-orphans'
```

```bash
ssh -t ubuntu@149.56.19.140 'rm -rf ~/flexmatica ~/flexmatica-setup.sh ~/flexmatica-final.tar.gz; docker images -q ghcr.io/dev-perceptric/flexmatica-erp | sort -u | xargs -r docker rmi -f; docker ps --format "{{.Names}}  {{.Status}}"; docker volume ls | grep flexmatica'
```

The last command should show the other apps still running and no `flexmatica` volumes.

**Step 4. Remove it online.** The owner clicks these:
- GitHub, `flexmatica-erp`: **keep it**. The new app lives there now.
- GitHub, Packages, `flexmatica-erp`: **keep it**. The new app is published there too, under the tag `app`.
- [ ] Delete the "Flexmatica homepage preview" artifact.
- [ ] If the old app was ever put on Railway (the repo has Railway files), delete that project too.

**Keep** the domain and its DNS records. The new app uses them.

**Done when:** `app.flexmatica.com` no longer opens the old app, the other apps still work, and the old repo is gone.

### Phase 2: an empty app that's live

- [ ] Next.js 16, React 19, TypeScript, Tailwind 4, matching Omniscient's versions so copied code fits.
- [ ] `twenty-ui`, pinned to an exact version (2.75.0 was tested). Load `twenty-ui/style.css` and `twenty-ui/theme-light.css` once, and wrap the app in `ThemeProvider`.
- [ ] **Design bridge:** rewrite the insides of `ui.tsx`, `Overlay.tsx`, `Select.tsx` and `Floating.tsx` with `twenty-ui`, keeping the same names and props. Copied screens then pick up the Twenty look without a rewrite each.
- [ ] A hidden page showing every shared part, so the look can be checked in one place.
- [ ] Shell: the sidebar in section 1, each page added when its phase ships.
- [ ] Database from section 4, and sign-in: email and password, Google, invites, owner/admin/member.
- [x] Deploy to `app.flexmatica.com`, and `/api/version` shows the live commit.

**Known `twenty-ui` facts, so they don't cost time again:**
- Set `html { font-size: 13px }`, or tags and buttons come out too big.
- Button takes `variant` (`solid outline ghost soft link`) and `color` (`neutral accent danger success`).
- Some icons are missing, `IconReceipt` for one. Check before importing. `IconCurrencyDollar` works.
- It has no data table and no board. Those are ours.
- It was tested in plain React, not in Next.js. Check server rendering and the order of its styles and Tailwind's on day one.

**Server setup.** The code uses `supabase-js`, so it needs a sign-in service, a database API and file storage behind one address. Look at how Omniscient runs them first (`docker ps`, never print `.env`), then run a **separate** set for Flexmatica with its own database, keys and memory limits. Don't share Omniscient's users or data. Copy its deploy style from `deploy/` and `build-images.yml`, and add nightly encrypted backups from `deploy/backup-db.sh`.

**Done when:** a new person can sign up, invite a teammate and see an empty Clients page on the live site, and the test for reading another agency's data passes.

### Phase 3: CRM

- [ ] Clients, People and Deals lists: sort, filter, choose columns, saved views, edit in place, bulk delete.
- [ ] Deals board with stages: Lead, Proposal sent, Signed, Lost.
- [ ] Client page: header, tabs (Billing, Details, Notes), and a panel with monthly fee, next charge, quote, agreement, card and last invoice. Use the preview picture as the guide.
- [ ] Notes and tasks on a client.
- [ ] CSV import for clients and contacts.

**Done when:** an agency can import 40 clients from a CSV, find any of them and drag a deal across the board. `boardOrder`, `viewFilters`, `viewUrl` and `recordLayout` tests pass.

### Phase 4: quotes and services

- [x] Services list: name, price, once or monthly.
- [x] Quote editor: intro text (plain text, no bold or lists yet), lines marked **once** or **monthly**, tax, expiry date. No discounts in version 1.
- [x] Totals always split in two: "$500 once" and "$1,800 every month".
- [x] Client's quote page with the agency's logo. Sign, decline with a reason. PDF.
- [ ] Left for later: the agency's own colours, and comments from the client.
- [x] **Optional** switch per service. The client adds it on their page, and every total follows.
- [x] Minimum term: none, 3, 6 or 12 months.
- [x] Statuses, "viewed" tracking, duplicate a quote.
- [x] Moved here from Phase 5: the typed signature, with name, time, IP address, browser, version and the exact words.

**Done when:** a quote with both kinds of lines shows the right totals in the editor, on the client's page and in the PDF.

### Phase 5: one link to sign and pay (built, not yet tried with a real Stripe account)

- [x] The client's page in three steps, **Review, Sign, Pay**, made for a phone.
- [x] The agency connects its own Stripe account in Settings. Owners only. We take no cut.
- [x] Pay step on Stripe's own page: payment mode when something is due, setup mode when only the card is saved, and one press with a saved card.
- [x] The consent sentence with the real amounts and day, stored for every try.
- [x] Stripe's confirmation records the payment, saves the card, starts the monthly billing, and moves the client and the deal. All in one database function, once.
- [x] Payments list, a Billing tab on the client, payment details on the quote, refunds and disputes from Stripe.
- [x] Receipts, sent by Stripe.
- [x] Emails of ours: signed copy to both sides, reminders for signed but not paid.
- [ ] The agency's own PDF with placed fields. Written agreements work today. Build it only if an agency asks.
- [ ] Try it on a real Stripe test account: a declined card, a card that needs approval, Apple Pay on an iPhone, Google Pay on an Android phone.

**How it was tested:** through the running app against a stand-in for Stripe (`dev/fake-stripe.mjs`) that sends every message twice, with each request first checked by Stripe's own `stripe-mock`. `tests/live/pay.test.mjs` covers closing the page after signing, paying twice, declined cards, bank approval, repeated and forged messages, and another agency.

**What changed from Omniscient's `connect.ts`:** each try has its own Stripe key, so a retry isn't answered with the old "declined". The bank's reason is kept. "Processing" isn't paid. Accounts are made with `controller`, not `type`. Cards only are asked for with `allowed_payment_method_types`, because Stripe removed `payment_method_types` from these requests.

**For Phase 6:** `billing` has the day and the next date, and `billing_parts.from_on` says which charge a quote's monthly part first belongs to.

### Phase 6: billing that runs itself

- [x] A job inside the app makes one invoice per client per month and charges the saved card.
- [x] Billing days follow the agency's time zone. A 31st billing day falls on the last day of shorter months.
- [x] Failed cards are tried again after 3, 5 and 7 days. A lost, stolen, expired or closed card isn't.
- [x] The client's billing page: new card, everything owed paid at once, price changes to approve, invoices.
- [x] Change a price, remove a service, pause, resume, end after the next payment or right away.
- [x] Refunds, payments made another way, invoices on hold, invoice PDFs, and the Invoices list.
- [x] Emails to clients: failed card, changed amount, receipts of our own.
- [ ] One full round against a real Stripe test account. So far everything ran against the stand-in.

**Dropped:** credit notes. A refund is recorded on the payment and the invoice shows it.

**How a charge can't happen twice.** Each try is a row in `collections`, saved before Stripe is asked, and its id is Stripe's key for that charge. The same try asked again gets the same answer. A new try is a new row, so it isn't handed the old "declined". Only one try can be open per client.

**Tested:** `tests/live/bill.test.mjs` moves the clock through 13 months with February, cards that recover and cards that don't, long outages, and a server that dies in the middle of a charge.

**Know this:** Stripe has a newer Off-Session Payments API with built-in retries, but its docs describe it as a preview. Stay on PaymentIntents and check again after launch.

### Phase 7: extra work and Home

- [x] Extra work: title, short description, price, send. It's a small quote, so the client signs it on the usual page.
- [x] One-time work is paid at signing. New monthly work joins the next normal charge, so nobody is billed twice within days.
- [x] Home: this month's numbers, open items with one button each, ending agreements, upcoming payments.
- [x] Setup list for a new agency.
- [x] Disputes that end are recorded, won or lost.

**Tested:** `tests/live/home.test.mjs` compares Home's numbers with the invoices behind them, and checks that extra work lands on the next invoice exactly once.

### Phase 8: scheduling

The rules are in `docs/logic.md`, section 9. The point is the path: **booked call, new lead, quote, signed, paid every month**, with nothing typed twice. A plain booking page alone isn't worth switching for.

**From Omniscient**

| Part | What we do |
|---|---|
| `bookingSlots.ts` (times, clock changes, gaps, notice) and its tests | Copy. Add hours per weekday and days off: today it has one window for every day |
| `booking_take`, `booking_move` (the lock) in `180_booking_links.sql` | Copy, rewritten as our own functions with our row rules |
| `bookingRules.ts` (checks on what visitors send), `icsWrite.ts` (calendar file) | Copy what's needed |
| `BookingPage.tsx`, `BookingParts.tsx`, `ManagePage.tsx` | Copy the behaviour, redraw in our look |
| Its calendar (CalDAV) and mailbox sending | Leave. They need its own mail server, which we don't have |
| `google.ts` | Only the sign-in and sealed-token parts, in step 2 |

Addresses: `/book/<name>` and `/book/m/<token>`. Omniscient's `/b/` is our clients' billing page.

**Tables:** `hours` (one per person, days off included), `meeting_types`, `meetings`, `booking_ips` (kept a day, for the booking limit). Later `calendar_accounts`, with Google's token sealed and never sent to a browser.

**Step 1: booking that works by itself.** Needs no account anywhere.

- [x] Meetings in the sidebar, under CRM, with three tabs: Meetings (upcoming, past), Meeting types, Availability.
- [x] The public page: month, times, details, confirmation. Works at 320 pixels wide and with a keyboard.
- [x] Confirmation offers "Add to calendar" (Google link and a file) and the private link to move or cancel.
- [x] The booking finds or makes the client. The meeting shows on their timeline, with the next one at the top of their page.
- [x] Home: today's meetings, and "Meeting complete" with New quote.
- [x] Setup list on Home gets a sixth step: Availability.

**Step 2: Google Calendar.** Needs a Google Cloud project, the domain and a privacy policy page.

- [ ] Connect and disconnect in Availability. Ask only for `calendar.freebusy` (busy times) and `calendar.events.owned` (our events).
- [ ] Busy times close slots, checked again at the moment of booking. Events with a Meet link are made, moved and removed.
- [ ] Look for changes made in Google every few minutes, with the job that already runs for billing.
- [ ] Google's review: a video of the app and a reason for each permission. Google says 3 to 5 business days for this kind. Others report weeks, so send it early.

**Step 3: emails.** One sender for the whole app. The list of emails and their rules are in `docs/logic.md`, section 16.

- [x] Meetings: confirmation, moved, cancelled, and two reminders.
- [x] Quotes, reminders, signed copies, receipts, failed cards, price changes, disputes and invitations.
- [x] Undelivered emails on Home and on the quote, with "Send again".
- [ ] A Claritia workspace, a verified domain and its key (README, "Real emails"). So far everything ran against the stand-in.

**Not in this phase:** team links that share out leads (Omniscient has the code), group sessions, paid sessions, Zoom accounts, Outlook, texts, a full calendar screen.

**Done when**

- 20 visitors press the same time at once and exactly one gets it.
- Times are right for a visitor in another time zone, and on both days the clocks change.
- A new email makes one lead, and the same email again makes none.
- Nobody can read another agency's meetings, or a visitor's details from a link name.
- A lead goes from booking to paid in the browser walk without anyone retyping a name.

**Running cost:** nothing new. Emails are already in the monthly estimate.

### Phase 9: launch

- [x] Flexmatica's own plans: a 14-day trial, then $49, $129 or $249 a month by team size (`docs/logic.md`, section 51).
- [ ] Privacy policy and terms on the website. Both are written in `dev/site/legal.mjs`. They wait for the company details at the top of that file and a lawyer. When they go up, the sign-up form links to them too.
- [x] Password reset by email, and a new account confirms its address. They go through our own email list, so they need the email account too.
- [x] Server setup, updates that undo themselves, nightly backups (README, On the server). Live since 25 December 2026.
- [ ] Backups kept away from the server.
- [ ] Email domain set up so mail doesn't land in spam (SPF, DKIM, DMARC).
- [ ] Security review of every public link: tokens can't be guessed, are rate limited, and show one client only.
- [ ] Restore a backup into a spare database and check it. Done in the rehearsal; do it once with a real one.
- [ ] One real payment and refund with the owner's own card.
- [ ] Three real SEO agencies send one real quote each. **Talk to them from Phase 3 on, not only now.**

**After launch, in this order:** bank payments (ACH), because card fees on a $2,000 retainer are large; QuickBooks and Xero export; contract renewal reminders; the full proposal builder. Bank payments and the proposal builder are done. **What comes next, in detail: `docs/after-launch-plan.md`.**

---

## 6. Checks for every phase

1. Types, lint, unit tests and database tests pass.
2. Open the real screen in a browser, on desktop and phone sizes, and look at a screenshot.
3. Anything that touches money: Stripe test mode, run twice, and with a failure in the middle.
4. Search for leftovers: no "Omniscient", "Otto" or "Twenty" on any screen, email or PDF.
5. Tell the owner in plain words what they can now try, and what isn't proven yet.

Baseline: on `7cc364b`, 396 related Omniscient tests passed (123 books, 219 contracts, 34 CRM and booking, 20 server). Omniscient's app itself wasn't run, and no live Stripe payment was tried.

---

## 7. Monthly running cost

| | 10 agencies | 100 agencies |
|---|---|---|
| Server (the OVH one we already pay for) | $0 extra | $0 extra |
| Email (our own Claritia, on Amazon SES) | under $1 | about $2 |
| Backups (OVH storage) | a few dollars, **check** | a few dollars, **check** |
| AI | $0 | $0 |
| **Total** | **a few dollars** | **a few dollars** |

- Amazon charges about $0.16 for 1,000 emails. 100 agencies with 25 clients each at about 4 emails a month is around 10,000 emails.
- Agencies pay their own Stripe card fees. Stripe's fees on our own plans come out of that income.
- Check the server's free memory in Phase 2. The old app was allowed up to about 5.6 GB, which this frees.

---

## 8. Things only the owner can decide

| Question | Needed by | If no answer |
|---|---|---|
| Price | Phase 9 | $49, $129 or $249 a month, by team size |
| Currencies | Phase 4 | US dollars only |

**Also worth fixing in Omniscient, separately:** `Canvas.tsx` and `freeMail.ts` came from Twenty, whose code is AGPL, while Omniscient is private. Replace both.
