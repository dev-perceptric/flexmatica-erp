import { ClientScreen } from "@/components/screens/Client";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ClientScreen id={(await params).id} />;
}
