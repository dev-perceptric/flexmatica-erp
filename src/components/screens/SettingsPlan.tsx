"use client";

import { useEffect, useState } from "react";
import { askConfirm } from "../Dialogs";
import { Calendar, Check, CircleDashed, CreditCard, Package, Users } from "../Icons";
import { Badge, Button, ErrorNote, Loading, Property, Section, useApp } from "../ui";
import { notify } from "../Undo";
import { fmtDate, fmtNum } from "@/lib/format";
import { PLANS, planOf, type Plan } from "@/lib/plan";

const LOST: Record<string, string> = {
  solo: "Automations and client pages stop, and nobody can log new time. They come back with a larger plan.",
  agency: "You can't make new roles or private projects anymore. The ones you have stay as they are.",
};

/** Flexmatica's own plan. An owner chooses and pays on Stripe's pages, and an admin can look. */
export function PlanSection() {
  const { ws, plan: now, planAgain, session } = useApp();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const owner = ws.role === "owner";
  async function ask(what: object): Promise<{ url?: string; ok?: boolean; error?: string }> {
    try {
      const res = await fetch("/api/plan", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ ws: ws.id, ...what }) });
      return await res.json();
    } catch {
      return { error: "Couldn't reach Stripe. Please try again." };
    }
  }
  // Back from Stripe's page: read there how it went.
  useEffect(() => {
    if (!owner || !new URLSearchParams(window.location.search).has("plan")) return;
    window.history.replaceState(null, "", window.location.pathname);
    void ask({ back: true }).then((r) => { setError(r.error ?? ""); planAgain?.(); });
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function go(name: string, what: object, said?: string) {
    if (busy) return;
    setBusy(name);
    setError("");
    const r = await ask(what);
    if (r.url) return window.location.assign(r.url);
    setBusy("");
    if (r.error) return setError(r.error);
    if (said) notify(said);
    planAgain?.();
  }
  if (!now) return <Loading />;
  const mine = planOf(now.chosen);
  const paid = now.state === "active" || now.state === "late";
  async function choose(p: Plan) {
    if (paid && mine && p.id !== mine.id) {
      const more = p.price > mine.price;
      const body = now!.free ? `${more ? "" : `${LOST[p.id]} `}Your trial days stay free, and after them it's $${p.price} a month.` : more ? `You pay the difference for the rest of this month now, then $${p.price} a month.` : `${LOST[p.id]} What you've already paid counts toward the next payment.`;
      if (!(await askConfirm(`Switch to ${p.name}?`, { body, ok: `Switch to ${p.name}` }))) return;
    }
    await go(p.id, { plan: p.id }, `${p.name} plan is on`);
  }
  const [tone, status] = now.state === "active" ? (now.cancels ? (["amber", "Cancelled"] as const) : (["green", "Active"] as const)) : now.state === "late" ? (["red", "Payment failed"] as const) : now.state === "gift" ? (["green", "Free"] as const) : now.state === "trial" ? (["amber", "Trial"] as const) : (["red", "Ended"] as const);
  const when = now.state === "trial" ? "Trial ends" : now.cancels ? "Ends" : "Next payment";
  return (
    <Section icon={<CreditCard />} label="Plan" actions={owner && now.billed ? <Button variant="plain" busy={busy === "portal"} onClick={() => void go("portal", { portal: true })}><CreditCard size={14} /> Payment details</Button> : null}>
      <div className="mt-1 space-y-0.5">
        <Property icon={<Package />} label="Plan"><span className="px-2">{now.state === "trial" ? "Trial with everything included" : (mine?.name ?? "None")}</span></Property>
        <Property icon={<CircleDashed />} label="Status"><span className="px-2"><Badge tone={tone}>{status}</Badge></span></Property>
        {now.ends && now.state !== "gift" && now.state !== "ended" ? <Property icon={<Calendar />} label={when}><span className="px-2">{fmtDate(now.ends)}</span></Property> : null}
        <Property icon={<Users />} label="People"><span className="px-2 tabular-nums">{fmtNum(now.people)} of {fmtNum(now.seats)}</span></Property>
      </div>
      {error ? <div className="mt-3"><ErrorNote message={error} /></div> : null}
      {now.state === "gift" ? null : (
        <ul aria-label="Plans" className="mt-6 grid gap-3 sm:grid-cols-3">
          {PLANS.map((p) => {
            const on = paid && mine?.id === p.id, tight = now.people > p.seats;
            return (
              <li key={p.id} className={`flex flex-col border p-4 ${on ? "border-signal" : "border-line"}`}>
                <h3 className="font-semibold">{p.name}</h3>
                <p className="mt-1"><span className="slab text-[30px] leading-none">${p.price}</span> <span className="text-muted">a month</span></p>
                <p className="mt-2 text-[13px] text-muted">{p.text}</p>
                <ul className="mt-3 mb-4 space-y-1.5 text-[13px]">
                  {[`${p.seats} people`, ...p.gives].map((x) => <li key={x} className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-signal" />{x}</li>)}
                </ul>
                <div className="mt-auto">
                  {on && !now.cancels ? <Badge tone="green">Your plan</Badge> : !owner ? null : tight ? <p className="text-[12px] text-muted">Your team has {now.people} people, so this one is too small.</p> : (
                    <Button variant={p.id === "agency" || paid ? "primary" : "ghost"} busy={busy === p.id} onClick={() => void choose(p)}>{on ? "Keep" : paid ? "Switch to" : "Choose"} {p.name}</Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-4 text-[13px] text-muted">
        {now.state === "gift" ? "This agency doesn't pay for Flexmatica." : `${now.state === "trial" ? "Choose a plan now and you'll only pay once the trial is over. " : ""}You can switch or cancel at any time. Your clients' payments always continue.`}
        {owner ? "" : " Only an owner can change the plan."}
      </p>
    </Section>
  );
}
