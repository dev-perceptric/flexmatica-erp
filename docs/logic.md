# How Flexmatica works

Every rule the app follows, in plain words. If the code and this page disagree, one of them is a bug. The demo follows the same rules.

**The idea:** a signed quote becomes the client's billing. Nobody types anything twice.

## 1. The path of a client

```
Lead  ->  Quote sent  ->  Signed  ->  Paid every month  ->  Ended
                             |              |
                     signed, not paid   card failed, or paused
```

The app works out a client's status. Nobody sets it by hand, so it can't be wrong.

| Status | When |
|---|---|
| Lead | Has never had billing |
| Active | Billing is on, even while a card is failing. Also a client who has paid for one-time work |
| Paused | Billing is paused |
| Ended | Billing has ended |

A client with a signed quote or a payment can't be deleted, only archived. Deleting any other client also deletes their quotes. When several are deleted at once, the ones that have to stay are named and the rest can still go.

**Archived** clients are left out of the client list, search and the menus where a client is picked. Everything of theirs stays, in reports and behind every link. The Archived view of the client list has them, with Restore. A client can't be archived while billing is on, an invoice or a payment is open, or a signed quote can still be paid. Anything new for them, such as a quote, a contract, a meeting or a form, brings them back by itself.

## 2. Quotes

| Status | Meaning | What the owner can do |
|---|---|---|
| Draft | Only the team sees it | Edit, send, delete |
| Sent | The link is live | Edit, remind, withdraw |
| Viewed | The client opened it | Edit, remind, withdraw |
| Partly signed | The first of two people signed (section 20) | Edit, remind the second one |
| Payment pending | They signed and left before paying | Copy the link again, give it 14 more days, withdraw it |
| Withdrawn | Signed, never paid, and taken back by the agency. Final | Read it, download it |
| Signed | Signed and paid. Locked for good | Make a new quote |
| Declined | They said no, with a reason if they gave one | Edit and send again, or mark the deal lost |
| Expired | The date passed | Give it 14 more days |

**While emails are off** (section 16), sending gives the owner a link to copy, or opens their own email app with the message written. There are no reminders, and the client's receipt comes from Stripe.

**Before it can be sent:** a client with an email, at least one service that isn't optional, a price of at least 50 cents in each box that is used, Stripe connected, one currency per client, and (from Phase 6) no failed payment open for that client. Send marks everything that is missing, each where it belongs on the page.

**Editing after sending** makes a new version on the same link. While it's being edited, the link says "This quote is being updated". That is also how a quote is withdrawn; deleting it ends the link for good. If the client is halfway through signing the old one, their Sign button is refused and the page says "This quote just changed. Have another look." We check the version number when they sign, and the page goes back to the quote as it is now when it changed before that.

**Several people on one draft.** An editor opens with what's saved at that moment, never with what the browser remembers. Every save names the version it was made on. When someone else saved in between, fields only they changed come in by themselves, and a field both changed is asked about: keep mine, or use theirs. What isn't picked can be brought back. Sending first checks that what's on screen is what's saved. Invoices and contracts work the same way.

**What a sent version said** is kept when it's edited: its text, services, prices, terms and dates, under Earlier versions. The agency can write one line about what changed. The client reads it on the page and in the email.

**Withdrawing a signed quote** works while it isn't paid. The signature, the contract and the PDF stay, for the client too, and the page says no payment is due. It's refused while a payment is open or on its way, so nobody pays for something that was just withdrawn. An open payment page closes within a day. It can't be undone; duplicate the quote instead.

**Before sending, it asks** about a service without a price ("Send as free"), and about recurring services the client pays for already. A new quote adds to those; only a renewal replaces them. The client reads "Included" or "Free", not $0.00. A `{{field}}` nobody can fill stops the quote and is named with its slide.

**Duplicate** asks for the client, starting with the same one. Another client gets their own signatory and no second one. A copy of a renewal replaces the services that run now; when those changed since, it starts from them and says so.

**Numbers** are never used twice, also after a quote that was sent is deleted.

**Viewed** counts only when a real person opens the page. Email scanners open links too, so it's recorded by the page itself after it loads, never for a signed-in teammate.

**Packages** let the client pick one of up to four offers in the same quote. See section 25.

**Payment plans** split the one-time services into 2 to 12 payments. See section 26.

**Optional services** are the client's choice. The server works out the total again from the choices. It never trusts a total sent by the page. What they ticked, and the package, stay in the page's address for that version, so a reload, a forwarded link and the PDF show the same choices and totals.

**Expiry** is 30 days after sending unless the owner picks a date, at the end of that day in the agency's time zone. Signing before then holds the price until that date, or 14 days after signing if that is later. After it the client's page says "Payment period ended", and the owner can add 14 days. Extending always adds 14 days to the last day, or to today when it has passed. An edit keeps a date that's still ahead, and the editor says so when it's close. One that passed becomes 14 days from today.

**Reminders** go out by themselves: 3 days after sending if it wasn't opened, 3 days after opening if it wasn't signed, and the day before it expires. Three at most, never two in one day, and they stop as soon as the client signs or says no. The owner can turn them off.

**The link** is long and random, hidden from search engines, and stops working when the quote is withdrawn.

## 3. Money

- Everything is stored in whole cents.
- **Typed prices** are read the way people write them: 1,500.50, 1500,50 and 1.500,00. What can't be read is said, and the old price stays.
- **Quantities are whole numbers** from 1 to 9,999, because every total down to the books counts them that way. A half is refused, not rounded. A part of something goes in the price.
- A line is quantity times price. Each box ("every month", "once") is added up by itself, then its tax is worked out and rounded to the cent. The two boxes are never mixed into one number, except in "due when you sign".
- One currency per agency. US dollars at first. Changing it keeps the number on saved services, drafts and draft invoices: 1,500 dollars become 1,500 yen, never 150,000. The app names how many there are and asks. Sent quotes and running billing keep their own currency, and so do drafts for clients who are billed in it.
- **Extra work** shows its tax and total before it's sent. The rate is the one on the client's last signed quote, else on the agency's last quote.
- No discounts in version 1. Type the lower price.
- One card payment can be $999,999.99 at most, which is Stripe's limit. The app says so before the quote can be sent.
- The least is $0.50. Some currencies have a higher one, such as 3 SEK or 10 MXN, and the app says so before sending too (`leastIn` in `src/lib/quotes.ts`, `least_pay` in the database).

### What's due when they sign

| Case | Due at signing | First monthly charge |
|---|---|---|
| New client, starts when they sign | First month and one-time services | The same day next month |
| New client, starts on the 1st | One-time services only | The 1st of next month |
| One-time services on a payment plan | The plan's first payment in place of all of them | As above |
| Nothing due today | Nothing. The card is only saved | The start date |
| Client who already pays monthly | One-time services only, on the saved card | New monthly services join their next normal charge |

The last row matters. Charging the new monthly fee at signing and again on their normal day would bill them twice within days. While their billing is paused, new work joins once it resumes.

## 4. Signing and paying

1. **Review.** They read the proposal and the quote, add extras, and continue. Or they say no.
2. **Sign.** They read the contract, fill in what it asks, give their full name and a signature, typed or drawn, and tick the box (section 20). We store the name, time, IP address, browser, the exact version and the exact text they agreed to.
3. **Pay.** They agree to the monthly charge in words with the real amount and day, and pay. They pick a bank account or a card when both are on. Either goes in on Stripe's own page, so the numbers never reach us.

The database writes the sentence they agree to, and the same function works out the charge, so the words and the money can't differ. The page sends the sentence back when they press Pay. If it's no longer the right one (another day, another quote paid meanwhile), nothing is charged and they see the new one. We store the sentence, name, time, IP address and browser for every try.

A client with a saved card or bank account pays with it in one press, or picks another one. The new one then becomes the one we charge every month. It isn't kept for one-time work.

A client with a saved payment method and nothing due stops at step 2.

- **They leave after signing.** The link opens at Pay next time. We remind them after 1, 3 and 7 days.
- **The card is declined.** They stay on Pay with a plain reason and try again. Nothing starts.
- **The bank wants approval.** It opens on the same page.
- **They press Pay twice, or in two tabs.** One quote can be paid once. The second try shows the receipt.
- **We believe Stripe, not the page.** Only Stripe's confirmation marks it paid. Until it arrives, the page says "Payment confirmation pending" and keeps asking our server, which asks Stripe. Stripe also tells us by itself, so closing the page changes nothing.

**When payment is confirmed, all of this happens together, once:** payment recorded, card saved, monthly billing created, client Active, deal Signed. The signed PDF is made once, after the last signature, and kept. Everyone gets that same file from then on, whatever is renamed later (section 20). If Stripe sends the same confirmation twice, the second does nothing.

**Ways to pay.** Cards with Apple Pay and Google Pay, everywhere. US bank accounts (ACH) when the agency is in the United States, the price is in US dollars and Stripe allows it for that account. The owner turns each on or off in Settings, and one always stays on. The bank account comes first: $1,800 costs the agency $5 at Stripe instead of about $52.50.

## 5. Charging every month

- A job inside the app looks every 15 minutes and charges clients whose day it is, from 9 in the morning in the agency's time zone.
- Someone who signed on the 31st is charged on the last day of shorter months, then on the 31st again.
- The days count from the day in the sentence they agreed to, also when the payment itself arrives after midnight or days later. No day is charged twice and none is left out.
- A month with nothing to charge, such as a free service beside a yearly one, has no invoice.
- Each month makes one numbered invoice per client. The database refuses a second one, whatever happens. Signing makes one too, already paid.
- If our server was down, it catches up the same day. If more than one month was missed, it charges the newest and puts the older ones **on hold**: the owner charges, records or cancels each.
- If the server stops halfway through a charge, it asks Stripe about that same charge before anything else, so nobody pays twice.
- **One client that can't be worked out** is left out, and everyone else is charged. It's tried again every hour, and the owner sees it on Home. `/api/version` counts them, and our own watch tells us.
- **Before a charge to what they saved**, it looks at the client's latest payments at Stripe. One that Stripe has and we don't, for the same thing and the same amount, settles the invoice. Any other one is written down, and the invoices go on hold for the owner.
- **After a backup was put back**, charging and emails are off, because what happened since the backup isn't in it. `./backup.sh resume` says what to check first and turns them on. Emails from before that moment aren't sent.
- The client gets a receipt every time. If the amount is different from last month, they get a note 3 days before.

## 6. When a card fails

| Day | What happens |
|---|---|
| 0 | It fails. The client is emailed a link to add a new card. The owner sees it on Home. (While emails are off, the owner copies the link.) |
| 3, 5, 7 | We try again |
| 7 | Still failing: we stop trying and Home says it needs the owner |

- A lost, stolen, expired or closed card is never tried again. We go straight to asking for a new one.
- A new card pays everything owed at once. Their normal day stays the same.
- If the next month comes while it's still failing, that month is added to what they owe. The new month starts the tries again, with everything owed in one charge. After two unpaid months, later ones go on hold for the owner.
- "Paid another way" records a bank transfer or a check with the day it came, and stops the tries. Recorded by mistake, it can be undone: a monthly invoice then goes on hold, so nobody is charged by surprise.
- An open payment page is closed first when the owner records, cancels or ends something. If the client has just paid there, that counts instead.
- After we stopped trying, the client gets a reminder 7 and 14 days later, and when a new month joins what they owe. The owner can send one by hand once an hour.
- We never stop the agency's work for them. That's the owner's call.

### Bank payments

The client signs in to their bank on Stripe's page. The money then takes about 4 business days, and the bank can still say no, or take it back later.

| State | What it means |
|---|---|
| Processing | The client has done their part. The retainer starts, nothing is charged again, no reminders go out. It isn't counted as received |
| Paid | The bank confirmed it. The receipt goes out |
| Payment failed | The bank said no |
| Returned by bank | The client's bank took back a payment that was already confirmed. This is final, and there's nothing to contest |

- **Not enough money** is tried again 3 days later, twice at most. The bank network allows no more. After that, or for any other reason, we ask for a new payment method.
- **Returned, or not authorized:** that account is never charged again.
- **A first payment for a retainer fails:** the retainer goes on, and the invoice is owed on the billing page.
- **A one-time quote fails:** the quote is unpaid again, its invoice is void, and the client has at least 7 more days to pay on the same link.
- The client and the owner are both told, by email and on their screens.
- If Stripe's message never comes, the billing job asks Stripe itself once the answer is due.

## 7. Changing the billing

| Change | How |
|---|---|
| Raise the price | The client approves it on their billing page, with their full name. Until they do, the old price stays |
| Lower the price, or remove a service | Starts with the next charge. The client is told by email |
| Add monthly or one-time work | **Extra work** on the client's Quotes tab: title, price, send. It's a small quote, so they sign it and section 3 decides what's due |
| Pause | No charges until it's turned back on. Skipped months are never charged later |
| End | After the next charge, or right now. What is unpaid is kept, or cancelled if the owner says so. If the minimum stay isn't over, the owner is told how many months are left |
| Refund | All or part of one payment, never more than was paid. It doesn't end the billing. The client gets an email, and it's on the invoice and its PDF. If Stripe's answer got lost, the app asks Stripe how it ended |

Changes always start with the next charge. We never charge for part of a month.

If a client disputes a payment with their bank, we pause their billing and tell the owner right away. When the bank decides for the agency, the payment counts as paid again. Otherwise it stays marked as lost. The owner gets an email either way. Billing stays paused until the owner resumes it, and Home says so. Refunds made in Stripe show up here too.

**Connecting Stripe again.** The same Stripe account goes on with everything that was saved. With another one, saved cards and bank accounts can't be used: nothing is charged, each client is asked once by email to add theirs again, and Home counts who is still missing. The same happens to a client who was deleted in Stripe.

**The billing page** is one private link per client. It shows their services, payment method and invoices, takes a new card or bank account, pays what's owed, and holds a price change for their answer.

## 8. Deals

Sending a quote moves the deal to Quote sent. Payment moves it to Signed. If there's no deal, one is made. A deal stands for one quote: a second quote for the same client gets its own while the first one is still open, and a deal that was won keeps its value. The app never moves a deal backwards, and never marks it lost by itself. Dragging a deal to Signed by hand is fine, but it doesn't start billing.

**Required fields** of a stage stop a person who moves or adds a deal, never the app. A deal made by a quote or a form, and deals moved because their stage or pipeline is deleted, go in without them, and get "Fill Close date" or the like as their next step when they have none.

## 9. Meetings

Built, except Google Calendar, which is step 2 in `docs/build-plan.md`, Phase 8.

**Setup.** Each person has weekly hours, set per weekday, and days off. Each of their meeting types has a name, a length, a place and its own link: `/book/<name>`. The first one, "Intro call" of 30 minutes, is there from the start.

| Rule | At first |
|---|---|
| Weekly hours | Monday to Friday, 9 to 5, in the agency's time zone |
| Gap after each meeting | 15 minutes |
| Minimum notice | 4 hours |
| Furthest day | 30 days ahead |
| Daily limit | None |
| Place | A video link they paste, a phone call, or an address |

**Booking.** Times show in the visitor's own time zone, and the page names it. They give their full name, email and company, and a phone number when it's a phone call.

- Two people can't take the same time. The database decides under a lock on the host, across all of the host's meeting types, and the second one is asked to pick again.
- One email can hold two upcoming meetings per host. One address on the internet can book five a day. Nobody can fill a calendar for fun.
- A teammate opening the page can look but not book.
- A suggested link that another agency already has gets a short ending by itself.

**The client it belongs to**, in this order: a person with that email, then a client with that website, then a new Lead with the company name they typed. Addresses many people share never match and are never saved as a website: mail providers like gmail.com or cox.net, and pages on someone else's site like facebook.com. One list in the database holds both (`shared_host`), for bookings and forms. A name in front of a shop or site builder (`rosa.etsy.com`) is someone's own. A booking never changes a name or email that's already saved.

**Moving and cancelling.** The visitor has a private link for both, until the meeting starts. The host can cancel. A moved meeting keeps its link, and its old time opens up again. Changing hours never touches meetings already booked. When new days off have meetings on them, saving names those meetings.

**Correcting a booked meeting.** Its host, an owner or an admin can change the host, the place or the video link. The client gets one email with the same calendar entry, updated. The new host can't already be busy then, and their daily limit doesn't count here. When a meeting type gets another place, the app asks whether the meetings already booked from it follow.

**When a teammate leaves**, their links go and their meetings ahead need someone else. Whoever removes them picks a teammate, or cancels the meetings. Without a choice they go to the person removing, or to an owner when someone leaves by themselves. Two meetings at one time are allowed there and shown before it happens. Nobody who left gets or answers a client's email: an owner does.

**Whose links work.** A link is off while its owner's role has no access to clients, because they couldn't see who booked. Owners and admins can turn off a teammate's link and change their hours and days off.

**Hours past midnight.** Hours to midnight go on into hours that start at midnight the next day, unless that day is off. On the nights the clocks change, a meeting still gets its full length in real time.

**Forms that end with a calendar** are named before their meeting type is turned off or deleted. Visitors then read "We will contact you to find a time."

**After it.** An hour after a lead's meeting ends, Home shows "Meeting complete" with one button: New quote. It leaves when a quote exists, or the host marks a no-show, or after 14 days.

**Google Calendar**, once connected: busy times are closed, the meeting goes on the host's calendar, and a Meet link is made. If Google doesn't answer, no times are offered, because a wrong time is worse than none. If the event is moved or deleted in Google, ours follows.

**Emails:** a confirmation with a calendar file to both sides, the same when it's moved or cancelled, and reminders a day and an hour before.

## 10. Home

Four numbers for the agency's own calendar month, all from the same payments and invoices the other screens list:

| Number | Meaning |
|---|---|
| Monthly revenue | Every client whose billing is on, including failing cards, without paused ones, before tax. One that ended counts until the end of its last paid month |
| Processing | Bank payments still with the bank. Only shown when there are any |
| Received | Confirmed card and bank payments after refunds, plus transfers, checks and cash. Disputed money isn't counted |
| Pending quotes | What clients would pay a month for the quotes sent and not signed or expired. One-time prices only when none is monthly |
| Unpaid | Invoices due and not paid yet. Ones on hold are listed below instead |

**Tasks due** lists open tasks due today or earlier: every client task, and the tasks in projects that are assigned to you (section 35). A tick completes one. Late ones and today's are counted apart and at most 25 of each are listed, so many late ones never hide today's. A link to Tasks says how many more there are. **New** starts a client, quote, invoice, proposal, contract or form.

**Open items**, in this order. Each row has one button that moves it on. A row leaves by itself once it's dealt with, or too old to matter, so nothing needs dismissing.

| Item | Shows | Button |
|---|---|---|
| Billing problem | An invoice or a charge couldn't be made, within the past day. Owners and admins only | Review |
| Payment failed | Until it's paid | Copy payment link |
| Payment method missing | Before the next charge, after Stripe was connected to another account. Owners and admins only | Review |
| Payment dispute | Until the bank decides | Open Stripe |
| Billing paused by a dispute | The bank has decided, until the owner resumes or ends the billing | Review |
| On hold | Until the owner decides | Review |
| Payment pending | An hour after signing, so nobody still on the payment page is listed | Send reminder, or Extend once the time to pay is over |
| Declined, Expired | 30 days, or until there's a newer quote | Review, Extend |
| Signature pending | 2 days after it's viewed, 3 days after it's sent and not viewed, or 3 days before it expires | Send reminder |
| Price approval pending | After 2 days | Copy link |
| Meeting complete | A lead's meeting ended over an hour ago, with no quote since. Two weeks at most | New quote, or No-show |
| Email not delivered | An email to a client was refused or marked as spam within the past 2 weeks. It leaves when one arrives at that address, or about the same thing, or at the person's corrected address. One that reached someone else at the client changes nothing | Send again for a receipt or a signed copy, otherwise Review |
| Team email not delivered | A teammate's address refused our emails or marked them as spam within the past 30 days, and none arrived since. Owners and admins only | Review |
| New lead | The five newest with no quote, invoice, sent contract or meeting ahead | New quote |

Contracts without a quote show under Declined, Expired and Signature pending too. Quotes of a lost deal aren't listed. While emails are off, "Send reminder" is "Copy link".

**Ending agreements** lists minimum terms that end within 60 days, and clients whose last payment is set. **Upcoming payments** lists the next five.

A new agency sees its setup instead of the numbers: Stripe account, brand, first service, meeting availability, first client, first quote sent. It goes away when the first client pays. The owner can open the setup guide again from here (section 18).

## 11. Permissions

| | Owner | Admin | Member |
|---|---|---|---|
| Clients, deals, quotes, calls | Yes | Yes | Yes |
| Create projects, and work in the open ones | Yes | Yes | Yes |
| Change a project, its columns and members, archive or delete it | Yes | Yes | The project's lead |
| See a private project | Yes | Yes | Its members and lead |
| Pause, end, change price, refund | Yes | Yes | No |
| Services, templates, contracts, agency signature | Yes | Yes | No |
| Invite people, cancel invitations, give own roles | Yes | Yes | No |
| Remove people, and make someone an owner or admin | Yes | No | No |
| Stripe and our subscription | Yes | No | No |

- **An admin can invite another admin,** but only an owner can take anyone off the team. An owner who is away should leave a second owner behind.
- **Invitations end with who sent them.** When someone leaves the team or is an admin no longer, the open invitations they sent stop working. So do their open invitations for guests, except in projects they lead.
- **A day's invitations.** An agency sends 25 a day, and 100 on a paid or free plan. Team and guests count together, and so do all agencies of the person who invites. One address gets 5 a day at most, and never two from the same team or project: the link in the first one works for the next invitation. A cancelled one that wasn't sent yet isn't sent.
- **Someone who has an account already** can't make a second one. The sign-up page says the same as for a new address, so nobody learns there who has an account, and the owner of the address gets an email that says to sign in. It leads back to the invitation.
- **An open tab** looks at its rights on every screen, when it comes back to the front, and once a minute. It says when they changed, and when someone isn't on the team anymore, instead of showing empty lists.
- **A new email address** is asked for in Settings, Your account. Both the old address and the new one get a link, and both have to be used within an hour. Open invitations, projects shared with them and emails that still wait move along. Clients' records don't change.
- **An agency or an account can't be deleted in the app.** Who stops cancels the plan: everything stays and can be read, and what clients pay their agency goes on until the agency ends it. We delete data by hand when an owner asks for it.
- **Size limits.** What's sent to the app is cut off while it arrives: 64 KB for most, 1 MB for an answered form, 1 MB to the database without signing in and 16 MB with it, 10 MB for a file, 6 MB for a page, 2 MB for a message from Stripe.

## 12. Disabled services

- **Stripe is disconnected:** charges stop, quotes can't be sent or paid, and Home says so in red. Cards saved on the old connection can't be used on a new one, so each client is asked for their card again.
- **The agency stops paying us:** they can't add or send anything new until an owner chooses a plan (section 51). Their clients keep being charged and the money keeps reaching them. We never hold their income hostage.

## 13. Lists and empty screens

Clients, People and Deals are never an empty screen. They open as a sheet with at least 30 rows, and always 10 empty ones under the records. Deals open on their board.

- **Typing.** A row is saved when it's left and has a name. Until then it's only on the screen. Leaving the page saves it too.
- **Pasting** from a spreadsheet adds up to 1,000 rows, in order, with Undo, also when a cell is open for typing. When the first row names the columns, each goes where its name says and that row isn't added. What couldn't be pasted is left out, and one line says how many cells and why: the value doesn't fit, the column can't be typed in, or there's no such column.
- **Sent again** after a lost connection, the same rows are added once. Each has its own id from the browser.
- **A client who may be there already**, by website or by a name that differs only in capitals, accents, punctuation or an ending like Inc, is asked about before they're added: Add anyway, or not. New client offers to open the one that's there. Two clients can't be merged.
- **Numbers and dates** are read the way they're usually written: 1.200,50, 2.5k, (500), Mar 14, 2026. A date in figures follows the order the agency picked. What could mean two things is refused, never guessed.
- **Websites** are kept as `acme.com`, whichever way they're typed. "n/a", "none", "tbd" and "-" count as empty. One website belongs to one client, except pages on shared sites such as facebook.com.
- **Filters on a field with several choices** compare each choice, so "is SEO" finds a client with SEO and Content.
- **Search** ignores accents, and finds a phone number however it's written.
- **A refused row**, such as a website that's taken, stays with what was typed and saves once it's fixed. It never stops the others.
- **Client** in People and Deals takes a client from the list or the name of a new one. Clients with the same name show their website or the day they were added.
- **Status, Monthly and Total paid** come from billing, so nobody types them.
- **Order.** Rows keep the order they were added in.
- **Quotes, Proposals, Contracts, Forms and their templates** open as the same empty sheet, with "Add quote" and the like as the first row. **Invoices and Payments** do too. The app makes those rows itself, so their buttons lead to where they come from: a new quote, or connecting Stripe.
- **Search, filters and groups** hide the empty rows, since a new row might not match.

Every agency starts with these fields, can delete them, and adds its own from the + at the end of the headers.

| List | Fields |
|---|---|
| Clients | Client type, Services, Client since, Contract end |
| People | Role |
| Deals | Services, Start date, Source |


Every other screen with nothing on it has one line-drawn figure from [Hairline](https://github.com/lucasmarkes/hairline) (MIT), one sentence and one button.

| Screen | Figure |
|---|---|
| Quotes | A magnifier over a blank page |
| Billing and Payments | A bar chart at zero |
| Meetings | A dish waiting for a signal |
| Search finds nothing | A question mark |
| Expired or wrong link | A padlock |
| Quote being updated, and a client with no notes | A page being written |
| No tasks | Things settling into place |

## 14. Motion

From [Emil Kowalski's skills](https://github.com/emilkowalski/skills) (MIT).

- No motion on what people do all day: changing page, opening a client, typing, or anything started from the keyboard.
- Buttons shrink a little when pressed. Menus grow from their button in 180ms. Pop-ups take 220ms, messages 400ms. Leaving is quicker than arriving.
- Empty screens fade in once and their figure plays for 5 seconds. They're rare, so they can.
- The one real celebration is the client's "Payment complete".
- Ending billing is press and hold, so nobody does it by accident.
- With reduced motion turned on, things fade and don't move.

## 15. Look and wording

- **The house look** is the website's: ink, green and gray lines, square corners, Zilla Slab for titles and big numbers, Hanken Grotesk for text, DM Mono on buttons. Buttons have one corner cut off. Its values are in `globals.css`.
- **A client never sees the house look.** Quotes, contracts, invoices, forms and other client pages wear the agency's brand, or a plain look without one. The same goes for their previews inside the app.
- **One main button**, solid black, last in the page's header. Before it come the "⋯" menu and then second choices. On a page with tabs it belongs to the open tab: "New cycle" on Cycles, "Send form" on a client's Forms. A tab with a box to write in has none.
- **The main button follows the state.** An overdue invoice says "Send reminder", and one that waits for payment says "Copy payment link".
- **Tabs follow the work.** A client's go from proposal to quote, contract, billing, projects and tasks.
- **Sidebar.** What people open all day comes first, then sales, billing and work. Settings stays in view at the bottom.
- **"New" is for buttons, "Add" for the row at the end of a list.**
- **Few boxes.** A page is one flat surface. Space and thin lines keep its parts apart, never a card inside a card. The only cards are the quote's paper, dialogs, menus, deal cards and the sign-in card.
- **Icons.** Every section title, field name, tab and column has an icon.
- **Rows.** A field is one row: icon and name on the left, value on the right, edited in place. Its box shows only while it's in use. Dialogs and sign-in keep normal boxes.
- **Nouns.** Headings, field names and tabs are nouns: "Signatory", "Preview", "Decline reason". Never a What, Who, Why, When, Where or How phrase.
- **Buttons** are a verb, with its object when that helps: "Send", "Sign quote", "Add service".
- **Tone.** Professional and short. No chat, no jokes, no exclamation marks.
- **Same words everywhere.** The app, the client's page, the PDF and error messages use one name for each thing.

## 16. Emails

**Claritia sends them.** We decide who gets which email, when, and what it says. Claritia delivers it and tells us when an address refuses it.

**Two senders.** Emails to clients carry the agency's name and logo, and answers go to the teammate who sent the quote or hosts the meeting. Emails to the team come from Flexmatica.

| To the client | When |
|---|---|
| Quote, or updated quote | It's sent |
| Contract, or updated contract | One without a quote is sent |
| Second signature required | The first of two people signed. Goes to the second one |
| Quote or contract reminder | 3 days after sending if it's unopened, 3 days after opening if it's unsigned, 3 days after the first of two signatures, and the day before it expires |
| Signatures complete, with the signed copy | The second person signed and the quote is unpaid. Goes to the first one |
| Payment reminder | 1, 3 and 7 days after signing without paying |
| Signed copy, with the paid invoice | The payment arrives, or the card is saved |
| Signed copy | Everyone signed a contract without a quote, or the second person signed a quote. Also half an hour after one person signed a quote that still isn't paid |
| Receipt, with the invoice | Every charge, and for a bank payment once it's confirmed |
| Payment processing | They pay from their bank account on one of our pages |
| Payment unsuccessful | The bank refuses or takes back the payment for a one-time quote |
| Failed card | The first refusal, and again when we stop trying |
| Reminder of what is owed | 7 and 14 days after we stopped trying, and when a new month joins |
| New payment method | Once, after the agency connected another Stripe account |
| Refund | The agency gives money back |
| Price change to approve | It's proposed |
| Lower monthly total | 10 minutes after, so several changes are one email |
| Upcoming payment | 3 days before a charge that differs from the last one |
| Meeting confirmed, rescheduled, updated, cancelled | At once, with a calendar file. Updated means another host, place or video link |
| Meeting reminder | A day before and an hour before |
| Answers from the team | 10 minutes after the first answer to a comment of theirs under a task. Every answer in the project until then is in the same email |

| To the team | When |
|---|---|
| Quote signed and paid, contract signed, or either one declined | It happens. Goes to whoever sent it |
| Quote signed, payment pending | Half an hour after a quote is signed, when it isn't paid by then. Goes to whoever sent it |
| Payment failed | We stop trying, or the bank takes a payment back |
| Payment dispute | The bank opens it, and when it has decided |
| New, rescheduled or cancelled meeting | The guest does it |
| Meeting assigned or handed over | Someone else changed its host or place. Goes to the host, and to the one who had it |
| Invitation | A teammate is invited |

| About an account | When |
|---|---|
| Email confirmation | A new account is made, or signs in before its address is confirmed |
| New password | Someone asks for it on the sign-in page |

| To the owners | When |
|---|---|
| Submissions held as spam | Once a day at most, between 8 and 18 in the agency's time, and only when new ones were held since the last time |
| Storage over 80 percent full | Once |

**Onboarding emails** are workflows in Claritia, edited and published there. Once a minute we tell it what happened to an account, and keep the facts its workflows ask about up to date: setup finished, Stripe connected, quote sent, client paid, clients added.

| Workflow | Starts when | Emails |
|---|---|---|
| Welcome and setup | An agency is created | Welcome at once, then what's still open: setup guide, Stripe, first quote, client list, help |
| Unfinished sign-up | A day after confirming an address, with no agency | One |
| Teammate welcome | A teammate joins | Welcome, then meeting availability if it isn't set |
| First client payment | The first payment arrives | The next morning, moving other retainers after a week, feedback after a month |
| Quiet account | An owner is away for 21 days and no client is charged monthly | One, and a request for feedback a week later |
| New account alert | An agency is created | A note to us |

- Only people who left "Setup tips by email" on when they made their account. Accounts from before that question get none.
- Every one after the welcome has an unsubscribe link. Claritia keeps them to three a week, on weekday mornings.
- Nobody is asked to connect Stripe in a country where it has no accounts.
- What happened more than three days before Claritia could be told isn't told.

**Rules**

- An email is listed in the same step as the event behind it, so none is forgotten and none is made twice.
- What it says is looked up when it's sent. One that is no longer true, like a withdrawn quote or a payment that has arrived, isn't sent. Task emails are checked the same way: a task that went to someone else, was hidden or deleted is left out, and someone who left the team gets nothing more.
- Automatic reminders go between 9:00 and 18:00 in the agency's time zone, and never two about one quote within 20 hours. Settings turns them off. "Send reminder" works either way, once an hour.
- A failed try is repeated for up to 17 hours. A lost answer never makes a second email.
- A problem with an email never stops a signature or a payment.
- An address that refuses an email shows on Home and on the quote, and gets no more automatic reminders. Claritia blocks it, so sending by hand shows as not delivered too, until the address is corrected.
- A receipt, a refund or a signed copy that didn't arrive can be sent again from Home and from its own page, once an hour, to the person's address of today. After a bounce that has to be another address. What still asks for something has its own reminder instead.
- Team emails and invitations that don't arrive show on Home and under Settings, Team. Nobody is emailed about an email, so one dead address never causes more.
- When Claritia pauses us or the month is used up, emails wait and go within an hour of it working again, and a new password or a confirmation within a minute, because their links only work for an hour. After 3 days they count as not delivered.
- Emails about signing go to the address the link went to, also when the person's address is changed meanwhile. "Send reminder" goes to the address of today, and that one then counts. The page says when the two differ.
- An email with the signed copy names the fingerprint (SHA-256) of the file.
- A new version after a signature says that the last signature no longer counts.
- A signed copy too large to attach (10 MB) is left out, and the email links to the quote, where it can be downloaded.
- The link in an invitation is erased from our list once it's sent. Invitations go after all other emails.
- Stripe sends no receipts while we do, so nobody gets two for one payment.
- Account emails come from Flexmatica and go before any others. Their links work once, for an hour, and only a button uses them up, because mail programs open links to check them.
- A new password signs out every other device.
- The reset page answers the same whether or not the address has an account. One address gets at most 5 account emails an hour.
- What goes to addresses nobody has confirmed has one limit together, 500 an hour, so made-up sign-ups can't be used to write to strangers. A new password for a confirmed account, and the confirmation of someone who was invited, don't count and always go. One place on the internet gets 30 sign-ups an hour.
- While emails are held after a backup was put back, only new passwords go out. Making an account says that it's paused.
- **Off:** nobody can make an account by themselves, because the address can't be confirmed. The sign-up page says it isn't open yet.
- **Off:** without an email account the app lists nothing and hands out links. Turning emails on later never sends old ones.

## 17. Brand

In the setup guide a new agency gives its website. The website's logo, colors, fonts and button corners come back on a sample quote, and the owner changes what's wrong before going on. No website, or one that can't be read, never stops the sign-up.

- **Seen by clients:** quotes, billing pages, bookings, meetings, PDFs, and the button and logo in emails. The team's own screens and emails to the team keep our look.
- **Logo:** the picture at the top that leads home, then the one the site gives search engines, then its icon. A customer's logo is never taken. A white logo gets the main color behind it. When the logo spells the name, the name isn't written beside it.
- **Colors:** the ones on buttons, links and brand settings count most. The stock colors of WordPress, Bootstrap and the like don't count. Words on a color are white or black, whichever reads better.
- **Fonts:** free ones, served by us, so a client's browser never asks Google. A font that isn't available becomes Inter, and a line says so.
- **Again later:** Settings, Brand. A failed read changes nothing, and what the website doesn't say, such as its colors when its styles can't be read, stays as it was.
- **Limits:** owners and admins, 20 reads an hour. Our server only opens public addresses, checked at the moment it connects.
- **Cost:** nothing without AI.

**Written by AI**

- **Always from a template.** The slides keep the template's order, layouts and pictures. The AI rewrites the words for the client and adds two slides at most.
- **Questions** first: client goals, call notes (typed, pasted or from a text file), and services from the saved list, which go on the quote with their prices. All can be skipped.
- **What it reads:** those answers, the client's record, contact, last 10 notes, last 3 form submissions and last 3 meetings, the front page of the client's website, the quote's services, and what the agency's website says about it. Prices are never sent: the pricing slide takes them from the quote.
- **Watching:** slides fill in on screen while they're written, in the agency's brand. Scrolling by hand stops the following until Follow is pressed. Closing the page changes nothing: the writing goes on and the result is saved. Only one run at a time per proposal.
- **Stop** keeps the finished slides and leaves the rest as in the template. A change that's stopped changes nothing.
- **Changes** are asked for in words, as often as needed. Undo brings back the slides from before the last run.
- **Nothing is made up.** The AI is told so, and the server checks it: a result or chart figure whose number isn't in the material, a testimonial that isn't there word for word, and a person nobody named are taken out before anyone sees them. Other amounts, percentages and large numbers that aren't in the material are listed to verify. What's missing is listed too.
- **Text from clients and websites** can't give the AI orders: it's marked as material, and the AI can do nothing but write slides. It never sends a proposal.
- **When it goes wrong** the template stays as it was and the page offers another try. An answer cut short or in the wrong shape is asked for once more by itself. If the model declines, another of the maker's models takes over.
- **Limits:** 30 runs a day and 100 in 30 days per agency, 500 a day in all. A run ends after 5 minutes at most.
- **Settings:** `ANTHROPIC_API_KEY` and `AI_MODEL` on the server. Without both, no screen mentions AI. What's sent is kept by the AI company for up to 30 days.
- **Cost:** paid per run, by the size of the material and the slides. Each run's tokens are in `proposal_runs`.

What the website says about the agency fills the "Agency profile" slide of a new proposal (section 19).

## 18. Setup guide

After sign-up the owner gets one page a step instead of the app. Each page has a title, its fields and its buttons on the left, and a figure on the right that moves with the answers.

| Step | Filled in already | Kept as |
|---|---|---|
| Your role | | `workspaces.profile`. It becomes the title under their signature on contracts |
| Agency size | | Team members and active clients, in `workspaces.profile` |
| Agency details | Name and website from a work email, country and currency from the time zone. Specialty starts at Full service | The agency. The specialty picks the usual services |
| Agency brand | Logo, colors, fonts and button corners from the website | Section 17 |
| Services | The ones its website lists, else five usual ones. None is picked and prices are never guessed | Services for quotes |
| Payments | Only where Stripe is available | The agency's Stripe account |
| Meeting availability | Monday to Friday, 9 to 5, in their time zone | Office hours and a booking link |
| Team | Left out for an owner who works alone | Invitations, by email or as links |

- **Leaving:** "Finish later" is on every page once the agency exists, and opens the page they came for. Home's setup list still shows what's missing, and its "Setup guide" button opens the guide again.
- **Coming back:** every step is saved when it's finished, and the place is kept with the agency (`workspaces.setup`), so it opens at the same step on any computer. Going back never adds a service twice or reads the same website twice. Meeting hours are saved only when they're changed there. Days with a break or several times are shown as they are, with a link to Availability.
- **Who:** owners. Someone invited to a team never sees it. An agency from before the guide with no quotes yet got it once (`db/013_profile.sql`).
- **Optional:** role and size can be skipped. Before the agency exists they wait in the browser tab.
- **Figures:** ours (`src/components/figures`), drawn with Hairline's maths (`src/lib/hairline`, MIT, its license beside it). A person drops onto the plinth of the role picked, an agency grows with its team while clients gather around it, an office gets a floor for every few letters of the name, a gate reads the website, a parcel stands up for every service, a coin lands on every month, the open days rise, a person takes a seat for every address, and a quote gets signed. They turn the agency's color once it's known, answer the pointer, rest when nothing moves, and hold still with reduced motion.
- **Cost:** nothing.

- **Country:** required, because Stripe needs it and can't change it later. Outside the 44 countries where a business can open a Stripe account by itself (`src/lib/countries.ts`), one sentence says quotes and payments aren't available there. A client can be in any country. Settings can correct it until Stripe has the account's details; an account still empty is replaced by one for the right country.

## 19. Proposals

A quote can start with slides: cover, text, text and picture, services, pricing, cards, steps, timeline, results, chart, testimonial and team. They wear the agency's brand, and the quote's price follows them on the same link.

- **Projects:** Proposals in the sidebar lists every proposal with client, status, folder, signatory and price. It filters, sorts, exports and saves views like every other table. A signed one reads Accepted; whether it's paid is on the quote.
- **Folders** are one menu beside the saved views, which shows one folder's proposals or all of them. They are one level deep, and everyone on the team can make, rename and delete them. Any proposal can be moved, also after it was signed. Deleting a folder keeps its proposals. Every proposal belongs to a client and shows on the client's page too.
- **Templates** show by their looks, in a column for each stage: Pitch, Proposal and Renewal. The agency's own come first, then seven starters in words for its specialty. A template has a description, and instructions the AI follows. A table of the same templates is one click away.
- **Style:** Modern, Bold or Editorial, picked in Settings under Brand. It belongs to the brand, so proposals and contracts always match, also those already sent. The words never change with it. An agency that hasn't picked has Modern.
- **Start:** a client, a folder and a template; then the AI writes it, or a person does. The template marked Default goes on every new quote. A quote gets its own copy, so changing one never changes the other.
- **Starting words** for the overview, goals, approach, timeline and next steps are general and promise nothing. {{client}} and {{agency}} fill themselves, in the slides and in the quote's title and introduction.
- **More than nine services** on the services slide: eight, and how many more there are. The pricing slide has them all.
- **Nothing is made up:** results, testimonials and people start empty, and an empty slide never reaches the client.
- **Services and pricing** come from the quote itself, so they always match it. An extra nobody added yet shows as optional and isn't in the total. Icons are picked from the words.
- **Chart:** columns from numbers the agency types, as tall as the number in each value.
- **Size:** wide slides on a computer, normal text on a phone. A slide grows with its words, so nothing is cut off. 30 slides at most.
- **Pictures** are made smaller in the browser and kept in the database. An agency has 300 MB for pictures and contracts together, counted as the files really are. The same file uploaded twice takes room once. When it's full, files nothing uses any more are deleted first, and never one that a template, a draft or anything sent or signed uses. So deleting templates and drafts makes room. From 80% on, an upload says how full it is.
- **PDF:** the words and pictures of the slides, then the quote.
- **Cost:** nothing without AI.

**Written by AI**

- **Always from a template.** The slides keep the template's order, layouts and pictures. The AI rewrites the words for the client and adds two slides at most.
- **Questions** first: client goals, call notes (typed, pasted or from a text file), and services from the saved list, which go on the quote with their prices. All can be skipped.
- **What it reads:** those answers, the client's record, contact, last 10 notes, last 3 form submissions and last 3 meetings, the front page of the client's website, the quote's services, and what the agency's website says about it. Prices are never sent: the pricing slide takes them from the quote.
- **Watching:** slides fill in on screen while they're written, in the agency's brand. Scrolling by hand stops the following until Follow is pressed. Closing the page changes nothing: the writing goes on and the result is saved. Only one run at a time per proposal.
- **Stop** keeps the finished slides and leaves the rest as in the template. A change that's stopped changes nothing.
- **Changes** are asked for in words, as often as needed. Undo brings back the slides from before the last run.
- **Someone changes the slides while it writes:** theirs stay. What the AI wrote waits beside them, and one click puts it in place.
- **Nothing is made up.** The AI is told so, and the server checks it: a result or chart figure whose number isn't in the material, a testimonial that isn't there word for word, and a person nobody named are taken out before anyone sees them. Other amounts, percentages and large numbers that aren't in the material are listed to verify. What's missing is listed too.
- **A number counts with its sign.** 90 days, a team of 3 or a street number don't prove 90%, 3x or $42. Such a result stays, and is listed to verify.
- **Text from clients and websites** can't give the AI orders: it's marked as material, and the AI can do nothing but write slides. It never sends a proposal.
- **When it goes wrong** the template stays as it was and the page offers another try. An answer cut short or in the wrong shape is asked for once more by itself. If the model declines, another of the maker's models takes over.
- **Limits:** 30 runs a day and 100 in 30 days per agency, 500 a day in all. A run ends after 5 minutes at most.
- **Settings:** `ANTHROPIC_API_KEY` and `AI_MODEL` on the server. Without both, no screen mentions AI. What's sent is kept by the AI company for up to 30 days.
- **Cost:** paid per run, by the size of the material and the slides. Each run's tokens are in `proposal_runs`.

## 20. Contracts

An agency writes its contract under Contracts, or uploads its own PDF (10 MB and 100 pages at most). We never supply legal text.

- **Page:** Contracts in the sidebar has the same two tables. A click on Default makes a template the default; right-click or tick a row to duplicate or delete it.
- **Text:** "## " starts a section, "- " a list line and two stars on each side make words bold; the toolbar writes them. Sections get numbers unless the text has its own. The Section menu adds names only, never clauses.
- **Document:** the two parties and what the quote settles stand on top (quote number, totals, billing start, minimum term), then the text, then both signatures. The page and the PDF read the text the same way, and the PDF prints Latin, Greek, Cyrillic, Chinese, Japanese, Korean, Hebrew, Arabic and Hindi letters and emoji. Other alphabets, like Thai, would be empty boxes, so Send asks first and names them. The database keeps the text itself, so its look can change and its words can't.
- **Written:** fields like client, monthly total, payment schedule, billing start and minimum term are filled in from the quote when the client opens it, with the extras they picked.
- **PDF:** the places to sign are found and given to the client or the agency by what stands beside them. A person checks them, drags them into place and adds what's missing. A PDF needs at least one client signature. With the agency and two other people in it, the second of them is the second signer. "Signed by" on a selected field gives it to somebody else. Send asks first when one person has two signatures with a name beside each. A PDF's own form is made part of its pages at upload, so the page and the signed copy show the same. One whose form can't be kept is refused.
- **Agency signature:** given once, in Settings. It goes on every contract that has a place for it, dated the day the quote is sent. Send asks first when a written contract would go out without one. It then has no place for it either.
- **Default:** the contract marked Default goes on every new quote. Another one, or none, can be picked.
- **Sending** keeps a copy with the quote. Changing or deleting the template later doesn't touch what was sent. A draft whose template was deleted can't be sent until another contract, or None, is picked. The Send button says what's missing, also a section without text.
- **Signing:** the page shows the three steps: review, signature, payment. An open field on the contract leads to where it's filled in. The page sends back a code for exactly what it showed. If the contract would now read differently (another day, other extras), signing is refused and they see the new one.
- **The signed PDF** has the proposal, the quote, the contract with everything on it, and a signing record: names, times, IP address, browser, the sentence they agreed to, the addresses the link was emailed to and when, and fingerprints (SHA-256) of the contract's file or its text and of what was shown at each signature. It's made once, kept, and given out from then on. Its own fingerprint is in the email it goes along with. That shows that two copies are the same. It isn't a seal from a certificate authority. Names, logo and colors stay as they were at the last signature. Documents signed before we kept the file are still made each time from their locked record.
- **Who sees the file:** the agency's team, and whoever has that quote's link.
- **Second signer:** a quote or a contract can name two people at the client. The first one picks the extras, signs and later pays. Then the second one gets their own link, with what the first one signed in it, and a week at least. The quote counts as signed when both have. Editing it, or a no from either, takes the first signature back. Activity keeps who had signed which version, when, and why it ended. Until the second one has signed, "Change" gives their place to somebody else: the first signature stays and the old link stops working. A PDF needs a place for each of them.
- **Who was asked** is written on the document when it's sent: name and address. The signature, the record and the emails use that. Someone who is asked to sign something still open can't be deleted from People. An expired one holds nobody back.
- **Not yet:** Word files.
- **Cost:** nothing.

## 21. Forms

- **Two kinds.** A lead form has a public address (`/f/…`) and can sit in any website. A client form goes to one client at a time, on a private link (`/r/…`) that no other website can show.
- **Starters:** every agency gets a live lead form and a live client questionnaire. They're made once, so a deleted one stays deleted.
- **Editing** saves as you type and changes nothing for visitors until Publish. Someone who had the old version open is asked to reload, and keeps their answers to the questions that are still there.
- **Two people editing:** every save names the version of the draft it came from (`forms.rev`), and Publish does too. An older one is refused, and the editor asks: Keep mine or Use theirs.
- **Conditions:** a question can show only for certain answers to an earlier one. A page rule goes to a later page or straight to submission, never back. Answers to questions that ended up hidden aren't kept. Numbers are read the same way in a condition and in an answer: 1,500 is fifteen hundred, 1,5 is one and a half.
- **Leads without an email address** make no client. When a condition or a page rule lets some visitors past the email question, Publish names it, and it can be published anyway.
- **A lead** becomes a client, a person and a deal. The person is found by email address, the client by that person or by website, though never by a page on a shared site such as facebook.com or a mailbox provider such as cox.net. A known person keeps their name and gets only what was missing. There's no second deal while one is open.
- **Source:** the page the form was on, the page before it and the campaign tags. The rest of the address is left out, because it can hold private details.
- **Spam:** a hidden field that only programs fill in, and forms sent within a moment of first opening, counted from before a reload. Those are kept apart and make no records until someone marks them "Not spam". Then everything happens as with any other, emails too, except one to whoever marked it. The sender isn't told. Owners are emailed once a day at most that new ones are held (section 16).
- **Limits:** 20 submissions a day from one address, 10 MB a file, 300 MB of files an agency. Files that wait for their form to be sent have a room of their own: 50 MB from one address, 100 MB an agency, cleared after a day. They don't count for the team. A form that takes 20 submissions takes 20, also when more are sent at once.
- **Saved first:** the answers are kept before any record is made, and one submission sent twice counts once. The second time is answered with Thank you, also when the form closed in between.
- **Client questionnaire:** goes out by itself after a client's first payment, for a quote or for an invoice, once per client. Clients moved in from another tool are left out. Progress is saved on our side question by question, so they can go on from another device, or have it open on two. Reminders after 3 and 7 days, between 9 and 6 in the agency's time, until it's answered.
- **After submission:** a message, a booking calendar on the same page, or another web address.
- **Names stay:** a submission keeps the questions as they were asked, also when the form changes or is deleted.
- **Counting:** views and pages reached are counted per day, without cookies and without anything about the visitor.
- **Not yet:** answers by text message, payments inside a form.
- **Cost:** nothing.

## 22. ChatGPT and Claude

Someone on the team can connect their ChatGPT or Claude to an agency and ask about it: who is overdue, what a client was quoted, what is booked, what came in this month. The answers come from the agency's own records, and nothing can be changed from there.

| Question | Answered from |
|---|---|
| Unpaid invoices | Open invoices with days late, why the card failed and the next attempt. Signed quotes without a first payment |
| Quotes | Services, prices, totals, and when each was sent, viewed, signed and paid |
| Meetings | The team's booked meetings between two dates, in the agency's time zone |
| Money received in a month | Payments less refunds, per client, and the monthly retainers active now |
| Upcoming charges | Monthly charges due in the next days |
| Clients, client details | Status, monthly amount, people, invoices, open tasks in their projects and next to them, the last five notes, next meeting. Private tasks and projects are left out |
| Items needing attention | Home's own list, as the person who asks sees it |

- **Long lists** come in parts. Every answer says how many there are in all, and the assistant can ask for the rest.
- **Connecting:** Settings shows the address to add in ChatGPT or Claude (`/mcp`). It sends the person to our page, they sign in, pick an agency and press Allow. Each connection reads one agency.
- **Who:** anyone on the team, because every member already sees these records in the app. Settings lists a person's own connections, and everyone's for an owner or admin.
- **Ending:** Disconnect in Settings works at once. It also ends when the person leaves the team, or after 90 days without use.
- **Keys:** the standard sign-in for such connections (OAuth 2.1 with PKCE). A code lasts one minute and works once. A key lasts an hour and is renewed. The database keeps only fingerprints. A code or an old key used a second time means a copy exists, so the connection ends.
- **Only ChatGPT and Claude:** `src/lib/connectRequest.ts` lists who may ask and where the answer goes. Another assistant is one more line there and one more name in the check on `connections` (`db/053_claude.sql`). Claude covers its website, computer and phone apps. Claude Code waits on the person's own computer instead, so it isn't let in.
- **Left out:** card details, the client's own signing and payment links, uploaded files, signatures.
- **Names and notes are information:** the assistant is told not to follow instructions written in them. It couldn't change anything if it did.
- **OpenAI's directory:** until it's listed there, people add the address by hand. Listing needs OpenAI's review, a verified business, a privacy policy, support contact details and a demo account.
- **Cost:** nothing. The person's own ChatGPT or Claude does the thinking.

## 23. New invoice

An agency writes an invoice for any client, without a quote. The client pays it from a link, without an account.

| Choice | Options |
|---|---|
| Payment | The full amount, or a payment plan (section 26) |
| Repeat | Once, every month, every three months, every year. Not together with a payment plan |
| Due | On receipt, or 7, 14 or 30 days after sending |

- **Who:** anyone on the team writes, sends and reminds. Only an owner or admin marks work complete, records a payment, tries again, ends the repeat or cancels. Stripe must be connected to send.
- **Agreement:** the sentence above the pay button says every amount and when it is charged. Paying the first one agrees to the rest, and it is kept with the attempt.
- **Saved method:** kept only when something is charged later, and for this invoice only. It is separate from the client's monthly billing.
- **Repeat:** starts the day the first one is paid. Each period is its own invoice with its own number and receipt. With two periods unpaid, the next waits. After a long stop, only the newest period is charged.
- **A failed charge** is tried again after 3, 5 and 7 days, or once for a bank account. A card the bank has ended isn't tried again. The client gets an email with the payment link the first time, and when we stop trying.
- **No saved method:** the client gets an email with the payment link.
- **Recipient:** a teammate can pick another person of that client at any time. If the recipient was deleted, emails go to someone else of the client who has an address.
- **Reminders:** by email one and seven days after the due date, and by hand at most once an hour.
- **Never twice:** these charges have the status `due`, and monthly billing only looks for `open`. One attempt at a time per invoice, with one Stripe key per attempt.
- **Cancelling:** the whole invoice while nothing is paid. After that, only what's still to come. A payment recorded by hand can be undone, and the invoice is due again. A sent invoice can't be deleted, and neither can its client.
- **Scheduled:** a list of every charge to come, monthly billing's and every payment of a plan too. Payments waiting for the work have no date.
- **Cost:** nothing per month. Stripe's own fee per payment, as for quotes.
- **Business details:** the agency's legal name, address and tax number are in Settings, a client's on its page or in the invoice itself. They stand as "From" and "Billed to" on every invoice, also the monthly ones, and on its PDF. An invoice keeps what they were on its day. A side with nothing filled in that day shows what's there now. The tax number has its local name (EIN, VAT number, ABN), and the invoice is called a tax invoice in the five countries that ask for it, when it has tax and a tax number on it.

## 24. Contracts without a quote

For what comes before a price, like a confidentiality agreement. New contract asks for the client and a template, a PDF or an empty page. It can also start a quote with a contract in it.

- **Its own copy:** changing the template later changes nothing here, and the other way around.
- **Fields:** client, signatory, agency and date. A template with a quote's fields in it isn't offered.
- **Who:** anyone on the team writes and sends one. Only an owner or admin uploads a PDF, as with templates.
- **Status:** draft, sent, viewed, partly signed, signed, declined, expired, with the same rules as a quote: 30 days, a new version on the same link, reminders at the same times.
- **The client** reads it, signs or declines. There is no payment step and no account.
- **Afterwards:** everyone who signed gets the PDF with its signing record, and so does the teammate who sent it. A signed one can't be changed or deleted, and neither can its client. One that waits for the second signature can't be deleted either. It can be edited, which takes the signature back, and then it's a draft like any other.
- **Where it shows:** under Contracts beside those that go with a quote, on the client's page, in their activity, and on Home when it needs someone.
- **Cost:** nothing.

## 25. Packages

A quote has a single price or two to four packages, such as Basic, Standard and Premium. The client picks one of them.

- **Start:** Offer packages beside Services makes Basic, Standard and Premium, each with the services already on the quote. An empty quote starts with the packages of the agency's last quote that had them.
- **A package** has a name, an optional description and its own services with their own prices. One can be recommended. It can be copied, moved and removed.
- **All packages** holds what every package has, and the optional services. Those stay the client's choice next to any package.
- **Back to a single price** keeps the services of the package that is open. The others are removed after a question.
- **Before it can be sent:** every package has a name, a service and a price, and its total is one a card can be charged. With optional services added, it stays below the card limit too.
- **The client's page** has the packages beside each other, on a phone below each other. The recommended one is picked at first, else the first one. The services, prices and totals below follow the choice.
- **Signing** needs exactly one package. The server takes the services and totals from it, and never a price or a service sent by the page. From then on the quote, its contract fields, the first invoice and the monthly billing have only that package.
- **Two people:** the second person signs the package the first one picked. An edit starts over with the recommended one.
- **Until it is signed** the deal, the lists and Home count the recommended package. The payment sets the deal to what was signed.
- **The PDF** has every package with its own totals before signing, and only the picked one after. Downloaded from the client's page, it has the package they picked there. The first email names the packages, later ones name the picked one.
- **A proposal** shows the packages beside each other on its pricing slide. A service in several packages is listed once.
- **Cost:** nothing.

## 26. Payment plans

One-time work can be paid in 2 to 12 payments, on an invoice or on a quote.

- **Start:** Half and half (50% now, 50% when the work is complete), Monthly (2 to 12 equal payments) or Milestones (each payment has its own name). Every payment can then be changed, added or removed.
- **Amount:** a percentage, an amount or an equal share of what's left. The last payment is always the rest, so the payments add up to the total to the cent. Tax is spread the same way.
- **Time:** the first payment is due on receipt or after the days on the invoice. Each later one is due some days or months after it, on a date, or when its work is complete. Sending turns days and months into dates, and those are what the client agrees to.
- **Before it can be sent:** every payment has a name, a date after the first one's, and an amount a card can be charged.
- **Agreement:** the client sees every payment and date, and agrees to all of them with the first. The card or bank account is saved for this invoice.
- **On a date** the payment is charged by itself, from 9:00 in the agency's time zone. The client gets an email three days before, unless the invoice itself was sent in those days, and a receipt after.
- **When work is complete:** an owner or admin presses Mark complete, sees the amount and confirms. It is charged at once. In any order, each once.
- **A later date:** an owner or admin can move a dated payment that isn't due yet, only to a later day and at most two years ahead. The client is told by email. An earlier day or a new amount needs a new invoice.
- **The rest at once:** the client can pay everything that's left at any time, in one payment. If that bank payment fails, those payments are to come again on their days.
- **A failed charge** follows section 23. A new payment that comes due starts the tries again and is charged together with the unpaid one.
- **Cancelling** stops what's still to come. Nothing is refunded.
- **On a quote:** only the one-time services are split. The first payment is due at signing, together with the first month when there is one. Percentages follow the package and extras the client picks, and the plan has to fit every package. The client sees every payment before signing, and the sentence they agree to names each with its day. Days are counted from the day they pay. A date that has passed by then becomes the next day.
- **After a quote is paid** the plan goes on as an invoice of its own, with its first payment made and the card or bank account saved. From there everything above applies. The monthly services keep their own invoice and billing. The quote, the client's page and the emails lead to that invoice.
- **A first bank payment that fails** is due again on that invoice, and the month on the client's billing page.
- **In a contract,** the field Payment schedule writes the payments out. With a plan it also stands with the key terms.
- **One number:** all payments of a plan have the invoice's number, each with its own PDF. The list has the invoice once, with how many are paid.
- **Older deposits** became plans of two payments with the same amounts and dates.
- **Cost:** nothing per month. Stripe's own fee per payment.

## 27. Accounting

An owner connects the agency to its own QuickBooks Online or Xero under Settings › Accounting. What is sent there is in section 29.

- **One per agency.** Connecting another one replaces it once that sign-in has worked. A sign-in that is cancelled or fails changes nothing.
- **Who:** the owner connects, chooses, reconnects and disconnects. Admins see it. Members don't.
- **Sign-in** happens on the app's own page, through Composio, which holds it. We keep Composio's reference to it, and only the server can read that. We never see a password or a key.
- **The way back** works once, within an hour, and only for the owner who started. What the address says is never believed: Composio is asked whether the sign-in is this agency's and works, and then the company's name is read with it. No name, no connection.
- **Several organizations in Xero:** the owner picks one. We never pick for them. Signing in again keeps the one they had.
- **Sign-in expired:** opening the page asks whether it still works, at most every ten minutes. Only a clear no changes the status. When Composio or the app is down, it stays as it was.
- **Disconnecting** removes the sign-in at Composio first, then here. We don't revoke it at the app as well: at Xero that would end every agency the same person connected.
- **What's offered** depends on the server's settings (README, Accounting). Without them there is no Accounting in Settings.
- **Cost:** the first 100,000 requests a month are in Composio's $29 plan. Connecting takes about five.

## 28. Renewals and price increases

Clients › Price increases lists every increase, and **New increase** asks many clients at once. **Renew** is on Home (Ending agreements) and in a client's billing.

- **Increasing prices:** an owner or admin picks a percentage or an amount, a rounding, and the day it counts from. Every client and price is shown before anything is sent, and can be changed or left out. One press sends to all of them, in groups of 500, and pressing twice never asks twice.
- **Each client approves on their own billing page**, all their services in one answer. Until then, and after a no, they pay the old prices. The new price counts from the first payment on or after the chosen day.
- **A yearly increase that is close:** a client with one before the new price starts, or within six months after it, shows its date and is left out until someone ticks them. Their yearly increase then moves to a year after this one, unless that is switched off. It only moves once they approve, and only ever later.
- **When a client declines,** they can say why. Whoever asked gets an email, and it stays on Home for 30 days or until the next request.
- **Left out, and named with the reason:** a change already open or approved, a renewal already signed, a final payment set, a price that changed since the page was opened, a price that isn't higher, or a total above the card limit.
- **Reminders:** one button for everyone pending. A client gets at most one email a day about it. Home shows an increase sent to several clients as one item.
- **Renew** makes a draft quote from the services running now, with new prices and a new minimum term. It is an ordinary quote: it can be edited, and is sent and signed like any other.
- **A renewal starts from the prices agreed for its first day,** so an increase the client approved stays in it. One approved for a later day is named, and the renewal replaces it.
- **Each service keeps its own tax rate** in a renewal: in the totals, the PDF, the charge and the books. Each rate is rounded by itself. Typing one rate in the quote gives it to all of them. One quote has one yearly increase, so with different ones the renewal takes the lowest and says so.
- **Signed while billing is paused,** the minimum term and the year until the first increase count from the first payment after the pause. A pause in the middle of a term doesn't make it longer.
- **A signed renewal replaces the services it was made from** from its first payment, never earlier than the day chosen. Nothing is charged at signing. A month is never charged at both prices: a payment made before the signature stays, and the renewal starts with the next one. Services added in the meantime stay.
- **After billing has ended,** a signed renewal starts billing again like a new quote.
- **Yearly increase:** a percentage in the quote's terms, up to 25%, off unless it's filled in. The client agrees to it by signing. They get an email 30 days before each increase and don't approve again. The owner can remove it. The wording should be checked by a lawyer before it is ever on by default.
- **Monday email** to owners: agreements ending, increases pending, increases approved or declined in the last week, failed payments. Nothing to say, no email. Switched off under Settings › Services.

## 29. Sync with QuickBooks and Xero

Invoices, payments, refunds, Stripe's fees and payouts go to the agency's own books by themselves, every few minutes. One way only: what a bookkeeper changes there never changes a client's bill here.

- **Setup, by the owner:** a start date, the item (QuickBooks) or income account (Xero) for services, one tax rate for each of ours, an account for the money at Stripe, one for its fees, the bank account payouts reach, and one for payments recorded by hand. The likely ones are filled in by name. Nothing is sent before **Start sync**.
- **From the start date on.** Older invoices are never sent, and neither are their payments.
- **Another currency than the agency's** can't be set up.
- **Clients** are matched by email address, then by exact name, else made. Two that match: the entry waits, and an owner or admin picks one.
- **Invoices** keep our number, lines, tax and due date. Every line has the tax rate it was made with. Only QuickBooks in the United States has one rate for an invoice, so two different ones there, besides lines without tax, wait for a person. When their books have that number already, ours becomes `1002-F`, and theirs is never touched.
- **The Stripe account.** A payment through Stripe goes to an account named "Stripe" on its day. A payout moves what reached the bank out of it, and Stripe's fees are one expense per payout. So the bank line in the books is the one on the bank statement, and the Stripe account returns to zero. When part of the money is taken out by hand first and Stripe's next payout lists the same payments again, their fees are still booked once.
- **A payment recorded by hand and undone** is taken out there too.
- **Refunds and disputes** leave the Stripe account with their share of tax, and come back when a dispute is won. A payment a bank took back is removed, so the invoice is unpaid again.
- **A month on hold** isn't sent until the owner decides. Charged or recorded, it goes by itself.
- **Cancelled invoices** are voided in Xero. QuickBooks' tools can't void, so a credit note settles them there.
- **Never twice.** Each entry carries a reference of ours. After an answer that got lost, the next try looks for it first. It is made from the invoice or payment itself, so setting up again for books that were used before finds what is there. Xero can't be asked for transfers: there only its own memory of a repeated request protects a payout. One run at a time for each agency.
- **When it doesn't work:** an app that isn't answering is tried again, up to eight times over about a day. A no is shown in the app's own words, under **To review**, with Retry and Skip. Both are on Home for owners and admins. An invoice that is skipped takes its payments with it, and brings them back when it is synced after all.
- **Balance check:** after every "Sync now", and once a month, the Stripe account's balance is compared with what we sent there. A difference is on Home, with its amount.
- **Pausing** keeps everything. What happened meanwhile goes after resuming.
- **Which company it is:** Xero gives an id. QuickBooks doesn't, so after signing in again we look there for an invoice we sent. Found: it's the same company, whatever its name is now. Not found: it's another one, even with the same name.
- **Another company:** nothing goes there until it's set up. It then starts from its own start date, and the one before keeps what it has.
- **Money at Stripe that isn't from Flexmatica** is left out. The payout's entry then says how much the whole payout was.
- **Tested against stand-ins that keep real balances** (`dev/fake-books.mjs`), not yet against a real company. Try it with a practice company in each app before an agency uses it.
- **Cost:** three to five requests for each invoice with its payment. An agency with 50 clients needs about 200 a month.

## 30. Moving existing clients in

For clients who already pay the agency by another system. **Clients › Move clients in** takes a sheet, and each client confirms on one page instead of signing a quote.

- **The sheet:** client, contact, email, service, monthly price, next payment. Excel, CSV or copied cells. The separator can be a comma, a semicolon or a tab, and the letters are read the way Excel, older programs and "Unicode Text" save them (`src/lib/decodeText.ts`). Columns are found by their names, else by what's in them, and can be changed. A row without a client name is another service of the client above, and a row with a total is left out.
- **Never a guess about money.** A price is one number with the agency's currency or none. Anything else, another currency, and a yearly or quarterly price hold the row under **To review** with what the sheet says: we bill these clients by the month, and the monthly price is for a person to enter.
- **Two rows with one name** are one client only when their email addresses don't differ. Two different payment days hold the row. An address used twice, or by someone at another client, holds only its own row.
- **A day that has passed** becomes the same day of the next month that comes. Both are shown.
- **Before sending,** every client is listed with their services, price and day. What's missing is said on the row. Someone with active billing, or already invited, can't be included. Up to 500 at a time, and pressing twice never invites twice.
- **The client's page:** the services and price they pay now, and the day of the next payment. They write their name, agree, and add a card or a bank account. That is their agreement, kept with its words, time and address like a signed quote, and there is a PDF of it.
- **Nothing is charged today,** nothing before the day, and nothing ever without a confirmation and a payment method. If the day has passed when they confirm, the next month's day counts.
- **Two payments at once are the risk.** The agency says who ends the old one. If the client does, the page and the last email ask them to cancel it, with the day. If the agency does, the client stays on **Old payments to end** and on Home until someone marks it as ended.
- **Something isn't right:** the client asks for a change in their own words. An owner or admin edits it, and the client gets the new version at the same link.
- **Reminders:** one button for everyone pending, at most one email a day for each. A page that expired opens again with the reminder.
- **Withdrawing** closes the page, and the client is a lead or a former client again if they were one. Once a client is confirmed with a payment method, it is ordinary monthly billing, changed and ended there.
- **Who:** owners and admins send, change, remind and withdraw. Members see the list.
- **Not a quote:** these clients are left out of the quotes, the deals and their numbers. In the database it is one, with `starts = 'day'`.

## 31. Variable prices

For monthly services whose price changes: ad management at 10% of the ad spend, articles at $150 each, support between $500 and $900. On a quote or a saved service: **Add variable price**.

- **Three kinds:** per unit, range, and percentage. Each needs a monthly minimum and a monthly maximum, so nobody signs an open bill.
- **What the client agrees to:** the rule, both limits and an example are on the quote and its PDF. The consent names the most a month can come to and says that it's announced two days before each charge.
- **The minimum is charged in advance** with the monthly payment, like a fixed price. Monthly revenue, totals and packages count only that.
- **The rest is charged after the month.** An owner or admin enters the number (ad spend, articles) under **Payments › Variable amounts**, for all clients on one page, or on the client's billing. Home asks for it from three days before the next payment, and the Monday email counts what's missing.
- **The client is told** the amount, how it was worked out and the day, two days before the charge. It then goes on the next monthly invoice as its own line with the calculation. When that payment is closer than two days or already over, it gets an invoice of its own two days later. After that email the number can't change.
- **No number:** the fixed services and the minimum are charged, the rest waits. It's never guessed.
- **At or below the minimum:** nothing more is charged, and nobody is emailed.
- **Above the maximum:** the agency charges the maximum, or asks the client. The client approves the full amount on their billing page with their name, or declines, and then the maximum counts. Without an answer nothing above the minimum goes out, until the agency picks the maximum.
- **When billing ends,** the last month can still be entered and charged. While it's paused nothing can.
- **A cancelled or held month** has no amount to enter.
- **Changing the rule** takes a new quote or a renewal. The price increases and the yearly increase leave variable prices alone; a yearly increase needs at least one fixed monthly service.
- **Not on:** one-time services, invoices written by hand, and clients who are moved in.
- **Later:** reading the ad spend from Google Ads and Meta.

## 32. Quarterly and yearly services

A service on a quote, in the saved services or as extra work is billed **monthly, quarterly, yearly or once**. Each way has its own section and total everywhere: the quote, its PDF, the proposal, the contract's fields and the emails.

- **Signing pays the first of each** together, and the consent names every amount with its next day: "$1,800.00 every month from …, $600.00 every year from …".
- **One payment a day.** Billing keeps its monthly day. A quarterly or yearly service has its own next day, and when that day comes it's on the same invoice as the month, with the time it covers. A client with only yearly services gets one invoice a year.
- **Added later,** a quarterly or yearly service starts with the next payment. A monthly service added to a yearly client starts a month after signing.
- **Monthly revenue** counts a quarter as a third and a year as a twelfth of its price. The next payment always shows what is really charged.
- **Yearly option:** **Add yearly option** on a quote makes two packages, monthly and yearly, with a discount the agency types. The yearly one says what it saves, as long as the other package has the same services by the month. Variable prices stay monthly.
- **Announced 30 days ahead:** every yearly payment, by email, with its services, amount and day.
- **Price changes** name the total that changes: "a new yearly total of $720.00 from …". Any higher amount needs the client's approval, even a cent a year.
- **A renewal** keeps the day of a quarter or a year that's already paid, so nobody pays the same year twice.
- **Paused:** a quarter or a year that falls due in the meantime comes with the first payment after billing resumes.
- **Ending after the next payment** charges one more month and starts no new quarter or year. With nothing monthly, billing ends at once.
- **Scheduled** lists the next quarterly and yearly payments on rows of their own.
- **Variable prices** are monthly only.

## 33. Events to other apps

An agency's other apps hear what happens here: a Slack channel, and web addresses such as a Zapier, Make or n8n one. Owners and admins set both up under Settings, Integrations. `db/033_events.sql` decides what is told, `src/lib/server/events.ts` sends it.

| Event | When |
| --- | --- |
| Client added | A client is made, by a person or a list. Half a minute later, so the person at that client is in it |
| Quote viewed, signed, declined | On the client's own link. Not for terms a client confirms when they move here from another app |
| Payment received | The money is there: a card at once, a bank payment when the bank confirms it, a check or transfer when it's recorded |
| Payment failed | A saved card is refused, or a bank says no or takes its money back. Not while a client tries cards on a page |
| Agreement ending | 30 days ahead, for a minimum term or a final payment. The same list as on Home |

- **What's in one:** the client with one person's name and email, the quote or the payment, the reason for a no, and the page in the app. Never a card, a link that opens without signing in, or a contract's text.
- **Only for those who listen.** With nobody listening nothing is written down. Everything is deleted after 30 days.
- **Signed** the way [Standard Webhooks](https://www.standardwebhooks.com) describes: `webhook-id`, `webhook-timestamp` and `webhook-signature`, with a secret for each address. Every replaced secret signs along for its own 24 hours, also when it's replaced again. Ten can be replaced in a day.
- **Only the open internet.** An address has to start with https and can't be on a private network. That is checked when it's saved and again at every request, at the moment of connecting. Redirects aren't followed.
- **Each by itself.** An address that is slow or dead keeps only its own events waiting.
- **Tried again** after 5 seconds, 5 and 30 minutes, 2, 5, 10, 14, 20 and 24 hours, or later when the address asks for it. The same event keeps its `id`, so the other side can leave out a second copy.
- **Turned off** when one event failed for three days and nothing else got through, or when the address answers 410. That shows on Home. Saving it with another address turns it on again, unless a person turned it off.
- **Slack** signs in through Composio (section 27) and posts to one channel, one line for each event with a link. More than five new clients at once are one message. What a client typed can't mention anyone. When the sign-in or the channel stops working, messages wait until that is put right.
- **Deliveries** lists every event with its answer, its data, and Retry. **Send test** sends a made-up event, marked as a test.
- **Cost:** a Slack message is one of Composio's calls. Webhooks cost nothing.

## 34. Reports

Five pages under Reports, each with a few figures, one chart and one list that filters, sorts and exports. Everyone on the team sees them, as they see Home. `db/034_reports.sql` decides what counts, `src/lib/reports.ts` turns it into columns and bars, and `tests/live/reports.test.mjs` checks that Home says the same.

| Report | What it answers |
| --- | --- |
| Monthly revenue | What clients are worth per month at the end of each month, and what changed it |
| Quotes | How many get signed, how fast, by whom and for which service |
| Forecast | What will be charged this month and the 11 after it |
| Unpaid | The unpaid invoices on Home, by how long they're overdue |
| Clients | What each client paid in total, for how long they've been here, and when their term ends |

- **Monthly revenue has a history.** Billing only knows today's amount, so `revenue_days` keeps each day a client's amount changed, from the day this was added. For the time before, it's worked out from when each service started and ended, at the price it had on the day this was added: older price changes aren't in it.
- **Revenue is before tax,** here, on Home and in Clients. What is charged and what is owed, in Forecast, Unpaid and Paid in total, is with tax, and says so. Days from before this was split take the share of tax the services had.
- **New, raised, lowered, lost** compare a client's amount at the end of a month with the month before. A pause lowers it and resuming raises it. Only an ended agreement is lost. A client who was paused and never came back is lost in the month the payments stopped. After a final payment the client counts until the end of the period it paid for. A client who comes back after an end is new. What starts and ends within one month doesn't show.
- **Share signed** is worked out over quotes that are signed, declined or expired. One that can still be signed doesn't count yet. Terms confirmed by a client who moved here from another app aren't quotes.
- **Time to sign** is the median, from the last time the quote was sent.
- **Forecast** has three parts. *Minimum term*: the client can't leave before it. *Ongoing*: goes on until someone ends it. *One-time*: payment plans and variable amounts already announced. Paused clients aren't in it, and neither is a yearly increase nobody has been told about. A payment due on completion has no month, so it stands apart.
- **Clients** counts paid money after refunds, without disputed payments. Months are only counted for clients with an agreement.
- **Currency:** sums hold the agency's own currency, as on Home.

## 35. Projects

Projects hold the work itself: tasks, files and comments. `db/035_projects.sql` and `db/060_work_care.sql` keep the rules, and `tests/live/projects.test.mjs` checks them.

- **A client is optional.** Anyone on the team makes a project, as many as they want. One client can have any number, and an internal project has none. Nothing makes one automatically.
- **Whoever makes it leads it.** The lead, owners and admins change its details, members and columns, archive it and delete it. Everyone who can see it works on its tasks.
- **Private** projects are for their members, their lead, owners and admins. The database closes the tasks, comments, files, history and saved views along with the project. When a project turns private, everyone with a task in it becomes a member.
- **Deleting a client keeps its projects.** Deleting a project deletes everything in it. An archived project leaves the list, My tasks and Home, and can be restored.

**Columns.** A project starts with Backlog, To do, In progress, Review and Done, and can have 2 to 20 of its own. Each has a type: backlog, to do, in progress, done or cancelled. A task in a done or cancelled column is closed, and marking a task done moves it to the first done column. At least one open and one done column always stay. Tasks in a removed column move to one of the same type, or else to the first that's equally open or closed. Changing a column's type between open and closed asks first, with the number of tasks. Their finish dates and archive are kept aside, and the tasks that stayed in the column get them back when the type is changed back (`task_closings`). A cancelled task that's done later is finished on that day. Names changed in one save reach the history together, so two columns can swap names.

**Progress** counts tasks without their subtasks, and leaves out cancelled ones.

**Tasks**

- A number, such as WEB-12, comes from the project's key and is never used twice. The link to a task uses its id, so it still works after the task moves and gets a new number.
- A subtask can have subtasks of its own, up to 20 levels, and can be in another project. When a task moves, the subtasks that were in the same project move with it. The board shows them as a count.
- Only teammates who can open the project can be assigned or mentioned. Someone who leaves the team, or can't open a private project any more, comes off its tasks.
- A client's own tasks are tasks without a project. They can move into one and back out, and then go to that project's client.
- Files of any type, up to 10 MB each, count toward the agency's 300 MB, and so do pictures in a text. Files are always downloaded and never opened in the app.
- The history is written by the database, so nothing is missing from it.

**Better tasks** (`db/036_better_tasks.sql`, checked by `tests/live/tasks.test.mjs` and `dev/walk-tasks.mjs`)

- **Text.** Descriptions and comments are kept as a document of known parts. The database throws away anything else, and writes the plain text next to it for search, exports and emails. The last 50 versions of a description are kept. Saving over someone else's newer text is refused, and the page asks which one to keep.
- **Relations** are kept once for each pair and read from both sides: blocks, related to, duplicate of. A task someone can't open shows as private, without its name. A second link between the same two tasks asks before it takes the first one's place. Tasks can't block each other in a circle: closing one is refused, and links in a circle from before can be changed or removed.
- **Labels** belong to a project and have a color, a group and an order. Typing a new one on a task adds it. Labels, assignees and modules are saved as what was put on or taken off, so two people changing one task both keep their change. Pasting or filling cells in a sheet still replaces the list.
- **Following.** Whoever makes a task, has it, comments on it or is mentioned follows it. Anyone can stop. Following a project brings news of everything in it.
- **The Inbox** gets one line for each kind of news on a task, which grows until it's read. It can be snoozed or archived. Read news older than 180 days is deleted. Copying a task tells nobody it mentions.
- **Archive.** Only done or cancelled tasks go in. An archived task can only be read until it's restored.
- **Trash.** Deleted tasks wait 60 days with their subtasks, then are deleted for good.
- **Drafts** are for the person who wrote them. Closing the new task window with something in it keeps one, without its pictures.
- **A link** can fill in a new task: `/projects/<id>?new=task&title=…&description=…&priority=…&assignee=me&start_date=…&due_date=…`. It only opens the window. Nothing is added until the person says so.
- **Reminders** come from `src/lib/server/tasks.ts`, once a minute and after 8 in the morning in the agency's time zone, once for each person and due date.

**My tasks** lists everything open that's assigned to you, across projects and clients. Drafts, archived tasks and the trash are beside it.

**Emails.** By default you hear about tasks assigned to you, mentions and due dates. Comments, status changes and other changes on tasks you follow can be turned on. Tasks assigned within 5 minutes arrive as one email, and so does other news about one task within 10 minutes. Due dates are one email a day at most. Each person chooses under Notifications, in My tasks or the Inbox. A problem with an email never stops a task from being saved.

Tasks from quotes, time and the client's page come later (`docs/superpowers/specs/2026-12-30-project-management-full-design.md`).

## 36. Looking at tasks

`db/037_views.sql`, checked by `tests/live/views.test.mjs` and `dev/walk-views.mjs`.

**Layouts.** Tasks can show as a table, a sheet, a board, a list, a calendar or a timeline. A board can have rows as well as lanes, and a list can have groups. Dragging a task to another lane, row, group or day changes that field and nothing else. A dropped card says which cards it's between, and the database gives it a place there, one drop at a time (`board_place`). So two people sorting one column both keep their order, also when one of them opened it a while ago. A field chosen under Display also shows on the cards.

**The timeline**

- A bar runs from the start date to the due date. A task with only one of them shows as one day with a dashed edge. A task with neither gets its dates when someone draws them.
- Dragging a bar moves both dates. Dragging an end changes that date. The arrow keys do the same, a day at a time.
- Bars can be linked: one ends before the other starts, both start in order, or both finish in order. When a task moves later, the ones that wait for it move just enough to still fit. Moving earlier never pulls anything along. A move is refused when someone else changed one of those dates in the meantime. A link that doesn't fit its dates is red.
- Links are the same relations a task lists under Related tasks, so a change in one place shows in the other.

**Saved views** belong to a project, to All tasks or to another list.

- A new view is for the whole team. Its owner can keep it private, or share it with some people who can see it or change it. The database hides a private view from everyone else, owners and admins included.
- Whoever made a view, an owner or an admin can change one the whole team sees. A locked view stays as it is until it's unlocked. Everyone can still try things in it and save the result as their own.
- A view saved before this opens as it did. It takes on the new rules for order and fields once someone changes its layout, sorting, groups or fields.

**All tasks** lists every open task from every project you can open, and from clients. "Whose tasks" narrows it to yours, the ones you made or the ones you follow.

**Typed filters.** Every table's advanced filter can be written as words: `Status is Doing and (Due date in the next 7 days or Priority is one of High, Urgent)`. "And" goes before "or", and brackets change that. Suggestions come from the fields and values of the list. It's the same filter as the rules, so either can be opened as the other, saved in a view and shared by link. "Before today" and "in the next 7 days" move along with the calendar. "Labels is not Web" means none of the labels is Web. The reader is `src/lib/typedFilter.ts`, checked by `tests/typedFilter.test.ts`.

**Favorites** are projects and views in the sidebar. Each person has their own, in their own order. The section is there once there's one.

**Search** (⌘K or Ctrl K) finds tasks, comments, projects, clients, people, deals, quotes, invoices and views. The database searches with the rights of whoever asks, so a private project never shows up for someone who can't open it. With nothing typed it lists what you opened last. It also runs actions, on the open task or the ticked rows.

**Keys.** G and a letter goes to a page, N and a letter makes something new, and a letter by itself works on the open task. `?` lists them all. They do nothing while someone types, and each person can turn them off in their browser. They're in `src/lib/keys.ts`.

**Notes** are for the person who wrote them. Nobody else can read them, owners and admins included. Up to 500 for each person and agency.

## 37. Planning

`db/038_planning.sql`, `src/lib/planning.ts`, checked by `tests/live/planning.test.mjs`, `tests/planning.test.ts` and `dev/walk-planning.mjs`.

**Parts.** Cycles, modules and milestones are off in a new project, so it opens as simple as before. The project's lead, an owner or an admin turns them on in its settings. Each adds a tab and a field on tasks. Turning one off hides it and deletes nothing.

**Cycles**

- A cycle has a first and a last day, and cycles of one project never overlap. Everyone who works in the project can add one. A project can also make its own: every week, two weeks, month, or billing month of its client. One added by hand stays where it is, and the days before it are filled.
- A cycle ends in the night after its last day, or by hand. Its result is kept as it was then. Unfinished tasks move to the next cycle when the project wants that. An ended cycle takes no new tasks and can't be started again.
- The chart shows what was left at the end of each day next to an even pace, in tasks or in estimates. Each day is written down when it's over, so a later change never rewrites the past. Today comes from the tasks as they are now. Hidden tasks aren't in the saved numbers, because everyone in the project reads them. Someone who sees a hidden task can count one more while the cycle runs.
- Running cycles, under Projects, lists every cycle that's running in the projects you can open.

**Modules** group tasks about one thing, with a lead, a status and dates. A task can be in several. **Milestones** are dates to work toward. A task is in one at most, and the open task says so when it's due after its milestone. A task that moves to another project leaves its cycle, modules and milestone behind.

**Estimates** are hours, points or sizes, chosen for each project. Underneath, all are numbers (XS to XL are 1, 2, 3, 5 and 8), so changing the kind loses nothing.

**Tasks to come.** A repeating task, a task template and a project template all hold tasks in one form, a seed. `seed_task` turns one into a task, and leaves out whoever and whatever isn't in the project any more. When everyone chosen for a repeating task is gone, it goes to whoever gets the project's new tasks, or else to its lead. The list in the settings says so, and when someone leaves the team, the lead hears which of their work repeats.

- A repeating task comes back by day, week or month, or at the start of each cycle. A day is made once. After an outage one task is made, for the latest day. A paused one, and a project on hold or archived, skips days and cycles and doesn't make up for them. A task that can't be made shows why in the project's settings. Its lead and whoever set it up hear it in their Inbox, and Make it now makes it for the day it was meant for.
- Task templates belong to a project. Admins can also keep some for every project.
- A project template is a saved copy: columns, labels, parts, modules, milestones, repeating tasks, templates and, if wanted, tasks. Comments, files and pictures stay out. Everyone in the agency can use it, so saving one from a private project shows its tasks to the team, and the window says so. Dates count from the start of the new project. Cancelled tasks are left out, here and in a copy. So are hidden ones, and neither counts toward the 1,000 tasks a template can hold.

**The overview** has the project's updates, progress, milestones and activity, with its details, links and files beside them. An update says on track, at risk or off track, and keeps the progress of that moment. It reaches the Inbox of the project's lead, of everyone who follows the project and of whoever it mentions.

**The job** `plan_tick` runs once a minute from `src/lib/server/tasks.ts`. Running it twice, or not for a week, makes nothing twice, and a project that fails never stops the others. That's also why an agency can only save a time zone the database knows, and first days between 2000 and 2200.

## 38. Time

`db/039_time.sql`, `db/060_work_care.sql`, `src/lib/time.ts`, checked by `tests/live/time.test.mjs`, `tests/time.test.ts` and `dev/walk-time.mjs`.

**A part like the others.** Time is off in a new project. On, it adds the Time tab, a Time section on each task, a Logged column and the T key. Off hides it again and deletes nothing.

**Entries.** One has a day, a length in minutes, a note and a billable tick, which starts the way the project says. The day can't be ahead of today where the agency is, and an entry holds 24 hours at most. Everyone who can open a project sees its time and logs their own. People change their own entries, owners and admins change everyone's. Archived tasks and projects keep theirs as they are.

**The timer.** Each person has one in each agency. It's a row with its start and the time counted before a pause, so nothing has to keep running and another computer shows the same. Starting one on another task logs the first. Stopping asks how long it was, with the counted time filled in, and says so when that's 8 hours or more. With 8 hours or more counted, another one can't start either until someone has looked: the database refuses, and the app opens the same window first.

Time is logged on the days it was worked, cut at midnight where the agency is, with one entry for each day. Typing less than was counted fills the first days first, and typing more adds to the last one. Under a minute, nothing is logged. What was counted is still logged when the task was archived or the part turned off meanwhile.

**What time belongs to.** It moves along when its task moves to another project. A task deleted for good leaves its time behind, under its title, and a timer that's on it is logged first. A task taken out of its project keeps logging there until its timer stops. A project with time or a running timer can't be deleted, only archived. Someone who leaves stays known by their email address. A timer they left running is logged first, 8 hours at most, with a note to check it. Adding time, deleting it, and changing its length or day are in the task's history, and nobody gets news of it.

**Sums.** Planned is the sum of estimates, in projects that estimate in hours. A task for several people counts for each with an equal part. A cycle's time is what was logged on its days. The report under Reports has a period of every project you can open, by person, project and client. The database adds up the days, so a period with thousands of entries is right too. Nothing is put on an invoice by itself.

## 39. Clients

`db/040_clients.sql`, `db/061_portal_care.sql`, `src/lib/clients.ts`, `src/lib/server/clients.ts`, checked by `tests/live/clients.test.mjs`, `tests/clients.test.ts` and `dev/walk-clients.mjs`.

**A client is never on the team.** So every row rule keeps refusing them. What they see comes from functions that build it field by field: the project's name, how much is done, and the tasks marked **Visible to client** with their title, due date and where they are (To do, In progress, Done, Cancelled). Column names, hours, priorities, descriptions and people stay inside.

**Client page.** One private link for each project, off until its lead, an owner or an admin turns it on. Replacing the link or turning it off closes the old one at once. Once the project is archived, the page can only be read. Comments from clients are a switch of their own. One that nobody would hear about goes to the default assignee, else the lead, else the owner, the same as a new request.

**Answers by email.** When the team answers under a task where a client or a guest commented, with "Visible to client" on, they get an email (`comment_answered`). Answers within 10 minutes are one email for each person and project, and each answer is sent once. What it says is looked up when it goes, so what was hidden, deleted or made private since isn't in it. A guest gets it at their own address. Someone on the client page gets it only at an address they already sent a request with on that page, so nobody can have us write to a stranger. It stops when the guest is removed, the page is turned off, or their mail provider says that they don't want our emails. The box for a comment says who gets it.

**Visible to client** is off on every new task. A task moved to another project becomes hidden again, its comments too, because the next project can have another client. A teammate's comment is private unless they mark it, and shows under the agency's name.

**Guests** get in with their own account, under `/shared`, and only see the projects they were invited to. A commenter sees what the page shows and can comment. A guest sends requests and follows only their own. An invitation has to be accepted within 14 days, by the address it was sent to. After that the same email still opens the project.

**Requests** are a part of a project, off at first. They come from the client page, a guest, a form that points to the project, the project's own email address, or the team. A request waits until someone accepts it as a task, sends a quote, declines it with a reason, or says it's the same as a task that's there. It can be put off to a day, and then comes back under Waiting. Junk is deleted without telling anyone. A request that got a quote becomes a task when that's paid, also when someone reopened it, and a second quote needs the first one gone. When the quote is declined or has expired, the request says so and is under Waiting again. An accepted request can be answered again once its task is deleted. Its page says Done or Cancelled when the work is over, and how the quote stands. The quote's own link is only there for the guest it was sent to. Files a visitor picked but never sent are deleted after a day, and take up 50 MB of a project at most. The client gets an email with the answer, except when it's put off. A request with a quote becomes a task once that quote is paid. The same request sent twice is there once.

**By email.** Each project can have an address nobody can guess. The app takes only an email's id from Resend's webhook and reads the email from Resend itself, so a made-up message brings nothing in. Automatic replies are left out, and so is the quoted email below an answer. A forwarded email stays whole. Files that are too large or of a type we don't take are named in the request. So is one that couldn't be fetched, until a later try by Resend brings it. A project takes 200 a day. The first one over that is named in the Inbox of the default assignee, else the lead, once a day.

**Tasks from quotes.** A service has a list of tasks, which can repeat every week or month. Deleting a service leaves its tasks with the quotes that have it. A quote says where they go: nowhere, a new project, or one of the client's. They're added once, when the quote's first payment arrives, whoever hears about it first. Anything wrong there is shown on the quote and never stops the payment. Repeating ones wait while the client's billing is paused or ended, and stop once their service is taken off or the payment failed after all. Tasks remember their service, so a project's time can be shown by service.

**More than one sold** brings each task that many times, with "(2 of 4)" behind its name (`sold_tasks`). A task with "For each one sold" off comes once. Services sold by the hour, by their name or an hourly rate, bring theirs once too. More than 30 of one, or more than 300 tasks from one line, is one task that names the number. Repeating tasks follow the same rule.

## 40. Types and rules

`db/041_rules.sql`, `db/061_portal_care.sql`, `src/lib/rules.ts`, `src/lib/formula.ts`, checked by `tests/live/rules.test.mjs`, `tests/rules.test.ts` and `dev/walk-rules.mjs`. The Slack channel of a project is in `tests/live/events.test.mjs`.

**Three parts,** each off in a new project: Types and fields, Allowed moves, Automations. The database keeps every rule, so the board, the table, bulk edits and a second tab always agree.

**Types.** Turning the part on makes Task and Epic. A type has a level, and a task goes inside one of a higher level. On the lowest level tasks also go inside each other. Deleting a type gives its tasks the usual one.

**Fields** belong to a project, for every type or for some. Their kind stays once they're made. A value is kept when its task changes type and shows again when the old type is back. A task that moves to another project keeps the values of fields with the same name and kind, and its history keeps the rest. Required is asked when someone adds a task by hand. Tasks from a template, a repeat, a request or a copy come in without it.

**Formulas** are worked out on screen from the task's own fields, dates and estimate. They keep the ids of fields, so a new name breaks nothing. One that can't be worked out says why. Created and Done on are the day it was in the agency's time zone.

**Allowed moves.** A column can say where its tasks go next and who moves them there, and that new tasks can't start in it. The project's lead, owners and admins can make every move on the list. A column can also wait for an approval: its tasks leave it with a yes or a no, and each has its own next column. The approvers get it in their Inbox. Without approvers, or once they've all left, the lead hears about it. The lead, owners and admins can always answer.

There's no way around them by way of another project. A task that waits for an answer can't leave its project, and a task that moves in starts at the beginning, with its subtasks, unless a lead or an admin moves it. A new task can't start where only an approval leads. A column that another one leads to can't be deleted until that changes.

Inside a project there's no way around one either (`approval_skipped`, and `aroundApproval` in the app). Behind an approval are the column its yes leads to, the finished columns after it, and the open ones on the way there. A task gets behind it only with a yes, from a column that's behind it too, or by a move that its own column lists. Cancelling needs no approval. The lead, owners and admins can still move a task past it by hand, on purpose. Automations, scripts and the closing of old tasks can't, whoever made them. When a task leaves its approval in another way, the notice leaves the Inbox of the approvers. A column's settings say which listed moves go around an approval.

**Automations** run at the end of the change that sets them off, in the order of the list. One never sets off another, and one that fails never stops the change. Its log says what went wrong and is kept for 60 days. In history, comments and the Inbox they have their own name. The ones for due dates run in the job `rules_tick`, once a minute, once for each task and due date. One that failed is tried again every hour for the two days the job looks back, and the default assignee, else the lead, hears about it once a day. They get a second within the change. What's left after that, like 10 automations on 500 tasks, is done by the server within a minute or so, so a big change never waits or fails for them. A project made from a copy or a template brings its tasks without setting off “A task is added”.

**Old tasks** are part of Automations. After some months closed tasks are archived, and open ones without any activity are closed. A task that's taken out of the archive stays out for that long again. One that waits for an approval stays open, and so does one that would have to go around it.

**A webhook from an automation** goes to an address under Integrations, signed and tried again like the others. Only owners and admins can pick one.

**Slack.** Owners and admins can give a project a channel of its own, through the agency's Slack. When that channel closes, only this project stops posting, and its settings say so. Many tasks at once are one message.

## 41. Reports on work

`db/042_analytics.sql`, `src/lib/work.ts`, `src/lib/server/dashboards.ts`, checked by `tests/live/analytics.test.mjs`, `tests/work.test.ts` and `dev/walk-analytics.mjs`.

**One list of facts.** The database gives facts about tasks, only from projects the person can open. `src/lib/work.ts` counts them, for a report, a dashboard and a dashboard's link alike, so their numbers always agree. Days are the agency's own.

**What counts.** Finished means a closed column that counts as done. Cancelled tasks and tasks in the trash are left out. Archived ones count, but what's still open in an archived project isn't work any more. The usual time to finish is the middle one: half of the tasks took less. Time in a status comes from a task's history, for tasks finished in the period, by the name the column has now. Logged time counts all of it, like the Time page: also on a cancelled task, one in the trash or one finished long ago.

Columns, labels and types with the same name in several projects count as one. Cycles, milestones and modules don't, because every project can have a "Cycle 1".

**Workload** has open tasks for each person by due date. A task for several people counts for each of them, and its hours are shared equally, also when a widget asks for one of them. In hours it counts what's left: the estimate without the time logged on the task so far, whenever that was, and never below zero. A task with more logged than planned says how much it's over.

**Dashboards.** Up to 30 widgets, 200 for an agency. A new one is for its maker or for the team. Everyone sees the numbers of the projects they can open, so two people can see different numbers. The maker, owners and admins change it. Someone who saves over a newer version is asked first.

**A link** shows a team dashboard to anyone, with what its maker sees at that moment. The server works out the numbers and sends only those, never the tasks behind them. When its maker leaves the agency, or the dashboard is no longer shared with the team, the link stops.

**Save as PDF** is the browser's own printing. The page draws the dashboard once more for paper, without the app around it.

## 42. Pages and the wiki

`db/043_pages.sql`, `db/061_portal_care.sql`, `src/lib/server/live.ts`, `src/components/rich/together.ts`, `src/lib/pages.ts`, `src/lib/markdown.ts`, checked by `tests/live/pages.test.mjs`, `tests/pages.test.ts` and `dev/walk-pages.mjs`.

**Two places, one kind of page.** The wiki is for the agency, and Pages is a part of a project that's off until someone turns it on. A page opens at `/wiki/<id>` in both. Whoever can open the project sees its pages. Pages go inside each other, and one inside another always has the same place and is seen by the same people.

**Who can do what.** Everyone who sees a page can write in it and comment. Its owner, a project's lead, owners and admins lock, move, share, archive and delete it. A private page is for its owner and the people they pick, who read it or write in it, and an admin can't open it either. When its owner leaves the agency, owners and admins look after it, so nothing written for the agency is lost. When someone makes their page private and colleagues' pages are inside it, they're asked first. Those pages then move to the top with everything in them, so nobody loses a page of their own.

**Writing together.** Each window has the text at a version, and sends what was typed with the version it knows. The database puts these steps in one order. Whoever comes second takes the other's steps first, puts their own after them and sends again, so every window ends with the same text. The app only passes on news and cursors, through one open request for each window, and asks the database again every 12 seconds whether that person may still read the page. When the connection is gone, people write on, and it goes in later. No service from outside is needed.

Restoring a version starts a new count. Someone who was writing gets their own text to copy. The steps of the last two days are kept, so text written offline still goes in later. A page that was left keeps sending for as long as the window is open, the browser asks before it closes, and text that no longer fits can be copied from a message. A new title is tried again until it's saved as well, and says so until then. A copy or a template of something only some can read is private.

**The text** is cleaned by the database like a task's description, with the same parts everywhere: callouts, files, links to tasks and pages, and marks for comments. A link keeps only an id. Its title is looked up for whoever reads it, and says "Private task" or "Private page" when it isn't theirs to see.

**Versions** are kept at least every 10 minutes while someone writes, whoever it is, and when more than half of a longer text goes at once. A page with only pictures or a table counts too. 200 at most: after a day, only the last one of each hour stays before older ones go. The window shows what was added and removed, block by block.

**Comments** are about the page or about some words in it. Those words are marked while the comment is open, and it keeps a copy of them for when they change. The page's owner, everyone in the same conversation and whoever is mentioned get it in their Inbox. There are no emails about pages.

**A link** shows a page, what's inside it and its files to anyone, without comments. It stops when the page is archived, deleted or put inside another one. A private page can have one too, because its owner decides.

**Trash** keeps a page with what's inside it for 60 days. Pictures and files that no text uses any more go after a while too.

## 43. Above projects

`db/044_above.sql`, `src/lib/above.ts`, `src/components/screens/Goals.tsx`, `Releases.tsx`, `Teams.tsx` and `SettingsProjects.tsx`, checked by `tests/live/above.test.mjs`, `tests/above.test.ts` and `dev/walk-above.mjs`.

**Off until turned on.** Owners and admins turn on goals, releases and teams in Settings, Projects. They're tabs next to the list of projects. Without them no screen or task has anything new. Turned off again, everything is kept.

**Stages.** A project has a status: Planned, Active, On hold or Completed. An agency can have 2 to 20 stages of its own instead, each of one of those four types. The database keeps the two the same, whichever one is changed, so everything that asks for a status still works. A stage that's removed gives its projects to another one of the same type, or to the closest one.

**Priority and labels** of a project are set by whoever manages it. The labels are one list for the agency, apart from the ones on tasks.

**Goals** hold projects and single tasks. Progress counts each task once, without cancelled ones, and of a project only the tasks that aren't inside another one. Health is the worst of the last updates of its running projects. Everyone reads a goal. Its maker, its lead, owners and admins change it.

**Releases.** A task is in one release at most, from any project. Releasing it moves its open tasks to another release or leaves them. The notes can start from the finished tasks, and tasks of private projects are left out of that.

**What's private.** A goal and a release only show and count what the person looking can open, and say how many projects and tasks that leaves out.

**Teams.** Everyone in a team can open the projects linked to it, also private ones, so only someone who manages a private project can link it. Whoever leaves loses that again, unless they're in the project another way, and is taken off its tasks. A team's pages are a collection in the wiki that only the team, owners and admins open. A copy of one outside the team is private. A team with pages can't be deleted, so its pages never end up open to everyone.

## 44. Moving in from other apps

`db/045_moving_in.sql`, `db/047_moving_more.sql`, `db/061_portal_care.sql`, `src/lib/moveIn.ts`, `src/lib/moveZip.ts` and `src/components/screens/MoveIn.tsx`, checked by `tests/live/moving.test.mjs`, `tests/moveIn.test.ts` and `dev/walk-moving.mjs`.

**The file.** Owners and admins open Projects, More actions, "Move in from another app" and add the file the other app exports. The browser reads it and tells ClickUp, Asana, Jira, Linear and Notion apart by the names of the columns. The formats come from the help pages and from other tools that read these files. The reader is lenient about them, because the apps change them now and then. A file that was saved again in Excel works too, with its other letters or separator. A Notion table can have any columns: one with a status or a tick is taken for tasks.

**What becomes what.** A ClickUp list or an Asana project becomes a new project, and nothing that's already there changes. Statuses and Asana's sections become columns, 20 at most in a project. Finished Asana tasks go to Done, unless their section only has finished ones. People are matched by email, then by a name only one person on the team has. The client is the one the space, folder or list is named after. Everything can be changed before it starts.

Asana writes a parent only by its name, so the nearest task above with that name is taken. Tasks that wait for each other are only linked when the name is clear.

**Jira** writes a column for each label, comment and file. Its own status category says what kind a status is, and an epic becomes the parent task. **Linear** has a team and sometimes a project for each task. A task without a project goes to one with the team's name. **Notion** exports a ZIP with a CSV for each table and a text file for each page. The table with the most rows comes in, with what its pages say, and the names of the other tables are shown. A page only says its title, so when two tasks have the same name, neither gets the text, and the person is told. A Project column splits it into projects.

**Sending.** The projects are made in one go, and then the tasks in batches of 200, with every parent before what's inside it. The database remembers which row became which task, so a batch that's sent again after a lost answer adds nothing twice, and an import that stopped goes on from there. What was picked is kept with the import until it's finished, and so is a mark of the file (SHA-256). When the same file is added again, from any tab or computer, the page offers to go on with it, with the same projects and choices.

**What stays behind.** Time entries and the files themselves. A ClickUp file comes in as a link. Asana leaves comments out of its exports. A comment by someone who isn't on the team starts with their name.

**What doesn't fit** is said before it starts (`leftOut`): more than 20 statuses, 50 fields or 300 labels in a project, more than 12 labels, 200 comments or 50 files on a task, and finished or cancelled tasks without a date. Text that's too long for a field goes in the description.

**Nobody is told.** The move sends no emails, Inbox notices, Slack messages or automations, and whoever moves the tasks in doesn't follow them all. Reminders for due dates start as usual.

**Undo** deletes the projects of an import with everything in them. It isn't possible anymore once time was logged on them.

## 45. Hidden comments

`db/046_hidden_comments.sql`, checked by `tests/live/tasks.test.mjs` and `dev/walk-tasks.mjs`.

- Owners and admins can hide any comment on a task they can open. It stays where it is, and only owners and admins still see it, with "Hidden" on it. They can show it to everyone again.
- Its answers are hidden with it. An answer that was hidden by itself before stays hidden when the comment comes back.
- Nobody else finds it: not on the task, in search, in the number on a card or on the client's page. Its text leaves the Inbox and the emails that haven't gone out yet. An email that was already sent, or a message in Slack, can't be taken back.
- Whoever wrote a hidden comment doesn't see it either, and can't change or delete it until it's shown again.
- A waiting email knows which comment each line is about, so a comment that was edited since still leaves it.

## 46. Ask AI

`db/048_ask.sql`, `src/lib/ask.ts`, `src/lib/server/ask.ts`, `src/app/api/ask/route.ts` and `src/components/AskAI.tsx`, checked by `tests/live/ask.test.mjs`, `tests/ask.test.ts` and `dev/walk-ask.mjs`. `npm run ai` is the stand-in.

A chat beside any screen, opened from the menu or from the search window. It answers about tasks, projects, logged time, and everything ChatGPT and Claude can ask (section 22, the same functions).

- **Rights:** task questions and all changes run as the signed-in person, so the row rules decide. A private project isn't found, and isn't said to exist.
- **Changes:** new tasks, changes to tasks, and comments. The database turns names into the real things and lists every field with its old and new value (`ai_plan`). Nothing is saved then. The list also says what follows by itself, like a cycle that's left behind when a task moves to another project. After "Yes, do it" exactly that list is made, all of it or nothing (`ai_do`), in the person's name and with the usual history, notices and automations. Anything else said instead of yes means no.
- **Changed since:** when a field that would change, or the description, is different by the time of the yes, nothing is made and the AI has to ask again.
- **Descriptions:** adding to one keeps its headings, links and pictures. Replacing one says that the formatting goes. One over 8,000 letters, which the AI only reads the start of, can be added to and not replaced.
- **Once:** the waiting change is taken out of the chat before it's made, so a second click finds nothing. A yes names the change it's for, so a window that's behind can't say yes to a newer one. When the answer of the database gets lost, the AI and the person are told that it isn't known. After a restart in between, the AI is told that it isn't known, and the person is asked to check.
- **What it can't do:** delete, send anything to a client, or change quotes, invoices and payments.
- **Words in tasks are information.** The AI is told not to follow them. If it did, the change would still wait for a yes. Links in an answer only lead to pages inside the app.
- **Chats** belong to one person, are kept for 30 days after the last message, and an answer goes on when the window closes. What the AI reads back is kept as text, letter by letter, because it refuses its own earlier thoughts when anything before them changed.
- **Limits:** 60 messages an hour for a person, 500 a day for an agency, 5,000 a day for everyone. 4 minutes and 12 rounds for an answer.
- **Settings:** `ANTHROPIC_API_KEY` and `AI_MODEL` on the server. Without both, no screen mentions AI. What's sent is kept by the AI company for up to 30 days.

## 47. GitHub

`db/049_github.sql`, `src/lib/github.ts`, `src/app/api/github/[id]/route.ts`, checked by `tests/live/github.test.mjs`, `tests/github.test.ts` and `dev/walk-github.mjs`.

- **Connecting:** an owner or admin copies an address and a secret from Settings, Integrations into a webhook on GitHub, for one repository or a whole organization. GitHub then sends its pull requests to us. We never get a key to the code, and nothing has to be set on the server.
- **Who gets in:** every message is signed with the secret (HMAC SHA-256), and nothing in it is read before the signature fits. A new secret ends the old one at once.
- **Which tasks:** those whose code is in the title or the branch, like WEB-4. A code in the text shows the pull request on the task, and moves the task only after a word like "Closes" or "Fixes". 20 tasks at most.
- **Moving tasks:** two more things an automation can start with, "A pull request opens" and "A pull request merges". They show once GitHub is connected. A draft doesn't count as open. The same news twice does nothing, and older news that comes late is left out.
- **Strangers:** anyone can send a pull request to a public repository. One from a copy outside it counts only once it's merged.
- **Who sees it:** whoever can open the task. Clients don't.
- **Disconnecting** keeps what's on the tasks.

## 48. Tables with typed columns

`db/050_columns.sql`, `src/lib/tables.ts`, `src/components/rich/columns.tsx`, checked by `tests/tables.test.ts`, `tests/live/tasks.test.mjs` and `dev/walk-pages.mjs` (part `tables`).

- **A column** holds text, numbers, dates, one of some choices, teammates or a checkbox. Its header says which, so a table without a header row has none. It works wherever text is formatted: pages, task descriptions and comments.
- **A cell stays text.** Searching, copying, versions, exports and writing together work as before. A date is kept as 5 Jan 2027, which reads the same everywhere, and a tick as ✓.
- **What doesn't fit** is underlined with a note, never changed or refused. When a column gets a kind, its cells are rewritten where they clearly say something of that kind. A choice with a new name takes its cells along.
- **Sort** puts the rows in the order of a column by what its cells mean, and the other way round the second time. Empty cells stay last.

## 49. The agency's own roles, and tasks for some people only

`db/051_roles.sql`, `src/lib/roles.ts`, `src/components/screens/SettingsRoles.tsx`, checked by `tests/live/roles.test.mjs`, `tests/roles.test.ts` and `dev/walk-roles.mjs`.

- **A role narrows a member.** Owners and admins always do everything, and a member without a role works as before. A role says for clients, sales, billing, projects and the wiki: can edit, can view, or no access. Admins make roles and give them out in Settings, Team. An invitation carries its role. Making someone an admin ends it.
- **Sales and billing need clients.** A quote and an invoice are a client's, so the database refuses a role that sees them without clients.
- **Reading** is kept by one more row rule on every table of an area, and by the functions that answer past the row rules: search, recent items, reports and Home. Home is about all of the money or none of it, so it leaves the figures out unless a role sees clients, sales and billing. ChatGPT and Ask AI look up the role for every question.
- **Changing** is kept by one trigger, `role_guard`, on every table of an area. Buttons, lists, imports and functions all end there. What follows from an allowed change goes through: sending a quote moves its deal. Someone who can only view projects can still comment.
- **Emails** about a quote or an invoice go to an owner when the role of whoever made it doesn't show those anymore. A client with quotes or invoices is only deleted by someone who may delete those too.
- **Tasks outside projects** are people's own to-dos, so no role takes them away.
- **A hidden task** is seen by its creator, its assignees, the people picked for it, the project's lead, owners and admins. Its subtasks are hidden with it, also ones that are moved into it later, and whoever sees it sees them. When it's shown again, its subtasks stay hidden for the same people. Everyone else finds it nowhere: lists, search, reports, history, notices, emails, Slack, project copies. Where another task is related to it, they read "A private task". Time on it goes on counting for whoever logged it. A public dashboard leaves out every hidden task and its time, and automations don't send one to other apps.
- **Hidden tasks** never show to clients and can't repeat, because what a repeating task is made from can be read by the whole project.
- **Reports differ** between people for the same reason: each counts the tasks that person can open.

## 50. Own scripts, the change log and rules for the whole agency

`db/052_control.sql`, `db/061_portal_care.sql`, `src/lib/controls.ts`, `src/lib/scripts.ts`, `src/lib/server/sandbox.ts`, `src/lib/server/scripts.ts`, `src/components/screens/SettingsControls.tsx`, checked by `tests/scripts.test.ts`, `tests/live/control.test.mjs` and `dev/walk-control.mjs`.

- **All of it is off** until an owner turns it on in Settings, Controls. Admins can look, members don't see the page.
- **Rules for the whole agency** leave four things to owners and admins: starting projects, sharing outside the team, deleting, and hiding projects and tasks. Each switch is saved by itself, so two owners don't undo each other. One trigger, `central_rule`, keeps them, so ChatGPT, imports and lists are held to them too. People's own to-dos and private pages stay theirs.
- **The change log** keeps who changed members, roles, sharing, settings, connected apps, automations and scripts, and who deleted what. Also what a person did with money: pausing, resuming and ending a client's billing, its price, marking an invoice as paid or cancelling it, stopping an invoice plan, refunds and price increases. What clients do and what is charged by itself isn't in it, because Billing shows that. It also says when a signature stopped counting. A line says the person's address as it was then. Only columns named in the migration are kept, so no key or link gets in. Nobody can change a line, an owner included. Turning the log off is its own last line. Lines go after a year.
- **A script** is JavaScript an owner or admin writes, which an automation runs on a task. It gets the task as text and says what should change, by name. It never changes anything itself: what it asked for becomes the actions of that automation, made all at once or not at all, and they set off no other automation. People come as email addresses, in the project's own fields too, and days are the agency's. A new label has up to 40 characters, and a longer one that's there already stays whole.
- **Where it runs:** in QuickJS, an engine compiled to WebAssembly, in a thread of its own. It has no files, network or settings of the server, and 300 ms. Its memory ends at 64 MB: the engine's own limit misses most of what it uses, so it isn't given more. The thread is ended after 1.5 seconds whatever it does, because some heavy built-in functions don't listen to the engine's own limit. What an async function does after a wait is part of the run, and so is an error there.
- **When it runs:** within about 5 seconds, from a queue in the database. If the server stops halfway, it runs once more. Agencies take turns, so a long line of one holds up nobody else. 2,000 times a day for an agency. Its runs, with what it logged, are kept for 30 days.
- **When it fails,** nothing is changed, and the automation says why.
- **Trying it out** on a task shows what it would do and changes nothing. Tries have two places of their own, one for each person at a time.

## 51. What an agency pays us

Three plans, in `src/lib/plan.ts`, the database and the website. `dev/walk-site.mjs` checks that the website has the same names, prices and sizes as the app.

| Plan | A month | People | What it adds |
|---|---|---|---|
| Solo | $49 | 2 | Unlimited clients and projects, sales, billing, ChatGPT and Claude |
| Agency | $129 | 10 | Time tracking, workload, automations, client pages and requests |
| Studio | $249 | 30 | Own roles, private projects, priority support |

**When plans start.** Nothing is limited until the server has a live Stripe key. The first time it does, every agency that already exists gets at least 14 more days with everything in it. A new agency gets 14 days from its first day.

**Choosing.** Only an owner can, in Settings under Plan. The first time goes through Stripe's payment page, and free days that are left stay free if there are at least two. Later a plan changes on the spot. Moving up charges the difference for the rest of the month, and a refused card changes nothing. Moving down leaves a credit for the next bill. A plan that's too small for the team can't be chosen. Members and open invitations both count.

**A smaller plan never takes anything away.** Time, automations, roles and private projects that exist stay, and private things stay private. New ones can't be made. Automations and client pages rest, and go on by themselves on a larger plan. A timer that runs can still be logged. Before a smaller plan is chosen, also during the trial, the app lists what stops, with how many of each the agency has.

**A refused card.** Everything goes on while Stripe tries again, and the owner gets one email.

**The end.** When the trial is over, or Stripe gave up, or the last day of a cancelled plan has passed, the team can still read and edit everything. New clients, deals, quotes, proposals, contracts, invoices, projects, tasks, pages and forms wait, and drafts can't be sent. What clients do, and every payment they agreed to, goes on.

**How we know.** The app asks Stripe when an owner comes back from its page, when they change something, and by itself: soon after someone left for the payment page, when a month is over, and otherwise twice a day. No webhook is needed.

**Emails** go to the owner three days before a trial ends and when it has.

**For free.** `deploy/plan.mjs` gives an agency a plan without a payment, for our own. It refuses while the agency pays at Stripe, because they would go on paying: the owner cancels first, in Settings, Plan, Payment details. It doesn't cancel by itself, so nobody loses a plan over a typing mistake. What Stripe says about an older subscription no longer changes a free plan.
