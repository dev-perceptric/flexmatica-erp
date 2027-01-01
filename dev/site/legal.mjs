// The privacy policy and the terms. What they say about data follows docs/logic.md and the code, so a change there can need one here.
// dev/build-site.mjs puts them on the website once every line of COMPANY is filled in. Until then, this writes drafts to look at,
// with the gaps marked: node dev/build-site.mjs --drafts <folder>

/** Only the owner knows these. An empty one keeps both pages off the website. */
export const COMPANY = {
  legal: "", // The registered name with its legal form
  address: "", // The registered address
  law: "", // The law that applies, such as "the Province of Ontario and the federal laws of Canada"
  courts: "", // Where disputes are heard, such as "Toronto, Ontario"
  email: "", // An inbox somebody reads
  date: "", // The day both start to apply, such as "January 15, 2027"
};
const ASK = { legal: "registered company name", address: "registered address", law: "governing law", courts: "city and country of the courts", email: "contact email", date: "effective date" };
export const missing = Object.keys(COMPANY).filter((k) => !COMPANY[k]);
const C = Object.fromEntries(Object.entries(COMPANY).map(([k, v]) => [k, v || `<mark>[${ASK[k]}]</mark>`]));
const MAIL = COMPANY.email ? `<a href="mailto:${COMPANY.email}">${COMPANY.email}</a>` : C.email;

const list = (...l) => `<ul>${l.map((t) => `<li>${t}</li>`).join("")}</ul>`;
const grid = (name, [top, ...rows]) => `<div class="tab" tabindex="0" role="region" aria-label="${name}"><table><thead><tr>${top.map((t) => `<th scope="col">${t}</th>`).join("")}</tr></thead><tbody>${rows.map(([a, ...r]) => `<tr><th scope="row">${a}</th>${r.map((t) => `<td>${t}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const out = (url, t) => `<a href="${url}">${t}</a>`;
const STRIPE = out("https://stripe.com/privacy", "Stripe's Privacy Policy");

const PRIVACY = {
  slug: "privacy", title: "Privacy policy | Flexmatica", h: ["Privacy", "policy"],
  desc: "What personal data Flexmatica handles, why, who helps us run the service, how long data is kept and how to use your rights.",
  intro: "This policy explains what personal data Flexmatica handles, why we need it and the choices you have. It's written for the agencies that use Flexmatica, and for the clients and other people they work with.",
  short: [
    "We use personal data to run Flexmatica. We don't sell it, and we don't use it for advertising.",
    "Agencies decide what they keep about their own clients. We handle that data on their behalf.",
    "Card and bank account numbers are entered with Stripe and never reach our servers.",
    "We set no advertising or analytics cookies.",
    `You can ask for a copy, a correction or deletion at any time by writing to ${MAIL}.`,
  ],
  parts: [
    ["who-we-are", "Who we are", `<p>Flexmatica is client billing and project management software for agencies. It is provided by ${C.legal}, ${C.address}, which trades as Perceptric (“Flexmatica,” “we,” “us”). Questions about this policy or your data can go to ${MAIL}.</p>`],
    ["our-role", "Our role, and the agency's role", `<p>Who is responsible for personal data depends on whose data it is:</p>${list(
      "<b>We are the controller</b> for data about our own customers and website visitors, such as your account details, your plan and the messages you send us. This means we decide why and how it's used, and this policy applies in full.",
      "<b>We are a processor</b> for the data an agency keeps in its Flexmatica account about its clients, leads, contacts and project guests. The agency decides what to collect and why, and we handle it on the agency's instructions under the <a href=\"/terms#data-processing\">data processing terms</a>.",
    )}<p>If you're a client of an agency, the agency is the best first contact for questions about your data, and its own privacy policy applies as well. If you write to us instead, we'll pass your request on and help the agency answer it.</p>`],
    ["what-we-collect", "What we collect", `<h3>From agencies and their teams</h3>${list(
      "<b>Account details:</b> your name, email address, role and password. Passwords are stored as a one-way hash, so we can't read them.",
      "<b>Agency details:</b> your agency's name, website, logo, business address, tax number and settings.",
      "<b>What you add:</b> clients, contacts, deals, notes, quotes, proposals, contracts, invoices, meetings, forms, projects, tasks, time entries, pages, comments and files.",
      "<b>Your plan with us:</b> which plan you have, its status and the next payment date. You enter your payment details with Stripe.",
      "<b>Messages:</b> what you write when you contact us.",
    )}<h3>From clients, leads and guests of an agency</h3>${list(
      "<b>Contact and business details</b> that the agency adds or you provide, such as your name, email address, company and tax number.",
      "<b>Signatures and approvals:</b> your name, email address, typed or drawn signature, the time, your IP address and browser, and the exact version and wording you agreed to. This forms the record of the agreement.",
      "<b>Payments:</b> amounts, dates and status, the wording you approved, and your IP address and browser when you approved it. To show which payment method is saved, we also keep limited details such as the card brand, the last four digits and the expiry date.",
      "<b>Forms, bookings and requests:</b> your answers, files and messages, the meeting time you choose and the page or campaign that led you to a form.",
    )}<h3>Collected automatically</h3>${list(
      "<b>Technical data:</b> IP address, browser type, and logs of errors and requests, which we use to run and protect the service.",
      "<b>Delivery data:</b> whether an email was delivered or refused, and whether a quote or contract link has been opened.",
      "<b>Form counts:</b> how many people viewed a form each day, without anything that identifies the visitor.",
    )}<p>Flexmatica isn't designed for sensitive information such as health records, government ID numbers or full card numbers. Please don't add it to notes, forms or files.</p>`],
    ["why-we-use-it", "Why we use it", `<p>Laws such as the GDPR ask us to name a legal basis for each purpose. These apply where we are the controller:</p>${grid("Purposes and legal bases", [["Purpose", "Legal basis"],
      ["Create your account and provide the service", "Performing our contract with you"],
      ["Charge for your plan and keep billing records", "Performing our contract, and our legal obligations"],
      ["Send service emails, such as sign-in links and billing notices", "Performing our contract"],
      ["Send setup tips by email", "Your choice when you create an account. Every one has an unsubscribe link"],
      ["Keep the service secure, prevent abuse and fix errors", "Our legitimate interest in a safe and reliable service"],
      ["Answer your questions", "Our legitimate interest in supporting the people who use Flexmatica"],
      ["Meet legal requirements and handle legal claims", "Our legal obligations, and our legitimate interest in protecting our rights"]])}<p>For data we handle on behalf of an agency, the agency is responsible for having a legal basis.</p>`],
    ["payments", "Payments and Stripe", `<p>Payments are processed by Stripe. There are two kinds:</p>${list(
      "<b>An agency paying us</b> for its plan.",
      "<b>A client paying an agency</b> through the agency's own Stripe account. That money goes to the agency's Stripe account, and we don't hold it.",
    )}<p>When an agency connects Stripe, we receive and use data from its Stripe account: its account status, charges, customers, saved payment methods in limited form, refunds, disputes, fees and payouts. We use it to start the payments the agency sets up, show their status, send receipts and prepare reports. If the agency connects accounting software, we also send the related entries there. We share the details Stripe needs to process each payment, such as the payer's name, email address and amount.</p><p>Stripe also uses data for its own purposes, such as fraud prevention and legal compliance, as described in ${STRIPE}.</p>`],
    ["ai", "AI features", `<p>Some features, such as drafting a proposal or asking a question about your work, use AI. They run when someone on the agency's team uses them.</p>${list(
      "<b>What is sent:</b> the content needed for that request. For a proposal, this can include your call notes, the client's record, recent notes, form answers and meetings, and text from the client's public website.",
      "<b>Who receives it:</b> Anthropic, our AI provider. Under its commercial terms, it doesn't use this content to train its models. It usually deletes the content within 30 days, and can keep it longer to enforce its usage policy or comply with the law.",
      "<b>What AI can't do:</b> it doesn't send anything to clients or start payments. Before the assistant changes a task, it asks the person for approval. We don't use AI to make decisions about people that have legal or similarly significant effects.",
    )}<p><b>Your own ChatGPT or Claude.</b> A team member can choose to connect their own ChatGPT or Claude account. It can then read the agency's records that this person is allowed to see, and it can't change them. What it reads goes to OpenAI or Anthropic under that person's agreement with them. The connection can be removed in Settings at any time.</p>`],
    ["who-we-share-with", "Who we share data with", `<p>We don't sell personal data or share it for advertising. These providers help us run Flexmatica:</p>${grid("Service providers", [["Provider", "What they do", "Location"],
      ["OVHcloud", "Hosts our servers, database and files", "Canada"],
      ["Claritia, also by Perceptric", "Prepares and delivers our emails, with Amazon Web Services and Resend", "Canada and the United States"],
      ["Stripe", "Processes payments", "United States and other countries where Stripe operates"],
      ["Anthropic", "Provides the AI features", "United States"],
      ["Composio", "Keeps the sign-in for QuickBooks, Xero and Slack, if an agency connects them", "United States"],
      ["Purelymail", "Hosts our own email inbox", "United States"]])}<p>We can also share data in these situations:</p>${list(
      "<b>With apps an agency connects</b>, such as QuickBooks, Xero, Slack, GitHub or another app that receives its updates. The agency chooses these, and their own terms and privacy policies apply.",
      "<b>Between an agency and its clients</b>, as part of the service. For example, everyone who signs a contract receives a copy with its signing record.",
      "<b>With professional advisers and authorities</b>, when the law requires it or when it's needed to protect someone's rights or safety. We share only what is needed.",
      "<b>With a new owner</b>, if our business or part of it is sold or merged. This policy continues to apply to your data, and we'll tell you beforehand.",
    )}`],
    ["transfers", "International transfers", `<p>Our servers are in Canada, and some of our providers are in the United States or other countries. When personal data leaves the European Economic Area, the United Kingdom or Switzerland, we rely on an adequacy decision where one applies, or on standard contractual clauses with the UK and Swiss additions where needed. You can write to us for a copy of the safeguards that apply.</p>`],
    ["how-long", "How long we keep data", `${grid("How long data is kept", [["Data", "How long"],
      ["Account and agency content", "While the agency's account is open. After a deletion request, within 30 days"],
      ["Deleted tasks and pages", "60 days in the trash, then removed for good"],
      ["Conversations with the AI assistant", "30 days after the last message"],
      ["Sign-in and password emails", "About 30 days"],
      ["IP addresses used to limit bookings and form entries", "About a day in most cases"],
      ["IP addresses in signature and payment records", "As long as the record they belong to"],
      ["An agency's change log, if it's turned on", "1 year"],
      ["Technical logs", "A short time. Older entries are overwritten as new ones come in"],
      ["Backups", "Up to 35 days, so deleted data leaves them within that time"],
      ["Our own billing and tax records", "As long as tax and accounting laws require"]])}<p>Some records can't be deleted in the app, such as signed contracts and paid invoices, because both sides may need them as evidence or for their taxes. We can also keep data for longer when the law requires it or while a legal claim is open.</p>`],
    ["security", "How we protect data", `${list(
      "Connections to Flexmatica are encrypted in transit.",
      "Passwords and the keys of connected AI apps are stored as one-way hashes.",
      "Each agency's data is separated by access rules in the database, and roles limit what each team member can see.",
      "Payment details are entered on Stripe's pages.",
      "The database is backed up every day.",
      "Access to our servers is limited to the people who need it to run the service.",
    )}<p>No online service can promise complete security. If a breach puts your data at risk, we'll tell you and the authorities as the law requires. If you notice a security problem, please write to ${MAIL} so we can look into it quickly.</p><p>Quotes, contracts, invoices and client pages open through private links. Anyone who has a link can open it, so it's best to share it only with the people it's meant for.</p>`],
    ["cookies", "Cookies and browser storage", `<p>We set no cookies for advertising or analytics, on our website or in the app. The app uses your browser's own storage to keep you signed in, remember your preferences and save an unfinished form. You can clear this in your browser settings, which also signs you out. Forms that an agency places on its website use the same kind of storage to remember which page or campaign led to a visit, until the tab is closed.</p><p>Stripe uses its own cookies on its payment pages, mainly to prevent fraud. ${out("https://stripe.com/cookies-policy/legal", "Stripe's Cookies Policy")} explains them.</p>`],
    ["your-rights", "Your rights", `<p>Depending on where you live, you can have the right to:</p>${list(
      "see the personal data we hold about you and receive a copy",
      "correct data that is wrong or incomplete",
      "have data deleted, or its use restricted",
      "object to uses that are based on our legitimate interests",
      "receive your data in a format you can take elsewhere",
      "withdraw consent at any time, which doesn't affect earlier use",
    )}<p>Write to ${MAIL} to use any of these rights. We answer within 30 days, or sooner where the law asks for it. We may first check that the request comes from you, and we'll explain our reasons if we can't do what you ask. Using your rights is free and never affects the service you get.</p><p><b>In the EEA, the UK and Switzerland,</b> you can also complain to your local data protection authority. <b>In Canada,</b> you can contact the Office of the Privacy Commissioner or your provincial authority.</p><p><b>In the United States,</b> some states give you similar rights, including the right to appeal our answer by replying to it. We don't sell personal information or share it for targeted advertising, as those laws define the terms. When we handle data for an agency, we act as its service provider.</p>`],
    ["children", "Children", "<p>Flexmatica is made for businesses, and account holders must be at least 18. We don't knowingly collect data from children under 16. If you think a child has given us personal data, please tell us and we'll delete it.</p>"],
    ["changes", "Changes to this policy", "<p>We update this policy when our service or the law changes, and the date at the top shows the latest version. If a change is important, we'll tell account owners by email or in the app at least 30 days before it applies, unless the law requires it sooner.</p>"],
    ["contact", "Contact", `<p>${C.legal}<br>${C.address}<br>${MAIL}</p><p>If anything here is unclear, please write to us. We're happy to explain it.</p>`],
  ],
};

const TERMS = {
  slug: "terms", title: "Terms of service | Flexmatica", h: ["Terms", "of service"],
  desc: "The agreement between your agency and Flexmatica: plans and payment, your data, client payments, signatures and how either side can end it.",
  intro: "These terms are the agreement between your agency and us. They cover what you can expect from Flexmatica, what we ask of you and what happens if something goes wrong.",
  short: [
    "You get 14 days free, without a card. Paid plans renew each month until you cancel.",
    "You can cancel in Settings at any time, and your plan stays on until the end of the month you paid for.",
    "Your content, your clients and your Stripe account stay yours.",
    "You're responsible for your agreements with your clients and for the payments you collect.",
    "Our responsibility for losses is limited, as section 17 explains.",
  ],
  parts: [
    ["agreement", "This agreement", `<p>These terms apply between ${C.legal}, ${C.address}, which trades as Perceptric (“Flexmatica,” “we,” “us”), and the business that opens an account (“you,” “your agency”). By creating an account or using Flexmatica, you accept them. If you do this for a company, you confirm that you're allowed to accept them on its behalf.</p><p>The <a href="#data-processing">data processing terms</a> at the end are part of this agreement. Our <a href="/privacy">privacy policy</a> explains how we handle personal data.</p><p>In these terms, a “client” is anyone you work with through Flexmatica, such as a customer, a lead or a project guest. “Content” is everything you, your team or your clients add to your account.</p>`],
    ["who-can-use", "Who can use Flexmatica", "<p>Flexmatica is for businesses and professionals. You must be at least 18 and able to enter into a contract. You can't use it if sanctions or export laws that apply to you or to us forbid it.</p>"],
    ["your-account", "Your account and team", `${list(
      "Give accurate details and keep them up to date.",
      "Keep sign-in details private. Each person needs their own account.",
      "Owners and admins decide who joins the team and what each person can see and do. You're responsible for what your team does in Flexmatica.",
      `Tell us at ${MAIL} as soon as you can if you think someone has accessed your account without permission.`,
    )}`],
    ["plans", "Free trial and plans", `<p>A new agency can use every feature free for 14 days, and no card is needed. If you don't choose a plan, nothing is charged.</p><p>Our ${out("/pricing", "pricing page")} shows each plan with its price, the number of team members and what it includes. Flexmatica also has reasonable limits, for example on AI use and file storage, which we publish there or show in the app.</p><p>When a trial or plan ends, you can still open and edit what you've made, and you can't add or send new work until you choose a plan. Payments your clients have already agreed to continue, as section 7 explains.</p>`],
    ["paying-us", "Paying for your plan", `${list(
      "<b>Renewal.</b> Plans are paid in advance and renew every month at the current price until you cancel. By choosing a plan, you authorize us to charge your payment method through Stripe each month.",
      "<b>Cancelling.</b> You can cancel in Settings, under Plan, at any time. Your plan stays on until the end of the month you paid for.",
      "<b>Switching.</b> When you move to a larger plan, you pay the difference for the rest of the month. When you move to a smaller plan, the unused amount counts toward your next bill. A smaller plan must have room for your team, including open invitations.",
      "<b>Failed payments.</b> If a payment fails, we tell the owner and Stripe tries again. If it still fails, the plan ends.",
      "<b>Refunds.</b> We don't refund a month that has started, except where the law requires it or where these terms say so. If you believe a charge is wrong, please write to us so we can put it right.",
      "<b>Taxes.</b> Prices don't include taxes. We add them where we're required to collect them.",
      "<b>Price changes.</b> We'll email the account owner at least 30 days before a new price applies to you. You can cancel before it starts.",
    )}`],
    ["your-clients", "You and your clients", `<p>Flexmatica gives you tools to work with your clients. The agreements you make with them are between you and them, and we aren't a party to them. You are responsible for:</p>${list(
      "the services you sell, your prices, and the accuracy of your quotes, contracts and invoices",
      "charging the right taxes and keeping the records your business needs",
      "answering your clients' questions, complaints, refund requests and disputes",
      "having permission to contact the people you add, and following the laws on email, privacy and consumer protection that apply to you",
    )}`],
    ["client-payments", "Collecting payments with Stripe", `<p>To collect payments from clients, you connect your own Stripe account. Stripe provides the payment processing, and your use of it is covered by the ${out("https://stripe.com/legal/connect-account", "Stripe Connected Account Agreement")}, which includes the Stripe Services Agreement. Stripe can review, limit or close an account under those terms. ${STRIPE} explains how it handles data.</p><p><b>What we do.</b> We create and manage charges, saved payment methods, customers and refunds in your Stripe account as you set them up in Flexmatica. We also read account status, disputes, fees and payouts to show them to you and prepare reports. We aren't a bank or a payment processor, we never hold your clients' money, and we don't take a share of your payments. Stripe charges you its own fees.</p><p><b>What you authorize.</b> You give us permission to do this for you, and to exchange the data needed for it with Stripe, including data about you and your clients.</p><p><b>What you're responsible for.</b></p>${list(
      "Charge clients only what they have agreed to, and get any permission that card or bank rules require.",
      "Cover refunds, chargebacks, returned bank payments, fees and fines that relate to your clients' payments.",
      "Follow Stripe's terms, including its list of restricted businesses.",
      "Check your scheduled payments from time to time, and tell us promptly if something looks wrong.",
    )}<p><b>When your plan ends.</b> Recurring charges and payment plans your clients have agreed to continue, so your income isn't interrupted. You can pause or end a client's billing in Flexmatica at any time. Disconnecting Stripe also stops new charges through Flexmatica.</p>`],
    ["signatures", "Contracts and electronic signatures", `<p>Flexmatica lets you send documents for electronic signature and keeps a record of who signed, when and what they agreed to. Many countries accept electronic signatures for most business agreements. Some documents need another form, and the rules differ by place.</p><p>You decide whether an electronic signature suits your document, and you're responsible for its wording. Keep your own copy of important agreements. We don't give legal, tax or accounting advice, and nothing in Flexmatica replaces it, including templates and AI drafts.</p>`],
    ["content", "Your content", `<p>Your content belongs to you or to the people who gave it to you. You give us permission to host, copy, display and send it only as needed to provide, protect and support Flexmatica, and to meet our legal duties. This permission ends when the content is deleted, apart from backups, which expire on their own.</p><p>You confirm that you have the rights to the content you add and that it doesn't break the law or anyone's rights. You can export your lists to a spreadsheet and download your documents while your account is open. It's a good idea to do so before closing it.</p>`],
    ["ai", "AI features", `<p>AI can help you draft proposals and answer questions about your work. Its answers can be wrong or incomplete, so please check names, prices, dates and claims before you rely on them or send them to a client. You're responsible for what you send. The drafts made for you are your content, as far as the law allows. Other people can receive similar results.</p><p>AI features send the content needed for your request to our AI provider. Our <a href="/privacy#ai">privacy policy</a> describes this. You can't use them in ways that break ${out("https://www.anthropic.com/legal/aup", "Anthropic's Usage Policy")}.</p>`],
    ["connected-apps", "Connected apps", "<p>You can connect other services, such as QuickBooks, Xero, Slack, GitHub, ChatGPT and Claude. By connecting one, you allow us to exchange the data that the connection needs. Those services are run by other companies under their own terms, and we aren't responsible for them. They can change or stop, which may affect the connection. You can disconnect them in Settings.</p>"],
    ["fair-use", "Acceptable use", `<p>To keep Flexmatica safe for everyone, you can't use it to:</p>${list(
      "break the law, commit fraud, or charge people without their permission",
      "send spam, or messages that mislead people about who you are",
      "harass or harm people, or violate their privacy or intellectual property rights",
      "upload malware, test our security without written permission, or try to access other accounts",
      "overload the service, get around its limits, or collect data from it by automated means other than the connections we offer",
      "resell, copy or reverse engineer the service, or use it to build a competing product, except where the law allows this regardless of these terms",
      "store health records, full card numbers, government ID numbers or similar sensitive data",
    )}<p>If you find a security problem, please report it to ${MAIL}. We appreciate reports made in good faith.</p>`],
    ["our-service", "Our service and our rights", `<p>We work to keep Flexmatica available, secure and useful. We can improve or change features, and we'll tell you beforehand if we remove something important that your plan includes. If such a change makes Flexmatica unsuitable for you, you can cancel and we'll refund the unused part of the month.</p><p>We give support by email at ${MAIL}. Studio customers' questions are handled first.</p><p>Flexmatica, including its software, design and name, belongs to us and our licensors. These terms give you a limited, non-exclusive, non-transferable right to use it during your trial or plan. If you send us ideas or feedback, we can use them without owing you anything.</p>`],
    ["confidentiality", "Confidentiality", "<p>Each of us may learn information about the other that is clearly confidential, such as your content or details of our security. Each side agrees to protect it with reasonable care, use it only for this agreement, and share it only with people who need it and are bound to protect it. This doesn't apply to information that is public, already known, received lawfully from someone else or developed independently. Either side can disclose information when the law requires it.</p>"],
    ["ending", "Suspending and ending an account", `<p><b>You</b> can stop using Flexmatica at any time. To delete your account and its content, write to ${MAIL} from the owner's email address. Please end your clients' recurring billing first, or ask us to help.</p><p><b>We</b> can suspend or end an account if you seriously or repeatedly break these terms, if a plan payment stays unpaid, if the law or Stripe requires it, or if the account puts other people or the service at risk. We'll give you notice and time to fix the problem where that's reasonable. In urgent cases we may act first and explain afterward.</p><p>We can also end this agreement for other reasons with at least 60 days' notice. If we do, we'll refund any unused part of a paid month.</p><p><b>After an account ends,</b> you can ask for an export of your content within 30 days, unless the law prevents us from giving it. We then delete it as described in our <a href="/privacy#how-long">privacy policy</a>. Sections that by their nature should continue, such as those on payments owed, confidentiality, liability and disputes, stay in effect.</p>`],
    ["warranty", "What we can't promise", "<p>We provide Flexmatica with reasonable care and skill. Beyond that, and as far as the law allows, <b>the service is provided “as is” and “as available,” without warranties of any kind, whether express or implied, including implied warranties of merchantability, fitness for a particular purpose and non-infringement.</b> We don't promise that it will always be available or free of errors, that every payment will succeed or that it will lead to a particular business result.</p>"],
    ["liability", "Limits on liability", `<p>As far as the law allows:</p>${list(
      "<b>Neither side is liable for indirect, incidental, special, consequential or punitive damages, or for lost profits, revenue, goodwill or data,</b> even if it knew they were possible.",
      "<b>Each side's total liability under this agreement is limited to the amount you paid us for Flexmatica in the 12 months before the event that caused the claim, or 100 US dollars if that is higher.</b>",
    )}<p>These limits don't apply to the amounts you owe for your plan, your duties under sections 7 and 18, or misuse of the other side's intellectual property. Nothing in these terms limits liability that can't be limited by law, such as liability for fraud, or for death or personal injury caused by negligence.</p>`],
    ["claims", "Claims by others", "<p>If someone else brings a claim against us because of your content, your services, your agreements or payments with clients, or your breach of these terms, you agree to cover the resulting damages and reasonable legal costs. We'll tell you about the claim promptly, let you lead the defense and cooperate at your expense. You can't settle a claim in a way that puts an obligation on us without our written consent.</p><p>If someone claims that Flexmatica itself infringes their intellectual property, we'll defend you on the same basis. This doesn't cover claims caused by your content, by changes you made or by use with products we didn't provide.</p>"],
    ["changes", "Changes to these terms", "<p>We can update these terms as our service or the law changes. We'll tell the account owner by email or in the app at least 30 days before an important change applies, unless the law requires it sooner. If you don't agree, you can cancel before that date. Using Flexmatica afterward means you accept the new terms.</p>"],
    ["law", "Governing law and disputes", `<p>Please contact us first if there's a problem, because most can be solved with a conversation. Both sides agree to try to resolve a dispute informally for 30 days before going to court, unless an urgent court order is needed.</p><p>This agreement is governed by the laws of ${C.law}, without regard to its rules on conflicts of law. The courts of ${C.courts} have exclusive jurisdiction. The United Nations Convention on Contracts for the International Sale of Goods doesn't apply. If mandatory laws where you live give you other rights, you keep them.</p>`],
    ["general", "General terms", `${list(
      "<b>Whole agreement.</b> These terms, with the documents they link to, are the entire agreement about Flexmatica. They replace earlier ones.",
      "<b>Validity.</b> If a court finds one part invalid, the rest stays in effect.",
      "<b>No waiver.</b> Not enforcing a term right away doesn't mean giving it up.",
      "<b>Transfer.</b> You can't transfer this agreement without our written consent. We can transfer it as part of a merger, sale or reorganization, and we'll tell you if we do.",
      "<b>Events beyond control.</b> Neither side is responsible for delays caused by events it couldn't reasonably control. This doesn't excuse payments that are due.",
      `<b>Notices.</b> We send notices to the account owner's email address or show them in the app. Please send yours to ${MAIL}.`,
      "<b>Independent parties.</b> This agreement doesn't create a partnership, an agency relationship or employment between us, and it gives no rights to anyone else.",
    )}`],
    ["contact", "Contact", `<p>${C.legal}<br>${C.address}<br>${MAIL}</p><p>If you have a question before you sign up, please ask. We're glad to help.</p>`],
    ["data-processing", "Annex: data processing terms", `<p>These terms apply when we handle personal data for you as a processor or service provider, for example under the GDPR, the UK GDPR or US state privacy laws. Words such as “controller,” “processor” and “personal data” have the meaning those laws give them. If this annex and the rest of the agreement conflict about personal data, this annex applies.</p>${grid("Details of the processing", [["Item", "Details"],
      ["Subject and purpose", "Providing Flexmatica to you, including hosting, sending messages, creating payments, AI features you use and support"],
      ["Duration", "For as long as your account is open, and until the data is deleted afterward"],
      ["People", "Your team members, clients, leads, contacts, project guests and the people who complete your forms"],
      ["Types of data", "Contact and business details, communications, contracts and signatures, billing and payment records, bookings, form answers, project content, files and technical data such as IP addresses"],
      ["Sensitive data", "None intended. You agree not to add it"]])}${list(
      "<b>Your instructions.</b> We process the data only on your documented instructions, including for transfers to other countries. These terms and your use of Flexmatica's features are your instructions. If the law requires something else, we'll tell you first unless it forbids that. We'll also tell you if we believe an instruction breaks data protection law.",
      "<b>Your role.</b> You make sure you have a legal basis for the data you add and that people have been properly informed.",
      "<b>Confidentiality.</b> Everyone we allow to access the data is bound to keep it confidential.",
      "<b>Security.</b> We take appropriate technical and organizational measures, including those listed in our <a href=\"/privacy#security\">privacy policy</a>. We can update them as long as the level of protection doesn't go down.",
      "<b>Sub-processors.</b> You give us general permission to use the providers listed in our <a href=\"/privacy#who-we-share-with\">privacy policy</a>. We require them to protect the data under terms equivalent to these, and we remain responsible for their work. We'll tell you at least 30 days before we add or replace one. If you have a reasonable data protection objection that we can't resolve, you can cancel and we'll refund the unused part of the month.",
      "<b>Requests from people.</b> We help you answer requests from people who use their rights. If we receive one directly, we pass it on to you.",
      "<b>Personal data breaches.</b> We'll tell you without undue delay after we learn of a breach that affects your data, and within 72 hours where feasible. We'll share what we know so that you can meet your own duties.",
      "<b>Help with compliance.</b> We give you reasonable help with security duties, impact assessments and questions from authorities, taking into account the information we have.",
      "<b>Deletion and return.</b> When the service ends, we delete the data or return it to you, as you choose, within 30 days. Copies in backups expire within a further 35 days. We can keep what the law requires.",
      "<b>Audits.</b> We give you the information needed to show that we meet these duties. If that isn't enough, you or an independent auditor bound to confidentiality can carry out an audit once a year, or after a breach. We ask for 30 days' notice, and each side covers its own costs.",
      "<b>International transfers.</b> Where the GDPR requires a transfer tool, the European Commission's standard contractual clauses (Decision 2021/914) are part of this agreement. Module Two applies when you are a controller, and Module Three when you are a processor. The UK Addendum and the changes needed for Switzerland apply where relevant. The details above and the lists in our privacy policy complete their annexes.",
      "<b>US state laws.</b> We don't sell or share the data. We don't keep, use or disclose it outside our direct business relationship with you or for any purpose other than providing the service, and we don't combine it with data from other sources except as those laws allow. We'll tell you if we can no longer meet these duties, and you can take reasonable steps to stop and correct unauthorized use.",
    )}`],
  ],
};
export const LEGAL = [PRIVACY, TERMS];
const num = (p, i) => (p.parts[i][0] === "data-processing" ? "" : `${i + 1}. `);
/** The words of a page. Headings carry their numbers, because the text refers to them. */
export const legal = (p) => `<article class="wrap legal"><div class="top"><h1>${p.h[0]} <b>${p.h[1]}</b></h1><p class="soft">Last updated: ${C.date}</p><p>${p.intro}</p></div>
<nav aria-label="On this page"><h2>On this page</h2><ol>${p.parts.map(([id, t], i) => `<li><a href="#${id}">${num(p, i)}${t}</a></li>`).join("")}</ol></nav>
<div class="text"><div class="short"><h2>The short version</h2>${list(...p.short)}<p class="soft">This summary is here to help you. The full text below is what applies.</p></div>
${p.parts.map(([id, t, body], i) => `<section id="${id}"><h2>${num(p, i)}${t}</h2>${body}</section>`).join("\n")}</div></article>`;
