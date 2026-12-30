"use client";

import { useParams } from "next/navigation";
import { SharedProjects } from "@/components/screens/GuestHome";

export default function Page() {
  const { project } = useParams<{ project?: string[] }>();
  return <SharedProjects id={project?.[0]} />;
}
