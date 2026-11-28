/**
 * MANUAL PAID-PROVIDER LIVE SMOKE VERIFICATION TEMPLATE
 * ====================================================
 *
 * IMPORTANT:
 * - This file intentionally uses `.manual.ts` (NOT `.spec.ts`) so `npm run test:e2e`
 *   NEVER runs it automatically and NEVER initiates paid API calls or consumes credits.
 * - Run ONLY after explicit user authorization and budget confirmation.
 * - Requires live credentials configured in Settings -> Providers (Gemini / OpenRouter /
 *   Kling AI / OpenAI) and `prisma/dev.db` (or a dedicated staging DB).
 *
 * Suggested manual execution steps (against a running dev server without E2E_MOCK_PROVIDERS=1):
 *   1. Confirm with user which paid provider(s) and max clip count (recommended: 1 shot) are approved.
 *   2. Sign in at http://127.0.0.1:3000/login with AUTH_PASSCODE.
 *   3. Create an isolated smoke project (or target test project) and verify:
 *      - Live text generation (`POST /api/projects/:id/story/generate` with `useMock: false`)
 *      - Live Bible & canonical reference image generation (`POST /api/projects/:id/assets/:assetId/generate-image`)
 *      - Live storyboard single-shot image generation (`POST /api/projects/:id/shots/generate-images` with `shotId`)
 *      - Live paid video generation AFTER clicking the UI Paid Generation Confirmation Modal
 *        (`POST /api/projects/:id/shots/generate-videos` with `confirmPaidGeneration: true`, `shotId`)
 *      - Verify FFmpeg export (`POST /api/sequences/:id/export`) if FFmpeg is installed on host.
 *   4. Record actual provider cost/latency telemetry in docs/IMPLEMENTATION_STATUS.md.
 */

export const MANUAL_LIVE_SMOKE_CHECKLIST = {
  requiresExplicitUserApproval: true,
  defaultMockedSuite: "npm run test:e2e",
  steps: [
    "Confirm active paid provider quotas & explicit clip count limit with user.",
    "Verify Settings -> Providers connectivity before starting.",
    "Run 1-shot image/video confirmation flow and inspect resulting ShotMedia & GenerationJob rows.",
    "Clean up temporary smoke projects or export artifacts once verified.",
  ],
} as const;
