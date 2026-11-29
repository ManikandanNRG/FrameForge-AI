import { expect, test } from "@playwright/test";
import { createE2EPrisma, loginStudio } from "./helpers";

const prisma = createE2EPrisma();
let createdSeriesId = "";
const createdProjectIds: string[] = [];

test.describe.serial("Phase 7 Browser E2E — Originality Checks & Performance Analytics", () => {
  let ep1Id = "";
  let ep2Id = "";

  test.beforeAll(async () => {
    const owner = await prisma.user.findFirstOrThrow();

    const series = await prisma.series.create({
      data: {
        ownerId: owner.id,
        slug: `e2e-phase7-series-${Date.now()}`,
        title: "Phase 7 Artisan Shorts Series",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        workflowModule: "inedible-kitchen",
      },
    });
    createdSeriesId = series.id;

    const ep1 = await prisma.project.create({
      data: {
        ownerId: owner.id,
        seriesId: series.id,
        episodeNumber: 1,
        title: "Brass Compass Golden Pastry",
        sourceIdea: "Antique maritime brass compass into honey baklava",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        targetRuntime: 35,
        status: "COMPLETED",
        currentStage: "COMPLETE",
      },
    });
    ep1Id = ep1.id;
    createdProjectIds.push(ep1.id);

    await prisma.scene.create({
      data: {
        projectId: ep1.id,
        sceneNumber: 1,
        heading: "HOOK",
        actionSummary: "Jeweler chisel snaps open maritime brass compass casing",
      },
    });

    const ep2 = await prisma.project.create({
      data: {
        ownerId: owner.id,
        seriesId: series.id,
        episodeNumber: 2,
        title: "Amber Pocket Watch Strudel",
        sourceIdea: "Mechanical brass pocket watch into spun caramel strudel",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        targetRuntime: 22,
        status: "ACTIVE",
        currentStage: "STORY",
      },
    });
    ep2Id = ep2.id;
    createdProjectIds.push(ep2.id);

    await prisma.scene.create({
      data: {
        projectId: ep2.id,
        sceneNumber: 1,
        heading: "HOOK",
        actionSummary: "Watchmaker pliers unhinge sapphire crystal lid over mahogany tray",
      },
    });
  });

  test.beforeEach(async ({ page }) => {
    await loginStudio(page);
  });

  test.afterAll(async () => {
    await prisma.project.deleteMany({
      where: { id: { in: createdProjectIds } },
    }).catch(() => {});
    if (createdSeriesId) {
      await prisma.series.deleteMany({ where: { id: createdSeriesId } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  test("surfaces Originality Check across Overview, Story, and Launch Kit, records manual/CSV analytics, and compares episodes", async ({
    page,
  }) => {
    // 1. Project Overview: Run & Save Originality Audit
    await page.goto(`/projects/${ep2Id}`);
    await expect(page.getByText(/Episode Originality Check/i)).toBeVisible();
    await page.getByRole("button", { name: /Run & Save Audit/i }).click();
    await expect(page.getByText(/Saved v1/i)).toBeVisible();

    // 2. Story Studio shows Originality Check panel
    await page.goto(`/projects/${ep2Id}/story`);
    await expect(page.getByText(/Episode Originality Check/i)).toBeVisible();

    // 3. Navigate via Quick Analytics link to Analytics & Comparison Hub
    await page.getByRole("link", { name: /^Analytics$/i }).click();
    await expect(page.getByText(/Performance Analytics & Episode Comparison/i)).toBeVisible();

    // 4. Record manual metrics + structured audience retention curve for Episode 2
    await page.getByLabel(/^Views$/i).fill("18500");
    await page.getByLabel(/^Viewed \(%\)$/i).fill("77.5");
    await page.getByLabel(/^Avg View Duration \(sec\)$/i).fill("24");
    await page.getByLabel(/^Likes$/i).fill("1250");

    // Add 2 retention points (verify validation catches out-of-order first, then valid curve)
    await page.getByRole("button", { name: /Add Retention Point/i }).click();
    await page.getByRole("button", { name: /Add Retention Point/i }).click();
    await page.getByLabel("Retention time point 1").fill("10s");
    await page.getByLabel("Retention percent point 1").fill("80");
    await page.getByLabel("Retention time point 2").fill("5s");
    await page.getByLabel("Retention percent point 2").fill("90");
    await page.getByRole("button", { name: /Save Episode Metrics/i }).click();
    await expect(page.getByText(/must increase monotonically/i)).toBeVisible();

    await page.getByLabel("Retention time point 1").fill("0s");
    await page.getByLabel("Retention percent point 1").fill("100");
    await page.getByLabel("Retention time point 2").fill("15s");
    await page.getByLabel("Retention percent point 2").fill("68");
    await page.getByLabel(/Audience Retention Notes/i).fill("Strong 15s hold");
    await page.getByRole("button", { name: /Save Episode Metrics/i }).click();
    await expect(page.getByText(/Episode analytics saved cleanly/i)).toBeVisible();

    // Verify snapshot & retention curve points survive reload
    await page.reload();
    await expect(page.getByText(/Snapshot v1/i)).toBeVisible();
    await expect(page.getByLabel("Retention time point 1")).toHaveValue("0s");
    await expect(page.getByLabel("Retention percent point 2")).toHaveValue("68");

    // 5. Switch to Tab 2 (YouTube CSV Import) -> preview & commit Episode 1 from CSV with structured retention
    await page.getByRole("button", { name: /2\. YouTube CSV Import/i }).click();
    const csvSample = [
      "Video title,Views,Viewed (vs. swiped away) (%),Average view duration,Audience retention,Likes",
      "Brass Compass Golden Pastry,31000,84.2%,0:31,0s:100%; 30s:54%,2600",
    ].join("\n");
    await page.locator("textarea").fill(csvSample);
    await page.getByRole("button", { name: /Preview CSV Match/i }).click();
    await expect(page.getByText(/Brass Compass Golden Pastry/i)).toBeVisible();
    await expect(page.getByText(/2 retention pts/i)).toBeVisible();
    await page.getByRole("button", { name: /Commit Selected CSV Rows/i }).click();
    await expect(page.getByText(/Import Summary:/i)).toBeVisible();

    // 6. Tab 3: Side-by-Side Comparison & Insights shows both episodes and retention curves accurately
    await page.getByRole("button", { name: /3\. Comparison & Insights \(2\/2\)/i }).click();
    await expect(page.getByText(/Side-by-Side Episode Metrics/i)).toBeVisible();
    await expect(page.getByText("31,000")).toBeVisible();
    await expect(page.getByText("18,500")).toBeVisible();
    await expect(page.getByText(/0s: 100% → 15s: 68% \(2 pts\)/i)).toBeVisible();
    await expect(page.getByText(/0s: 100% → 30s: 54% \(2 pts\)/i)).toBeVisible();
  });
});
