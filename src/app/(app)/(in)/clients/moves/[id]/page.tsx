import { MoveScreen } from "@/components/screens/MoveScreen";

export const metadata = { title: "Moved client" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MoveScreen key={id} id={id} />;
}
