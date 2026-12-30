"use client";

import { Printer } from "../Icons";
import { Printed } from "../Printed";
import { Button, Empty } from "../ui";
import { fmtDay } from "@/lib/format";
import type { OpenDashboard } from "@/lib/server/dashboards";
import { Board } from "./WidgetView";

/** A dashboard for anyone with its link. It can only be read. */
export function PublicDashboard({ d }: { d: OpenDashboard | null }) {
  if (!d) return <main className="min-h-dvh bg-panel"><Empty figure="padlock" title="This page isn't available">Please ask the agency for a new link.</Empty></main>;
  const head = <div className="min-w-0"><h1 className="brand-head text-[22px] leading-tight font-semibold wrap-anywhere">{d.name}</h1><p className="mt-1 text-[13px] text-muted">{d.agency}, {fmtDay(d.from, { year: true })} to {fmtDay(d.to, { year: true })}</p></div>;
  return (
    <main className="h-dvh overflow-y-auto overscroll-contain bg-canvas">
      <div className="mx-auto w-full max-w-[1200px] space-y-5 px-3 py-6 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-start justify-between gap-3">{head}<Button variant="ghost" onClick={() => window.print()}><Printer size={14} /> Save as PDF</Button></div>
        <Board widgets={d.widgets} />
      </div>
      <Printed>{() => <div className="space-y-5">{head}<Board widgets={d.widgets} /></div>}</Printed>
    </main>
  );
}
