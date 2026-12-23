# Clone report

22 December 2026. Base: Open Mercato 0.10.1, with the paid Enterprise code removed.

## Result

The copy works, and it can be rebuilt from this repo plus a backup.

| Check | Result |
|---|---|
| Production build and type check | Pass |
| Pages on a computer | 309 of 309 open. One can't show its details |
| Pages on a phone | 308 of 309 open. 28 scroll sideways |
| Coffee wholesaler run | 12 of 16 jobs pass |
| Privacy between two companies | 1,956 attempts, 0 leaks |
| Backup and restore | All 327 tables came back |
| Rebuild from GitHub in a new folder | Same 309 pages. 308 opened the first time |

## What the wholesaler run found

These work: customers, products with sizes and prices, receiving, quotes to orders, reserving stock, payments on orders, low-stock alerts, new fields and record types without code, importing 1,000 customers without duplicates, and the customer portal.

These don't, and Flexmatica needs them:

| Gap | What happens today | Why it matters |
|---|---|---|
| Shipping doesn't reduce stock | Ship 12 of 300 bags and stock still says 300, with 12 reserved forever | Stock counts drift from the first shipment |
| Invoices ignore payments | Pay half of an invoice and it shows $0 due. The order's balance is right | You can't see who owes you money |
| New orders aren't held for approval | An approval task appears, but the order isn't held. It does work when a person starts it | Orders can ship before anyone approves them |
| No amount limit on approvals | A $42 order asks for approval, the same as a $4,200 one | Managers get a task for every order |

## Smaller things to know

- Importing 1,000 customers takes about 80 seconds.
- Basic staff can see coworkers' login emails and roles, and the list of integrations. They can't open roles, API keys or portal users.
- On the rebuilt copy, the portal's new claim page sent the customer to sign in once, while the machine was busy. It then opened 16 times out of 16 across both copies.
- The page for a single workflow event can't load its details.
- The page for a single workflow run crashes on phones.
- `auth setup` always creates a super admin, who can see every company. See `clone-record.md`.

## What wasn't tested

- 31 pages were opened without a real record.
- Pages were opened and the wholesaler jobs went through the app's own endpoints. Every button and form wasn't clicked by hand.
- The AI assistant, real email, Stripe payments and shipping carriers, because they need accounts.
- Open Mercato's own browser tests, which don't ship with the generated app.
- Speed with a large amount of data.

## Run the checks again

Start the app, then run these with `DATABASE_URL` set. Use sample data only, because they create records.

- `node tests/clone/pages.mjs` (add `--phone` for a small screen)
- `node tests/clone/wholesaler.mjs`
- `node tests/clone/privacy.mjs --other <second company admin> --other-password <password>`
- `scripts/flexmatica/backup.sh <folder>` and `scripts/flexmatica/restore.sh <folder> <empty database>`
