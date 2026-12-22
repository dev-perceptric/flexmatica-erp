"use client";

import { ArrowRight, Blocks, Check, House, Mail, Minus, Package, Plus, ReceiptText, ShoppingCart, SlidersHorizontal, UserCog, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { GROUPS } from "@/content";
import { Tabs } from "./Moving";

// Pictures of the app, drawn as HTML with made-up companies. They show what each part is for, not the exact screens.
const NAV = [["Home", House], ["Stock", Package], ["Sales", ShoppingCart], ["Invoices", ReceiptText], ["Customers", Users], ["Team", UserCog]] as const;

function App({ on, title, side, children }: { on: string; title: string; side?: ReactNode; children: ReactNode }) {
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

function Stock() {
  const rows = [["House blend, 1 kg", "Main warehouse, shelf A2", 84, 96], ["Oat cups, box of 50", "Main warehouse, shelf B1", 12, 80], ["Canvas tote", "North warehouse, shelf C4", 61, 80], ["Ceramic mug, sand", "North warehouse, shelf A1", 33, 60]] as const;
  return (
    <App on="Stock" title="Stock" side="2 warehouses">
      <ul className="stock">{rows.map(([name, place, n, of]) => <li key={name}><div><b>{name}</b><span>{place}</span></div>{n < 20 ? <span className="pill a">Reorder</span> : <i><b style={{ width: `${(n / of) * 100}%` }} /></i>}<em>{n}</em></li>)}</ul>
    </App>
  );
}

function Sales() {
  const [ordered, setOrdered] = useState<string[]>([]);
  const rows = [["1049", "Field & Fern", "Wholesale", "$2,905", "Quote"], ["1048", "Harbor Café", "Café", "$1,240", "Quote"], ["1047", "Lumen Books", "Standard", "$386", "Order"], ["1046", "Ode Studio", "Standard", "$718", "Invoiced"], ["1045", "Northside Bikes", "Wholesale", "$1,532", "Invoiced"]];
  return (
    <App on="Sales" title="Quotes and orders" side="5 this week">
      <table>
        <thead><tr><th>Customer</th><th className="wide">Price list</th><th className="r">Total</th><th>Stage</th></tr></thead>
        <tbody>{rows.map(([n, who, list, sum, stage]) => (
          <tr key={n}><td><b>{who}</b></td><td className="wide">{list}</td><td className="r">{sum}</td>
            <td>{stage === "Quote" && !ordered.includes(n)
              ? <button type="button" className="do" onClick={() => setOrdered([...ordered, n])} aria-label={`Turn the quote for ${who} into an order`}>Make order</button>
              : <span className={`pill ${stage === "Invoiced" ? "g" : "a"}`}>{stage === "Quote" ? "Order" : stage}</span>}</td></tr>
        ))}</tbody>
      </table>
    </App>
  );
}

function Customers() {
  const log = [["Warranty claim: grinder won't start", "Being checked", "a"], ["Dana signed in to the portal", "Today", ""], ["Call about the spring order", "Task for Sam", ""]];
  return (
    <App on="Customers" title="Harbor Café" side="Customer since 2021">
      <dl className="facts"><div><dt>Contact</dt><dd>Dana Ruiz</dd></div><div><dt>Open deal</dt><dd>$4,800</dd></div><div><dt>Orders</dt><dd>2 open</dd></div></dl>
      <ul className="log">{log.map(([what, when, tone]) => <li key={what}><b>{what}</b><span className={tone && `pill ${tone}`}>{when}</span></li>)}</ul>
    </App>
  );
}

function Team() {
  const can = ["See stock", "Change prices", "Send invoices"];
  const [on, setOn] = useState<Record<string, boolean[]>>({ Manager: [true, true, true], Sales: [true, false, true], Warehouse: [true, false, false] });
  return (
    <App on="Team" title="Who can do what" side="3 roles">
      <table className="roles">
        <thead><tr><th>Role</th>{can.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{Object.entries(on).map(([role, list]) => (
          <tr key={role}><td><b>{role}</b></td>{list.map((yes, i) => (
            <td key={i}><button type="button" aria-pressed={yes} aria-label={`${role}: ${can[i].toLowerCase()}`} onClick={() => setOn({ ...on, [role]: list.map((v, j) => (j === i ? !v : v)) })}>{yes ? <Check size={18} aria-hidden /> : <Minus size={18} aria-hidden />}</button></td>
          ))}</tr>
        ))}</tbody>
      </table>
      <ul className="log"><li><b>Priya changed the price of Ceramic mug</b><span>10:42</span></li><li><b>Leo recorded 6 hours</b><span>Yesterday</span></li></ul>
    </App>
  );
}

function Custom() {
  const extra = [["Delivery day", "Tuesday"], ["Gate code", "4417"], ["Site contact", "Dana Ruiz"]];
  const [added, setAdded] = useState([0]);
  return (
    <App on="Sales" title="Order 1048" side="Harbor Café">
      <dl className="fields">
        <div><dt>Customer</dt><dd>Harbor Café</dd></div><div><dt>Total</dt><dd>$1,240</dd></div>
        {extra.map(([name, value], i) => added.includes(i)
          ? <div key={name} className="own"><dt>{name}</dt><dd>{value}</dd></div>
          : <div key={name} className="add"><dt className="sr">{name}</dt><dd><button type="button" onClick={() => setAdded([...added, i])}><Plus size={17} aria-hidden />Add “{name}”</button></dd></div>)}
      </dl>
      <p className="mini">Your steps for an order</p>
      <ol className="steps"><li className="done">New</li><li className="now-at">Check</li><li>Pack</li><li>Send</li></ol>
    </App>
  );
}

function Ai() {
  const [yes, setYes] = useState(false);
  return (
    <App on="Sales" title="Orders from email" side={<span className="pill a">Coming soon</span>}>
      <div className="mailto">
        <div className="letter"><Mail size={20} aria-hidden /><b>Dana, Harbor Café</b><p>Hi! Same as last month please, but 12 bags of House blend and two boxes of oat cups. Tuesday is perfect.</p></div>
        <ArrowRight size={26} aria-hidden />
        <div className="draft"><b>Draft order</b>
          <ul><li>House blend, 1 kg<em>12</em></li><li>Oat cups, box of 50<em>2</em></li><li>Delivery day<em>Tue</em></li></ul>
          {yes ? <span className="pill g"><Check size={15} aria-hidden />Approved</span> : <button type="button" className="do" onClick={() => setYes(true)} aria-label="Approve the draft order">Approve</button>}
        </div>
      </div>
    </App>
  );
}

const PICTURES: Record<string, [ReactNode, ReactNode]> = {
  stock: [<Package key="i" size={18} aria-hidden />, <Stock key="p" />],
  sales: [<ShoppingCart key="i" size={18} aria-hidden />, <Sales key="p" />],
  customers: [<Users key="i" size={18} aria-hidden />, <Customers key="p" />],
  team: [<UserCog key="i" size={18} aria-hidden />, <Team key="p" />],
  custom: [<SlidersHorizontal key="i" size={18} aria-hidden />, <Custom key="p" />],
  ai: [<Blocks key="i" size={18} aria-hidden />, <Ai key="p" />],
};

export function Product() {
  return (
    <Tabs tabs={GROUPS.map((g) => ({
      name: g.name,
      icon: PICTURES[g.id][0],
      panel: (
        <>
          <div className="say">
            <h3>{g.line}</h3>
            <ul>{g.features.map((f) => <li key={f.name}><b>{f.name}{f.soon && <span className="soon">Coming soon</span>}</b><p>{f.text}</p></li>)}</ul>
          </div>
          {PICTURES[g.id][1]}
        </>
      ),
    }))} />
  );
}
