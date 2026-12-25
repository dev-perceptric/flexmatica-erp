import { connection } from "next/server";
import { BuildProposal } from "@/components/screens/BuildProposal";
import { aiReady } from "@/lib/server/ai";

export const metadata = { title: "AI proposal" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return <BuildProposal key={id} id={id} ai={aiReady()} />;
}
