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
- **Pending consolidated Phase 4 verification & Next.js Windows `EPERM` build issue.**
  Consolidated final verification (`npx tsc --noEmit`, `npx vitest run`, `npm run build`,
  and `npm run test:e2e` across all 8 Playwright specs after the latest edits) is
  intentionally deferred to the consolidated verification stage. The previous build
  attempt hit a transient Windows `EPERM: operation not permitted, mkdir` error at
  `.next\server\app\_not-found.segments\_not-found` during static prerendering.
- **Live paid image/video provider calls not executed in automated tests.**
  Automated unit, contract, and Playwright browser suites run strictly mocked/offline
  (`MockTextProvider`, `MockImageProvider`, `E2E_MOCK_PROVIDERS=1`). Manual paid
  provider verification lives in `tests/e2e/live-smoke.manual.ts` and requires explicit
  user approval before execution.
