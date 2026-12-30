import { DashboardScreen } from "@/components/screens/Dashboards";

export const metadata = { title: "Dashboard" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const { id } = await params;
  return <DashboardScreen key={id} id={id} fresh={!!(await searchParams).edit} />;
}
