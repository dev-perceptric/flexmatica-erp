import { MyTasksScreen } from "@/components/screens/MyTasks";

export const metadata = { title: "My tasks" };

export default async function Page({ params }: { params: Promise<{ id?: string[] }> }) {
  const { id } = await params;
  return <MyTasksScreen key={id?.[0]} task={id?.[0]} />;
}
