# Flexmatica build plan

Written 25 December 2026 for a new Claude Code session. Save it as `docs/build-plan.md` in the new repo and tick phases off there.

## Start message for the new session

Attach this file and paste:

> Build the new Flexmatica from the attached plan. Read all of it first. Start with Phase 0 and Phase 1, and stop wherever the plan says **STOP**. Add `perceptric/omniscient` as read-only. Never change or push anything in Omniscient.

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

**Menu:** Home. Clients: Clients, People, Deals. Get paid: Quotes, Billing. Calls: Schedule. Settings holds services, the agreement text and Stripe. There is no Contracts page and no Invoices page: the agreement lives on its quote, and payments live in Billing and on the client.

| Screen | How it works | From |
|---|---|---|
| Home | Money coming in every month, this month as paid, still to come and failed, then **Needs you**, each row with one button | Ours |
| Quote editor | One page, no steps. Left: client, intro, a **Billed every month** box and a **Billed once** box, each with its own subtotal. Right: a live preview of the client's page | Ignition groups prices by when they're billed. It takes 7 or 8 steps, we take one |
| Extras | An **Optional** switch on a service. The client presses Add | Ignition |
| Client's page | Three steps: Review, Sign, Pay. One button at the bottom says what comes next. The price card shows the monthly price, the one-time price and what's due today | HoneyBook's "Amount due", autopay box and button with the exact amount. Ignition takes up to 7 steps |
| Billing | Every client's monthly amount, next charge and card. Failed cards come first | Ours |
| Extra work | A small quote for a client who already has a card saved, so they sign and pay without typing it again | Ours |

**Later, not version 1:** letting the client pick between 2 or 3 packages (Ignition calls them options). **Never:** a block or page builder like HoneyBook's.

### Decisions already made

| Decision | Why |
|---|---|
| New private repo, old Flexmatica deleted | The old repo is public. Omniscient's code is private |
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
2. **The new repo stays private.** It contains private code.
3. **Never copy these from Omniscient:**
   - `src/components/workflows/Canvas.tsx`. Its own header says it was copied from Twenty's front end, which is AGPL.
   - `src/lib/freeMail.ts`. Its list comes from Twenty. `src/lib/match.ts` imports it, so write our own short list (gmail.com, outlook.com, yahoo.com, icloud.com and so on).
4. **From Twenty, only use the `twenty-ui` npm package.** Never copy from `twenty-front` or `twenty-server`. Don't use Twenty's name or logo.
5. **Copy a file only when a screen needs it.** Before copying, list its imports. If it pulls in `jobs.ts`, `ai.ts`, `claude.ts`, `mailboxSend.ts` or `sync.ts`, cut that import first (section 4).
6. **Copy the tests with the code.** A copied part is done when its tests pass in the new repo.
7. **Money rules:** whole cents only, never decimals. Every charge has a unique key. The Stripe webhook decides what's paid, never the browser's return page.
8. **Every table has workspace rules (RLS)**, and a test proves one agency can't read another's data.
9. **No AI and no ready-made legal text.** Agencies bring their own agreement. We never claim a contract is legally valid.
10. **Screens:** short labels, no help paragraphs, text wraps and is never cut off, no browser pop-ups or browser dropdowns, dialogs and menus are never clipped.
11. **Every phase states its monthly running cost** as a total (section 7).
12. **Report honestly.** Say what was tested, what wasn't, and what only works in Stripe test mode.

---

## 3. Phase 0: get ready

**The owner does:**
- [ ] Create a **private** repo named `flexmatica`, ideally in the `perceptric` organization beside Omniscient. Claude can open the form with `offer_new_repository`.
- [ ] Give Claude access to it, plus read access to `perceptric/omniscient`.
- [ ] Have these ready: SSH to the OVH server (`ubuntu@149.56.19.140`), the DNS panel for `flexmatica.com`, a Stripe account, a Resend account.
- [ ] Check that Stripe supports Connect platforms in the business's country. **This can block the whole product, so do it first.**

**Claude does:**
- [ ] Put this plan in `docs/build-plan.md` and write a short `CLAUDE.md` from sections 1 and 2.
- [ ] Clone Omniscient and note the commit used. This plan was written against `7cc364b`.

---

## 4. What to copy from Omniscient

Sizes were measured on `7cc364b` by following imports.

### The trick that makes this small

A few files drag in almost the whole app. `src/lib/jobs.ts` alone pulls in 264 files. **Replace these, don't copy them:**

| Omniscient file | Replace with |
|---|---|
| `src/lib/jobs.ts` | A small job queue on the `jobs` table: add, claim, retry with growing waits |
| `src/lib/mailboxSend.ts`, `src/lib/contracts/outbox.ts` | One `sendEmail()` through Resend, with replies going to the agency |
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
- **Booking (Phase 8):** `booking_links bookings google_accounts google_tokens`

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
- [ ] GitHub, `flexmatica-erp`, Settings, Danger Zone, **Delete this repository**.
- [ ] GitHub, `dev-perceptric`, Packages, `flexmatica-erp`, **Delete package**.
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
- [ ] Deploy to `app.flexmatica.com`, and `/api/version` shows the live commit.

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

- [ ] Services list: name, price, once or monthly.
- [ ] Quote editor: intro text (Tiptap), lines marked **once** or **monthly**, discount, tax, expiry date.
- [ ] Totals always split in two: "$500 once" and "$1,800 every month".
- [ ] Client's quote page with the agency's logo and colours. Accept, decline with a reason, comment. PDF.
- [ ] **Optional** switch per service. The client adds it on their page, and every total follows.
- [ ] Shortest stay: none, 3, 6 or 12 months.
- [ ] Statuses, "viewed" tracking, duplicate a quote.

**Done when:** a quote with both kinds of lines shows the right totals in the editor, on the client's page and in the PDF.

### Phase 5: one link to sign and pay

**This is the product. Give it the most care.**

- [ ] Agreement templates: the agency uploads its own PDF or writes its own text, then places fields (client name, monthly fee, start date, signature).
- [ ] The public page `/c/[token]`, in three steps: **Review, Sign, Pay**. It must work well on a phone.
- [ ] Stripe: the agency connects its own account in Settings (`connect.ts`).
- [ ] Pay step: Stripe Checkout on the agency's account, saving the card for later charges.
  - Something due today: payment mode with `setup_future_usage: "off_session"`, as `checkoutFor` does now.
  - Nothing due until the start date: setup mode, which only saves the card.
- [ ] Consent line beside the button, for example: "I agree that {agency} charges this card $1,800 every month until the agreement ends." Store the exact text, time, name and IP address.
- [ ] When Stripe's webhook confirms payment: mark the invoice paid, save the card, start the monthly schedule, set the agreement to **active** and move the deal to Signed. All of it runs once, even if Stripe sends the event twice.
- [ ] Signed but not paid: shown on Home, with gentle reminder emails.
- [ ] Signed PDF and receipt emailed to both sides.

**What Omniscient does today, and what must change:** accepting a quote only sets its status and writes the timeline. It never starts billing. The card is saved only when the client pays the first *repeating* invoice, so the schedule must exist before Checkout opens or `checkoutFor` won't save the card.

**Done when**, in Stripe test mode on a phone-sized screen: a client signs and pays in one sitting and the schedule starts. Also test closing the page after signing, paying twice, a declined card, a card that needs bank approval, and the same webhook sent twice.

### Phase 6: billing that runs itself

- [ ] Monthly job makes, sends and charges each invoice, using `autoBooks.ts` and `recurring.ts`.
- [ ] Billing days follow the agency's time zone. A 31st billing day falls on the last day of shorter months.
- [ ] Failed cards are tried again after 3, 5 and 7 days, then marked **Needs attention**. A lost, stolen or invalid card isn't retried. The client is asked for a new one instead.
- [ ] "Update card" page for the client. Saving a new card charges what's open.
- [ ] Change the monthly fee from a chosen date, pause, resume, end with notice. A higher fee needs the client's approval through a new link.
- [ ] Refunds, credit notes, a manual "mark as paid", and the client portal.

**Fix this while copying.** `chargeSavedCard` in `src/lib/books/connect.ts` uses the Stripe key `books-charge-<invoice>-<balance>`. Stripe answers a repeated key with the first result, including a decline, so a retry would just get the old "declined" back. Add the try number from `charge_attempts`. When the *same* try is repeated after a network error, keep its key, so nobody is charged twice.

**Handle "processing".** That function counts a processing payment as charged. Only mark an invoice paid when the webhook says it succeeded, and also listen for `payment_intent.payment_failed`, which Omniscient's webhook doesn't handle today.

**Know this:** Stripe has a newer Off-Session Payments API with built-in retries, but its docs describe it as a preview. Stay on PaymentIntents and check again after launch.

**Done when:** Stripe test clocks or a faked date take one client through 13 months, including February, a failed card that recovers and one that doesn't. No month is skipped or charged twice. Restarting the worker halfway changes nothing.

### Phase 7: extra work and Home

- [ ] Extra work: title, short description, price, send. The client approves on a small page with their name.
- [ ] Bill now, or add to the next monthly invoice.
- [ ] Home shows: money expected this month, paid, failed cards, agreements waiting on a signature, agreements ending in the next 60 days.
- [ ] First-run checklist: add your logo, connect Stripe, add a service, send your first quote.

**Done when:** approved extra work lands on the next invoice exactly once, and Home's numbers match the invoices.

### Phase 8: scheduling

- [ ] Copy `booking.ts`, `bookingRules.ts`, `bookingSlots.ts`, `bookingMail.ts`, `BookingPage.tsx`, `/b/[slug]` and `/b/manage/[token]`.
- [ ] Start with set weekly hours, so no calendar connection is needed.
- [ ] Then Google Calendar: read busy times and add the event. Google may need to review the app for this, so start that early.
- [ ] A booking creates or updates the person in the CRM.

**Done when:** two people can't book the same time, times are right in both time zones, and `bookingSlots` tests pass.

### Phase 9: launch

- [ ] Flexmatica's own plan: a 14-day trial, then a flat price. **Suggested: $49 a month, unlimited clients.** The owner decides.
- [ ] One-page website at `flexmatica.com`, privacy policy, terms.
- [ ] Email domain set up so mail doesn't land in spam (SPF, DKIM, DMARC).
- [ ] Security review of every public link: tokens can't be guessed, are rate limited, and show one client only.
- [ ] Restore a backup into a spare database and check it.
- [ ] One real payment and refund with the owner's own card.
- [ ] Three real SEO agencies send one real quote each. **Talk to them from Phase 3 on, not only now.**

**After launch, in this order:** bank payments (ACH), because card fees on a $2,000 retainer are large; QuickBooks and Xero export; contract renewal reminders; the full proposal builder.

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
| Email (Resend) | $20 | $20 |
| Backups (OVH storage) | a few dollars, **check** | a few dollars, **check** |
| AI | $0 | $0 |
| **Total** | **about $25** | **about $25** |

- Resend's free plan allows 100 emails a day. Ten agencies billing on the 1st could pass that in a morning, so plan on the $20 plan (50,000 emails a month). **Check the price before buying.** 100 agencies with 25 clients each at about 4 emails a month is around 10,000 emails.
- Agencies pay their own Stripe card fees. Stripe's fees on our own $49 plan come out of that income.
- Check the server's free memory in Phase 2. The old app was allowed up to about 5.6 GB, which this frees.

---

## 8. Things only the owner can decide

| Question | Needed by | If no answer |
|---|---|---|
| Any real data in the old app? | Phase 1 | Wait. Never delete on a guess |
| Who owns the new repo? | Phase 0 | `perceptric/flexmatica`, private |
| Price | Phase 9 | $49 a month, flat |
| Currencies | Phase 4 | US dollars only |

**Also worth fixing in Omniscient, separately:** `Canvas.tsx` and `freeMail.ts` came from Twenty, whose code is AGPL, while Omniscient is private. Replace both.
