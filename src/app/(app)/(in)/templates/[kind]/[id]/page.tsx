import { notFound } from "next/navigation";
import { ContractTemplate, ProposalTemplate } from "@/components/screens/TemplateEditors";

export const metadata = { title: "Template" };

export default async function Page({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if (kind === "proposals") return <ProposalTemplate key={id} id={id} />;
  if (kind === "contracts") return <ContractTemplate key={id} id={id} />;
  notFound();
}
