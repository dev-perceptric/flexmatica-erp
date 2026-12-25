import { ProposalTemplate } from "@/components/screens/TemplateEditors";

export const metadata = { title: "Proposal template" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProposalTemplate key={id} id={id} />;
}
