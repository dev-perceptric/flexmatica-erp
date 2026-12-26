"use client";

import { useApp } from "../ui";

export type IntegrationAnswer = { error?: string; id?: string; url?: string; count?: number; state?: string; note?: string | null; channels?: { id: string; name: string; private: boolean }[] };
/** One step at the integrations route. Losing the connection is an answer too. */
export function useIntegrations() {
  const { ws, session } = useApp();
  return async (step: string, more: object = {}): Promise<IntegrationAnswer> => {
    try {
      const res = await fetch("/api/integrations", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ ws: ws.id, step, ...more }) });
      return await res.json();
    } catch {
      return { error: "Couldn't reach the server. Please try again." };
    }
  };
}
