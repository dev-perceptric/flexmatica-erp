"use client";

import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { ThemeProvider } from "twenty-ui/theme";
import type { Provider } from "@/lib/composio";

const DbCtx = createContext<SupabaseClient | null>(null);
const MailCtx = createContext(false);
const StripeCtx = createContext(false);
const SlackCtx = createContext(false);
const DomainCtx = createContext<string | null>(null);
const BooksCtx = createContext<readonly Provider[]>([]);
let client: SupabaseClient | null = null;
const never = () => () => {};

/** The database for every screen, under the app's own address. Screens draw only in the browser: they all need the session. */
export function Db({ publishableKey, mail, stripe, slack, books, requests, children }: { /** Where projects get requests by email, or null. */ requests: string | null; publishableKey: string; mail: boolean; stripe: boolean; slack: boolean; books: readonly Provider[]; children: React.ReactNode }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  if (!inBrowser) return null;
  client ??= createClient(window.location.origin, publishableKey);
  return (
    <ThemeProvider colorScheme="light">
      <DbCtx value={client}>
        <MailCtx value={mail}>
          <StripeCtx value={stripe}>
            <SlackCtx value={slack}>
              <BooksCtx value={books}><DomainCtx value={requests}>{children}</DomainCtx></BooksCtx>
            </SlackCtx>
          </StripeCtx>
        </MailCtx>
      </DbCtx>
    </ThemeProvider>
  );
}

export function useDb(): SupabaseClient {
  const db = useContext(DbCtx);
  if (!db) throw new Error("useDb is for screens inside the app layout");
  return db;
}

/** Whether the app sends emails itself. Without them the screens hand out links. */
export const useMail = () => useContext(MailCtx);
/** Whether this server can connect Stripe accounts. */
export const useStripeReady = () => useContext(StripeCtx);
/** Whether this server can connect Slack. */
export const useSlackReady = () => useContext(SlackCtx);
/** The accounting apps this server can connect. */
export const useBooksReady = () => useContext(BooksCtx);

/** The domain that receives requests by email, or null when this server has none. */
export const useRequestsDomain = () => useContext(DomainCtx);

/** Who is signed in: undefined while it's being read, null when nobody is. */
export function useSession(): Session | null | undefined {
  const db = useDb();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((_event, s) => setSession((was) => (was && s && was.access_token === s.access_token ? was : s)));
    return () => data.subscription.unsubscribe();
  }, [db]);
  return session;
}
