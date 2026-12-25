import { ContractTemplate } from "@/components/screens/TemplateEditors";

export const metadata = { title: "Contract template" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ContractTemplate key={id} id={id} />;
}
