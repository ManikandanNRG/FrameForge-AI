# Known Limitations

- **Localhost only, single user.** No online deployment, no companion pairing,
  no multi-user auth. The app runs on `http://localhost:3000` for one owner.
- **FFmpeg binary installation required.** Timeline assembly and validation are
  implemented, but rendering MP4 requires FFmpeg installed on the system PATH
  or configured via `FFMPEG_PATH` in `.env`.
- **SQLite concurrency.** A single file database with a single in-process worker
  is fine for one local user but is not built for high-concurrency parallelism.
- **Single in-process worker.** One polling worker per process; background jobs
  execute sequentially or with bounded concurrency.
- **Transitive dependency advisories.** `npm audit` reports advisories that have
  not been force-fixed (see `DECISIONS_REQUIRED.md`).
- **Windows sandbox build & Playwright port-binding limitation.**
  Inside the restricted Windows sandbox, parallel webpack `mkdir` calls into `.next`
  fail with `EPERM: operation not permitted` (observed even on an empty `.next` with
  zero running Node processes and normal NTFS ACLs), and Playwright sandbox runs stall
  waiting on local port/browser launch. Running `npm run build` and `npm run test:e2e`
  in an unsandboxed local shell completes cleanly (`23/23` static pages built; `8/8`
  Chromium E2E tests passed).
- **Live paid image/video provider calls not executed in automated tests.**
  Automated unit, contract, and Playwright browser suites run strictly mocked/offline
  (`MockTextProvider`, `MockImageProvider`, `E2E_MOCK_PROVIDERS=1`). Manual paid
  provider verification lives in `tests/e2e/live-smoke.manual.ts` and requires explicit
  user approval before execution.
- **Pre-fix synthetic rows retained in `prisma/dev.db`.**
  Historical synthetic rows left in `prisma/dev.db` from test runs executed before
  the Vitest isolation fix (`be2d6f8`) — `7` test `User`s, `1` synthetic `MediaRoot`,
  and `14` orphaned `projectId: null` `GenerationJob`s — remain intentionally
  untouched. Vitest (`30/30` files, `161/161` tests) and Playwright E2E (`8/8` tests)
  now execute strictly against isolated ephemeral databases without modifying
  `prisma/dev.db`.
- **Phase 5 live paid image generation & inline modal validation editing limitations.**
  - Focused Chromium Playwright verification (`tests/e2e/phase5-thumbnail.spec.ts`: `3/3` launch-kit specs in `14.1s` + focused Canvas PNG export spec `1/1` in `11.8s`) exercised all 3 thumbnail concepts, text-free AI prompt updates, separate DOM/Canvas overlay isolation, `16:9` mobile feed / `9:16` Shorts previews, `Download Master (With Graphics)` Canvas PNG export at `1280×720` (`16:9`) and `720×1280` (`9:16`) with decoded artwork + headline + caution-badge pixels verified, confirmed-credit/disclaimer/synthetic-disclosure persistence (`PATCH` + reload), mocked `POST` image rendering (`MockImageProvider`), and historical `YOUTUBE_THUMBNAIL` artifact preservation.
  - Remaining UI/provider limitations: YouTube titles, description, AI prompt textareas, and explicit quantity/dish overrides inside `LaunchKitModal.tsx` remain `readOnly` (validation mismatches are verified deterministically in `tests/unit/launch-kit.test.ts`), `downloadCompositedThumbnail()` inherits `img.naturalWidth × img.naturalHeight` when exporting an uploaded image whose dimensions differ from the toggled aspect ratio rather than center-cropping it, live paid image provider calls were not executed in automated tests, and `MockImageProvider`'s `1×1` PNG triggers a caught harmless FFmpeg `crop=in_w:in_h-42` skip warning during `POST /thumbnail`.
- **Phase 6 external production tracking scope & boundaries.**
  - Opening external AI tool URLs (`Open Google Flow ↗`, etc.) on Shot or Asset pages records a `PROMPT_COPIED` handoff (`externalTool`), while external generation progress relies on creator confirmation (`CONFIRM_EXTERNAL_GENERATION`) rather than external tool polling/webhooks (since third-party web UIs lack public job APIs).
  - Pre-Scene Opening Hook prompt copy controls in Storyboard remain prompt-assistant shortcuts and are not persisted as separate `EXTERNAL_PRODUCTION_TRACKER` shot units.
  - Uploading large external master files (`<= 500MB`) buffers the multipart `File` into Node memory during `POST /production-tracking/master-import` rather than streaming chunks via a local companion daemon.
- **Phase 7 analytics ingestion & originality comparison boundaries.**
  - Direct YouTube Analytics API OAuth synchronization is not enabled; YouTube metrics are entered manually or imported via YouTube Studio CSV preview/commit.
  - Originality checks use deterministic token and structured-artifact similarity across up to `50` most-recent series episodes or `25` most-recent same-workflow standalone projects (`MAX_SERIES_COMPARISON_PEERS` / `MAX_STANDALONE_COMPARISON_PEERS`, scanning up to `250` owner project headers first so unrelated workflows do not crowd out matching standalone history); truncated comparison sets report `PARTIAL_COVERAGE` (`isCoverageTruncated: true`, `excludedEpisodeCount > 0`) instead of `DISTINCTIVE`. Historical episodes missing `TRANSFORMATION_DESIGN` rely on title/idea/scene summaries and report `INSUFFICIENT_DATA` (`coverageStatus: "NO_HISTORY"` / `"SPARSE_DATA"`) where structured mappings are absent.
  - Structured `audienceRetention[]` points (with monotonic timestamp, range, and duplicate validation) and qualitative `retentionNotes` are both supported in UI and CSV import (`"0s:100%; 15s:68%"`); raw second-by-second YouTube Studio chart export files are summarized by sampled retention checkpoints (`<= 50` points per episode).



