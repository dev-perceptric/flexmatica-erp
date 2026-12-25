import { Branded } from "@/components/Branded";
import { PublicBill } from "@/components/screens/PublicBill";
import { lookOf } from "@/lib/server/look";

// Like a quote's link: nobody else's name in the tab, and no other site learns the address.
export const metadata = { title: { absolute: "Your billing" }, robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Branded page look={await lookOf("bill", token)}>
      <PublicBill token={token} />
    </Branded>
  );
}
