import { QuoteScreen } from "@/components/screens/Quote";

export const metadata = { title: "Quote" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <QuoteScreen key={id} id={id} />;
}
