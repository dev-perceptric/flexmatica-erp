# What to build after launch

Taken from Ignition (ignitionapp.com), checked on 26 December 2026, and fitted to agencies. Ignition is made for accountants, so some of it is left out on purpose (section 4). Its help pages were read through search results, not in its app: check a detail there before copying it.

The rules of `docs/build-plan.md` (sections 2 and 6) apply to every phase.

## 1. The order

| # | Phase | Why here | Needs from the owner |
|---|---|---|---|
| 1 | Renewals and price increases | Earns every agency more, and needs nothing from outside | Nothing |
| 2 | QuickBooks and Xero sync | The first question of anyone who does their own books. The connection is built | Composio and Xero set up (README, Accounting) |
| 3 | Moving existing clients in | An agency with 25 clients can't start by sending 25 quotes | Nothing |
| 4 | Variable billing | Ad management is often a share of the ad spend, which can't be billed today | Nothing |
| 5 | Quarterly and yearly services on quotes | Invoices have them, quotes don't | Nothing |
| 6 | Events to other apps | A signed quote starts the project in Slack, ClickUp or Zapier | A Zapier developer account |
| 7 | Reports | Useful once there are a few months of data | Nothing |

## 2. The phases

### Phase 1: renewals and price increases (built, `docs/logic.md` section 28)

**Ignition:** picks many accepted proposals, applies one percentage with rounding, and makes a renewal of each. The old one keeps running until the client accepts ([renew](https://support.ignitionapp.com/en/articles/7890340-renew-a-proposal), [price increase](https://support.ignitionapp.com/en/articles/8458280-apply-a-price-increase)). A weekly email lists what is due ([weekly email](https://support.ignitionapp.com/en/articles/1765860-the-weekly-summary-email)).

**Flexmatica today:** Home lists terms that end within 60 days. A price changes for one client and one service at a time, and the client approves a raise.

**Build**

- [x] **Increase prices** on the Clients list: pick clients, a percentage or an amount, rounding ($1, $5, $10), and the first charge it counts for.
- [x] A preview before anything is sent: each client, each service, old price, new price, and the total a month. A row can be changed or left out.
- [x] Every client approves on their own billing page, as now. The list shows Pending, Approved and Declined, with one reminder button for all pending.
- [x] **Renew** on Ending agreements: a new quote from the running one, with the same services, a new minimum term, and the increase if there is one.
- [x] A signed renewal replaces the running services from its first charge. Until it is signed nothing changes.
- [x] **Yearly increase in the first quote:** "3% each year" as a line in the terms. The client agrees at signing, gets an email 30 days before, and doesn't have to approve again.
- [x] A Monday email to owners: agreements ending, increases pending, payments failed.

**Care**

- A client with a change already open is left out and named. There is one open change per client today.
- The yearly increase needs the words of the agreement checked by a lawyer before it is on by default.
- A renewal must never charge the old and the new price for the same month.

**Done when:** 25 clients are raised in one go and exactly the approved ones pay the new price; a renewal signed late, early and on the day each make one invoice for that month.

**Cost:** nothing new.

### Phase 2: QuickBooks and Xero sync (built, `docs/logic.md` section 29)

**Ignition:** makes the client and the invoice in the books, marks it paid when the payout arrives, and makes a deposit that equals the bank line, with the fee apart ([settings](https://support.ignitionapp.com/en/articles/600856-quickbooks-settings), [net settlement](https://support.ignitionapp.com/en/articles/15937835-net-settlement-quickbooks)).

**Flexmatica today:** connects, shows the company, notices an expired sign-in (`docs/logic.md`, section 27). Sends nothing. Stripe's fees and payouts aren't stored.

**2a. Invoices**

- [x] Settings › Accounting: the income account or item for services, one for each tax rate, and the day to start from. Sync is off until these are set.
- [x] A client is matched by email, then by exact name. Otherwise it is made. Two matches: the owner picks.
- [x] An invoice is sent when it's made, with our number, its lines, tax and due date. Invoices from before the start day are never sent.
- [x] A list of what was sent, what waits and what failed, with the reason and Retry.
- [x] An agency whose currency isn't the one of its books can't switch sync on until that is clear.

**2b. Payments, fees and payouts**

- [x] A clearing account, "Stripe", in the books. Every payment goes there on its day, so an invoice is paid in both places.
- [x] Stripe's fee is an expense from that account. The payout is a transfer from it to the bank, for the amount on the bank statement.
- [x] Refunds, returned bank payments and lost disputes go the other way. Payments recorded by hand (check, transfer, cash) go to an account the owner picks.
- [x] A monthly check: the clearing account's balance equals what Stripe still holds. If not, it shows on Home.

**Care**

- **Nothing twice.** Composio's tools for an invoice in QuickBooks take a request id. Its payment tool there, and its invoice and payment tools for Xero, don't. So before a second try we look for our own number or reference in the books.
- **No tool to void a QuickBooks invoice.** A cancelled invoice needs a credit note, or a direct request with the company's number, which Composio may hide. Try this first, on a practice company.
- **Tax in the United States:** QuickBooks works out sales tax itself, and may not agree with ours. Start with agencies that charge none.
- **Changed by hand in the books:** we never overwrite. The row says so.
- **Another company after reconnecting:** everything sent belongs to the old one. Sync stops until the owner confirms.
- One way only. A bookkeeper's change never changes a client's bill.

**Done when:** a practice company in each app has a month with a card payment, a bank payment, a fee, a refund, a failed payment and a payout, the clearing account ends at zero, and running the job twice adds nothing.

**Cost:** Composio is $29 a month with 100,000 requests, about $31 with 100 agencies of 25 clients. Xero is free up to 5 connected agencies, about A$35 a month up to 50 and A$245 up to 1,000 ([summary](https://www.apideck.com/blog/xero-api-pricing-and-the-app-partner-program), read in December 2026). Check both before launch.

### Phase 3: moving existing clients in (built, `docs/logic.md` section 30)

**Ignition:** clients come from a file or the books. The ones without a payment method get one email each that asks for it, sent to all at once ([guide](https://support.ignitionapp.com/en/articles/7240258-best-practice-guide-migrate-your-client-payments-to-ignition-in-bulk)). Then they are billed without a new proposal.

**Flexmatica today:** clients can be added from a sheet. Billing starts only with a signed quote or an invoice.

**Build**

- [x] **Move clients:** a sheet with client, contact, email, service, monthly price and next charge day.
- [x] Each client gets one page: "You already pay $1,800 a month. Add your payment method here." They confirm the services, the price and the day, with their name. That is their agreement, kept as for a quote.
- [x] Nothing is charged before the day in the sheet, and nothing at all until they confirm.
- [x] A list of who confirmed, with one reminder button for the rest.

**Care:** the page says clearly to stop the old payment. The agency gets a list of clients to end in the old system, so nobody is charged twice.

**Done when:** a sheet of 25 clients goes from file to first charge without a quote, and a client who never confirms is never charged.

**Cost:** nothing new.

### Phase 4: variable billing (built, `docs/logic.md` section 31)

**Ignition:** a price can be a range, or a price per unit with your own unit. It is always billed by hand, because someone has to enter the final number ([price types](https://support.ignitionapp.com/en/articles/4163240-price-types)). A share of ad spend isn't mentioned anywhere we looked.

**Flexmatica today:** every price is fixed.

**Build**

- [x] Three more kinds of price: **per unit** ("$150 per article"), **range** ("$500 to $900"), and **percentage** ("10% of ad spend, at least $1,500").
- [x] The client sees the rule before signing, with an example, and agrees to be charged by it. A most-per-month amount is required, so nobody signs an open bill.
- [x] Each month the agency enters the number (articles, ad spend). Home lists what's missing three days before the charge.
- [x] The client gets the amount and how it was worked out two days before the charge.
- [x] No number: the fixed services are charged, the variable one waits. It is never guessed.

**Care:** above the agreed most, the client has to approve. The number can't change once the client was told. The dashboard's monthly revenue counts the minimum only.

**How it charges:** the minimum in advance with the monthly payment, the rest after the month. So every variable service needs a minimum.

**Later:** read the ad spend from Google Ads and Meta. Start by hand.

**Done when:** minimum, share, most and a missing number each give the right invoice, and the words the client agreed to are on it.

**Cost:** nothing new.

### Phase 5: quarterly and yearly services on quotes (built, `docs/logic.md` section 32)

**Flexmatica today:** quote services are monthly or one-time. Invoices already repeat every month, three months or year.

- [x] Every three months and every year on a quote's services, next to monthly ones.
- [x] A yearly service is charged with the month it falls in, on one invoice.
- [x] "Pay the year at once, save 10%" as a package.

**Care:** monthly revenue counts a yearly service as a twelfth. A yearly charge is announced 30 days before. This touches the monthly billing code, so it comes with its own tests first.

**Cost:** nothing new.

### Phase 6: events to other apps (built, `docs/logic.md` section 33)

**Ignition:** Zapier starts on a proposal that is accepted, revoked, lost or completed ([Zapier](https://support.ignitionapp.com/en/articles/1325000-ignition-and-zapier)).

- [x] Events: quote viewed, signed, declined; payment received, failed; agreement ending; client added.
- [x] A signed web request to an address the agency sets, with tries again and a log. Zapier, Make and n8n can all use it from the first day.
- [x] A Slack message to one channel, through the Composio project we then already have.
- [ ] A Zapier app of our own, once agencies ask for it.

**Care:** never a card, a token or a contract's text in an event. Only addresses on the open internet.

**Cost:** nothing new.

### Phase 7: reports (built, `docs/logic.md` section 34)

**Ignition:** 20 fixed reports in five groups, on its two highest plans, without a report builder ([reports](https://support.ignitionapp.com/en/articles/16633881-reports)).

Five are enough for an agency:

- [x] **Monthly revenue** over time: new, raised, lowered, lost.
- [x] **Quotes:** share signed, days to sign, by person and by service.
- [x] **Forecast:** what is agreed for the next 12 months.
- [x] **Unpaid**, by how long.
- [x] **Clients:** paid in total, months with us, next end of term.

Each is one page with one chart and one list that exports. They read the same invoices as Home, and a test compares the two.

**Cost:** nothing new.

## 3. Small ones, any time

| What | Ignition has it | Work |
|---|---|---|
| One quote to many clients, from a template | [Yes](https://support.ignitionapp.com/en/articles/8288368) | Small |
| Change a running agreement in one document the client signs, instead of extra work and price changes apart | [Yes](https://support.ignitionapp.com/en/articles/15198048-create-and-send-change-orders), new in 2026 | Medium |
| Join a client's unpaid invoices into one payment plan | [Yes](https://support.ignitionapp.com/en/articles/15897256-payment-plans-beta), in beta | Medium |
| Clients ask for their unpaid invoices with only their email | [Yes](https://support.ignitionapp.com/en/articles/14362775-accept-payments-easily-with-your-client-payment-portal) | Small. The answer goes to that email, never on the page |
| One page per client with quotes, contracts, invoices and forms | Yes, new in 2026 | Medium |
| Who sees revenue and who can send, per person | [Yes](https://support.ignitionapp.com/en/articles/17300006-product-updates-september-2026) | Medium |

## 4. Left out, and why

| Ignition has | Why not |
|---|---|
| Practice management, time tracking, unbilled time | A product of its own. Agencies have ClickUp or Asana |
| Identity checks for money laundering rules | For accountants only |
| Links to tax and practice software | For accountants only |
| Price suggestions from other firms' prices | Needs thousands of agencies |
| Passing the card fee on to the client | Rules differ by state and card. Bank payments solve most of it. Only when agencies ask |
| Bank payments outside the United States | Stripe has them. When the first agency there asks |
| Several offices, client groups | When an agency that size asks |

## 5. Decisions for the owner

| Question | Needed by | If no answer |
|---|---|---|
| Does QuickBooks sign-in have to say Flexmatica? | Before real agencies connect | Composio's own app, which works from anywhere |
| Is sync in the $49 plan? | Phase 2 | Yes. It costs well under $1 an agency |
| Who checks the words of the yearly increase? | Phase 1 | It stays off |
