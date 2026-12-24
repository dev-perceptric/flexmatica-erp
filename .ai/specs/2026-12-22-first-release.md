# First release: sell, buy, approve, report

**Date**: 2026-12-22
**Status**: Approved, being built on `release-1`

## TLDR

A business can run its whole day in Flexmatica: order from a supplier, receive the goods, sell them, invoice, collect the money, pay the supplier and see the profit. It goes live as one merge. Builds on [stock on shipping](2026-12-22-stock-on-shipping.md) and [order invoices](2026-12-22-order-invoices.md).

## 1. Sell

**Credit notes** (`invoicing`). One rule: an invoice, less its credit notes, equals what the order comes to now. When the order total drops below that, because of a return, a discount or a lower price, the invoice offers a credit note for exactly the difference.

- Uses Open Mercato's `sales_credit_memos` tables and commands, so no new table.
- Lists the returned items it covers. Anything else is one line, "Other changes to the order".
- Lowers the balance of the invoice it belongs to. An invoice that is fully credited shows "Credited".
- A credit note can be canceled and keeps its number. An invoice with an active credit note can't be canceled until the credit note is.
- When the customer has paid more than they owe, the invoice says how much to refund.

**Returned goods** (`stock_shipping`). Someone checks the goods first, then chooses how many are restocked. The rest is written off. Table `stock_return_checks` keeps the decision, one per return. Reopening the check takes the goods out again. A checked return can't be deleted until it is reopened, and neither can the shipment the goods came from.

**Emailing** (`invoicing`). Sends the customer a link to a page with the invoice. The link holds a signature made with the server's secret, so it can't be guessed and stays the same when sent twice. Without an email service the button explains what to connect.

**Invoice settings** need the new permission `invoicing.settings.manage`, given to admins only, because they hold bank details.

## 2. Buy (`purchasing`)

| Table | Holds |
|---|---|
| `purchasing_suppliers` | Name, contact, address, payment terms, currency |
| `purchasing_orders`, `purchasing_order_lines` | What was ordered, from whom, at what cost |
| `purchasing_receipts`, `purchasing_receipt_lines` | What arrived, when, and on which shelf |
| `purchasing_bills`, `purchasing_bill_lines` | What the supplier charges |
| `purchasing_payments` | What was paid on a bill |
| `purchasing_cost_entries` | The cost of each product over time |
| `purchasing_counters` | The last number given out per company |

- **Purchase order**: draft, ordered, then part received or received, worked out from receipts. A draft can be edited freely. An order can be canceled until something is received, and closed when the rest will not arrive. It can be printed or saved as a PDF.
- **Receiving** happens on the purchase order in one step: quantities and a shelf. It uses the warehouse command `wms.inventory.receive`, so stock history shows it. Products tracked by lot, serial number or expiry date ask for those. A receipt can be canceled while the goods are still there.
- **Cost** is a moving average per product and company, in the company's base currency: `(stock before × average before + received × cost) ÷ (stock before + received)`. Shipping on the purchase order is spread over its lines by value. A starting cost can be typed in under Product costs for stock that was there already.
- **Bills** can be made from a purchase order, for what was received and not billed yet, or typed in. They are unpaid, partly paid, overdue, paid or canceled.
- A purchase order in another currency keeps the exchange rate used, so later rate changes don't move old costs.
- A receipt shares only the shipping that earlier receipts didn't take, by the goods that still have to come in. So changing quantities halfway never counts shipping twice.
- Undoing a canceled receipt or bill checks again that it still fits the order.
- All goods that come in, from a purchase order or typed in by hand, go to confirmed sales orders that wait for them, the oldest first. `stock_shipping` does this.

## 3. Approvals (`approvals`)

Each company sets an amount for sales orders and one for purchase orders. Empty means off. Above it, someone with `approvals.decide` must approve before the order can go further:

| Record | Stops until approved |
|---|---|
| Sales order | Confirming, shipping and invoicing |
| Purchase order | Placing the order |

- The amount is compared with the order total including tax, in the company's base currency. Without an exchange rate nobody can tell how much an order is, so it needs approval.
- For a purchase order, the higher of the typed rate and today's rate counts, so a low typed rate can't avoid approval.
- A shipment that sends more goods out, or a payment or shipment that also moves its order ahead, waits for approval too. Recording money is always fine.
- If the total later rises above what was approved, it needs approval again. A lower total stays approved. An approver has to have seen the current total.
- Raising a purchase order that was already placed needs someone who may approve. Saving it records their approval.
- A company can require that people don't approve their own requests.
- The sales checks are command interceptors, so every screen, the API and "Redo" follow them. Purchasing asks through an optional service (`approvalGate`), so it also runs without this module.
- A customer can still accept a quote above the limit. The order is made, and shipping and invoicing wait.
- Open Mercato's example workflow no longer starts for every new order, because it left a task that nobody had to do. It can still be started by hand.

## 4. Reports (`reports`)

Six read-only reports, worked out when opened, each with a CSV download: sales, gross profit, inventory valuation, low stock, accounts receivable and accounts payable. They are about one company and in its base currency.

- **Sales** counts orders that are confirmed, or already shipped or invoiced, on the day they were placed where the reader is. Returns lower it. It can be shown by date, customer, product or sales channel, and every view adds up to the same total.
- **Profit** is sales before tax less the average cost on the day of the order. Sales of products without a cost are left out and named. Returned goods that were checked and not put back in stock still count as a cost.
- **Stock value** is what is on the shelves now at the average cost, by product or warehouse.
- **Low stock** lists products at or below their reorder point, all warehouses together, with what is on the way from suppliers.
- **Accounts receivable and payable** sorts unpaid invoices and bills by how late they are.
- Amounts in another currency use the rate of the day (sales, profit) or today's (unpaid). Without a rate they are left out and the page says how many.
- The home page starts with "Needs attention": overdue invoices, bills due within 7 days, low stock and approvals, as far as the person may see them. A migration adds it for companies that already exist.

## 5. Make it Flexmatica

The `flexmatica` module holds what is about the app as a whole.

- **Menu**: Home, Sales, Purchasing, Stock, Products, Customers, Invoices and bills, Reports, Approvals, Settings. `lib/menu.ts` gives every installed page its place, through Open Mercato's page overrides.
- **Additional modules**: fourteen parts most businesses don't need on day one (warranty claims, EU deforestation rules, timesheets, phone calls, the AI assistant and more) stay out of the menu until a company turns them on under Settings. This changes the menu only. Permissions decide who may use a page, and nothing is deleted.
- **First steps**: the home page lists nine steps for a new company. Each one looks at the data, so nobody ticks anything. The list goes away when all are done, or when someone hides it.
- **Payments**: one list of money received from customers and paid to suppliers. Failed, canceled and uncaptured payments are left out.
- **Quote page**: customers read, print and accept a quote on a plain page. Internal comments are never sent to it.
- **Name and logo**: Flexmatica everywhere. Open Mercato's start page, legal pages, sign-up, demo helpers and footer are gone.
- Settings are one value per company in Open Mercato's module settings, so there are no new tables. Changes made at the same moment take turns.

## Rules for every part

- Every read and write is limited to the tenant and the companies the user may see.
- All money is handled as exact decimals.
- Changes go through commands, so history, undo and permissions work.
- Without a selected company, people work in their own, or in the first one they may use. Saving is refused when the selected company was taken away from them.
- A record made with an API key names the person the key acts for, if there is one.
- Texts in all five languages.
- New tables only. Nothing existing is altered, so the previous version keeps running on the new database.

## Tests

One script per area in `tests/clone` against the running app, unit tests for calculations, a full business day from purchase to payment, company separation, phone pages, and an upgrade of a database made by the version that is live now.

## Wording

Screens use the standard business and accounting terms: accounts receivable, accounts payable, inventory, goods receipt, chart of accounts, accounting period, bank reconciliation. A short plain sentence under the title says what the page is for. Buttons name the action (Post entry, Record payment). The same term is used everywhere, in all five languages.

## Rollback

Deploy the previous image. The new tables stay unused.
