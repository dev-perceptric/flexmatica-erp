import { connection } from "next/server";
import { QuoteScreen } from "@/components/screens/Quote";
import { aiReady } from "@/lib/server/ai";

export const metadata = { title: "Quote" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return <QuoteScreen key={id} id={id} ai={aiReady()} />;
}
