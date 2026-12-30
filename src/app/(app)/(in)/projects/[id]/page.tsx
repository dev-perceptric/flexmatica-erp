import { ProjectScreen } from "@/components/screens/Project";

export const metadata = { title: "Project" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProjectScreen key={id} id={id} />;
}
