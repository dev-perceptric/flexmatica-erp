import { PublicQuote } from "@/components/screens/PublicQuote";

// Nobody else's name in the tab, and no other site learns the link from a click on this page.
export const metadata = { title: { absolute: "Your quote" }, robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <PublicQuote token={(await params).token} />;
}
