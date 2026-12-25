import { connection } from "next/server";
import { Db } from "@/components/Db";
import { mailOn } from "@/lib/server/mailConfig";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return <Db publishableKey={process.env.SUPABASE_PUBLISHABLE_KEY ?? ""} mail={mailOn()}>{children}</Db>;
}
