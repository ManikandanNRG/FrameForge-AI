import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import path from "node:path";
import type { Page } from "@playwright/test";

export const E2E_DB_PATH = path.resolve(process.cwd(), "tests/e2e/.e2e-test.db");
export const E2E_DB_URL = `file:${E2E_DB_PATH.replace(/\\/g, "/")}`;

export function createE2EPrisma(): PrismaClient {
  return new PrismaClient({
    datasources: {
      db: { url: E2E_DB_URL },
    },
  });
}

export async function loginStudio(page: Page): Promise<void> {
  const passcode = process.env.AUTH_PASSCODE || "studio1234";
  await page.goto("/login");
  await page.locator("#passcode").fill(passcode);
  await Promise.all([
    page.waitForURL(/\/projects/),
    page.getByRole("button", { name: /sign in/i }).click(),
  ]);
}
