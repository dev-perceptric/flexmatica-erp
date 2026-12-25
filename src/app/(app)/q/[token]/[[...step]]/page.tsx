import { Branded } from "@/components/Branded";
import { PublicQuote } from "@/components/screens/PublicQuote";
import { lookOf } from "@/lib/server/look";

// Nobody else's name in the tab, and no other site learns the link from a click on this page.
export const metadata = { title: { absolute: "Your quote" }, robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Branded page look={await lookOf("quote", token)}>
      <PublicQuote token={token} />
    </Branded>
  );
}
