"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { Bank, CircleDashed, CreditCard, ExternalLink, LinkIcon, Refresh, ShieldCheck } from "../Icons";
import { canTakePayments } from "@/lib/countries";
import { announceChange, Badge, Button, ErrorNote, Loading, Property, Section, Switch, useApp, useLoad } from "../ui";
import { attempt } from "./quoteBits";

/** The agency's own Stripe account: its state, and the two things an owner can do. For Settings and the setup guide. */
export function useStripeAccount({ sb, id, token, owner }: { sb: SupabaseClient; id: string; token: string; owner: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rec = useLoad(async () => {
    const { data, error: failed } = await sb.from("stripe_accounts").select("charges_enabled, details_submitted, bank").eq("workspace_id", id).maybeSingle();
    if (failed) throw new Error(failed.message);
    return { account: data };
  }, `${id}:stripe`);
  const ask = async (more: object): Promise<{ url?: string; error?: string }> => {
    try {
      const res = await fetch("/api/stripe/connect", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ ws: id, ...more }) });
      return await res.json();
    } catch {
      return { error: "Couldn't reach Stripe. Please try again." };
    }
  };
  async function check() {
    setBusy(true);
    const { error: failed } = await ask({ refresh: true });
    setBusy(false);
    setError(failed ?? "");
    rec.reload();
  }
  // Back from Stripe: its message may still be on the way, so ask it directly.
  useEffect(() => {
    if (!owner || !new URLSearchParams(window.location.search).has("stripe")) return;
    window.history.replaceState(null, "", window.location.pathname);
    void ask({ refresh: true }).then(({ error: failed }) => {
      setError(failed ?? "");
      rec.reload();
    });
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function connect() {
    if (busy) return;
    setBusy(true);
    setError("");
    const { url, error: failed } = await ask({});
    if (url) return window.location.assign(url);
    setBusy(false);
    setError(failed ?? "Couldn't reach Stripe. Please try again.");
  }
  const a = rec.data?.account;
  const [tone, status] = a?.charges_enabled ? (["green", "Connected"] as const) : a?.details_submitted ? (["amber", "Verification pending"] as const) : a ? (["amber", "Setup incomplete"] as const) : (["gray", "Not connected"] as const);
  return { rec, account: a, tone, status, busy, error, check, connect };
}

/** The agency's own Stripe account. Only the owner connects it, on Stripe's own pages. */
export function StripeAccount() {
  const { sb, ws, session } = useApp();
  const owner = ws.role === "owner";
  const { rec, account: a, tone, status, busy, error, check, connect } = useStripeAccount({ sb, id: ws.id, token: session.access_token, owner });
  // Saved cards and bank accounts belong to the Stripe account they were saved on.
  const saved = useLoad(async () => {
    const { count, error: failed } = await sb.from("cards").select("company_id", { count: "exact", head: true }).eq("workspace_id", ws.id);
    if (failed) throw new Error(failed.message);
    return { count: count ?? 0 };
  }, `${ws.id}:saved-cards`).data?.count;
  return (
    <Section
      icon={<CreditCard />}
      label="Payments"
      actions={
        a?.charges_enabled ? (
          <Button variant="plain" onClick={() => window.open("https://dashboard.stripe.com", "_blank", "noopener")}>
            <ExternalLink size={14} /> Stripe dashboard
          </Button>
        ) : a?.details_submitted && owner ? (
          <Button variant="ghost" busy={busy} onClick={() => void check()}>
            <Refresh size={14} /> Refresh status
          </Button>
        ) : rec.data && owner && (!ws.country || canTakePayments(ws.country)) ? (
          <Button busy={busy} onClick={() => void connect()}>
            <LinkIcon size={14} /> {a ? "Continue setup" : "Connect Stripe"}
          </Button>
        ) : null
      }
    >
      {rec.data ? (
        <div className="mt-1 space-y-0.5">
          <Property icon={<CircleDashed />} label="Stripe account">
            <span className="px-2">
              <Badge tone={tone}>{status}</Badge>
            </span>
          </Property>
          <Property icon={<ShieldCheck />} label="Payouts">
            <span className="px-2 py-1.5">Directly to the agency account</span>
          </Property>
        </div>
      ) : rec.error ? null : (
        <Loading />
      )}
      {rec.data && !a && saved ? <p className="mt-2 text-muted">{saved === 1 ? "1 client has" : `${saved} clients have`} a saved payment method. It keeps working with the same Stripe account. With another one, each client is asked by email to add it again.</p> : null}
      {rec.error || error ? (
        <div className="mt-2">
          <ErrorNote message={rec.error || error} />
        </div>
      ) : null}
      {a?.charges_enabled && ws.country === "US" && ws.currency === "USD" ? <Methods bank={a.bank as string} onAsk={() => void check()} /> : null}
    </Section>
  );
}

/** What clients can pay with. At least one stays on. Bank accounts only work for a US account and prices in US dollars. */
function Methods({ bank, onAsk }: { bank: string; onAsk: () => void }) {
  const { sb, ws } = useApp();
  const [on, setOn] = useState({ pay_bank: ws.pay_bank, pay_card: ws.pay_card });
  async function set(more: Partial<typeof on>) {
    const was = on;
    setOn({ ...on, ...more });
    if (!(await attempt(() => sb.from("workspaces").update(more).eq("id", ws.id).select("id")))) return setOn(was);
    announceChange();
    // Stripe may have to switch it on for this account first.
    if (more.pay_bank && bank !== "active" && ws.role === "owner") onAsk();
  }
  const rows = [
    { key: "pay_bank" as const, icon: <Bank />, label: "Bank accounts", sub: "US accounts, in US dollars", other: on.pay_card, wait: bank === "active" || !on.pay_bank ? null : bank === "pending" ? "Verification pending" : "Not enabled in Stripe" },
    { key: "pay_card" as const, icon: <CreditCard />, label: "Cards", sub: "Apple Pay and Google Pay", other: on.pay_bank && bank === "active", wait: null },
  ];
  return (
    <div className="mt-5">
      <h3 className="label-mono">Payment methods</h3>
      <ul className="mt-1 divide-y divide-line-light">
        {rows.map((r) => (
          <li key={r.key} className="flex min-h-14 items-center gap-3 py-2 [&_svg]:size-4 [&_svg]:text-faint">
            {r.icon}
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{r.label}</span>
              <span className="block text-muted">{r.sub}</span>
            </span>
            {r.wait ? <Badge tone="amber">{r.wait}</Badge> : null}
            <Switch on={on[r.key]} label={r.label} disabled={on[r.key] && !r.other} onChange={(v) => void set({ [r.key]: v })} />
          </li>
        ))}
      </ul>
    </div>
  );
}
