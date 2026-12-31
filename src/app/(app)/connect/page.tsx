import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card } from "@/components/Card";
import { ConnectScreen } from "@/components/screens/Connect";
import { readRequest } from "@/lib/connectRequest";
import { issuer } from "@/lib/server/connect";

export const metadata: Metadata = { title: "Connection request", referrer: "no-referrer" };

/** Where an assistant sends someone to say yes. */
export default async function Connect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const r = readRequest(issuer(), q);
  if (!r.ok && r.back) redirect(r.back);
  if (!r.ok) return <Card title="Connection request"><p className="text-muted">This request is not valid. Start again from ChatGPT or Claude.</p></Card>;
  return <ConnectScreen name={r.name} request={q as Record<string, string>} no={r.no} />;
}
