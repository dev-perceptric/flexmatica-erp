import { ArrowDown, History, Package, ReceiptText, ShoppingCart, Tag, Users } from "lucide-react";
import { Figure } from "@/components/Figure";
import { Hex } from "@/components/Hex";
import { ChangingWord, PauseButton, Strip, Tidy } from "@/components/Moving";
import { Product } from "@/components/Panels";
import { LEDE, LINKS, MESS, QUESTIONS, WHO, WORDS } from "@/content";

const ICONS = { stock: Package, orders: ShoppingCart, customers: Users, prices: Tag, history: History, invoices: ReceiptText };
const Demo = ({ className = "" }) => <a href={LINKS.demo} className={`btn ${className}`}>Book a demo</a>;

export default function Home() {
  const strip = Array.from({ length: 14 }, (_, i) => `/photos/strip-${String(i + 1).padStart(2, "0")}.webp`);
  return (
    <>
      <a href="#main" className="skip">Skip to the page</a>
      <header className="head"><div className="w">
        <a href="#main" className="brand"><img src="/logo/logo.svg" alt="Flexmatica" width={176} height={37} /></a>
        <nav aria-label="Main"><a href="#features">Features</a><a href="#who">Who it's for</a><a href="#questions">Questions</a></nav>
        <a href={LINKS.login} className="login">Log in</a>
        <Demo />
      </div></header>

      <main id="main">
        <section className="hero"><div className="w">
          <div className="side l"><Hex photo="hero-left" alt="A café owner smiling with her arms crossed" /><Figure name="slow" /></div>
          <div className="mid">
            <h1><span aria-hidden>The ERP that fits your</span><ChangingWord words={WORDS} /><span className="sr">The ERP that fits your business</span></h1>
            <p className="lede">{LEDE}</p>
            <div className="acts"><Demo className="big" /><a href="#features" className="more">See what it does<ArrowDown size={18} aria-hidden /></a></div>
          </div>
          <div className="side r"><Hex photo="hero-right" alt="A man laughing with his head back" /><Figure name="drawer" /></div>
        </div></section>

        <section id="features" className="see"><div className="w">
          <h2 className="sr">What Flexmatica does</h2>
          <Product />
          <p className="small">Drawings with made-up companies, to show what each part does. The buttons in them work.</p>
        </div></section>

        <section className="made">
          <h2>For businesses that make, move and sell things</h2>
          <Strip>{[...strip, ...strip].map((src, i) => <img key={i} src={src} alt="" width={280} height={200} loading="lazy" />)}</Strip>
        </section>

        <section className="mess"><div className="w">
          <div className="txt">
            <h2>Too many places to look? Make it one.</h2>
            <p>Orders in the inbox. Stock in a spreadsheet. Prices in someone's head. Flexmatica puts them together, so everyone sees the same thing.</p>
            <Demo />
          </div>
          <Tidy>
            <div className="frame" aria-hidden><img src="/logo/logo.svg" alt="" width={132} height={28} /></div>
            <ul>{MESS.map((m) => {
              const Icon = ICONS[m.icon];
              return <li key={m.after} className={m.kind}><span className="was">{m.before}</span><span className="now"><Icon size={20} aria-hidden />{m.after}</span></li>;
            })}</ul>
          </Tidy>
        </div></section>

        <section className="three"><div className="w">
          <article className="one"><div><h2>One system</h2><p>Everyone works from the same customers, orders and numbers.</p></div><Figure name="fit" className="on-orange" /></article>
          <article className="way"><h2>Your way</h2><p>Your fields, your steps, your approvals.</p><Figure name="format" /></article>
          <article className="grow"><h2>Room to grow</h2><p>Add what you need when you need it.</p><Figure name="elevator" /></article>
        </div></section>

        <section id="who" className="who"><div className="w">
          <h2>Who uses an ERP like this</h2>
          <p className="under">If you've outgrown spreadsheets and disconnected apps, you're in the right place.</p>
          <ul>{WHO.map((c) => <li key={c.name}><img src={`/photos/${c.photo}.webp`} alt={c.alt} width={900} height={680} loading="lazy" /><h3>{c.name}</h3><p>{c.text}</p><p className="like">{c.like}</p></li>)}</ul>
        </div></section>

        <section id="questions" className="faq"><div className="w">
          <img src="/photos/faq.webp" alt="A woman in a striped top laughing with her arms crossed" width={900} height={1200} loading="lazy" />
          <div>
            <h2>Good questions</h2>
            {QUESTIONS.map(([q, a], i) => <details key={q} name="faq" open={i === 0}><summary>{q}</summary><p>{a}</p></details>)}
          </div>
        </div></section>

        <section className="end"><div className="w">
          <Hex photo="close-left" alt="A shop owner in a blue apron smiling" className="l" />
          <div className="mid">
            <Figure name="racks" className="on-ink" />
            <h2>Let's see if it fits</h2>
            <p>Show us how your business runs. We'll show you Flexmatica.</p>
            <Demo className="big" />
          </div>
          <Hex photo="close-right" alt="A woman in a yellow top smiling" className="r" />
        </div></section>
      </main>

      <footer className="foot"><div className="w">
        <img src="/logo/logo-on-dark.svg" alt="Flexmatica" width={176} height={37} />
        <nav aria-label="Footer"><a href="#features">Features</a><a href="#who">Who it's for</a><a href="#questions">Questions</a><a href={LINKS.demo}>Book a demo</a><a href={LINKS.login}>Log in</a></nav>
        <PauseButton />
        <p>Photos are from <a href="https://burst.shopify.com">Burst</a> and <a href="https://nappy.co">Nappy</a>. The people in them aren't our customers or staff.</p>
      </div></footer>
    </>
  );
}
