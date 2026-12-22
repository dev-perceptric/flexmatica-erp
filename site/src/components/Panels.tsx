"use client";

import { Check, House, Package, ReceiptText, ShoppingCart, ThumbsUp, Truck, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { PURCHASING } from "@/content";
import { Tabs } from "./Moving";

// Pictures of the app, drawn as HTML with made-up companies. They show what each part is for, not the exact screens.
const NAV = [["Home", House], ["Customers", Users], ["Sales", ShoppingCart], ["Stock", Package], ["Invoices", ReceiptText], ["Approvals", ThumbsUp]] as const;

function App({ on, title, side, children }: { on: string; title: string; side?: string; children: ReactNode }) {
  return (
    <div className="app">
      <div className="rail" aria-hidden>
        <img src="/logo/mark-on-dark.svg" alt="" width={26} height={30} />
        {NAV.map(([name, Icon]) => <span key={name} className={name === on ? "on" : ""}><Icon size={18} />{name}</span>)}
      </div>
      <div className="main">
        <div className="top"><b>{title}</b>{side && <span>{side}</span>}</div>
        {children}
      </div>
    </div>
  );
}
const Say = ({ title, text }: { title: string; text: string }) => <div className="say"><h3>{title}</h3><p>{text}</p></div>;

function Sales() {
  const rows = [["1048", "Harbor Café", "$1,240", "Packing", "Tue", "a"], ["1047", "Lumen Books", "$386", "New", "Wed", ""], ["1046", "Field & Fern", "$2,905", "Ready", "Tue", "a"], ["1045", "Ode Studio", "$718", "Sent", "Mon", "g"], ["1044", "Northside Bikes", "$1,532", "Sent", "Mon", "g"]];
  return (
    <>
      <Say title="Every order in one list" text="See who ordered, what it's worth and where it is. Add the details your team cares about, like a delivery day." />
      <App on="Sales" title="Orders" side="5 this week">
        <table>
          <thead><tr><th>Order</th><th>Customer</th><th className="r">Total</th><th>Stage</th><th className="own">Delivery day<i>Your own field</i></th></tr></thead>
          <tbody>{rows.map(([n, who, sum, stage, day, tone]) => <tr key={n}><td>#{n}</td><td><b>{who}</b></td><td className="r">{sum}</td><td><span className={`pill ${tone}`}>{stage}</span></td><td className="own">{day}</td></tr>)}</tbody>
        </table>
      </App>
    </>
  );
}

function Stock() {
  const rows = [["House blend, 1 kg", "Shelf A2", 84, 96], ["Oat cups, box of 50", "Shelf B1", 12, 80], ["Canvas tote", "Shelf C4", 61, 80], ["Ceramic mug, sand", "Back room", 33, 60]] as const;
  return (
    <>
      <Say title="Know what you have, and where" text="One count for the whole team, down to the shelf. No more walking to the back to check." />
      <App on="Stock" title="Stock" side="Main warehouse">
        <ul className="stock">{rows.map(([name, place, n, of]) => <li key={name}><div><b>{name}</b><span>{place}</span></div><i><b style={{ width: `${(n / of) * 100}%` }} className={n < 20 ? "low" : ""} /></i><em>{n}</em></li>)}</ul>
      </App>
    </>
  );
}

function Approvals() {
  const [yes, setYes] = useState<number[]>([]);
  const asks = [["Discount for Harbor Café", "Asked by Sam, 12% off order 1048"], ["New price for ceramic mugs", "Asked by Priya, $18 to $21"], ["Refund for Lumen Books", "Asked by Leo, $42"]];
  return (
    <>
      <Say title="The right person says yes" text="Choose which steps need an OK and who gives it. Everyone can see what's waiting and on whom." />
      <App on="Approvals" title="Waiting for you" side={`${asks.length - yes.length} left`}>
        <ul className="asks">{asks.map(([what, who], i) => (
          <li key={what}><div><b>{what}</b><span>{who}</span></div>
            {yes.includes(i) ? <span className="pill g"><Check size={15} aria-hidden />Approved</span> : <button type="button" onClick={() => setYes([...yes, i])} aria-label={`Approve: ${what}`}>Approve</button>}
          </li>
        ))}</ul>
      </App>
    </>
  );
}

function Customers() {
  const log = [["Order 1048 placed", "Today"], ["Sam noted: prefers morning drop-off", "Mon"], ["Invoice 1031 sent", "12 May"]];
  return (
    <>
      <Say title="The whole story of a customer" text="Their orders, prices, invoices and notes on one page, so anyone on the team can pick up the phone." />
      <App on="Customers" title="Harbor Café" side="Customer since 2021">
        <dl className="facts"><div><dt>Contact</dt><dd>Dana Ruiz</dd></div><div><dt>Price list</dt><dd>Café</dd></div><div><dt>Open orders</dt><dd>2</dd></div></dl>
        <ul className="log">{log.map(([what, when]) => <li key={what}><b>{what}</b><span>{when}</span></li>)}</ul>
      </App>
    </>
  );
}

function Purchasing() {
  const rows = [["P-212", "Bright Mills", "$3,400", "Ordered", "a"], ["P-211", "Clay & Co", "$960", "Arrived", "g"], ["P-210", "Paper House", "$410", "Draft", ""]];
  return (
    <>
      <Say title="Buy from suppliers without the back and forth" text="See what's on order, what has arrived and what it cost." />
      <App on="Stock" title="Purchase orders" side="3 open">
        <table><thead><tr><th>Order</th><th>Supplier</th><th className="r">Total</th><th>Stage</th></tr></thead>
          <tbody>{rows.map(([n, who, sum, stage, tone]) => <tr key={n}><td>{n}</td><td><b>{who}</b></td><td className="r">{sum}</td><td><span className={`pill ${tone}`}>{stage}</span></td></tr>)}</tbody></table>
      </App>
    </>
  );
}

export function Product() {
  return (
    <Tabs tabs={[
      { name: "Sales", icon: <ShoppingCart size={18} aria-hidden />, panel: <Sales /> },
      ...(PURCHASING ? [{ name: "Purchasing", icon: <Truck size={18} aria-hidden />, panel: <Purchasing /> }] : []),
      { name: "Stock", icon: <Package size={18} aria-hidden />, panel: <Stock /> },
      { name: "Approvals", icon: <ThumbsUp size={18} aria-hidden />, panel: <Approvals /> },
      { name: "Customers", icon: <Users size={18} aria-hidden />, panel: <Customers /> },
    ]} />
  );
}
