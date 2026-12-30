import { ReleaseScreen } from "@/components/screens/Releases";

export const metadata = { title: "Release" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReleaseScreen key={id} id={id} />;
}
