# Setup wizard and moving pictures

**Date**: 2026-12-23
**Status**: In progress

## TLDR

`/backend/setup` walks a new company through everything it needs once, and then through one whole sale: order, shipment, invoice, payment. Our own line drawings, made with the Hairline engine (MIT), show what each step is about. Lists that are still empty show one of those drawings too.

## Problem

The Home page listed nine first steps, and each one opened a full Open Mercato page with dozens of fields. People had to find their way back every time, and nothing showed how an order becomes an invoice and a payment.

## Rules

| Step | What it saves | Done when |
|---|---|---|
| Your company | Address, tax ID, days to pay, how to pay, main currency | There is an address and a main currency |
| Where you keep stock | A warehouse and a shelf | Both exist |
| What you sell | A product with a price, and how many are in stock | There is a product, and stock has moved once |
| Who you sell to | A company or a person | There is a customer |
| Your team | A user with a role | There is a second user |
| Your first sale | An order, its shipment, invoice and payment | There is an order, an invoice and a payment |

- Every step can be skipped, and opened again later from Home or Settings.
- A step looks at what is already there, so nobody has to tick anything or enter something twice.
- If saving stops halfway, trying again goes on from there. Nothing is made twice.
- The main currency can't be changed here once there are orders, because the reports add up in it.
- The first sale is real: it uses the next order and invoice number. The page says so before anything is saved.
- An invite by email is offered only when the server can send email. Otherwise the admin sets a first password.

## Design

- The page saves with the same routes as the normal pages, so permissions, approvals, undo and stock rules all apply.
- `GET /api/flexmatica/setup/guide` gives everything the page needs in one answer. `lib/guide.ts` reads it.
- The order of the first sale is kept with the settings of the company, so the sale continues after a reload or on another computer.
- `src/components/pictures/hairline` is the Hairline engine, unchanged, with its license. `figures` are our own drawings. Each one is loaded only when a page shows it, plays twice, then rests until the pointer comes. With reduced motion it stays still.
- `widgets/components.ts` puts a drawing above the message of Open Mercato's own empty lists, through its component overrides. The words and buttons stay theirs. Our own lists pass `picture` to `RecordTable`.

## Not in this version

- Bringing in products or customers from a spreadsheet. The last page links to it.
- A drawing on lists without a table id, such as sales channels.

## Tests

- `tests/clone/walk-setup.mjs` sets up a brand-new company from the first page to the payment, in the browser and on a phone, and checks what was saved.
- `tests/clone/setup.mjs` checks the guide route: permissions, company separation and resuming.
