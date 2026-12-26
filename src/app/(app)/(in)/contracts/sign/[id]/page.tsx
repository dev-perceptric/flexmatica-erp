import { AgreementScreen } from "@/components/screens/Agreement";

export const metadata = { title: "Contract" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AgreementScreen key={id} id={id} />;
}
