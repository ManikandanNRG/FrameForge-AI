"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/nav/AppShell";
import { ProjectWorkflowNav } from "@/components/nav/ProjectWorkflowNav";
import { AnalyticsAndComparisonHub } from "@/components/analytics/AnalyticsAndComparisonHub";

export default function ProjectAnalyticsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [project, setProject] = useState<{
    id: string;
    title: string;
    seriesId: string | null;
  } | null>(null);

  useEffect(() => {
    fetch(`/api/projects/${projectId}`)
      .then((r) => r.json())
      .then((d) => {
        const p = d.data?.project || d.project;
        if (p) {
          setProject({
            id: p.id,
            title: p.title,
            seriesId: p.seriesId ?? null,
          });
        }
      })
      .catch(() => {});
  }, [projectId]);

  return (
    <AppShell>
      <div className="flex flex-col min-h-screen bg-slate-50/40">
        <ProjectWorkflowNav projectId={projectId} activeStep="overview" />
        <div className="p-6 max-w-6xl w-full mx-auto">
          <AnalyticsAndComparisonHub
            projectId={projectId}
            seriesId={project?.seriesId ?? null}
            projectTitle={project?.title ?? "Episode"}
          />
        </div>
      </div>
    </AppShell>
  );
}
