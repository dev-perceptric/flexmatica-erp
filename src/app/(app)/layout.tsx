import { connection } from "next/server";
import { Db } from "@/components/Db";
import { available, slackReady } from "@/lib/composio";
import { stripe } from "@/lib/server/stripe";
import { mailOn } from "@/lib/server/mailConfig";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return <Db publishableKey={process.env.SUPABASE_PUBLISHABLE_KEY ?? ""} mail={mailOn()} stripe={!!stripe()} slack={slackReady()} books={available()}>{children}</Db>;
}
