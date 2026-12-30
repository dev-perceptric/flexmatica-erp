import { TeamScreen } from "@/components/screens/Teams";

export const metadata = { title: "Team" };

export default async function Page({ params }: { params: Promise<{ id: string; tab?: string[] }> }) {
  const { id, tab } = await params;
  return <TeamScreen key={id} id={id} asked={tab?.[0]} />;
}
