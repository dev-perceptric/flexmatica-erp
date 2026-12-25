import Link from "next/link";
import { Card } from "./Card";

/** A link from an email that was used before, or is more than an hour old. */
export function LinkExpired({ title, href, label }: { title: string; href: string; label: string }) {
  return (
    <Card title={title}>
      <p className="text-muted">This link has expired or was already used.</p>
      <Link href={href} className="inline-block text-[13px] text-muted hover:text-ink">{label}</Link>
    </Card>
  );
}
