import { Branded } from "@/components/Branded";
import { PublicForm } from "@/components/screens/PublicForm";
import { Empty } from "@/components/ui";
import { NO_BRAND } from "@/lib/brand";
import { openForm } from "@/lib/server/forms";
import { lookOf } from "@/lib/server/look";

type Props = { params: Promise<{ token: string }> };
const isToken = (t: string) => /^[0-9a-f]{64}$/.test(t);

// Like a quote's link: nobody else's name in the tab, and no other site learns the address.
export async function generateMetadata({ params }: Props) {
  const { token } = await params;
  const f = isToken(token) ? await openForm(token) : null;
  return { title: { absolute: f?.form.title || f?.name || "Form" }, robots: { index: false, follow: false }, referrer: "no-referrer" as const };
}

/** One client's own form. */
export default async function Page({ params }: Props) {
  const { token } = await params;
  const [open, look] = isToken(token) ? await Promise.all([openForm(token), lookOf("request", token)]) : [null, null];
  if (!open) return <main className="min-h-dvh bg-panel"><Empty figure="padlock" title="Form not found">Please check the address, or contact the sender for a new link.</Empty></main>;
  const style = open.form.style ?? look?.style ?? "modern";
  return (
    <Branded page look={{ ...(look ?? NO_BRAND), style }}>
      <PublicForm door={token} open={open} style={style} />
    </Branded>
  );
}
