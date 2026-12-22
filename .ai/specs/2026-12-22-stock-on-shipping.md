# Stock on shipping

**Date**: 2026-12-22
**Status**: Built and tested, waiting for approval to go live

## TLDR

When a shipment leaves, stock goes down and the hold on those goods is cleared. The app module `stock_shipping` does this with the warehouse module's own commands. It adds no tables and no migration.

## Problem

Open Mercato 0.10.1 holds stock when an order is confirmed, but nothing listens to shipments. After the first shipment the count is too high and the hold never clears. Three related gaps were found on the way:

- New stock is held again for goods that already shipped, because holds use the full ordered quantity.
- Deleting an order keeps its hold forever, because the declared `sales.order.deleted` event is never sent.
- Holds use sold units, so an order for 2 boxes of 12 holds 2 instead of 24.

## Rules

| Situation | What happens to stock |
|---|---|
| Shipment is saved, no status or any status not listed below | Goods come out of stock, hold is cleared for that quantity |
| Status is pending, packed or canceled | Goods count as still in the warehouse and stay on hold |
| Quantity or status changes | Stock moves by the difference |
| Shipment is deleted, or its creation is undone | Goods go back to the same shelf and lot, and the order holds them again |
| Not enough free stock (stock held for this order counts as free) | The shipment is refused with a clear message (422) |
| Product has no stock record | Nothing. It ships as before |
| Order is deleted | Its hold is freed. Goods that already shipped stay out |

"Returned" counts as gone. Putting returned goods back is a separate step, because someone has to check them first.

## Design

- `commands/interceptors.ts` checks stock before a shipment is saved, and updates it right after a save, delete or undo. Undo sends no events in Open Mercato, so listening to events would miss it.
- `lib/sync.ts` compares what the shipment says with the stock history already saved for it, and posts the difference. Running it twice changes nothing. One order is handled at a time with a database lock.
- If the update fails, `stock_shipping.shipment.sync_requested` retries it in the background.
- Each change gets its own steady reference, so ship, delete and ship again is not mistaken for a repeat.
- Three warehouse listeners are switched off in `src/modules.ts`. The replacements call the same Open Mercato functions, but show them only the quantity still to ship.

The existing switch `wms_integration_shipping_shipments` turns this off per tenant.

## Known limits

- Taking goods out is several short steps (free the hold, lower the count, hold the rest). If another order takes the goods in between, the retry reports it in the log.
- A shipment saved before this module is counted the next time it is edited.
- Open Mercato does not allow changes to a shipment once the order is fully paid. For prepaid orders, set the shipment to shipped when creating it.

## Tests

- `src/modules/stock_shipping/lib/__tests__/rules.test.ts` for the calculations.
- `tests/clone/stock.mjs` against the running app: full and part shipments, edits, delete, undo, statuses, receiving after shipping, refusals, several shelves, boxes, 40 shipments at once, deleted orders, and a check that history adds up to the count.
- `tests/clone/privacy.mjs` for company separation.

## Rollback

Remove `stock_shipping` and the three overrides from `src/modules.ts`. Saved stock history stays correct.
