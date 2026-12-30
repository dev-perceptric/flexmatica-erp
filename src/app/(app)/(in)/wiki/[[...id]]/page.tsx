import { WikiScreen } from "@/components/screens/Wiki";
import { WikiPage } from "@/components/screens/WikiPage";
import { WIKI_TABS, type WikiTab } from "@/lib/pages";

export const metadata = { title: "Wiki" };

export default async function Page({ params, searchParams }: { params: Promise<{ id?: string[] }>; searchParams: Promise<{ comment?: string }> }) {
  const at = (await params).id?.[0] ?? "pages", { comment } = await searchParams;
  if ((WIKI_TABS as readonly string[]).includes(at)) return <WikiScreen key={at} tab={at as WikiTab} />;
  return <WikiPage key={`${at}:${comment ?? ""}`} id={at} comment={comment} />;
}
