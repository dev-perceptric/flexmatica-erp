import { ArrowRight, Calculator, Check, CreditCard, FileSpreadsheet, Globe, GripVertical, Mail, MessageSquareText, MousePointer2, PenLine, Puzzle, Sparkles, Store, Truck } from "lucide-react";
import { Cube } from "@/components/Cube";
import { Figure } from "@/components/Figure";
import { Header } from "@/components/Header";
import { Icon } from "@/components/icons";
import { News, PauseButton } from "@/components/Moving";
import { Team } from "@/components/Panels";
import { Industries, Modules } from "@/components/Sections";
import { GROUPS, LEDE, LINKS, QUESTIONS, WHO } from "@/content";

const TOOLS = [Store, Calculator, Truck, Mail, FileSpreadsheet, Globe, CreditCard, MessageSquareText];
const Mark = ({ size = 34 }) => <img src="/logo/mark.svg" alt="" width={size} height={Math.round(size * 1.15)} />;
const STEPS = [[Mail, "Email comes in", "ink"], [PenLine, "AI drafts the order", "white"], [Check, "You approve it", "hot"], [MessageSquareText, "Or just ask it", "ink"]] as const;

export default function Home() {
  return (
    <>
      <a href="#main" className="skip">Skip to the page</a>
      <News />
      <Header />
      <main id="main">
        <section className="hero"><div className="w">
          <div>
            <h1>Flexible ERP: <br />Fitted to you, <br />ready to grow</h1>
            <p className="lede">{LEDE}</p>
            <a href={LINKS.demo} className="btn">Get a demo</a>
          </div>
          <Cube />
        </div></section>

        <section id="soon" className="soon"><div className="w">
          <span className="tag">Coming soon</span>
          <h2>Let AI do the typing for you</h2>
          <p>AI reads your customers' emails and drafts the orders. You check them and say yes. <a href="#ai">Read more</a></p>
          <ul>{STEPS.map(([I, name, tone]) => <li key={name} className={tone}><I size={21} aria-hidden />{name}</li>)}</ul>
        </div></section>

        <section className="kinds"><div className="w">
          <h2>Flexmatica is made for growing businesses</h2>
          <ul>{WHO.map((w) => <li key={w.id}><a href={`#${w.id}`}><Icon name={w.id} size={24} />{w.name}</a></li>)}</ul>
        </div></section>

        <section id="built" className="built"><div className="w">
          <h2>ERP built for the people who use it</h2>
          <div className="bento">
            <article className="cream wide">
              <div className="txt"><h3>Fitted to your business</h3><p>Start with ready-made parts, then change them to match how you work. Add your own fields, create new kinds of records without code and set the steps a task should follow.</p><a href="#custom" className="btn line">See how it adapts</a></div>
              <div className="order" aria-hidden>
                <div className="sheet">
                  <div className="bar"><span><PenLine size={18} /></span><div><b>Your order form</b><small>Drag in the details you need</small></div></div>
                  <dl><div><dt>Customer</dt><dd>Harbor Café</dd></div><div><dt>Total</dt><dd>$1,240</dd></div><div className="gap" /><div><dt>Price list</dt><dd>Café</dd></div><div><dt>Placed by</dt><dd>Sam</dd></div></dl>
                  <div className="field"><GripVertical size={17} /><span>Delivery day</span><b>Tuesday</b><MousePointer2 size={22} className="cursor" /></div>
                </div>
                <div className="mini"><b>Your fields</b><span>Gate code</span><span>Site contact</span><span>Roast level</span><span className="plus">+ New field</span></div>
              </div>
            </article>
            <article className="ink half">
              <div className="txt"><h3>Automate everyday work with AI <span className="tag">Coming soon</span></h3><p>AI reads an email, drafts the order and waits for your yes. You'll also be able to ask it about your products and customers.</p><a href="#ai" className="btn line">Learn more</a></div>
              <div className="flow" aria-hidden><span><Mail size={18} />“12 bags of House blend, please”</span><span className="hot"><Sparkles size={18} />Draft order ready to check</span></div>
            </article>
            <article className="tint half">
              <div className="txt"><h3>Connect to your other tools</h3><p>Send data to and from the software you already use. Link your online store, accounting, shipping and more through our API and webhooks.</p><a href="#connect" className="btn line">Explore connections</a></div>
              <div className="hub" aria-hidden>
                <svg viewBox="-100 -100 200 200">{TOOLS.map((_, i) => { const a = (i / 8) * Math.PI * 2 + .39; return <line key={i} x2={Math.cos(a) * 76} y2={Math.sin(a) * 76} />; })}</svg>
                {TOOLS.map((I, i) => { const a = (i / 8) * Math.PI * 2 + .39; return <span key={i} style={{ left: `${(50 + Math.cos(a) * 38).toFixed(2)}%`, top: `${(50 + Math.sin(a) * 38).toFixed(2)}%` }}><I size={24} /></span>; })}
                <span className="core"><Mark /></span>
              </div>
            </article>
            <article className="gray most">
              <div className="txt"><h3>The right access for everyone</h3><p>Choose what each person can see and do. Record the hours your team works, and see who changed what and when.</p><a href="#team" className="btn line">See team tools</a></div>
              <Team />
            </article>
            <article className="brown less">
              <div className="txt"><h3>Flexible, modular and simple</h3><p>Use the parts you need today and leave the rest. When your business grows, add more without starting over.</p><a href="#modules" className="btn line">Learn more</a></div>
              <span className="corner" aria-hidden><Puzzle size={20} /></span>
            </article>
          </div>
        </div></section>

        <section id="who" className="who"><div className="w"><h2>Fit for every kind of business</h2><Industries /></div></section>

        <section id="modules" className="modules"><div className="w"><h2>Ready-to-use modules <br />for your business</h2><Modules /></div></section>

        <section id="connect" className="connect"><div className="w">
          <article>
            <div className="art cream" aria-hidden><div className="rings"><i /><i /><i /></div><span><FileSpreadsheet size={32} /></span><ArrowRight size={26} /><span className="core"><Mark size={40} /></span></div>
            <h3>Bring your spreadsheets with you</h3>
            <p>Import your customer list from a spreadsheet, so you don't have to start from nothing.</p>
            <a href={LINKS.demo} className="btn">Get a demo</a>
          </article>
          <article>
            <div className="art tiles" aria-hidden><div>{[...TOOLS, ...TOOLS, ...TOOLS].slice(0, 20).map((I, i) => <span key={i}>{i % 9 === 6 ? <Mark /> : <I size={30} />}</span>)}</div></div>
            <h3>Connect the tools you need</h3>
            <p>Our API and webhooks send data to and from your other software, so nobody has to copy it by hand.</p>
            <a href="#ai" className="btn line">See connections</a>
          </article>
        </div></section>

        <section className="show"><div className="w">
          <div><h2>See how your business would run on Flexmatica</h2><a href={LINKS.demo} className="btn line">Get a demo</a></div>
          <img src="/photos/hero-left.webp" alt="A café owner smiling with her arms crossed" width={620} height={700} loading="lazy" />
          <div><p>Show us how you work today. We'll walk you through the same day in Flexmatica, and tell you if it isn't a fit.</p><small>A demo with the Flexmatica team</small></div>
        </div></section>

        <section className="ideas"><div className="w">
          <h2>Three ideas behind Flexmatica</h2>
          <ul>
            <li><Figure name="fit" className="hotbg" /><div><small>One system</small><h3>Everyone works from the same customers, orders and numbers</h3></div></li>
            <li><Figure name="format" className="creambg" /><div><small>Your way</small><h3>Your fields, your steps, your approvals</h3></div></li>
            <li><Figure name="racks" className="inkbg" /><div><small>Room to grow</small><h3>Add what you need when you need it</h3></div></li>
          </ul>
        </div></section>

        <section id="questions" className="faq"><div className="w">
          <h2>Frequently asked questions</h2>
          {QUESTIONS.map(([q, a]) => <details key={q} name="faq"><summary>{q}</summary><p>{a}</p></details>)}
        </div></section>

        <section className="end"><div className="w">
          <h2>Ready for an ERP <br />that fits?</h2>
          <p>A flexible, modular ERP. Ready for today, easy to change tomorrow.</p>
          <a href={LINKS.demo} className="btn line">Get a demo</a>
          <div className="peek" aria-hidden>
            <div className="card"><div className="bar"><span><Icon name="stock" /></span><div><b>Stock</b><small>See what's on every shelf</small></div></div><ul><li>House blend, 1 kg<em>84</em></li><li className="lit">Oat cups, box of 50<em>12</em></li><li>Canvas tote<em>61</em></li></ul></div>
            <div className="card ring"><b>This week</b><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="48" /><circle cx="60" cy="60" r="48" pathLength={100} strokeDasharray="62 38" className="a" /><circle cx="60" cy="60" r="48" pathLength={100} strokeDasharray="20 80" strokeDashoffset={-64} className="b" /><text x="60" y="62">48</text><text x="60" y="79" className="s">orders</text></svg></div>
            <div className="card"><div className="bar"><span><Icon name="customers" /></span><div><b>Customers</b><small>Everything in one place</small></div></div><ul><li>Harbor Café<em>2 open</em></li><li className="lit">Field &amp; Fern<em>Quote</em></li><li>Lumen Books<em>1 open</em></li></ul></div>
          </div>
        </div></section>
      </main>

      <footer className="foot"><div className="w">
        <img src="/logo/logo.svg" alt="Flexmatica" width={210} height={44} />
        <nav aria-label="Features"><h2>Features</h2><ul>{GROUPS.map((g) => <li key={g.id}><a href={`#${g.id}`}>{g.name}</a></li>)}</ul></nav>
        <nav aria-label="Who it's for"><h2>Who it's for</h2><ul>{WHO.map((g) => <li key={g.id}><a href={`#${g.id}`}>{g.name}</a></li>)}</ul></nav>
        <nav aria-label="Company"><h2>Company</h2><ul><li><a href={LINKS.demo}>Get a demo</a></li><li><a href="#questions">Questions</a></li><li><a href={LINKS.login}>Log in</a></li></ul></nav>
        <div className="last"><p>Photos are from <a href="https://burst.shopify.com">Burst</a> and <a href="https://nappy.co">Nappy</a>. The people in them aren't our customers or staff.</p><PauseButton /><p>© 2026 Flexmatica</p></div>
      </div></footer>
    </>
  );
}
