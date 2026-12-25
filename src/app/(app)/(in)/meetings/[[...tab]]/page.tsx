import { MeetingsScreen } from "@/components/screens/Meetings";

export const metadata = { title: "Meetings" };

export default async function Page({ params }: { params: Promise<{ tab?: string[] }> }) {
  return <MeetingsScreen asked={(await params).tab?.[0]} />;
}
