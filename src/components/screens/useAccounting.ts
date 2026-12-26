"use client";

import { useApp } from "../ui";

export type AccountingAnswer = { url?: string; changed?: boolean; error?: string; count?: number; rates?: number[] };
/** One step at the accounting route. Losing the connection is an answer too. */
export function useAccounting() {
  const { ws, session } = useApp();
  return async (step: string, more: object = {}): Promise<AccountingAnswer> => {
    try {
      const res = await fetch("/api/accounting", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ ws: ws.id, step, ...more }) });
      return await res.json();
    } catch {
      return { error: "Couldn't reach the accounting app. Please try again." };
    }
  };
}
