import { Branded } from "@/components/Branded";
import { PublicSale } from "@/components/screens/PublicSale";
import { lookOf } from "@/lib/server/look";

// Like a quote's link: nobody else's name in the tab, and no other site learns the address.
export const metadata = { title: { absolute: "Your invoice" }, robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Branded page look={await lookOf("sale", token)}>
      <PublicSale token={token} />
    </Branded>
  );
}
