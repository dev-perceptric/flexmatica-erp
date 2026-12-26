"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Calculator, CalendarClock, Clock, Hourglass } from "../Icons";
import { allRows } from "../Records";
import { CompanyLogo, Empty, ErrorNote, Loading, Page, Search, Section, useApp, useLoad } from "../ui";
import { addDays, todayIn } from "@/lib/quotes";
import { AmountBar, AmountRow, OWN_USAGE, UsageRow, useAmounts, type OwnUsage } from "./usageBits";

/** Every client's variable amounts in one place: the ones to enter, the ones waiting for a client, and what's scheduled. */
export function VariableAmounts() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const rec = useLoad(
    () => allRows<OwnUsage>((a, b) => sb.from("usages").select(OWN_USAGE).eq("workspace_id", ws.id).in("state", ["open", "asked", "told"]).order("to_on").order("id").range(a, b)),
    `${ws.id}:usages`,
  );
  const crumbs = [{ label: "Payments", onClick: () => router.push("/payments") }];
  if (!rec.data?.length)
    return (
      <Page icon={<Calculator size={14} />} title="Variable amounts" crumbs={crumbs}>
        {rec.error ? <ErrorNote message={rec.error} /> : rec.data ? <Empty figure="plot" title="No variable amounts">Months of services with a variable price appear here.</Empty> : <Loading />}
      </Page>
    );
  return <List rows={rec.data} crumbs={crumbs} error={rec.error} reload={rec.reload} />;
}

function List({ rows, crumbs, error, reload }: { rows: OwnUsage[]; crumbs: { label: string; onClick: () => void }[]; error: string; reload: () => void }) {
  const { ws } = useApp();
  const today = todayIn(ws.timezone);
  const [find, setFind] = useState("");
  // A month whose minimum is on hold or was cancelled has nothing to add to.
  const open = rows.filter((u) => u.state === "open" && !["void", "held"].includes(u.invoices.status));
  const a = useAmounts(open, reload);
  const admin = ws.role !== "member";
  const seen = open.filter((u) => `${u.companies.name} ${u.name}`.toLowerCase().includes(find.trim().toLowerCase()));
  // From two days before a month ends, its number still makes the next payment.
  const ready = (u: OwnUsage) => u.to_on <= addDays(today, 2) || u.companies.billing.status === "ended";
  const groups = [
    { key: "due", label: "Ready to enter", icon: <Calculator />, list: seen.filter(ready) },
    { key: "running", label: "Current periods", icon: <Hourglass />, list: seen.filter((u) => !ready(u)) },
  ];
  const [asked, told] = [rows.filter((u) => u.state === "asked"), rows.filter((u) => u.state === "told").sort((x, y) => x.charge_on!.localeCompare(y.charge_on!))];
  return (
    <Page icon={<Calculator size={14} />} title="Variable amounts" crumbs={crumbs} actions={open.length > 8 ? <span className="w-44"><Search value={find} onChange={setFind} placeholder="Client or service" label="Find an amount" /></span> : null}>
      <div className="flex min-h-full flex-col">
        <div className="mx-auto w-full max-w-[920px] space-y-8 pb-16">
          {error ? <ErrorNote message={error} /> : null}
          {find && !seen.length ? <Empty compact title="No matching amounts" /> : null}
          {groups.map((g) => g.list.length ? (
            <Section key={g.key} icon={g.icon} label={g.label} count={g.list.length}>
              <ul className="mt-1 divide-y divide-line-light">
                {byClient(g.list).map((list) => (
                  <li key={list[0]!.company_id} className="py-2">
                    <p className="flex items-center gap-2.5 pt-1">
                      <CompanyLogo name={list[0]!.companies.name} size={24} />
                      <Link href={`/clients/${list[0]!.company_id}/billing`} className="min-w-0 font-medium wrap-anywhere hover:underline">{list[0]!.companies.name}</Link>
                    </p>
                    <ul className="sm:ml-[34px]">
                      {list.map((u) => (admin ? <AmountRow key={u.id} u={u} a={a} /> : <UsageRow key={u.id} u={u} reload={reload} />))}
                    </ul>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null)}
          {asked.length ? (
            <Section icon={<Clock />} label="Approval pending" count={asked.length}>
              <ul className="mt-1 divide-y divide-line-light">{asked.map((u) => <UsageRow key={u.id} u={u} name reload={reload} />)}</ul>
            </Section>
          ) : null}
          {told.length ? (
            <Section icon={<CalendarClock />} label="Scheduled charges" count={told.length}>
              <ul className="mt-1 divide-y divide-line-light">{told.map((u) => <UsageRow key={u.id} u={u} name reload={reload} />)}</ul>
            </Section>
          ) : null}
        </div>
        {/* Stays in sight: what pressing the button will do. */}
        {admin && open.length ? (
          <div className="sticky -bottom-4 z-10 mt-auto -mx-(--gutter) -mb-4 border-t border-line bg-panel px-(--gutter) py-3 md:-bottom-6 md:-mb-6">
            <div className="mx-auto max-w-[920px]"><AmountBar a={a} /></div>
          </div>
        ) : null}
      </div>
    </Page>
  );
}

/** Each client's months together, in the order the clients came. */
function byClient(rows: OwnUsage[]): OwnUsage[][] {
  const all = new Map<string, OwnUsage[]>();
  for (const u of rows) all.set(u.company_id, [...(all.get(u.company_id) ?? []), u]);
  return [...all.values()];
}
