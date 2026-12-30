import { AllTasksScreen } from "@/components/screens/AllTasks";
import { MyTasksScreen } from "@/components/screens/MyTasks";
import { TaskPlace } from "@/components/screens/TaskPlaces";
import { isPlace } from "@/lib/projects";

export const metadata = { title: "My tasks" };

export default async function Page({ params }: { params: Promise<{ id?: string[] }> }) {
  const { id } = await params;
  const place = id?.[0];
  if (place === "all") return <AllTasksScreen key="all" />;
  if (isPlace(place) && place !== "all") return <TaskPlace key={place} place={place} />;
  return <MyTasksScreen key={id?.[0]} task={id?.[0]} />;
}
