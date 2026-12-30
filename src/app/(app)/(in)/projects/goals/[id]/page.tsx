import { GoalScreen } from "@/components/screens/Goals";

export const metadata = { title: "Goal" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GoalScreen key={id} id={id} />;
}
