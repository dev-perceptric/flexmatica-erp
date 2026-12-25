import { ClientScreen } from "@/components/screens/Client";

export default async function Page({ params }: { params: Promise<{ id: string; tab?: string[] }> }) {
  const { id, tab } = await params;
  return <ClientScreen id={id} asked={tab?.[0]} />;
}
