import { connection } from "next/server";
import { NewProposal } from "@/components/screens/NewProposal";
import { aiReady } from "@/lib/server/ai";

export const metadata = { title: "New proposal" };

export default async function Page() {
  await connection();
  return <NewProposal ai={aiReady()} />;
}
