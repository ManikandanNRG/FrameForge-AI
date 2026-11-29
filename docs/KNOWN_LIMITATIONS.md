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
- **Phase 5 UI interactive E2E & live thumbnail image generation not executed.**
  The Phase 5 `LaunchKitModal.tsx` controls (3-concept selector, mobile-size feed
  preview, configurable disclaimer/disclosure toggles, confirmed credits) were verified
  via TypeScript (`npx tsc --noEmit`), Next.js production bundling (`npm run build`),
  and unit/route contract tests (`tests/unit/thumbnail-route.test.ts` with mocked image
  provider). Dedicated Playwright browser interactions for these new modal controls
  and live paid/remote image generation remain unexecuted until explicitly approved.
