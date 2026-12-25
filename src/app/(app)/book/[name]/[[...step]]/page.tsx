import { Branded } from "@/components/Branded";
import { PublicBook } from "@/components/screens/PublicBook";
import { lookOf } from "@/lib/server/look";

export const metadata = { title: { absolute: "Meeting booking" }, robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  return (
    <Branded page look={await lookOf("book", name)}>
      <PublicBook name={name} />
    </Branded>
  );
}
