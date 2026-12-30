import { ProjectScreen } from "@/components/screens/Project";

export const metadata = { title: "Project" };

export default async function Page({ params }: { params: Promise<{ id: string; tab?: string[] }> }) {
  const { id, tab } = await params;
  return <ProjectScreen key={id} id={id} asked={tab?.[0]} />;
}
