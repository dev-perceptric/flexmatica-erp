# Accounting

Status: Done

## What it does

A company turns accounting on once and picks the day its books start. From then on the app keeps the books by itself:
invoices, credit notes, payments, refunds, supplier bills, deliveries and stock changes become double-entry journal
entries. People add the rest by hand (wages, loans, opening balances) or straight from their bank file.

It sits on Open Mercato's `ledger` module. That module owns the accounts, periods, numbering, balanced entries,
reversals and period locks. The `accounting` module in this app adds what it doesn't have: a general chart of accounts,
the posting rules, manual entries, bank matching, and the statements.

## How the books follow the documents

`accounting_postings` has one row per document. It remembers which version of the document was posted and by which entry.
A refresh asks the database for every document whose version differs, works out the entry it should have now, and compares:

- the same: nothing happens;
- different, canceled or deleted: the old entry is reversed and the right one is posted;
- something is missing, such as an exchange rate: the row becomes a problem that people see on the accounting page.

So a refresh can run at any time and as often as it likes. It runs when someone opens an accounting page, before a
period is locked, and every 15 minutes on a schedule. One refresh per company runs at a time. There are no subscribers
per event: comparing versions finds every change, also after an undo or a restart.

Entries are never changed or deleted. A date in a locked period moves to the first open day after it, and the entry
keeps the date of the document as `documentDate`.

Documents dated before the start day are left out. The opening balances cover them.

Orders that began before the start day and end after it are settled together with what the opening balances hold for them:

- Goods that came in before and are billed after (or the other way round) leave no false price difference.
- Invoices in another currency from before are settled at the rate they were opened with.
- Shipments and returns post only the goods that moved from the start day on.
- Each refund is kept as a part with its own day. Parts from before the start day belong to the opening balances.

If someone cancels or deletes a document from before the start day, the opening balances don't change by themselves. The
comparison on the overview shows the difference, and an entry by hand puts it right.

A long first run happens in the background. Pages don't wait for it. They show what is there and how much is left.

## Posting rules

Amounts are in the company's main currency. `+` is debit, `-` is credit.

| Document | Day | Entry |
|---|---|---|
| Invoice | issue date | + Money customers owe (gross), - Sales, - Shipping charged, - Sales tax |
| Credit note | issue date | + Returns and credits, + Sales tax, - Money customers owe |
| Customer payment | received | + Bank, - Money customers owe |
| Refund | day it was saved | + Money customers owe, - Bank |
| Delivery from a supplier | received | + Inventory (with its share of shipping), - Goods received, not billed |
| Supplier bill, goods and shipping of an order | bill date | + Goods received, not billed, + Tax on purchases, - Money owed to suppliers |
| Supplier bill, anything else | bill date | + the expense account chosen for the line, + Tax on purchases, - Money owed to suppliers |
| Payment to a supplier | paid | + Money owed to suppliers, - Bank |
| Shipment leaves | first stock change | + Cost of goods sold, - Inventory (average cost at that moment) |
| Return back on the shelf | first stock change | + Inventory, - Cost of goods sold |
| Stock added without a purchase order | that day | + Inventory, - Opening balances |
| Stock corrected or counted | that day | ± Inventory, ∓ Stock adjustments |
| Average cost changed by hand | that day | ± Inventory, ∓ Stock adjustments |
| Purchase order fully received and billed | last document | what is left on Goods received, not billed goes to Purchase price differences |
| Foreign order or bill fully settled | last document | what is left on the customer or supplier account goes to Exchange differences |

Choices an accountant should know about:

- Sales count when they are invoiced (accrual). There are no cash-basis reports.
- A payment that comes in before its invoice is a credit on Money customers owe. It is not moved to a liability by itself.
- An entry keeps the exchange rate and the average cost it was first posted with, also when the document changes later.
- Open amounts in foreign currencies are not revalued at the end of a period.
- There is no closing entry. The balance sheet works out the profit of earlier years and of this year.

## Statements

Profit and loss (with a comparison or month by month), balance sheet, trial balance, one account with its running
balance, and a tax report. All read the journal, have a CSV file, and are refreshed first. The accounting page compares
the journal with the documents: money owed to you, money you owe, and stock value.

The tax report leaves out entries that only settle the tax: a manual or bank entry whose other lines are all bank accounts
or debts.

## Bank

A bank file (CSV, OFX or QFX) adds lines to one bank account. Lines that were added before are skipped. A line is matched to
journal lines of the same total, recorded as a new entry (a fee, wages, a tax payment), or left out. Obvious matches
happen by themselves: one open journal line with exactly this amount within five days. When an entry is reversed, its bank line is open again.

## Access

`accounting.view` sees everything here, `accounting.post` adds entries and works with the bank, `accounting.manage`
starts the books, changes accounts and locks periods. Admins have all three. Other roles get them by hand.

Open Mercato gives every employee access to the ledger's own pages and API. Those are closed in `src/modules.ts` and
`src/modules/flexmatica/lib/menu.ts`, so the books can only be reached through this module.

## Files

A bank file is read in the browser (`lib/bankFile.ts`), so people see what was found before anything is saved, and the
file itself never leaves their computer. Only the lines are sent.
