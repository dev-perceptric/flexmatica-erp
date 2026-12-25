import { PublicBill } from "@/components/screens/PublicBill";

// Like a quote's link: nobody else's name in the tab, and no other site learns the address.
export const metadata = { title: { absolute: "Your billing" }, robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <PublicBill token={(await params).token} />;
}
