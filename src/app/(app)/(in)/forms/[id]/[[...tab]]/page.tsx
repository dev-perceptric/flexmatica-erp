import { FormEditor } from "@/components/screens/FormEditor";

export const metadata = { title: "Form" };

export default async function Page({ params }: { params: Promise<{ id: string; tab?: string[] }> }) {
  const { id, tab } = await params;
  return <FormEditor key={id} id={id} asked={tab?.[0]} />;
}
