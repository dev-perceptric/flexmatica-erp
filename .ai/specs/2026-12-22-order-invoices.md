# Invoices for orders

**Date**: 2026-12-22
**Status**: Built and tested on the `invoices` branch, waiting for approval to go live

## TLDR

Create an invoice from an order, print it or save it as a PDF, and see what is still owed. The app module `invoicing` adds the screens and the missing rules on top of Open Mercato's own invoice tables. It adds no tables, no migration and no dependency.

## Problem

Open Mercato 0.10.1 has invoice tables, numbers, permissions and an API, but no invoice screens. Payments also never change what an invoice still owes. Its create command checks the order and then saves the invoice without it: it sets `orderId`, while the field on the record is called `order`.

## Choice: build on core instead of `@dainamite/billing`

The add-on (2.5.0, MIT) was reviewed first. It is a recurring-billing engine with 19 tables of its own, including separate accounts, invoices and payments. Its code never refers to a sales order, so a payment recorded on an order would not reach its invoices. It may suit subscriptions later.

## Rules

| Situation | What happens |
|---|---|
| Create an invoice from an order | Lines, charges, tax and totals are copied. The customer name and billing address are saved with the invoice, so later edits to the customer do not change it |
| The order already has an active invoice | Refused, with the existing invoice number |
| The order is canceled | Refused |
| A payment is added, edited, deleted or undone on the order | The invoice shows the new paid amount and balance |
| Several invoices on one order (made through the API) | A payment tied to an invoice counts there first. The rest fills the oldest invoice first |
| Cancel an invoice | It keeps its number, owes nothing, and the order can be invoiced again. Payments stay on the order and count toward the next invoice |
| Undo an older edit after the invoice was canceled | Refused, because it would bring the invoice back |
| Undo a cancel, or redo a create, when the order has another active invoice | Refused, with the existing invoice number |
| The order total changes, or the order is canceled, after invoicing | The invoice stays as it was. The list, the invoice and the order tab say so |
| Delete an order that has an active invoice | Refused. Open Mercato would delete its payments too |

Status is worked out when read, so it is never stale: canceled, paid, overdue, partly paid, unpaid.

## Design

- `lib/balance.ts` shares the money received on an order among its invoices.
- `lib/sync.ts` locks the order row, compares and saves only changed balances, then sends `sales.invoice.updated`.
- `commands/interceptors.ts` runs the sync after payment and invoice commands and after their undo. If it fails, `invoicing.order.sync_requested` retries in the background.
- Creating and canceling use `sales.invoices.create` and `sales.invoices.update`, so history and undo keep working.
- Extra details live in the invoice's `metadata.invoicing`. The customer name and address are encrypted there with the same key and rules as on the order.
- Business details and payment terms are saved per company with the core settings service. Access uses the existing `sales.invoices.manage` and `sales.settings.manage` permissions.

- `sales.invoices.create` gets the order id and line ids in its metadata, and `lib/links.ts` ties the saved invoice to them as part of the sync, so the background retry covers it too. Lines of canceled invoices are untied, because Open Mercato refuses to undo order edits while an invoice line points at the order.
- A selected company includes the companies under it, like the order list.
- `src/lib/orderLock.ts` holds the lock helper that `stock_shipping` already used, so both modules share one limit on open locks.

## Screens

- Invoices list in the Sales menu, with search by number and a status filter.
- Invoice page with print, record payment, edit due date and note, and cancel.
- Print page without the app menu. The browser prints it or saves a PDF.
- Invoices tab on the order page.
- Invoice settings: business details, payment terms, payment instructions.

## Not in this version

Invoicing part of an order, credit notes, emailing invoices (the live site has no email service connected yet), online payment.

Known limits: the list cannot be searched by customer name, because names are encrypted. Restoring an invoice that was deleted through the API fails in Open Mercato itself. The screens only offer cancel. After a return there is no credit note yet, so the invoice must be canceled and made again. Open Mercato keeps four decimals, so printed lines can differ from the subtotal by a cent.

## Tests

- `lib/__tests__/balance.test.ts` for sharing payments.
- `tests/clone/invoices.mjs` against the running app.
- `tests/clone/wholesaler.mjs` step 8, `stock.mjs`, `privacy.mjs` and `pages.mjs`.

## Rollback

Remove `invoicing` from `src/modules.ts`. Invoices stay in Open Mercato's tables.
