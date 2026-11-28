"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileText,
  Users,
  Clapperboard,
  Video,
  Rocket,
  ChevronRight,
  Sparkles,
  Film,
} from "lucide-react";
import { SeriesEpisodeBar } from "@/components/series/SeriesEpisodeBar";
import {
  AiDirectorChatDrawer,
  AiDirectorChatFloatingButton,
} from "@/components/chat/AiDirectorChatDrawer";
import { LaunchKitModal } from "@/components/launch/LaunchKitModal";

export type WorkflowStepId = "overview" | "script" | "assets" | "storyboard" | "editor" | "launch";

interface ProjectWorkflowNavProps {
  projectId: string;
  activeStep: WorkflowStepId;
  projectTitle?: string;
  visualStyle?: string;
  rightAction?: React.ReactNode;
}

export function ProjectWorkflowNav({
  projectId,
  activeStep,
  projectTitle,
  visualStyle = "PHOTOREALISTIC_CINEMATIC",
  rightAction,
}: ProjectWorkflowNavProps) {
  const router = useRouter();
  const [showLaunchModal, setShowLaunchModal] = useState(false);
  const [showChatDrawer, setShowChatDrawer] = useState(false);
  const [projectData, setProjectData] = useState<any>(null);

  useEffect(() => {
    if (!projectId) return;
    fetch(`/api/projects/${projectId}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.data?.project) {
          setProjectData(d.data.project);
        }
      })
      .catch(() => {});

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("openDirector") === "1" || params.get("clarify") === "1") {
        setShowChatDrawer(true);
      }
    }
  }, [projectId]);

  const effectiveStyle = projectData?.visualStyle || visualStyle;
  const styleLabel = effectiveStyle
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c: string) => c.toUpperCase());

  const steps = [
    {
      id: "script" as WorkflowStepId,
      number: "1",
      label: "Script",
      sublabel: "Story & Dialogue",
      href: `/projects/${projectId}/story`,
      icon: FileText,
    },
    {
      id: "assets" as WorkflowStepId,
      number: "2",
      label: "Assets",
      sublabel: "Characters & Bible",
      href: `/projects/${projectId}/bible`,
      icon: Users,
    },
    {
      id: "storyboard" as WorkflowStepId,
      number: "3",
      label: "Storyboard",
      sublabel: "Prompts & Stills",
      href: `/projects/${projectId}/storyboard`,
      icon: Clapperboard,
    },
    {
      id: "editor" as WorkflowStepId,
      number: "4",
      label: "Video Studio",
      sublabel: "Timeline Editor",
      href: `/projects/${projectId}/edit`,
      icon: Video,
    },
    {
      id: "launch" as WorkflowStepId,
      number: "5",
      label: "YouTube Launch",
      sublabel: "Export & Publish",
      href: `/projects/${projectId}/edit?view=export`,
      onClick: (e: React.MouseEvent) => {
        e.preventDefault();
        setShowLaunchModal(true);
      },
      icon: Rocket,
    },
  ];

  const nextStepMap: Record<WorkflowStepId, { label: string; href: string; action?: () => void }> = {
    overview: { label: "1. Start Script →", href: `/projects/${projectId}/story` },
    script: { label: "Next: Assets (Bible) →", href: `/projects/${projectId}/bible` },
    assets: { label: "Next: Storyboard →", href: `/projects/${projectId}/storyboard` },
    storyboard: { label: "Next: Video Studio →", href: `/projects/${projectId}/edit` },
    editor: { label: "5. YouTube Launch 🚀", href: `/projects/${projectId}/edit?view=export`, action: () => setShowLaunchModal(true) },
    launch: { label: "← Back to Studio", href: `/projects/${projectId}/edit` },
  };

  const nextStep = nextStepMap[activeStep];
  const cleanTitle = projectData?.title || projectTitle || "AI Film Project";

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 md:px-6 py-2.5 shadow-xs">
        <div className="max-w-[1720px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 shrink-0">
            <Link
              href={`/projects/${projectId}`}
              className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-amber-600 hover:bg-slate-200 transition shadow-xs"
              title="Return to Project Dashboard"
            >
              <Film className="h-4 w-4" />
            </Link>
            <div>
              <Link
                href={`/projects/${projectId}`}
                className="text-sm font-bold text-slate-900 hover:text-amber-600 transition flex items-center gap-1.5 truncate max-w-[180px] sm:max-w-xs md:max-w-sm"
              >
                <span>{cleanTitle}</span>
              </Link>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono">
                <span>CineFlow Studio</span>
                <span>·</span>
                <span className="text-amber-600 font-semibold capitalize">
                  {activeStep === "overview" ? "Production Hub" : `${steps.find((s) => s.id === activeStep)?.label} Stage`}
                </span>
              </div>
            </div>

            {projectData?.series && (
              <div className="hidden sm:block pl-2 border-l border-slate-200">
                <SeriesEpisodeBar
                  currentProjectId={projectId}
                  series={projectData.series}
                  currentEpisodeNumber={projectData.episodeNumber}
                />
              </div>
            )}
          </div>

          <nav className="order-last lg:order-none w-full lg:w-auto flex items-center justify-center overflow-x-auto py-1">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-2xl border border-slate-200 shadow-inner">
              {steps.map((step) => {
                const isActive = activeStep === step.id;
                const Icon = step.icon;

                return (
                  <Link
                    key={step.id}
                    href={step.href}
                    onClick={step.onClick}
                    className={`px-3 sm:px-3.5 py-1.5 rounded-xl flex items-center gap-2 transition text-xs whitespace-nowrap ${
                      isActive
                        ? "bg-white text-blue-700 border border-slate-200 shadow-xs font-bold"
                        : "text-slate-600 hover:text-slate-900 hover:bg-white/60 font-medium"
                    }`}
                  >
                    <span
                      className={`text-[11px] font-mono ${
                        isActive ? "text-blue-600 font-bold" : "text-slate-400"
                      }`}
                    >
                      {step.number}.
                    </span>
                    <Icon
                      className={`h-3.5 w-3.5 ${
                        isActive ? "text-blue-600" : "text-slate-400"
                      }`}
                    />
                    <span>{step.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0 ml-auto lg:ml-0">
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-600 font-mono">
              <span className="text-slate-400">Style:</span>
              <span className="text-slate-900 font-bold">{styleLabel}</span>
            </div>

            <button
              type="button"
              onClick={() => setShowChatDrawer(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-indigo-600 hover:from-amber-400 hover:to-indigo-500 text-slate-950 font-bold text-xs transition shadow-xs shrink-0"
              title="Open AI Director Co-Pilot"
            >
              <Sparkles className="h-3.5 w-3.5 text-slate-950" />
              <span>AI Director</span>
            </button>

            {rightAction}

            {nextStep && activeStep !== "launch" && (
              nextStep.action ? (
                <button
                  type="button"
                  onClick={nextStep.action}
                  className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold rounded-xl text-xs transition shadow-xs flex items-center gap-1.5 shrink-0"
                >
                  <span>{nextStep.label}</span>
                </button>
              ) : (
                <Link
                  href={nextStep.href}
                  className="px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold rounded-xl text-xs transition shadow-xs flex items-center gap-1.5 shrink-0"
                >
                  <span>{nextStep.label}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              )
            )}
          </div>
        </div>
      </header>

      <LaunchKitModal
        projectId={projectId}
        projectTitle={projectTitle}
        visualStyle={effectiveStyle}
        projectData={projectData}
        isOpen={showLaunchModal}
        onClose={() => setShowLaunchModal(false)}
      />

      <AiDirectorChatFloatingButton onClick={() => setShowChatDrawer(true)} />
      <AiDirectorChatDrawer
        projectId={projectId}
        projectTitle={projectTitle || projectData?.title}
        workflowModule={projectData?.workflowModule}
        isOpen={showChatDrawer}
        onClose={() => setShowChatDrawer(false)}
        onProjectUpdated={() => {
          router.refresh();
        }}
      />
    </>
  );
}
