import { defineConfig } from "@playwright/test";
import path from "node:path";

const e2eDbPath = path.resolve(process.cwd(), "tests/e2e/.e2e-test.db");
const e2eDbUrl = `file:${e2eDbPath.replace(/\\/g, "/")}`;
const e2eMediaRoot = path.resolve(process.cwd(), "tests/e2e/.e2e-media");

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [["list"]],
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    baseURL: "http://127.0.0.1:3102",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npx tsx tests/e2e/start-e2e-server.ts",
    url: "http://127.0.0.1:3102/api/health",
    timeout: 60_000,
    stdout: "pipe",
    stderr: "pipe",
    reuseExistingServer: false,
    env: {
      NODE_ENV: "production",
      PORT: "3102",
      DATABASE_URL: e2eDbUrl,
      E2E_MOCK_PROVIDERS: "1",
      LOCAL_MEDIA_ROOT: e2eMediaRoot,
    },
  },
});
