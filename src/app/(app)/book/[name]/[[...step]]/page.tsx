import { PublicBook } from "@/components/screens/PublicBook";

export const metadata = { title: { absolute: "Meeting booking" }, robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ name: string }> }) {
  return <PublicBook name={(await params).name} />;
}
