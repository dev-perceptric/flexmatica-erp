import { MyTasksScreen } from "@/components/screens/MyTasks";
import { TaskPlace } from "@/components/screens/TaskPlaces";
import { isPlace } from "@/lib/projects";

export const metadata = { title: "My tasks" };

export default async function Page({ params }: { params: Promise<{ id?: string[] }> }) {
  const { id } = await params;
  if (isPlace(id?.[0])) return <TaskPlace key={id[0]} place={id[0]} />;
  return <MyTasksScreen key={id?.[0]} task={id?.[0]} />;
}
