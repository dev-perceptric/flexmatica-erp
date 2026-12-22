"use client";

import { ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GROUPS, LINKS, WHO } from "@/content";
import { Icon } from "./icons";

const MENUS = [
  { name: "Features", items: GROUPS.map((g) => ({ id: g.id, name: g.name, text: g.line })), card: { icon: "custom", href: "#built", name: "What makes it flexible?", text: "See how you can change Flexmatica to match the way you work." } },
  { name: "Who it's for", items: WHO.map((w) => ({ id: w.id, name: w.name, text: w.short })), card: { icon: "stock", href: LINKS.demo, name: "Not sure it fits?", text: "Show us how your business runs and we'll tell you." } },
];

export function Header() {
  const [open, setOpen] = useState(-1);
  const [phone, setPhone] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const shut = () => { setOpen(-1); setPhone(false); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") shut(); };
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) shut(); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", away);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", away); };
  }, []);
  return (
    <header ref={ref} className={`head ${phone ? "phone" : ""}`} onClick={(e) => { if ((e.target as Element).closest("a")) shut(); }}>
      <div className="w">
        <a href="#main" className="brand"><img src="/logo/logo.svg" alt="Flexmatica" width={150} height={31} /></a>
        <button type="button" className="burger" aria-expanded={phone} aria-controls="menu" aria-label="Menu" onClick={() => setPhone(!phone)}>{phone ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}</button>
        <nav id="menu" aria-label="Main">
          {MENUS.map((m, i) => (
            <div key={m.name} className="drop">
              <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>{m.name}<ChevronDown size={16} aria-hidden /></button>
              <div className="mega" hidden={open !== i}><div className="w">
                <ul>{m.items.map((x) => <li key={x.id}><a href={`#${x.id}`}><span className="chip"><Icon name={x.id} size={15} /></span><b>{x.name}</b><span>{x.text}</span></a></li>)}</ul>
                <a href={m.card.href} className="card"><span className="chip"><Icon name={m.card.icon} size={22} /></span><b>{m.card.name}</b><span>{m.card.text}</span></a>
              </div></div>
            </div>
          ))}
          <a href="#connect">Connections</a>
          <a href="#questions">Questions</a>
          <a href={LINKS.login} className="login">Log in</a>
          <a href={LINKS.demo} className="btn line">Get a demo</a>
        </nav>
      </div>
    </header>
  );
}
