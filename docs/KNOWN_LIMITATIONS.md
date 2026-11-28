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
- **Interactive browser E2E testing not yet performed.** The repository does not
  currently include Playwright or Cypress. Phase 2 and Phase 3 UI components
  (`TransformationDesigner`, AI Director chat drawer, and `Storyboard` production
  status/retry UI) are verified through `npx tsc --noEmit`, `npm run build`, SSR
  route responses, and API integration tests rather than interactive DOM browser
  automation.
- **Live paid image/video provider calls not executed in automated tests.**
  Image and video generation continuity (`supportsImageInput`, `supportsImageToVideo`,
  Kling `image2video` / `text2video`) is verified through mocked provider contract
  tests and unit tests rather than paid live generation runs.
- **Actual retry-path runtime verification remains outstanding.** Unit tests cover
  `enqueueShotGenerationJob` deduplication and retry state transitions, whereas the
  Phase 3 live HTTP runtime check on `/api/projects/[projectId]/shots/[shotId]/retry`
  only exercised `action: "cancel"` (`200`), not an end-to-end live retry cycle.
