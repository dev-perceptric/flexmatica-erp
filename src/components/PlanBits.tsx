"use client";

import { usePathname, useRouter } from "next/navigation";
import { Button, useApp } from "./ui";
import { planFor, planHas, planLine, type PlanPart } from "@/lib/plan";

/** A line above every screen when the trial is nearly over, has ended, or a payment failed. */
export function PlanLine() {
  const { ws, plan } = useApp();
  const router = useRouter();
  const there = usePathname() === "/settings/plan";
  const line = planLine(plan);
  if (!line) return null;
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-shell px-(--gutter) py-2 text-[13px]">
      <span className="min-w-0 flex-1 basis-60">{line}{ws.role === "owner" ? "" : " An owner can sort this out."}</span>
      {ws.role === "owner" && !there ? <Button variant="ghost" onClick={() => router.push("/settings/plan")}>{plan!.state === "late" ? "Update card" : "Choose a plan"}</Button> : null}
    </div>
  );
}

/** Whether the agency's plan has a part. True while plans are still loading, so nothing flickers. */
export const usePlanHas = (part: PlanPart) => planHas(useApp().plan, part);

/** In place of a part the plan doesn't have. */
export function PlanNeeded({ part, children }: { part: PlanPart; children: React.ReactNode }) {
  const { ws } = useApp();
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-3 border border-line bg-shell px-3 py-2.5 text-[13px]">
      <p className="min-w-0 flex-1 basis-60">{children} It&apos;s part of the {planFor(part).name} plan.</p>
      {ws.role === "member" ? null : <Button variant="ghost" onClick={() => router.push("/settings/plan")}>See plans</Button>}
    </div>
  );
}
