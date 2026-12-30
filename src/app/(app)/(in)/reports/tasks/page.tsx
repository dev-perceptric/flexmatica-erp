import { TasksReport } from "@/components/screens/Work";

export const metadata = { title: "Tasks report" };

export default async function Page({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { project } = await searchParams;
  return <TasksReport key={project} asked={project} />;
}
