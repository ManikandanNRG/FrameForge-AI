import { expect, test } from "@playwright/test";
import { rmSync } from "node:fs";
import path from "node:path";
import { createE2EPrisma, loginStudio } from "./helpers";

const prisma = createE2EPrisma();
const createdProjectIds: string[] = [];

test.describe.serial("Phase 6 Browser E2E — External Production Tracking", () => {
  let projectId = "";

  test.beforeAll(async () => {
    const owner = await prisma.user.findFirstOrThrow();

    const project = await prisma.project.create({
      data: {
        ownerId: owner.id,
        title: "Phase 6 Cedar Joinery Film",
        sourceIdea: "A gentle documentary on traditional cedar woodworking.",
        workflowModule: "historical-documentary",
        visualStyle: "PHOTOREALISTIC_CINEMATIC",
        dialogueMode: "VOICEOVER",
        currentStage: "STORYBOARD",
        status: "ACTIVE",
      },
    });
    projectId = project.id;
    createdProjectIds.push(project.id);

    await prisma.productionAsset.create({
      data: {
        projectId: project.id,
        assetType: "CHARACTER",
        name: "Artisan Joiner",
        description: "Elder craftsman in wool apron holding chisel.",
      },
    });

    const scene = await prisma.scene.create({
      data: {
        projectId: project.id,
        sceneNumber: 1,
        heading: "INT. WORKSHOP - MORNING",
        actionSummary: "Artisan planes cedar timber smoothly.",
      },
    });

    await prisma.shot.create({
      data: {
        sceneId: scene.id,
        projectId: project.id,
        shotNumber: 1,
        actionDescription: "Slow macro glide across cedar wood shavings.",
        imagePrompt: "Still prompt: Elder artisan holding bronze hand plane over cedar plank.",
        videoPrompt: "Video prompt: Slow 45-degree push-in as curling cedar ribbon emerges.",
        targetDurationSeconds: 8,
      },
    });
  });

  test.beforeEach(async ({ page }) => {
    await loginStudio(page);
  });

  test.afterAll(async () => {
    for (const id of createdProjectIds) {
      await prisma.project.deleteMany({ where: { id } }).catch(() => {});
      try {
        rmSync(path.resolve(process.cwd(), "tests/e2e/.e2e-media/projects", id), {
          recursive: true,
          force: true,
        });
      } catch {}
    }
    await prisma.$disconnect();
  });

  test("tracks external prompt handoff, generation confirmation, v1/v2 manual imports, revisions, version selection, external master, and completion/reopen", async ({
    page,
  }) => {
    // 1. Storyboard: select Shot 1, copy video prompt -> PROMPT COPIED (never false generating!), then confirm generating externally
    await page.goto(`/projects/${projectId}/storyboard`);
    await page.getByRole("button", { name: /Slow macro glide across cedar/i }).click();
    await expect(page.getByText(/External Production & Version History/i)).toBeVisible();

    await page.getByRole("button", { name: /2\. Google Flow Video \(I2V\)/i }).click();
    await page.getByRole("button", { name: /^Copy Prompt$/i }).first().click();
    await expect(page.getByText("PROMPT COPIED").first()).toBeVisible();

    await page.getByRole("button", { name: /Confirm Generating Externally/i }).nth(1).click();
    await expect(page.getByText("GENERATING EXTERNAL").first()).toBeVisible();

    // 2. Request video revision, import v1 & v2 MP4s (v1/v2 remain DRAFT & unresolved), then select & resolve & approve
    await page
      .locator('input[placeholder*="Request revision reason"]')
      .fill("Match grain direction on cut");
    await page.getByRole("button", { name: /^Request Revision$/i }).click();
    await expect(page.getByText("NEEDS REVISION").first()).toBeVisible();

    const mp4Input = page.locator('label:has-text("Import MP4") input[type="file"]');
    await mp4Input.setInputFiles({
      name: "cedar-v1.mp4",
      mimeType: "video/mp4",
      buffer: Buffer.from("mock-video-v1"),
    });
    await expect(page.getByText(/v1 · VIDEO/i)).toBeVisible();
    // Revision stays open after upload!
    await expect(page.getByText(/R1: Match grain direction on cut/i)).toBeVisible();

    await mp4Input.setInputFiles({
      name: "cedar-v2.mp4",
      mimeType: "video/mp4",
      buffer: Buffer.from("mock-video-v2"),
    });
    await expect(page.getByText(/v2 · VIDEO/i)).toBeVisible();

    await page.getByRole("button", { name: /^Select Version$/i }).first().click();
    await expect(page.getByText("Active Selected").first()).toBeVisible();

    await page.getByRole("button", { name: /^Resolve$/i }).first().click();
    await expect(page.getByText(/R1: Match grain direction on cut/i)).not.toBeVisible();

    await page.getByRole("button", { name: /^Approve Shot$/i }).click();
    await expect(page.getByText(/Approved for Edit/i)).toBeVisible();

    // 3. Bible: import external reference image and approve asset
    await page.goto(`/projects/${projectId}/bible`);
    await page.getByRole("button", { name: /Artisan Joiner/i }).click();
    const assetUpload = page.locator('label:has-text("Import External Image") input[type="file"]');
    await assetUpload.setInputFiles({
      name: "joiner-ref.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    });
    await expect(page.getByText(/IMPORTED/i).first()).toBeVisible();
    await page.getByRole("button", { name: /^Approve$/i }).click();
    await expect(page.getByText(/APPROVED/i).first()).toBeVisible();

    // 4. Edit Studio: upload external master (stays non-completed until explicit completion)
    await page.goto(`/projects/${projectId}/edit`);
    await page.getByRole("button", { name: /External Edit/i }).click();
    const masterUpload = page.locator('label:has-text("Upload External Master MP4") input[type="file"]');
    await masterUpload.setInputFiles({
      name: "cedar-final-resolve.mp4",
      mimeType: "video/mp4",
      buffer: Buffer.from("mock-final-master"),
    });
    await expect(page.getByText(/External master imported!/i)).toBeVisible();

    // Verify Project Overview shows 95% (not auto-completed!), then explicitly complete & reopen
    await page.goto(`/projects/${projectId}`);
    await expect(page.getByText(/95% PROGRESS/i)).toBeVisible();
    await page.getByRole("button", { name: /Mark Production Complete/i }).click();
    await expect(page.getByText("COMPLETED", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/COMPLETED \(EXTERNAL_MASTER\)/i)).toBeVisible();

    await page.getByRole("button", { name: /Reopen for Revisions/i }).click();
    await page.locator('input[placeholder*="Reason for reopening"]').fill("Polish end narration");
    await page.getByRole("button", { name: /Confirm Reopen/i }).click();
    await expect(page.getByText(/95% PROGRESS/i)).toBeVisible();

    await page.reload();
    await expect(
      page.getByText(/COMPLETED \(EXTERNAL_MASTER\) · Reopened: Polish end narration/i),
    ).toBeVisible();
    await expect(
      page.getByText(/REOPENED \(MANUAL\) · Reopened: Polish end narration/i),
    ).toBeVisible();
  });
});
