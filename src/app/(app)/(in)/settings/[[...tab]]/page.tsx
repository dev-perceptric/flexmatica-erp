import { SettingsScreen } from "@/components/screens/Settings";

export const metadata = { title: "Settings" };

export default async function Page({ params }: { params: Promise<{ tab?: string[] }> }) {
  return <SettingsScreen asked={(await params).tab?.[0]} />;
}
