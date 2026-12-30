import { Branded } from "@/components/Branded";
import { PublicDashboard } from "@/components/screens/PublicDashboard";
import { openDashboard } from "@/lib/server/dashboards";
import { lookOf } from "@/lib/server/look";

// Like a quote's link: nobody else's name in the tab, and no other site learns the address.
export const metadata = { title: { absolute: "Dashboard" }, robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [look, d] = await Promise.all([lookOf("dashboard", token), openDashboard(token)]);
  return (
    <Branded page look={look}>
      <PublicDashboard d={d} />
    </Branded>
  );
}
