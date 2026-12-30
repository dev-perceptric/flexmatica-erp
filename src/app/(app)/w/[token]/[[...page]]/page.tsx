import { Branded } from "@/components/Branded";
import { PublicPage } from "@/components/screens/PublicPage";
import { lookOf } from "@/lib/server/look";
import { openPage } from "@/lib/server/pages";

// Like a quote's link: nobody else's name in the tab, and no other site learns the address.
export const metadata = { title: { absolute: "Page" }, robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Page({ params }: { params: Promise<{ token: string; page?: string[] }> }) {
  const { token, page } = await params;
  const [look, p] = await Promise.all([lookOf("page", token), openPage(token, page?.[0])]);
  return (
    <Branded page look={look}>
      <PublicPage key={p?.id} token={token} p={p} />
    </Branded>
  );
}
