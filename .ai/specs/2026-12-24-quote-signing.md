# Signing quotes

**Date**: 2026-12-24
**Status**: Draft, on hold. Not approved, and no code written yet. Signing may go into Libertino instead.

## TLDR

A customer opens the quote link, signs with a drawn or typed signature, and both sides get a sealed PDF with a record of who signed, when and from where. A new app module, `signatures`, adds this to the quote page Flexmatica already has. The order is created as it is today.

The approach is learned from Documenso. None of its app code is copied, because that would put Flexmatica under the AGPL. We do use `@libpdf/core`, the PDF library made by the Documenso team, which is under the MIT license.

## What is there today

| Fact | Where | Why it matters |
|---|---|---|
| Accepting is one button. No name, signature, IP address or copy is kept | `flexmatica/components/SharedQuotePage.tsx`, core `api/quotes/accept` | This is the gap |
| Accepting turns the quote into an order with **the same id**, then deletes the quote | core `sales.quotes.convert_to_order` | The proof needs its own table. The shared id links it to the order |
| The link stops working after accepting | `flexmatica/lib/sharedQuote.ts` | The customer has nowhere to get a signed copy |
| Only `sales.quotes.update` cancels a sent link. The commands for lines and charges don't | core `commands/documents.ts` | A price can change while the customer has the page open, and they would accept the new one unseen. Found by reading the code, still to be confirmed with a test |
| Anyone with the link can call `POST /api/sales/quotes/accept` directly | core | It would skip signing |
| Invoices and quotes become PDFs in the visitor's browser | `invoicing/components/PrintPage.tsx` | The server can't make a PDF yet |
| Uploads are on a volume and in the backup, and the visitor's address is passed on by the proxy | `deploy/compose.yml`, `deploy/backup.sh` | Files and IP addresses can be kept without server changes |

## What Documenso does, and what we take

| Documenso | Here |
|---|---|
| Each recipient has a private link | **Take.** The quote link already works this way |
| A sent document can't be edited | **Take, adapted.** The customer signs a fingerprint of what they saw. If the quote changed since, signing is refused and the new version is shown |
| Draw, type or upload a signature | **Take** draw and type. Upload adds little for quotes |
| A consent text beside the sign button | **Take**, in our own words. The exact text is saved with the signature |
| Every step is logged with time, IP address and device | **Take** |
| Signing locks the document row, so two clicks can't sign twice | **Take** |
| Signing and sealing are separate. A background job makes the final PDF, and a sweep retries the ones that got stuck | **Take.** A PDF problem never loses a signature |
| The PDF gets a certificate page and one digital seal from the platform, not one per signer | **Take** |
| A signer can decline with a reason | **Take** |
| Several signers, signing order, roles, reminders | **Later**, if customers ask |
| Dragging fields onto an uploaded PDF, templates | **Leave.** A quote has a fixed layout. This is most of Documenso's size |
| Signing through certified ID providers (paid edition) | **Leave** |

## The customer's steps

1. They open the link from the email. The quote looks as it does now, with **Accept and sign** and **Decline**.
2. They enter their full name, then draw a signature or type one.
3. They tick the consent box. It is never ticked for them.
4. They press **Sign**. The page shows the order number.
5. The same link now shows the signed quote, with **Download signed PDF**. Both sides also get an email with that link.

## The team's view

- The order page gets a **Signature** tab: signed by, time, status, download, and the history.
- The quote page shows when the customer first opened the link, and a decline with its reason.
- The team can still turn a quote into an order themselves, for example after a phone call. That order says **Not signed**.

## Rules

| Situation | What happens |
|---|---|
| The quote changed after the customer opened it | Refused. The page shows the new version and asks them to check it |
| Sign pressed twice, or in two tabs | One signature and one order. The second one sees the signed page |
| The quote expired, was canceled or edited back to draft | Refused, with the reason |
| Empty drawing, or no name | Refused, on the page and on the server |
| Making the order fails | Nothing is saved, neither the signature nor the order |
| Making the PDF or sending the email fails | The signature and order stay. The job tries again |
| Declined | The quote becomes `rejected`, an existing status. The team can edit it and send it again |
| The order is edited after signing | The signed copy stays as it was. The tab says the order has changed since |
| Someone undoes the conversion to an order | The signature is marked void and kept. The quote must be sent and signed again |
| Someone calls the old accept address | It is closed, the way the ledger's own API is closed in `src/modules.ts` |
| Someone from another company opens the link while signed in | They see nothing, as today |

## What is saved

**`signature_records`**: one per signing or decline.

- Company scope, the quote/order id, the document number, and the hash of the link's token
- Status: `signed`, `declined` or `void`
- Signer name and email, method (`drawn` or `typed`), and the signature
- The document exactly as shown, its SHA-256 fingerprint, and the consent text with its language
- Time, IP address and device
- The PDF's file id and SHA-256, and when it was sealed

**`signature_events`**: a history that is only ever added to: opened, signed, declined, sealed, emailed, downloaded, voided.

Name, email, signature, IP address, device and the document are encrypted like other customer data. Both tables get a `privacy.ts` entry. How long to keep them is an open question below.

## Design

```text
quote page -> POST /api/signatures/quote/[token]/sign
                one transaction:
                  lock the quote -> compare the fingerprint -> save the signature
                  -> sales.quotes.convert_to_order
                after it is saved:
                  signatures.record.signed -> job: make PDF, seal, store -> email both sides
```

- The sign route runs the core convert command inside its own transaction (`transactionalEm`), as the core accept route does. So signature and order are saved together or not at all.
- It keeps the core route's protections: same-origin check, rate limit and tenant check.
- `readSharedQuote` stays the one place that builds what a customer sees. The fingerprint is taken from its result, with keys in a fixed order.
- After signing, the link is found through the token hash on the signature, since the quote is gone.
- An interceptor on the convert command's undo marks the signature void.
- The PDF is drawn from the saved document, never from the live order. It has the quote, the signature block and a certificate page.
- The file goes into the existing attachments storage in a private partition. Only our own route serves it, to the link holder or to staff with `signatures.view`.

### The seal

The server seals the PDF with a certificate (`.p12`). Any later change to the file then shows up in a PDF reader.

- `SIGNING_CERTIFICATE` and `SIGNING_CERTIFICATE_PASSWORD` hold it. They are secrets and never go into the repository.
- A certificate we make ourselves is free and detects changes, but Adobe warns that it doesn't know who issued it. A paid one from Adobe's trusted list removes that warning. Swapping later needs no code change.
- Without a certificate, signing still works. The PDF then has no seal, and the tab says so.

Tested on 2026-12-24 with `@libpdf/core` 0.5.4, outside this repository: made a page with Polish letters and a signature image, sealed it in about 0.1 s, and OpenSSL confirmed the seal. After changing one bit, the check failed. Its makers still call the library beta, so the version is pinned and kept behind one file, `lib/pdf.ts`.

### New dependency

`@libpdf/core` (MIT). `pdf-lib` is already installed through Open Mercato, but it can't make digital seals. We also need font files that cover all five app languages. Korean is the large one.

## Phases

Each phase works on its own and can go live.

**Phase 1: sign.** Tables, sign route, signing panel, fingerprint check, old accept address closed, and the signed page behind the same link.
*Done when:* a customer signs on a phone, the order appears, the proof is saved, and a changed quote is refused.

**Phase 2: signed PDF.** PDF with certificate page, seal, storage, download, retry job, and email to both sides.
*Done when:* both sides can download the same file, and changing it breaks the seal.

**Phase 3: the team's side.** Signature tab, history, decline with reason, a notification when a quote is signed or declined, and void on undo.
*Done when:* the team can answer "who agreed to this, and when?" from the order page.

**Later, only if customers ask:** deposit when signing, a code by email before signing, reminders, several signers, signing changes to an order, uploaded contracts.

Deposit comes first of those, because `checkout` and `gateway_stripe` are already turned on.

## Tests

- Unit: the fingerprint is stable and changes with every visible value, empty signatures are refused, and the PDF covers all five languages.
- `tests/clone/signatures.mjs` against the running app: every row in **Rules**.
- `tests/clone/flexmatica.mjs`: the two quote cases that use the old accept address move to signing.
- `privacy.mjs` and `pages.mjs`: the new tables, routes and pages.
- In a browser: sign by touch at phone width, and by keyboard only with a typed signature.

## Risks

- **It is not legal advice.** This is a simple electronic signature. Many countries accept those for ordinary sales, but some documents need more. Check the rules, and the consent text, for the country you sell in first.
- **The link is the identity.** Whoever has the link can sign, the same basis Documenso uses by default. A code by email would make it stronger.
- **Email must work.** The deployment notes list an email sender as something still to connect. Without one, the team has to copy and send links by hand.
- **Losing the certificate.** Signed files stay valid, but new ones would have a different issuer. Keep a copy somewhere other than the server.

## Rollback

Take `signatures` out of `src/modules.ts` and reopen the core accept address. The tables and files stay.

## Open questions

1. **Which country first?** Decides the consent text, how long to keep records, and whether a simple signature is enough. Suggested: build it neutral, and settle this before real customers use it.
2. **Must every quote be signed?** Suggested: yes, one simple flow, with no setting for now.
3. **Which certificate?** Suggested: our own for the demo and first users. Buy one when a customer asks.

## Before coding

The repository asks for approval of the new dependency, the two tables and the closed accept address. Approving this plan covers those three. Running the migration on the live database is a separate question.
