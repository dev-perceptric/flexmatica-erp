"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card } from "@/components/Card";
import { useDb, useSession } from "@/components/Db";
import { Button, ErrorNote } from "@/components/ui";
import { plainError } from "@/lib/plainError";

export default function Guest() {
  const { token } = useParams<{ token: string }>();
  const db = useDb();
  const router = useRouter();
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (session === null) router.replace(`/login?new&next=${encodeURIComponent(`/guest/${token}`)}`);
  }, [session, router, token]);
  if (!session) return null;
  async function join() {
    setBusy(true);
    setError("");
    const { data, error: e } = await db.rpc("guest_accept", { p_token: token });
    if (!e) return router.replace(`/shared/${data as string}`);
    setBusy(false);
    setError(plainError(e.message, "Couldn't accept the invitation"));
  }
  return (
    <Card title="Project invitation">
      <p className="wrap-anywhere text-muted">Signed in as {session.user.email}</p>
      {error ? <ErrorNote message={error} /> : null}
      <Button busy={busy} onClick={() => void join()} className="w-full">Accept invitation</Button>
      {error ? <button type="button" className="text-muted hover:text-ink" onClick={() => void db.auth.signOut()}>Use another account</button> : null}
    </Card>
  );
}
