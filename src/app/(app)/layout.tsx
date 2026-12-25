import { connection } from "next/server";
import { Db } from "@/components/Db";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return <Db publishableKey={process.env.SUPABASE_PUBLISHABLE_KEY ?? ""}>{children}</Db>;
}
