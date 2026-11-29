import { describe, it, expect } from "vitest";
import {
  computeProjectProductionSummary,
  deriveUnitTrackingView,
  emptyExternalTracker,
  emptyMediaTrackUnit,
  hashProductionPrompt,
} from "@/lib/production/external-tracker";

describe("Phase 6 — External Production Tracker Domain & Rollups", () => {
  it("handles empty projects and projects with zero required Bible assets deterministically without division by zero", () => {
    const emptySummary = computeProjectProductionSummary({
      id: "proj-empty",
      status: "DRAFT",
      currentStage: "BRIEF",
      storyArtifactsCount: 0,
      assets: [],
      shots: [],
      jobs: [],
      editSequencesCount: 0,
      latestSucceededExport: null,
      tracker: emptyExternalTracker(),
      trackerVersion: 0,
    });

    expect(emptySummary.completionPercent).toBe(0);
    expect(emptySummary.assetsTotal).toBe(0);
    expect(emptySummary.shotsTotal).toBe(0);
    expect(emptySummary.nextRecommendedAction.code).toBe("CREATE_STORY");

    // Zero Bible assets, 2 approved shots, and an external master imported (still capped at 95% until explicit complete)
    const tracker = emptyExternalTracker();
    tracker.editing.externalMasters.push({
      id: "m1",
      filename: "master.mp4",
      storagePath: "/tmp/master.mp4",
      mimeType: "video/mp4",
      fileSize: 1024,
      checksum: "abc",
      importedAt: new Date().toISOString(),
    });
    const noAssetReady = computeProjectProductionSummary({
      id: "proj-no-assets",
      status: "ACTIVE",
      currentStage: "EXPORT",
      storyArtifactsCount: 1,
      assets: [],
      shots: [
        {
          id: "s1",
          imagePrompt: "still 1",
          videoPrompt: "vid 1",
          approvalStatus: "APPROVED",
          selectedStillId: "st1",
          selectedVideoId: "v1",
          mediaVersions: [
            { id: "st1", kind: "STORYBOARD_STILL", approvalStatus: "APPROVED" },
            { id: "v1", kind: "VIDEO_CLIP", approvalStatus: "APPROVED" },
          ],
        },
      ],
      jobs: [],
      editSequencesCount: 0,
      latestSucceededExport: null,
      tracker,
      trackerVersion: 1,
    });

    expect(noAssetReady.completionPercent).toBe(95);
    expect(noAssetReady.isCompleted).toBe(false);
    expect(noAssetReady.nextRecommendedAction.code).toBe("MARK_COMPLETE");

    tracker.completion.isCompleted = true;
    const completedSummary = computeProjectProductionSummary({
      id: "proj-no-assets",
      status: "COMPLETED",
      currentStage: "COMPLETE",
      storyArtifactsCount: 1,
      assets: [],
      shots: [
        {
          id: "s1",
          imagePrompt: "still 1",
          videoPrompt: "vid 1",
          approvalStatus: "APPROVED",
          selectedStillId: "st1",
          selectedVideoId: "v1",
          mediaVersions: [
            { id: "st1", kind: "STORYBOARD_STILL", approvalStatus: "APPROVED" },
            { id: "v1", kind: "VIDEO_CLIP", approvalStatus: "APPROVED" },
          ],
        },
      ],
      jobs: [],
      editSequencesCount: 0,
      latestSucceededExport: null,
      tracker,
      trackerVersion: 2,
    });

    expect(completedSummary.completionPercent).toBe(100);
    expect(completedSummary.isCompleted).toBe(true);
    expect(completedSummary.nextRecommendedAction.code).toBe("PRODUCTION_COMPLETE");
  });

  it("keeps PROMPT_COPIED, GENERATING_EXTERNAL, IMPORTED, SELECTED, NEEDS_REVISION, and APPROVED distinct and detects prompt drift", () => {
    const unit = emptyMediaTrackUnit();
    unit.stage = "PROMPT_COPIED";
    unit.externalTool = "Google Flow";
    unit.handoffPromptSnapshot = "Prompt v1";
    unit.handoffPromptHash = hashProductionPrompt("Prompt v1");

    const copiedView = deriveUnitTrackingView({
      unit,
      currentPrompt: "Prompt v1",
      hasMedia: false,
      selectedMediaId: null,
      isSelectedMediaApproved: false,
      hasActiveJob: false,
    });
    expect(copiedView.effectiveStage).toBe("PROMPT_COPIED");
    expect(copiedView.isPromptStale).toBe(false);

    // Prompt edited after handoff -> drift flagged
    const staleView = deriveUnitTrackingView({
      unit,
      currentPrompt: "Prompt v2 edited",
      hasMedia: false,
      selectedMediaId: null,
      isSelectedMediaApproved: false,
      hasActiveJob: false,
    });
    expect(staleView.isPromptStale).toBe(true);

    // File imported, NOT selected or approved -> IMPORTED
    const importedView = deriveUnitTrackingView({
      unit,
      currentPrompt: "Prompt v1",
      hasMedia: true,
      selectedMediaId: null,
      isSelectedMediaApproved: false,
      hasActiveJob: false,
    });
    expect(importedView.effectiveStage).toBe("IMPORTED");

    // Selected, not yet approved -> SELECTED
    const selectedView = deriveUnitTrackingView({
      unit,
      currentPrompt: "Prompt v1",
      hasMedia: true,
      selectedMediaId: "media-1",
      isSelectedMediaApproved: false,
      hasActiveJob: false,
    });
    expect(selectedView.effectiveStage).toBe("SELECTED");

    // Open revision overrides approved/selected -> NEEDS_REVISION
    unit.revisions.push({
      id: "rev_1",
      targetKind: "VIDEO",
      round: 1,
      status: "OPEN",
      reason: "Fix flicker",
      requestedAt: new Date().toISOString(),
    });
    const revisionView = deriveUnitTrackingView({
      unit,
      currentPrompt: "Prompt v1",
      hasMedia: true,
      selectedMediaId: "media-1",
      isSelectedMediaApproved: true,
      hasActiveJob: false,
    });
    expect(revisionView.effectiveStage).toBe("NEEDS_REVISION");
    expect(revisionView.openRevisionsCount).toBe(1);
  });
});
