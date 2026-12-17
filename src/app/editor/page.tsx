"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { NleEditorWorkspace } from "@/components/editor/NleEditorWorkspace";

function GlobalEditorContent() {
  const sp = useSearchParams();
  const projectId = sp.get("projectId") || undefined;
  const importPath = sp.get("importPath") || undefined;
  const importTitle = sp.get("importTitle") || undefined;

  return (
    <NleEditorWorkspace
      initialProjectId={projectId}
      importPath={importPath}
      importTitle={importTitle}
      showProjectNav={false}
    />
  );
}

export default function GlobalVideoEditorPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0f1014] text-zinc-400 flex items-center justify-center text-xs">Loading Video Editor…</div>}>
      <GlobalEditorContent />
    </Suspense>
  );
}
