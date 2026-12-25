import { Branded } from "@/components/Branded";
import { PublicForm } from "@/components/screens/PublicForm";
import { Empty } from "@/components/ui";
import { NO_BRAND } from "@/lib/brand";
import { openForm } from "@/lib/server/forms";
import { lookOf } from "@/lib/server/look";

type Props = { params: Promise<{ key: string }>; searchParams: Promise<{ embed?: string; way?: string }> };

export async function generateMetadata({ params }: Props) {
  const f = await openForm((await params).key);
  return { title: { absolute: f?.form.title || f?.name || "Form" }, robots: { index: false } };
}

/** A lead form. With ?embed=1 it's inside someone's website: no page of its own around it. */
export default async function Page({ params, searchParams }: Props) {
  const [{ key }, { embed, way }] = await Promise.all([params, searchParams]);
  // A client's form opens only from their own link.
  const [open, look] = await Promise.all([/^[0-9a-f]{64}$/.test(key) ? null : openForm(key), lookOf("form", key)]);
  if (!open) return <main className="min-h-dvh bg-panel"><Empty figure="padlock" title="Form not found">Please check the address.</Empty></main>;
  const style = open.form.style ?? look?.style ?? "modern";
  return (
    <Branded page look={{ ...(look ?? NO_BRAND), style }}>
      {embed ? <style>{"html,body{background:transparent!important}"}</style> : null}
      <PublicForm door={key} open={open} style={style} embed={embed === "1"} bare={embed === "1" && way !== "popup"} />
    </Branded>
  );
}
