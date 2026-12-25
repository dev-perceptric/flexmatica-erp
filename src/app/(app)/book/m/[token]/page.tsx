import { PublicMeeting } from "@/components/screens/PublicMeeting";

// Like a quote's link: nobody else's name in the tab, and no other site learns the address.
export const metadata = { title: { absolute: "Your meeting" }, robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <PublicMeeting token={(await params).token} />;
}
