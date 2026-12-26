import { Branded } from "@/components/Branded";
import { PublicAgreement } from "@/components/screens/PublicAgreement";
import { lookOf } from "@/lib/server/look";

// Nobody else's name in the tab, and no other site learns the link from a click on this page.
export const metadata = { title: { absolute: "Your contract" }, robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Branded page look={await lookOf("agreement", token)}>
      <PublicAgreement token={token} />
    </Branded>
  );
}
