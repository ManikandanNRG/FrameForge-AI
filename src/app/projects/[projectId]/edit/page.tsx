"use client";

import { useParams } from "next/navigation";
import { NleEditorWorkspace } from "@/components/editor/NleEditorWorkspace";

export default function ProjectNleEditorPage() {
  const params = useParams();
  const projectId = (params?.projectId as string) || "";

  return <NleEditorWorkspace initialProjectId={projectId} showProjectNav />;
}
