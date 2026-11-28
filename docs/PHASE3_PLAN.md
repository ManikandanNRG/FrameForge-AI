# Phase 3 Implementation Plan — AI-First Production Continuity & Execution

**Branch:** `feat/phase3-production-integration` (branched from `feat/phase2-transformation-engine` `53860d5`)

## 1. Architectural Refinements & Constraints

1. **Database Discipline (Zero Unnecessary Status Columns):**
   - Clip-level production status (`IDLE`, `IMAGE_QUEUED`, `IMAGE_RUNNING`, `IMAGE_RETRY_WAIT`, `IMAGE_FAILED`, `IMAGE_READY`, `VIDEO_QUEUED`, `VIDEO_RUNNING`, `VIDEO_RETRY_WAIT`, `VIDEO_FAILED`, `READY`) is derived cleanly from existing `GenerationJob` and `ShotMedia` records (`deriveShotProductionStatus`), avoiding duplicate `lastJobId` or mutable `generationStatus` columns on `Shot`.
   - `ShotAssetReference` (already present in `prisma/schema.prisma`) links `Shot` ↔ `ProductionAsset` cleanly without schema changes.
   - `Shot.clipPlanJson` (nullable `TEXT`) is deferred for explicit user approval if row-level `Shot`-to-`GenerationClipPlan` snapshot persistence is desired across mid-production `TRANSFORMATION_DESIGN` edits; non-destructive stages run first with deterministic `TRANSFORMATION_DESIGN` + `CLIP_PLAN_TRACE` lookup and zero unapproved DB mutations.

2. **AI Director — Creative Decision Ownership (AI-First UX):**
   - Normal user flow stays: `Idea → AI Director → Story → Storyboard → Image/Video Prompts → Production Assets`.
   - For `inedible-kitchen`, AI Director internally orchestrates `discoverTransformationDesign` → `saveTransformationDraftVersion` → validation (`validateTransformationDesign` + creative-certainty check) → versioned CAS approval (`enforceTransformationGateForProject`), **never** bypassing validation, `FictionalSafetyPolicy`, or version checks.
   - Technical completeness does not override creative certainty: when an unfamiliar object (`UNKNOWN_NEEDS_INPUT`) or genuinely open creative choice (e.g., dish direction / external garnish) requires input, AI Director asks **one** focused clarification in chat, preserves user-confirmed decisions across revisions, and approves atomically via CAS once confirmed.
   - Manual `TransformationDesigner` remains available as an optional advanced view; non-Inedible workflows never see transformation forms or Inedible rules.

3. **Creative Story & Clip Planning (`GenerationClipPlan`):**
   - `GenerationClipPlan` serves storytelling and production efficiency without forcing rigid scene counts or 1-action micro-shots.
   - Related physical micro-actions at a compatible station are grouped into coherent clips while distinct visual transitions stay separate.
   - Respects each `WorkflowModule`'s `durationPolicy` (`allowedShotDurations`, `minShotSeconds`, `maxShotSeconds`) rather than forcing hardcoded `8s/10s` across every genre.

4. **Provider Capability Checks & Prompt Compatibility:**
   - Check `ImageCapabilities` / `VideoCapabilities` (`supportsImageInput`, `supportsImageToVideo`) before passing reference images.
   - Use image-to-video / image reference inputs only where supported; fall back seamlessly to canonical `ProductionAsset` visual descriptions + `continuityRules` + `AssetMedia` context when providers do not support reference inputs, keeping Google Flow and existing prompt formats intact.
   - Zero live paid provider calls inside automated tests.

---

## 2. Implementation Stages

- **Stage 1 — Workflow-Isolated Bible & Continuity Resolver:**
  - Create `src/lib/production/continuity-resolver.ts` (`resolveShotProductionContext`, `deriveCharacterAnchor`, `resolveReferenceMediaPaths`) unifying `WorkflowModule`, `CreativeProfile`, `ShotAssetReference`, `ProductionAsset`, `AssetMedia`, sequential prior-shot context, and `TransformationDesign` safety/equipment anchors with full legacy fallback.
  - Refactor `src/lib/bible/service.ts` to use `resolveProjectCreativeProfile` + `module.getPromptDirectives(profile)` + approved `TransformationDesign` lock (for `inedible-kitchen`) instead of inline `isCulinary` / `isVintage` regex heuristics.
  - Unit tests: `tests/unit/continuity-resolver.test.ts`.

- **Stage 2 — Clip Compiler & Workflow-Aware Shot Planner:**
  - Create `src/lib/production/clip-compiler.ts` (materializing `ScenePlanUnit` → `GenerationClipPlan[]` → coherent `Scene`/`Shot` specs + `ShotAssetReference` assignments + story-adaptive durations honoring `CreativeProfile.durationPolicy`).
  - Upgrade `src/lib/shots/service.ts` (`generateShotPlan`) to consume `WorkflowModule` directives, approved `TransformationDesign` clip plans (for `inedible-kitchen`), workflow duration snapping, and `ShotAssetReference` persistence while preserving historical projects.
  - Unit tests: `tests/unit/clip-compiler.test.ts`.

- **Stage 3 — Image/Video Handlers & Provider Capability Integration:**
  - Add capability flags (`supportsImageToVideo` on `VideoCapabilities`, `referenceImageStorageKeys` / `preferredAspectRatio` handling cleanly on providers without breaking callers).
  - Update `src/lib/jobs/image-generation-handler.ts`, `src/lib/jobs/video-generation-handler.ts`, `src/lib/providers/kling-video.ts`, and `src/app/api/projects/[projectId]/assets/[assetId]/generate-image/route.ts` to consume `resolveShotProductionContext`, fix omitted `shot.cameraMovement`, preserve Google Flow & existing prompt bundles, and pass canonical reference frames only when capabilities verify support.
  - Unit & mock contract tests: `tests/unit/provider-continuity.test.ts`.

- **Stage 4 — Derived Clip Job Status, Idempotency & Retry API:**
  - Create `src/lib/production/job-status.ts` deriving per-shot production status, active-job guards, and failure telemetry from `GenerationJob` + `ShotMedia` (zero duplicate status columns).
  - Update `generate-images/route.ts`, `generate-videos/route.ts`, `GET /shots`, and add `POST /shots/[shotId]/retry` (with transient backoff retries using `queue.ts` `markRetry`, duplicate active job prevention, and cancellation).
  - Unit tests: `tests/unit/production-jobs.test.ts`.

- **Stage 5 — AI Director Creative Ownership & UI Polish:**
  - Upgrade `src/lib/story/chat-director.ts` and `src/app/api/projects/[projectId]/pipeline/one-click/route.ts` so AI Director automatically discovers, validates (including creative-certainty checks), asks a single focused clarification only when needed, preserves confirmed creative choices, and runs versioned CAS approval without forcing manual Transformation Designer forms.
  - Surface derived clip status badges, failure messages, Retry/Cancel actions, `ShotAssetReference` tags, and clip-grouping metadata cleanly in `src/app/projects/[projectId]/storyboard/page.tsx` and `src/app/projects/[projectId]/bible/page.tsx`.
  - Add regression tests (`tests/unit/director-orchestration.test.ts`), run full `tsc`, `vitest`, `next build`, and live temp-DB HTTP checks.

---

## 3. Optional Database Migration Boundary
- At completion of the non-destructive stages (or before `Shot.clipPlanJson` SQL persistence if needed), evaluate whether adding nullable `clipPlanJson TEXT` on `Shot` is strictly required. Before applying any migration: create and verify a DB backup, review exact additive SQL, and request explicit approval.
