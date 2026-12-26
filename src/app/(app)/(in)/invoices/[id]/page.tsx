import { SaleScreen } from "@/components/screens/Sale";

export const metadata = { title: "Invoice" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SaleScreen key={id} id={id} />;
}
