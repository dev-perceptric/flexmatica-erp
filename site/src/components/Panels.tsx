"use client";

import { ArrowDown, Check, Mail, Minus, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";

// Pictures of the app, drawn as HTML with made-up companies. They show what each part is for, not the exact screens.
function App({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return <div className="app"><div className="top"><b>{title}</b>{side && <span>{side}</span>}</div>{children}</div>;
}

function Stock() {
  const rows = [["House blend, 1 kg", "Main warehouse, shelf A2", 84, 96], ["Oat cups, box of 50", "Main warehouse, shelf B1", 12, 80], ["Canvas tote", "North warehouse, shelf C4", 61, 80], ["Ceramic mug, sand", "North warehouse, shelf A1", 33, 60]] as const;
  return (
    <App title="Stock" side="2 warehouses">
      <ul className="stock">{rows.map(([name, place, n, of]) => <li key={name}><div><b>{name}</b><span>{place}</span></div>{n < 20 ? <span className="pill a">Reorder</span> : <i><b style={{ width: `${(n / of) * 100}%` }} /></i>}<em>{n}</em></li>)}</ul>
    </App>
  );
}

function Sales() {
  const [ordered, setOrdered] = useState<string[]>([]);
  const rows = [["1049", "Field & Fern", "Wholesale", "$2,905", "Quote"], ["1048", "Harbor Café", "Café", "$1,240", "Quote"], ["1047", "Lumen Books", "Standard", "$386", "Order"], ["1046", "Ode Studio", "Standard", "$718", "Invoiced"], ["1045", "Northside Bikes", "Wholesale", "$1,532", "Invoiced"]];
  return (
    <App title="Quotes and orders" side="5 this week">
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
    <App title="Harbor Café" side="Customer since 2021">
      <dl className="facts"><div><dt>Contact</dt><dd>Dana Ruiz</dd></div><div><dt>Open deal</dt><dd>$4,800</dd></div><div><dt>Orders</dt><dd>2 open</dd></div></dl>
      <ul className="log">{log.map(([what, when, tone]) => <li key={what}><b>{what}</b><span className={tone && `pill ${tone}`}>{when}</span></li>)}</ul>
    </App>
  );
}

export function Team() {
  const can = ["See stock", "Change prices", "Send invoices"];
  const [on, setOn] = useState<Record<string, boolean[]>>({ Manager: [true, true, true], Sales: [true, false, true], Warehouse: [true, false, false] });
  return (
    <App title="Who can do what" side="3 roles">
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
    <App title="Order 1048" side="Harbor Café">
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
    <App title="Orders from email" side={<span className="pill a">Coming soon</span>}>
      <div className="mailto">
        <div className="letter"><Mail size={20} aria-hidden /><b>Dana, Harbor Café</b><p>Hi! Same as last month please, but 12 bags of House blend and two boxes of oat cups. Tuesday is perfect.</p></div>
        <ArrowDown size={22} aria-hidden />
        <div className="draft"><b>Draft order</b>
          <ul><li>House blend, 1 kg<em>12</em></li><li>Oat cups, box of 50<em>2</em></li><li>Delivery day<em>Tue</em></li></ul>
          {yes ? <span className="pill g"><Check size={15} aria-hidden />Approved</span> : <button type="button" className="do" onClick={() => setYes(true)} aria-label="Approve the draft order">Approve</button>}
        </div>
      </div>
    </App>
  );
}

export const PICTURES: Record<string, ReactNode> = { stock: <Stock />, sales: <Sales />, customers: <Customers />, team: <Team />, custom: <Custom />, ai: <Ai /> };
