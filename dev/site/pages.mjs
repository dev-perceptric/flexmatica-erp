// The website's own pages: what each one says and shows. Every claim follows docs/logic.md. dev/build-site.mjs writes them.
import { facts, grid, phone, row, rows, sched, slip, table, win } from "./parts.mjs";

export const PAGES = [
  {
    slug: "proposal-software", title: "Proposal software for agencies | Flexmatica",
    desc: "Turn your call notes into a branded proposal. Your client reads it, signs the contract and pays from one private link.",
    h: ["Proposal software", "for agencies"],
    p: "Turn the notes from your sales call into a proposal your client can read, sign and pay for in one place. You start from a template, and AI writes the first draft for this client.",
    art: win("build", "AI writing the slides of a proposal for Northwind Dental", "fit"),
    body: () => facts(["slides", "Templates for your type of agency"], ["sign", "Contract and signature included"], ["card", "First payment on the same link"], ["bell", "Reminders sent for you"])
      + rows(
        row(["A first draft", "from your own notes"], ["Type or paste your call notes, pick the services and choose a template. The draft uses those notes, what you already know about the client and the front page of their website, so it reads like it was written for them.", "You stay in charge of the words. You can ask for changes in plain English, undo them, or write the whole proposal by hand."],
          slip("Draft ready", "SEO proposal for Northwind Dental", "From your call notes", [["Client goals", "Included"], ["Services and prices", "From your quote"], ["Timeline", "Included"], ["Past results", "For you to add"]]),
          { list: ["Results, quotes and people that aren't in your notes are taken out", "You get a list of amounts to double-check before sending"] }),
        row(["Let clients choose", "a package"], ["Some clients want the basics, and others want everything. You can put two to four packages side by side, recommend one of them and add optional extras.", "The total updates as your client chooses, and they sign for exactly what they picked."],
          win("app/packages", "A client's quote with Basic, Standard and Premium packages side by side", "fit"), { flip: true }))
      + sched(["Follow-ups", "that go out by themselves"], ["It's easy to forget a follow-up in a busy week. Flexmatica sends up to three polite reminders and stops as soon as your client signs or says no.", "Prefer to write your own? You can turn the reminders off."],
        [["After 3 days", "Not opened yet", "A friendly nudge with the link, in case the first email got buried."], ["3 days later", "Opened, not signed", "A short note that the proposal is ready whenever they are."], ["The day before", "About to expire", "A last reminder, so the date doesn't catch them by surprise."]])
      + grid(["Made to look", "like your agency"], [["look", "Your brand, picked up for you", "Enter your website and Flexmatica finds your logo, colors and fonts. You can change anything that isn't right."], ["page", "Three styles", "Choose Modern, Bold or Editorial once, and your proposals and contracts will always match."], ["up", "Columns from your numbers", "Show past results as a simple chart. An empty slide never reaches your client."], ["eye", "See when it's opened", "You'll know when your client has looked at the proposal, which makes it easier to time a call."], ["people", "Two people can sign", "If a partner has to agree too, each of them gets their own link."], ["file", "A PDF when they ask", "Clients can download the slides and the quote to share inside their company."]]),
    next: ["/electronic-signatures", "/recurring-billing", "/client-management"],
    faq: [["Does AI send anything to my client?", "No. It only writes the draft. You read it, change what you like and press Send yourself."], ["How many AI drafts can I make?", "Each agency can make 30 a day and 100 in 30 days. Writing proposals by hand has no limit."], ["Can I change a proposal after sending it?", "Yes. Your client keeps the same link and sees the new version once you send it again. If they were halfway through signing, they're asked to take another look first."], ["Does my client need an account?", "No. They open a private link in their browser, so there's nothing to install and no password to remember."]],
    last: ["Ready to send", "your first proposal?"],
  },
  {
    slug: "electronic-signatures", title: "Contracts and electronic signatures for agencies | Flexmatica",
    desc: "Send your own agreement and have it signed on a phone or computer. Every signed PDF comes with a record of who signed and when.",
    h: ["Contracts and signatures", "on one link"],
    p: "Your client reads the agreement, signs in their browser and can pay right after. You get a signed PDF with a clear record of who agreed, when they did and to what.",
    art: phone("p-sign", "The signature step on a client's phone"),
    body: () => rows(
      row(["Your own contract,", "filled in for each client"], ["Write your agreement once, or upload the PDF you already use. Names, the monthly fee, the start date and the minimum term come from the quote, so you don't have to retype them.", "If your client adds an extra before signing, the contract shows the new total."],
        win("app/contract", "A service agreement with fields for the agency, client, quote number and monthly fee"), { list: ["Upload a PDF of up to 100 pages and 10 MB", "Use a template again for the next client"] }),
      row(["A record", "you can go back to"], ["Questions sometimes come up months later. Each signed PDF ends with a signing record, so you can show what was agreed without searching through old emails."],
        slip("Signed", "Service agreement", "Dana Reyes, Northwind Dental", [["Signed on", "January 4, 10:12 AM"], ["Agreed to", "Exact text, kept"], ["IP address and browser", "Recorded"], ["File fingerprint", "SHA-256"]]), { flip: true }))
      + grid(["Small details", "that save a phone call"], [["sign", "Type it or draw it", "Your client can type their name or draw a signature with a finger."], ["people", "Two signers", "Name a second person, and they get their own link once the first has signed."], ["lock", "Locked when signed", "Nobody can change a signed contract, and that includes you. A new agreement starts as a new quote."], ["eye", "Know where it stands", "See whether it was sent, opened, partly signed or signed."], ["bell", "Reminders", "Unsigned contracts get the same gentle follow-ups as your quotes."], ["file", "Contracts without a price", "Send a confidentiality agreement before you talk about money."]], { tight: true })
      + sched(["What your client does,", "step by step"], "Most people sign on their phone between other things, so each step fits on a small screen and asks for one thing at a time.",
        [["Step 1", "Review", "They read the proposal and quote, and pick any extras."], ["Step 2", "Sign", "They read the contract, enter their full name and add a signature."], ["Step 3", "Pay", "If something is due today, they pay by card, or by US bank account when you offer it."]]),
    next: ["/proposal-software", "/recurring-billing", "/agency-invoicing"],
    faq: [["Are electronic signatures legally valid?", "In many countries, including the United States, electronic signatures are accepted for most business agreements. Some documents are exceptions and the rules differ by place, so it's a good idea to ask a lawyer about yours."], ["Do you provide contract templates?", "You can save your own agreements as templates. Flexmatica doesn't write legal terms, because the right ones depend on your agency and where you work. A lawyer can help you get a good first version."], ["Can I send a Word file?", "Not yet. Save it as a PDF first, and you can upload that."], ["What if my client wants a change?", "You can edit the agreement and send it again. The link stays the same, and your client signs the new version."]],
    last: ["Ready to send", "your next contract?"],
  },
  {
    slug: "lead-forms", title: "Lead forms and client questionnaires | Flexmatica",
    desc: "Add a lead form to your website and every reply becomes a client, a contact and a deal. New clients get their questionnaire automatically.",
    h: ["Lead forms", "that start the client's record"],
    p: "Put a form on your website, and each reply becomes a client, a contact and a deal. That way, a new lead is ready to follow up on without anyone copying it from an email.",
    art: win("app/forms", "The form builder with a project inquiry form"),
    body: () => rows(
      row(["Two forms are ready", "on your first day"], ["Every agency starts with a live lead form and a live client questionnaire. You can use them as they are, or change the questions to suit the way you work.", "Your changes stay private until you press Publish, so visitors never see a half-finished form."],
        phone("app/m-lead", "A project inquiry form on a phone"), { list: ["Show a question only when it applies", "Upload files of up to 10 MB each", "Use it as a page, inside your website or in a popup"] }))
      + sched(["A questionnaire", "that sends itself"], "The first week with a client often goes to chasing logins and goals. This form goes out after their first payment, while they're still excited to begin.",
        [["First payment", "The questionnaire goes out", "Your client gets a private link by email."], ["Any time", "They can take a break", "Their answers are saved, so they can go on later or on another device."], ["After 3 and 7 days", "A gentle reminder", "It's sent during your office hours, and only if they haven't finished."], ["When it's done", "Answers on the client's page", "Your whole team can find them next to the quote and the project."]])
      + grid(["Templates", "for common questions"], [["look", "SEO audit request", "Website, keywords and competitors, so you can prepare before the call."], ["tag", "Retainer inquiry", "Services, budget, team size and start date."], ["page", "Website project brief", "Features, budget and the launch date they have in mind."], ["book", "Content brief", "Audience, message, deliverables and deadline."], ["chat", "Monthly check-in", "How happy a client is, and what matters next month."], ["people", "Testimonial request", "A few kind words, with permission to publish them."]])
      + facts(["look", "See where a lead came from"], ["lock", "Spam kept apart"], ["date", "Booking right after the form"], ["eye", "Counts without cookies"]) + `<div style="height:clamp(72px,9vw,136px)"></div>`,
    next: ["/meeting-scheduling", "/client-management", "/proposal-software"],
    faq: [["Do I need a developer to add a form to my site?", "Usually not. You copy a short piece of code and paste it where you'd like the form to appear. Most website builders have a block for that. You can also share the form as a link."], ["What happens when someone fills in the form twice?", "Flexmatica recognizes the email address and keeps one client and one open deal, so your list stays tidy."], ["Can I take a payment inside a form?", "Not yet. A quote or an invoice is the way to collect money, and you can send either one from the new client's page."], ["Is there a limit?", "Clients and forms are unlimited. Uploaded files count toward the 300 MB of space each agency has."]],
    last: ["Ready to welcome", "your next lead?"],
  },
  {
    slug: "meeting-scheduling", title: "Meeting booking for agencies | Flexmatica",
    desc: "Share a booking link that shows your free times in the visitor's time zone. Reminders go out by email, and each booking lands on the client's page.",
    h: ["A booking link", "for client calls"],
    p: "Share one link, and people pick a time that works for both of you. They see your hours in their own time zone, so you can skip the back-and-forth emails.",
    art: win("app/book", "A booking page with a calendar and free times", "fit"),
    body: () => rows(
      row(["You decide", "when you're free"], ["Set your hours for each weekday and mark your days off. A gap after each meeting gives you a moment to write things down before the next one."],
        win("app/hours", "Weekly hours and booking rules"), { list: ["Start with 15 minutes between meetings and 4 hours' notice, then adjust", "Limit how many meetings you take in a day", "Give each type of meeting its own length and link"] }),
      row(["Every booking", "finds its client"], ["When someone books, Flexmatica looks for their email address and links the meeting to the right client. A new name becomes a new lead.", "An hour after a first call ends, you'll see a button to start the quote while the conversation is still fresh."],
        phone("app/m-book", "Choosing a time on a phone"), { flip: true }))
      + sched(["Reminders", "so fewer calls are missed"], "People forget meetings, even ones they were looking forward to. These emails go out without any work from you.",
        [["Right away", "Confirmation", "Both of you get the details and a file that adds the meeting to a calendar."], ["A day before", "First reminder", "With a link to move or cancel, which is kinder than a no-show."], ["An hour before", "Last reminder", "With the video link, phone details or address."]]),
    next: ["/lead-forms", "/proposal-software", "/client-management"],
    faq: [["Does it connect to Google Calendar or Outlook?", "Not yet. Flexmatica doesn't read your other calendar, so it helps to keep your weekly hours and days off up to date. Each booking comes with a calendar file you can add to the calendar you use."], ["Can two people book the same time?", "No. The first one gets it, and the second is asked to pick another time."], ["Can visitors move a meeting themselves?", "Yes. Their email has a private link for moving or cancelling, and it works until the meeting starts."], ["Can each person on my team have a link?", "Yes. Everyone has their own hours, meeting types and booking link."]],
    last: ["Ready to share", "your booking link?"],
  },
  {
    slug: "client-management", title: "Client management software (CRM) for agencies | Flexmatica",
    desc: "Keep every client's quotes, contracts, payments, projects and notes on one page, and follow your deals from the first call to the signature.",
    h: ["Client management", "for agencies"],
    p: "See who your clients are, what they pay and what you promised them, all on one page each. This kind of tool is often called a CRM, and here it also knows about your billing and projects.",
    art: win("app/client", "Harbor Law Group's page with activity, people and deals"),
    body: () => rows(
      row(["A status", "you can trust"], ["In most lists, someone has to remember to change a client from lead to active. Here, Flexmatica works it out from the quote and the payments, so it stays right without anyone updating it."],
        slip("Active", "Harbor Law Group", "Client since December 2026", [["Service", "Google Ads management"], ["Monthly fee", "$3,200"], ["Next payment", "January 5"], ["Project", "Website relaunch"]]), { list: ["Lead, active, paused and ended are set for you", "Edit right in the list, like a spreadsheet", "Paste in the rows you already have"] }),
      row(["Follow your deals", "from call to signature"], ["Each column is a stage, with the monthly amount at the top. When you send a quote, its deal moves along by itself, and it moves to Signed once your client has paid."],
        win("app/deals", "A board of deals in stages from lead to signed"), { flip: true }))
      + grid(["Everything you need", "before a client call"], [["clock", "Activity", "A timeline of quotes, signatures, payments and meetings."], ["people", "People", "Everyone you talk to at the client, with their contact details."], ["card", "Billing", "What they pay, when the next payment is and which invoices are open."], ["board", "Projects and tasks", "What your team is working on for them right now."], ["form", "Form answers", "The goals and logins they shared when they started."], ["chat", "Notes", "What was said on the last call, so nobody has to ask twice."]], { tight: true })
      + facts(["people", "Unlimited clients on every plan"], ["tag", "Your own fields"], ["list", "Saved views for your team"], ["file", "Export to a spreadsheet"]) + `<div style="height:clamp(72px,9vw,136px)"></div>`,
    next: ["/proposal-software", "/lead-forms", "/agency-reporting"],
    faq: [["Do I pay for each client or contact?", "No. Every plan has unlimited clients and projects. Plans differ by the size of your team and a few features."], ["Can I import my client list?", "Yes. You can paste rows from a spreadsheet or upload a file. If those clients already pay you monthly, the switch page explains how to bring their billing along too."], ["Can I decide who sees what?", "On the Studio plan you can make your own roles, for example one that sees projects but no billing. On Solo and Agency, teammates can see client and billing records."], ["Can I delete a client?", "You can delete one who never signed or paid. Clients with signed quotes or payments can be archived, because you'll usually need those records for your books."]],
    last: ["Ready to keep", "every client in one place?"],
  },
  {
    slug: "recurring-billing", title: "Recurring billing software for agencies | Flexmatica",
    desc: "Charge your retainers automatically each month. Clients agree once, and invoices, receipts and failed-card retries are handled for you.",
    h: ["Monthly billing", "that runs by itself"],
    p: "Your client agrees to the price once, and their card or bank account is charged on the agreed day each month. They get a receipt, and you get a numbered invoice for your books.",
    art: win("app/scheduled", "Upcoming payments with client, date and amount"),
    body: () => facts(["bank", "Paid to your own Stripe account"], ["again", "No commission on payments"], ["card", "Cards, wallets and US bank accounts"], ["bill", "A numbered invoice every time"])
      + sched(["When a card fails,", "you don't have to chase"], ["Cards expire and get replaced all the time, so a failed payment is usually nothing personal. Flexmatica tries again on a schedule and asks your client for a new card.", "Lost, stolen and expired cards are never tried twice. Your client is asked for a new one right away."],
        [["Day 0", "The payment fails", "Your client gets a private link to add another card, and you can see it on your Home page."], ["Day 3 and day 5", "We try again", "Often that's enough, for example when the account was low for a day or two."], ["Day 7", "Last try", "If it still fails, we stop and let you know, so you can decide how to talk to your client."], ["Any time", "A new card is added", "Everything owed is paid at once, and their normal billing day stays the same."]])
      + rows(
        row(["Raise your prices", "with your client's OK"], ["Talking about a price increase can feel awkward. You choose the clients, the percentage and the start date, and each client approves the new price on their own page.", "Until they do, they keep paying the current price, so there are no surprises on either side."],
          win("app/increases", "A 5% price increase prepared for ten clients"), { list: ["Check every new price before anything is sent", "Add a yearly increase to the agreement, if your client signs for it"] }),
        row(["Fees that change", "from month to month"], ["Some work can't have one fixed price. You can charge per article, by a percentage of ad spend, or anywhere in a range, always with a monthly minimum and maximum your client agreed to.", "You enter the number, and your client hears the amount two days before it's charged."],
          slip("Announced", "$1,240.00", "Google Ads management, January", [["Ad spend", "$12,400"], ["Your fee", "10%"], ["Minimum, already paid", "$800.00"], ["Charged with the next payment", "$440.00"]]), { flip: true }))
      + grid(["For everything", "that changes along the way"], [["date", "Quarterly and yearly", "Bill a service every three months or once a year. Yearly payments are announced 30 days ahead."], ["clock", "Pause", "Stop charging for a while. The skipped months are never charged later."], ["plus", "Extra work", "Send a small quote for added work, and your client signs it online."], ["again", "Renewals", "Start a renewal from the services running now, with new prices if you need them."], ["card", "Refunds", "Return all or part of a payment in a few clicks."], ["bank", "Paid another way", "Record a check or bank transfer, so your list stays complete."]], { tight: true }),
    next: ["/agency-invoicing", "/agency-reporting", "/electronic-signatures"],
    faq: [["What does it cost to take a payment?", "Flexmatica takes no commission. Stripe charges its own processing fee, which for US businesses is usually 2.9% plus 30¢ for a card and 0.8%, up to $5, for a US bank account. The pricing page has a calculator for your numbers."], ["Where does the money go?", "Straight to your own Stripe account. Flexmatica never holds your money and never sees a full card number."], ["Do you charge for part of a month?", "No. Changes start with the next payment, which keeps invoices easy for your client to follow."], ["What if my client was away on the 31st?", "Someone who signs on the 31st is charged on the last day of shorter months, and on the 31st again when there is one."], ["Can I bring clients who already pay me monthly?", "Yes. You upload a list, and each client confirms the price and adds a payment method on a private page. Nothing is charged until they do."]],
    last: ["Ready to put your retainers", "on autopilot?"],
  },
  {
    slug: "agency-invoicing", title: "Invoices and payment plans for agencies | Flexmatica",
    desc: "Send an invoice your client can pay from a link, or split a project into 2 to 12 payments by date or milestone. Reminders are included.",
    h: ["Invoices", "and payment plans"],
    p: "Send an invoice in a few minutes, and your client pays it from a link without making an account. For bigger projects, you can split the price into payments they agree to up front.",
    art: win("app/invoice", "An invoice for a website relaunch with a three-part payment plan"),
    body: () => rows(
      row(["Get paid as", "the work moves along"], ["Waiting until launch for the whole amount is hard on your cash flow. Try a deposit first and the rest at milestones, so the project pays for itself on the way.", "When a part of the work is complete, you mark it, check the amount and confirm. The saved card is charged right away."],
        slip("Paid", "$3,840.00", "Website relaunch, first of three payments", [["Start, 40%", "Paid"], ["Design approved, 30%", "$2,880.00"], ["Launch, the rest", "$2,880.00"], ["Total", "$9,600.00"]]), { list: ["2 to 12 payments on one invoice", "Due on a date, after some weeks or when the work is complete", "Your client can also pay everything that's left at once"] }),
      row(["Easy to pay", "on any device"], ["Your client sees what's due, every payment to come and the exact words they're agreeing to. They can pay by card, Apple Pay or Google Pay, and by US bank account when your agency is in the United States."],
        phone("app/m-bill", "An invoice with a payment plan on a phone"), { flip: true }))
      + sched(["Reminders", "for late invoices"], "Most late payments are forgotten ones. A short, polite email usually does the job, and you can send another by hand when you need to.",
        [["On sending", "Invoice by email", "You choose when it's due: on receipt, or after 7, 14 or 30 days."], ["1 day late", "First reminder", "A kind note with the payment link."], ["7 days late", "Second reminder", "The same link again, so they don't have to look for it."]])
      + grid(["Ready", "for your bookkeeper"], [["bill", "Numbered PDFs", "Every invoice has its own number and a PDF you can download."], ["page", "Your business details", "Your legal name, address and tax number stand on each one, next to your client's."], ["again", "Repeating invoices", "Send the same invoice every month, every three months or every year."], ["file", "Exports", "Download your invoices and payments as a spreadsheet when it's time for the books."]]),
    next: ["/recurring-billing", "/electronic-signatures", "/web-design-agencies"],
    faq: [["Can I invoice without sending a quote first?", "Yes. Pick the client, add the work and send it. A quote is helpful when your client still has to agree to the price."], ["Can I record a check or bank transfer?", "Yes. An owner or admin can mark an invoice as paid another way, and its reminders stop."], ["Can I add tax?", "Yes, you can add a tax rate to a quote or an invoice. Flexmatica doesn't work out which rate applies to you, so please check that with your accountant."], ["What if a payment in a plan fails?", "Flexmatica tries again on a schedule, and your client gets an email with a link to pay another way."]],
    last: ["Ready to send", "your next invoice?"],
  },
  {
    slug: "agency-project-management", title: "Project management software for agencies | Flexmatica",
    desc: "Plan client work on a board, timeline or calendar, right beside the quote and payments. Tasks are added when a client pays.",
    h: ["Project management", "beside your billing"],
    p: "Plan the work where you sold it. Your team can see what was promised, what's been paid and what to do next, without asking around or opening another app.",
    art: win("board", "A project board with tasks in Backlog, To do, In progress and Review"),
    body: () => rows(
      row(["The project starts", "when the client pays"], ["Give each service its own list of tasks. When the first payment arrives, those tasks are added to the client's project, so you can begin the same day.", "Work that comes back every week or month can repeat by itself."],
        slip("First payment received", "SEO for Northwind Dental", "4 tasks added from the quote", [["Site audit", "Sam"], ["Keyword plan", "Priya"], ["Fix page titles", "Sam"], ["Monthly report", "Every month"]])),
      row(["See the whole plan", "before you promise a date"], ["Draw tasks on a timeline and link the ones that wait for each other. When one moves later, the tasks behind it move too, so your dates stay realistic."],
        win("timeline", "The same project on a timeline"), { flip: true, list: ["Board, table, sheet, list, calendar and timeline", "Save a view for yourself or for the team"] }),
      row(["Your know-how", "in one wiki"], ["Write down how you start a client or name your files, and new teammates can find it on their own. Two people can work on a page at the same time, and older versions are kept."],
        win("app/wiki", "A wiki page about starting a new client")))
      + grid(["Simple at first,", "with more when you need it"], [["list", "Tasks and subtasks", "Break big work into small steps, with owners, dates and files."], ["again", "Repeating tasks", "Reports and check-ins come back on schedule."], ["page", "Project templates", "Save a project that went well, and start the next one from it."], ["up", "Goals and milestones", "Keep an eye on the dates that matter to your client."], ["clock", "Cycles", "Plan the work in rounds of a week, two weeks or a month."], ["tray", "One inbox", "Mentions, comments and due dates in one place, so less gets lost."]], { p: "New projects open with the basics. You can switch on the other parts for each project, so small jobs stay small." }),
    next: ["/time-tracking", "/client-portal", "/workflow-automation"],
    faq: [["Can I move my projects from another app?", "Yes. You can bring in a file from ClickUp, Asana, Jira, Linear or Notion. The switch page explains what comes along and what stays behind."], ["Is there a limit on projects or tasks?", "No, both are unlimited on every plan. Uploaded files share 300 MB of space, so it helps to keep large videos as links."], ["Which project features need a bigger plan?", "Time tracking, workload, automations and client pages start with the Agency plan. Private projects and your own roles start with Studio."], ["Can I use it for internal work?", "Of course. A project doesn't need a client, so you can plan your own website or hiring there too."]],
    last: ["Ready to plan", "your next project?"],
  },
  {
    slug: "time-tracking", title: "Time tracking and workload for agencies | Flexmatica",
    desc: "Track time on client tasks, compare it with what you planned and see who has room this week before you promise a date.",
    h: ["Time tracking", "and team workload"], plan: "Agency",
    p: "Find out where the hours go, and who has room for more. You can compare planned time with real time while a project is still running, when there's still a chance to adjust.",
    art: win("app/time", "Planned, logged and billable hours for a website project"),
    body: () => rows(
      row(["A timer", "that doesn't mind breaks"], ["Start it from a task, pause it for lunch and stop it when you're done. It keeps counting when you close the tab, and shows the same time on your other computer.", "Forgot to start it? It happens to all of us. You can add the hours later by hand."],
        slip("Logged", "2 h 25 min", "Homepage design, Maya", [["Day", "December 30"], ["Billable", "Yes"], ["Planned", "3 h"], ["Logged so far", "3 h 55 min"]]), { list: ["Mark each entry as billable or not", "Add a short note, so you remember what it was"] }),
      row(["Check who has room", "before you say yes"], ["The workload report shows open tasks for each person by the week they're due. It makes it easier to share the work fairly and to give your client a date you can keep."],
        win("workload", "Open tasks for each teammate by due date"), { flip: true }))
      + table(["Questions", "your hours can answer"], "You don't have to track every minute forever. Even a few weeks can show you which retainers take more time than you planned for.",
        [["You're wondering", "Where to look", "What you'll see"], ["Is this project going over?", "The project's Time tab", "Planned, logged and remaining hours"], ["Which client takes the most time?", "Time report, by client", "Hours for each client in the period you pick"], ["How much of our time is billable?", "Time report", "Billable hours and their share of the total"], ["Who's overloaded next week?", "Workload", "Open tasks for each person by due date"]], true),
    next: ["/agency-project-management", "/agency-reporting", "/workflow-automation"],
    faq: [["Which plans include time tracking?", "Agency and Studio. You can try it free for 14 days on any new account."], ["Are hours added to invoices for me?", "No. You can see the billable hours and export them, and you decide what goes on the invoice. Many agencies charge a fixed fee, so we leave that choice to you."], ["Can teammates see each other's time?", "Yes, everyone who can open a project can see the time logged on it. People change their own entries, and owners and admins can correct any of them."], ["Does it take screenshots of my team?", "No. People log their own hours, and nothing is recorded in the background."]],
    last: ["Ready to see", "where the hours go?"],
  },
  {
    slug: "client-portal", title: "Client portal for agencies, no login needed | Flexmatica",
    desc: "Give each client a private page with their project's progress. They can send requests there, and you choose which tasks they see.",
    h: ["A client portal", "without the login"], plan: "Agency",
    p: "A client portal is a page where your client can follow the work. Here it opens from a private link, so nobody has to ask you for a status update or a lost password.",
    art: win("app/portal", "A client's page with progress, tasks and a New request button", "fit"),
    body: () => rows(
      row(["Show what helps,", "keep the rest inside"], ["New tasks stay hidden until you mark them as visible. Your client sees the title, due date and status, and that's all they see.", "Comments work the same way. A note to your team stays private unless you choose to share it."],
        phone("app/m-portal", "The same page on a phone"), { list: ["Hours, priorities and internal notes are never shown", "Turn the page off or replace its link at any time"] }),
      row(["Requests", "in one calm place"], ["Small changes often arrive by email, text and phone on the same afternoon. With a request button on their page, your client writes it down once and your team can see what's waiting."],
        win("requests", "Requests from a client, waiting for an answer"), { flip: true }))
      + table(["Four ways", "to answer a request"], "Extra work is easier to talk about when the answer is clear. Your client gets an email when you decide.",
        [["Your answer", "What happens", "When it fits"], ["Accept", "It becomes a task in the project", "It's part of what you agreed"], ["Send a quote", "It becomes a task once your client has paid", "It's extra work"], ["Decline", "Your client gets your reason", "It doesn't fit the project"], ["Already on the list", "It's linked to the task that's there", "They asked for it before"]], true)
      + grid(["More ways", "to stay in touch"], [["mail", "Requests by email", "Give a project its own address, and each email becomes a request."], ["people", "Guests with an account", "Invite someone who works with you often. They only see the projects you picked."], ["form", "A form for requests", "Ask the questions you always need answered, such as the page or the deadline."], ["look", "Your brand", "The page shows your logo, colors and fonts."]]),
    next: ["/agency-project-management", "/workflow-automation", "/electronic-signatures"],
    faq: [["Which plans include client pages?", "Agency and Studio. They're also part of the 14-day free trial."], ["Is the link safe to share?", "The link is long and random, and search engines are told to leave it alone. Anyone who has it can open the page, so ask your client to treat it like a private document. You can replace it whenever you like."], ["Can my client approve work there?", "They can comment on the tasks you share when you turn comments on. For a formal yes, a quote or contract with a signature gives you a better record."], ["Can they see what they owe?", "Their billing has its own private page, with their services, payment method and invoices. That keeps money and project work apart when different people handle them."]],
    last: ["Ready to give clients", "a page of their own?"],
  },
  {
    slug: "workflow-automation", title: "Workflow automation for agencies | Flexmatica",
    desc: "Let tasks assign themselves, add due dates and remind your team. Set up a rule in plain words, and it runs each time from then on.",
    h: ["Automations", "for the steps you repeat"], plan: "Agency",
    p: "If you do the same small step for every project, you can hand it over. Choose what sets it off and what should happen, and it runs from then on.",
    art: win("app/rules", "Project settings with three automations in plain words", "fit"),
    body: () => table(["A few rules", "to start with"], "A good rule is to begin with the step your team forgets most. One helpful rule is worth more than ten you have to look after.",
      [["When this happens", "Flexmatica does this", "Why it helps"], ["A task reaches Review", "Assigns it to the project lead, due in two days", "Finished work doesn't sit and wait"], ["An urgent task is added", "Adds a label the whole team watches", "You spot it on a busy board"], ["A due date is two days away", "Posts a comment on the task", "There's still time to ask for help"], ["A task is assigned to someone", "Sets its priority or moves it to To do", "New work always starts the same way"]])
      + rows(row(["Much of it runs", "without any setup"], ["The client side of your agency already looks after itself. Reminders, retries, receipts and new project tasks are built in on every plan, so automations are there for the steps that are special to you."],
        slip("Done for you", "Northwind Dental", "From signature to first week", [["Receipt", "Sent"], ["Questionnaire", "Sent"], ["Tasks from the quote", "Added"], ["Next payment", "February 4"]]), { flip: true }))
      + grid(["Guard rails", "for work that needs care"], [["check", "Approvals", "A task can wait in a column until the right person says yes or no."], ["into", "Allowed moves", "Decide which column comes next, so nobody skips the check."], ["list", "A log for each rule", "See what ran and what went wrong in the last 60 days."], ["link", "Zapier, Make or n8n", "Send news such as a signed quote or a payment to a web address in your other apps."]], { tight: true }),
    next: ["/agency-project-management", "/client-portal", "/time-tracking"],
    faq: [["Which plans include automations?", "Agency and Studio, and the free trial has them too. Payment retries, follow-ups and repeating tasks come with every plan."], ["Do I need to know how to code?", "No. You pick from lists, and each rule reads like a sentence. If someone on your team does write code, an owner can also turn on small scripts."], ["Can one rule set off another?", "No, and that's on purpose. It keeps a small change from causing a long chain you didn't expect."], ["What if a rule fails?", "The change you made is still saved. The rule's log tells you what went wrong, so you can fix it when you have a moment."]],
    last: ["Ready to hand over", "the small steps?"],
  },
  {
    slug: "agency-reporting", title: "Agency reporting: revenue, forecast and workload | Flexmatica",
    desc: "See your monthly revenue, what will be charged next, which invoices are late and how your team's work is going, with no spreadsheet to update.",
    h: ["Reports", "on your own agency"],
    p: "See how your agency is doing without updating a spreadsheet first. The numbers come from your real quotes, payments and tasks, so they're ready when you are.",
    art: win("app/revenue", "Monthly revenue growing over twelve months"),
    body: () => rows(
      row(["Know what's coming in", "next month"], ["The forecast shows what will be charged this month and in the 11 after it. It separates clients with a minimum term from those who could leave sooner, which is good to know before you hire someone."],
        win("app/forecast", "A twelve-month forecast of payments")),
      row(["See late invoices", "before they get old"], ["Unpaid invoices are grouped by how late they are. The longer an invoice waits, the harder it usually gets to collect, so the oldest ones are worth a call."],
        win("app/unpaid", "Unpaid invoices grouped by age"), { flip: true }))
      + table(["What each report", "can tell you"], "Each report has a few key figures, a chart and a list you can filter and export.",
        [["Report", "The question it answers"], ["Monthly revenue", "How much are clients worth each month, and what changed?"], ["Quotes", "How many get signed, and how long does it take?"], ["Forecast", "What will be charged over the next year?"], ["Unpaid", "Who owes us money, and for how long?"], ["Clients", "What has each client paid, and when does their agreement end?"], ["Tasks, workload and time", "How is the work going, and who has room?"]], true)
      + grid(["Share the numbers", "with the right people"], [["chart", "Dashboards", "Put the figures you care about on one page, for yourself or for the team."], ["link", "A link to share", "Show a dashboard to someone outside your team. They see the numbers and none of the tasks behind them."], ["mail", "A Monday email", "Owners hear about agreements ending, failed payments and price changes waiting for an answer."], ["file", "Exports", "Download a list as a spreadsheet, or save a dashboard as a PDF."]]),
    next: ["/recurring-billing", "/time-tracking", "/chatgpt-and-claude"],
    faq: [["Are these reports for my clients?", "They're about your agency: your revenue, quotes and work. For a client's campaign results, you'd still use your SEO or ads reporting tool."], ["Does revenue count one-time projects?", "Monthly revenue counts ongoing services only. A quarterly service counts for a third of its price and a yearly one for a twelfth. One-time payments have their own part in the forecast."], ["Who on my team can see them?", "Everyone on the team, unless you use your own roles on the Studio plan. A role without billing doesn't see the money."], ["Which plans include reports?", "Revenue, quotes, forecast, unpaid and client reports come with every plan. Time and workload start with the Agency plan."]],
    last: ["Ready to see", "how your agency is doing?"],
  },
  {
    slug: "chatgpt-and-claude", title: "Connect ChatGPT or Claude to your agency | Flexmatica",
    desc: "Ask ChatGPT or Claude about your clients, quotes, payments and meetings. Answers come from your own records, and nothing can be changed.",
    h: ["Your agency's records", "in ChatGPT and Claude"],
    p: "Ask the assistant you already use who's late, what you quoted or which calls are coming up. It looks in your own Flexmatica records, so you get a real answer instead of a guess.",
    art: slip("Read only", "Connected to ChatGPT", "Maya Torres, Fieldnote", [["Clients and quotes", "Can read"], ["Payments and meetings", "Can read"], ["Card details and signatures", "Never shared"], ["Changes", "Not possible"]]),
    body: (part) => part("chatgpt").replace('<section class="ask"', '<section')
      + sched(["Connect it", "in a few minutes"], "You do this once for each person. Some ChatGPT and Claude plans limit custom connections, so it's a good idea to check yours first.",
        [["Step 1", "Copy the address", "You'll find it in Flexmatica under Settings, ChatGPT and Claude."], ["Step 2", "Add it in your assistant", "In ChatGPT or Claude, add a custom connection and paste the address."], ["Step 3", "Sign in and allow", "Choose the agency it may read, press Allow and ask your first question."]])
      + grid(["Good questions", "to try first"], [["bell", "“Who should I follow up with today?”", "Quotes that are waiting, and who has opened theirs."], ["bill", "“Which invoices are late?”", "Days overdue, why a card failed and when the next try is."], ["card", "“What came in this month?”", "Payments less refunds, for each client."], ["date", "“Get me ready for the Harbor Law call.”", "Their services, open tasks, latest notes and next meeting."]]),
    next: ["/agency-reporting", "/client-management", "/proposal-software"],
    faq: [["Can it change or send anything?", "No. The connection can only read. It can write a follow-up for you to copy, and you send it yourself."], ["What does it never see?", "Card details, signatures, uploaded files and your clients' private signing and payment links are left out."], ["Who on my team can connect?", "Each person connects their own assistant, and it sees what they can see in Flexmatica. An owner or admin can look up every connection in Settings."], ["How do I disconnect it?", "Press Disconnect in Settings, and it stops right away. It also ends when someone leaves your team, or after 90 days without use."], ["Does it cost extra?", "No, it's included in every plan. You only need your own ChatGPT or Claude account."]],
    last: ["Ready to ask", "your first question?"],
  },

  /* For one type of agency each */
  {
    slug: "seo-agencies", title: "Software for SEO agencies: billing and projects | Flexmatica",
    desc: "Send SEO proposals, charge monthly retainers and keep audits, content and reports on schedule, all in one place made for agencies.",
    h: ["Run your SEO agency", "from one place"],
    p: "SEO takes months to show results, so a steady retainer and a clear plan matter. Flexmatica helps you sell the work, collect the monthly fee and keep each month's tasks on track.",
    art: win("app/packages", "An SEO quote with three monthly packages", "fit"),
    body: () => sched(["A new SEO client,", "from audit to month two"], "Here's how it could go for a client who starts with a paid audit and continues on a monthly fee, also called a retainer.",
      [["Week 1", "They ask for an audit", "A form on your site collects their website, keywords and competitors."], ["Week 2", "You share the findings", "Start from the audit template, add your notes and price the audit and the retainer together."], ["Signing day", "They sign and pay", "The audit and the first month are paid together, and the card is saved for the next months."], ["Month 1", "The work appears", "Your usual tasks for an SEO retainer are added to their project."], ["Month 2", "It carries on", "The retainer is charged, and the monthly report is back on your list."]])
      + grid(["Made for the way", "SEO work is sold"], [["slides", "SEO proposal template", "Goals, steps and a timeline from foundation to growth. It promises no rankings, and leaves the results for you to fill in."], ["tag", "Packages", "Offer one location, a few or many, and recommend the one that fits."], ["bill", "Pay per article", "Charge for the content you delivered, between a monthly minimum and maximum."], ["again", "Repeating tasks", "Technical checks, content and reports come back each month."], ["date", "A minimum term", "Put it in the quote, and your client agrees to it by signing. SEO needs time, so this is a fair thing to talk about early."], ["up", "Yearly increase", "Agree on it up front, so you don't have to bring it up each January."]])
      + rows(row(["Renew", "while results are fresh"], ["Flexmatica tells you when an agreement is about to end. The renewal starts from the services running now, with a template that puts results first and the next term second."],
        slip("Ends in 30 days", "Summit Plumbing", "SEO retainer", [["Running for", "12 months"], ["Monthly fee", "$1,200"], ["New fee", "$1,260"], ["Renewal", "Draft ready"]]), { flip: true })),
    nextHead: ["Helpful pages", "for SEO teams"], next: ["/proposal-software", "/recurring-billing", "/client-portal"],
    faq: [["Does Flexmatica track rankings?", "No. You'd keep using your favorite SEO tools for rankings, audits and backlinks. Flexmatica looks after the client side: proposals, contracts, billing and the work itself."], ["Can I bill an audit and a retainer together?", "Yes. One quote can hold one-time and monthly services, and your client pays what's due when they sign."], ["Can I bring clients who already pay me?", "Yes. Upload a list, and each client confirms the price and adds a payment method. Nothing is charged until they do."]],
    last: ["Ready to sign", "your next SEO client?"],
  },
  {
    slug: "ppc-agencies", mixed: true, title: "Software for PPC and paid ads agencies | Flexmatica",
    desc: "Bill a percentage of ad spend with a clear minimum and maximum, collect it automatically and keep every account's tasks on schedule.",
    h: ["For paid ads agencies", "with fees that move"],
    p: "When your fee follows the ad spend, billing can take up a whole morning each month. Here, you enter the spend, and Flexmatica works out the fee, tells your client and collects it.",
    art: slip("Announced to client", "$2,900.00", "Google Ads management, December", [["Ad spend", "$29,000"], ["Your fee", "10% of spend"], ["Minimum and maximum", "$1,000 to $4,000"], ["After the minimum", "$1,900.00 to pay"]]),
    body: () => rows(
      row(["A percentage", "both sides can trust"], ["Clients worry about an open bill, and you need to know the work is worth it. So each percentage has a monthly minimum and a maximum, with an example on the quote.", "If the fee goes over the maximum, you can charge the maximum or ask your client to approve the full amount."],
        slip("Waiting for approval", "$4,600.00", "Google Ads management, November", [["Ad spend", "$46,000"], ["Your fee", "10% of spend"], ["Agreed maximum", "$4,000.00"], ["Your client decides on", "$600.00 more"]]), { list: ["The minimum is paid in advance with the monthly charge", "The rest follows after the month, once you enter the spend", "Your client hears the amount two days before"] }))
      + table(["Three ways", "to price ad management"], "There's no single right answer, and many agencies change their model as clients grow. You can use a different one for each client.",
        [["Pricing", "How it works here", "It often suits"], ["Fixed monthly fee", "The same charge on the same day", "Smaller or steady budgets"], ["Percentage of spend", "You enter the spend each month, within a minimum and maximum", "Budgets that grow or change with the season"], ["Setup fee plus monthly", "Both on one quote, paid together at signing", "New accounts that need tracking and structure"]], true)
      + grid(["Keep every account", "moving"], [["slides", "Paid advertising proposal", "A template with an account audit, campaign plan, launch and weekly improvements."], ["again", "Weekly checks", "Budget, search terms and ad tests return as tasks, so a quiet account isn't forgotten."], ["tray", "Client requests", "New offers and holiday hours arrive on the client's page, where your team can see them."], ["check", "Ad approvals", "Keep new ads in a column until the right person on your team has said yes."], ["clock", "Time by client", "See which accounts take more hours than their fee covers."], ["chat", "Ask ChatGPT or Claude", "Get a quick summary of a client before your monthly call."]]),
    nextHead: ["Helpful pages", "for paid ads teams"], next: ["/recurring-billing", "/workflow-automation", "/time-tracking"],
    faq: [["Does it read ad spend from Google Ads or Meta?", "Not yet. You enter the spend for all your clients on one page each month, and Flexmatica does the math from there."], ["Does my client's ad budget go through Flexmatica?", "It's best to let clients pay Google or Meta directly. Flexmatica collects your fee."], ["What if I forget to enter the spend?", "You'll see a reminder on your Home page from three days before the next payment. The minimum is still charged on time, and the rest waits for your number."]],
    last: ["Ready to make", "billing day shorter?"],
  },
  {
    slug: "content-and-social-agencies", mixed: true, title: "Software for content and social media agencies | Flexmatica",
    desc: "Sell content and social packages, collect briefs and plan each month on a calendar. Your retainers are charged automatically.",
    h: ["For content and social", "media agencies"],
    p: "You have a lot of small pieces to plan, write and get approved every month. Flexmatica keeps them on one calendar, and bills the retainer behind them without extra work.",
    art: win("app/calendar", "A project calendar with tasks on their due dates"),
    body: () => rows(
      row(["Packages", "that are easy to compare"], ["Four posts a week or eight? With video or without? Put your packages next to each other, and your client can see what they'd get for each price.", "If you charge by the piece, you can bill per article or post with a monthly minimum and maximum."],
        phone("app/m-packages", "Choosing a package on a phone")))
      + sched(["A month of content,", "from brief to invoice"], "You can save this as a project template, so the next client starts with the same steady rhythm.",
        [["Week 1", "Collect the brief", "A short form asks about audience, message, deliverables and deadline."], ["Week 2", "Plan and write", "Each piece is a task on the calendar, with an owner and a due date."], ["Week 3", "Check it", "Pieces wait in Review until the right person on your team says yes."], ["Week 4", "Share and report", "Mark the finished pieces as visible, and your client can see them on their page."], ["Same day each month", "Get paid", "The retainer is charged, and next month's tasks are already on the calendar."]])
      + grid(["Helpful", "for creative teams"], [["slides", "Content and social proposals", "Templates with a plan, a calendar and a production step, written for your kind of work."], ["book", "Brand voice in the wiki", "Keep each client's tone, links and do's and don'ts where writers can find them."], ["page", "Real documents", "Write in a page together, leave comments and go back to an older version."], ["tray", "One place for feedback", "Clients send changes from their own page, which is easier to follow than a long email thread."], ["people", "Fair workload", "See who has the most due this week before you assign the next piece."], ["chat", "Monthly check-in", "A short form asks how your client feels and what matters next."]]),
    nextHead: ["Helpful pages", "for content teams"], next: ["/client-portal", "/agency-project-management", "/proposal-software"],
    faq: [["Does Flexmatica publish to social media?", "No. You'd keep your scheduling tool for that. Flexmatica plans the work, collects feedback and handles proposals and billing."], ["Can clients see drafts?", "They can see the tasks you mark as visible, and comment on them when you turn that on. You can also share a page from the wiki with a link."], ["Which plan should I pick?", "Solo covers proposals, billing and projects for up to two people. Client pages, time tracking and automations start with the Agency plan."]],
    last: ["Ready to plan", "next month's content?"],
  },
  {
    slug: "web-design-agencies", mixed: true, title: "Software for web design agencies | Flexmatica",
    desc: "Send website proposals, get paid by milestone and turn launches into monthly care plans. Clients follow progress on a private page.",
    h: ["For web design agencies", "that want to be paid on time"],
    p: "Website projects are big, and waiting until launch to be paid is stressful. Flexmatica lets you split the price into milestones your client agrees to before you start.",
    art: win("app/invoice", "A website project with payments at start, design approval and launch"),
    body: () => sched(["A website project", "with four calm steps"], "You can change the number of payments and what each one depends on. This version works well for many first projects.",
      [["At signing", "The deposit", "Your client signs the contract and pays the first part, so the project is real for both of you."], ["Design approved", "The second part", "You mark the milestone as complete, and their saved card is charged."], ["Launch", "The rest", "The last payment is worked out for you, so the parts always add up."], ["After launch", "A care plan", "Hosting, updates and small fixes continue as a monthly service."]])
      + rows(
        row(["Fewer “any news?”", "emails"], ["Your client follows the project on a private page and sees what's done and what's next. When they think of something, they add a request there.", "If it's outside the scope, you can answer with a quote. It becomes a task once they've paid, which keeps extra work friendly and fair."],
          win("app/portal", "A website project on the client's page", "fit")),
        row(["Plan the build", "on a timeline"], ["Link the tasks that depend on each other, such as content before design. When the content is late, you'll see right away what that does to the launch date."],
          win("timeline", "A website relaunch on a timeline"), { flip: true }))
      + grid(["More help", "for web teams"], [["form", "Website project brief", "Ask about features, budget and launch date before the first call."], ["slides", "Website proposal", "A template that walks through discovery, design, development and launch."], ["page", "Project template", "Save your usual steps, and start each new site from them."], ["link", "GitHub pull requests", "Connect a repository, and a task shows the code changes that belong to it."]], { tight: true }),
    nextHead: ["Helpful pages", "for web teams"], next: ["/agency-invoicing", "/client-portal", "/agency-project-management"],
    faq: [["How many payments can a project have?", "From 2 to 12. Each can be due on a date, some weeks or months later, or when a part of the work is complete."], ["What if the client's feedback is late?", "You can move a dated payment to a later day, and your client gets an email about it. Payments tied to a milestone wait until you mark it as complete."], ["Can I sell hosting or care plans?", "Yes. Add a monthly or yearly service to the same quote, or send it as extra work after launch."]],
    last: ["Ready to start", "your next website?"],
  },
  {
    slug: "freelancers", title: "Proposals, contracts and billing for freelancers | Flexmatica",
    desc: "Send proposals, sign clients and collect monthly payments for $49 a month. For freelancers and new agencies of one or two people.",
    h: ["For freelancers", "and new agencies"],
    p: "You didn't start your business to write invoices at night. Flexmatica gives you one simple way to send a proposal, get it signed and be paid, for $49 a month.",
    art: phone("p-pay", "A client paying the first month on a phone"),
    body: () => facts(["tag", "$49 a month"], ["people", "Room for 2 people"], ["board", "Unlimited clients and projects"], ["check", "14 days free, no card needed"])
      + sched(["Your first afternoon", "with Flexmatica"], "You don't have to set up everything at once. These four steps are enough to send your first proposal, and the rest can wait.",
        [["10 minutes", "Add your details", "Enter your website, and your logo, colors and fonts are picked up for you."], ["A bit longer", "Connect Stripe", "This is how clients pay you. Stripe asks a few questions about your business, so it helps to have your bank details nearby."], ["15 minutes", "Write a proposal", "Pick a template, add your call notes and review the draft."], ["1 minute", "Send it", "Your client gets a link where they can read, sign and pay."]])
      + rows(row(["Look established", "from your first client"], ["A clear proposal, a proper contract and a tidy invoice make a new client feel they're in good hands. They all carry your brand, even if it's just you behind the laptop."],
        win("templates", "Proposal templates", "fit"), { flip: true }))
      + table(["Solo now,", "and more when you grow"], "Everything you made stays where it is when you move up, and you only pay the difference for the rest of that month.",
        [["Plan", "For", "What it adds"], ["Solo, $49", "Up to 2 people", "Proposals, contracts, billing, forms, booking and projects"], ["Agency, $129", "Up to 10 people", "Time tracking, workload, automations and client pages"], ["Studio, $249", "Up to 30 people", "Your own roles, private projects and priority support"]], true),
    nextHead: ["A good place", "to begin"], next: ["/proposal-software", "/recurring-billing", "/pricing"],
    faq: [["Is it worth it if I only have a few clients?", "It depends on how you work. If you send a couple of proposals and invoices each month, the time you save may well cover it. With only one or two steady clients, a free invoicing tool could be enough for now, and the trial is a good way to find out."], ["Do I need a registered company?", "Stripe has an account type for individuals in most countries it supports. What you need to register depends on where you live, so please check your local rules."], ["Can I work with someone else?", "Yes. Solo includes two people, so you can invite a partner or assistant."], ["What if I stop for a while?", "You can cancel in Settings at any time. Your plan stays on until the end of the month you've paid for."]],
    last: ["Ready to win", "your first client?"],
  },

  {
    slug: "switch", title: "Switch to Flexmatica from ClickUp, Asana and others",
    desc: "Bring your projects from ClickUp, Asana, Jira, Linear or Notion, and your paying clients from a spreadsheet. See what comes along and what doesn't.",
    h: ["Switch", "at your own pace"],
    p: "Moving to a new tool can feel like a lot. You can bring your projects and paying clients separately, check everything first and undo a project import if it isn't right.",
    art: win("app/import", "Bringing in projects from ClickUp, Asana, Jira, Linear or Notion"),
    body: () => table(["What comes along", "with your projects"], "All of these are good tools, and they each export a little differently. You'll see what's in your file before anything is added.",
      [["From", "What you upload", "Good to know"], ["ClickUp", "CSV export", "Files come in as links to the originals"], ["Asana", "CSV export, one project at a time", "Asana leaves comments out of its exports"], ["Jira", "CSV export with all fields", "Jira exports up to 1,000 items at a time"], ["Linear", "CSV export", "Each team or project becomes a project here"], ["Notion", "ZIP export", "The largest table and its pages come in"]])
      + sched(["Move your paying clients", "without a gap"], ["This is the part that deserves the most care, because nobody likes to be charged twice. Each client confirms before Flexmatica charges anything.", "A friendly heads-up by email or phone goes a long way before you send the invitations."],
        [["Step 1", "Upload your list", "Client, contact, email, service, monthly price and the day of their next payment."], ["Step 2", "Check it", "You see every client, price and date, with a note where something is missing."], ["Step 3", "Clients confirm", "Each one opens a private page, agrees to the price they already pay and adds a card or bank account."], ["Step 4", "End the old payments", "Flexmatica keeps a list of old arrangements to stop, so you can tick them off one by one."], ["Payment day", "It carries on", "The first charge is on their usual day. Nothing is charged before that."]])
      + grid(["A gentle plan", "for your first two weeks"], [["slides", "Start with new clients", "Send your next proposal from Flexmatica, and leave running work where it is."], ["board", "Then one project", "Import a small project and use it for a few days. If it doesn't feel right, you can undo the import."], ["people", "Then your team", "Invite teammates once the basics are in place, so their first look is a good one."], ["card", "Billing last", "Move your paying clients when you're comfortable. There's no rush."]]),
    nextHead: ["Helpful pages", "before you switch"], next: ["/agency-project-management", "/recurring-billing", "/pricing"],
    faq: [["Does time I tracked elsewhere come along?", "No. Time entries stay behind, so it's a good idea to export them from your old tool and keep the file."], ["Will my team or clients get a pile of emails?", "No. A project import sends no notifications. Clients only hear from you when you send the invitation to confirm their billing."], ["Can I undo an import?", "Yes, as long as nobody has logged time on the imported tasks. Undoing deletes the imported projects and everything in them."], ["Do my clients have to sign again?", "They don't need a new contract. They confirm the service and price they already have, and that agreement is kept with the time and their name."]],
    last: ["Ready to try it", "with one project?"],
  },
  {
    slug: "pricing", title: "Pricing: three plans from $49 a month | Flexmatica",
    desc: "Solo is $49, Agency $129 and Studio $249 a month, with unlimited clients and no commission. Try it free for 14 days without a card.",
    body: (part) => part("pricing").replace('class="cost" id="pricing"', 'class="cost first" id="pricing"').replace(/<h2>(.*?)<\/h2>/, "<h1>$1</h1>"),
    nextHead: ["See what", "you'd get"], next: ["/recurring-billing", "/agency-project-management", "/proposal-software"],
    faq: [["Do you take a share of my payments?", "No. You pay the plan, and Stripe charges its own processing fee. The money goes straight to your Stripe account."], ["What happens when my trial ends?", "You choose a plan to keep going. If you need more time, everything you made stays there, and clients who already pay you keep being charged as normal. New quotes, projects and tasks wait until you pick a plan."], ["Which plan do I need?", "Count your teammates first: up to 2 people fit on Solo, 10 on Agency and 30 on Studio. If you'd like time tracking, automations or client pages, Agency is the place to start, even for a small team."], ["Do clients count as people?", "No. Your clients and the guests you invite to a project don't take a place on your plan."], ["Can I switch plans or cancel?", "Yes, you can do both in Settings at any time. When you move up, you pay the difference for the rest of the month. When you move down, what you've already paid counts toward your next bill. If you cancel, your plan stays on until the end of the month you paid for."], ["Are there any limits?", "Clients and projects have no limit. AI drafts are limited to 30 a day and 100 in 30 days, and each agency has 300 MB of space for uploaded files."], ["Is there a yearly plan?", "Not at the moment. All plans are paid month by month, so you're never tied in for long."]],
    last: ["Ready to try it", "for 14 days?"],
  },
];
