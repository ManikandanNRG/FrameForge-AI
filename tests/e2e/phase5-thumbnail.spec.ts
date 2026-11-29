import { expect, test } from "@playwright/test";
import { rmSync } from "node:fs";
import path from "node:path";
import { createE2EPrisma, loginStudio } from "./helpers";

const prisma = createE2EPrisma();
const createdProjectIds: string[] = [];

async function cleanupProject(projectId: string) {
  await prisma.project.deleteMany({ where: { id: projectId } }).catch(() => {});
  try {
    rmSync(path.resolve(process.cwd(), "tests/e2e/.e2e-media/projects", projectId), {
      recursive: true,
      force: true,
    });
  } catch {}
}

test.describe.serial("Phase 5 Browser E2E — Thumbnail Studio & Launch-Kit Validation", () => {
  let nokiaProjectId = "";
  let historicalProjectId = "";

  test.beforeAll(async () => {
    const owner = await prisma.user.findFirstOrThrow();

    // 1. Fresh Inedible Bulk Nokia Project (quantity 25 -> validates qty consistency)
    const nokiaProj = await prisma.project.create({
      data: {
        ownerId: owner.id,
        title: "Cooking 25 Vintage Nokia Phones into Biryani",
        sourceIdea: "Cooking 25 vintage Nokia phones into street dum biryani.",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        aspectRatio: "LANDSCAPE_16_9",
      },
    });
    nokiaProjectId = nokiaProj.id;
    createdProjectIds.push(nokiaProj.id);

    // 2. Historical project with legacy YOUTUBE_THUMBNAIL artifact (must stay intact on GET)
    const histProj = await prisma.project.create({
      data: {
        ownerId: owner.id,
        title: "Episode 2: Legacy Game Boy Tempura",
        sourceIdea: "Vintage Game Boy Color tempura showcase.",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        aspectRatio: "PORTRAIT_9_16",
      },
    });
    historicalProjectId = histProj.id;
    createdProjectIds.push(histProj.id);

    const histArtifact = await prisma.storyArtifact.create({
      data: {
        projectId: histProj.id,
        artifactType: "YOUTUBE_THUMBNAIL",
        approvalStatus: "APPROVED",
      },
    });
    const histVer = await prisma.artifactVersion.create({
      data: {
        artifactId: histArtifact.id,
        versionNumber: 1,
        contentText: JSON.stringify({
          prompt: "Historical saved Game Boy tempura artwork prompt without text overlay.",
          aspectRatio: "9:16",
          headlineText: "DO NOT EAT THIS!",
        }),
      },
    });
    await prisma.storyArtifact.update({
      where: { id: histArtifact.id },
      data: { currentVersionId: histVer.id },
    });
  });

  test.beforeEach(async ({ page }) => {
    await loginStudio(page);
  });

  test.afterAll(async () => {
    for (const id of createdProjectIds) {
      await cleanupProject(id);
    }
    await prisma.$disconnect();
  });

  test("1. Three thumbnail concepts, text-free prompts, canvas overlays, and mobile feed / Shorts previews", async ({
    page,
  }) => {
    await page.goto(`/projects/${nokiaProjectId}/edit`);

    await page.getByRole("button", { name: /5\. YouTube Launch/i }).click();
    await expect(page.getByText(/5\. YouTube Launch & Film Export Kit/i)).toBeVisible();

    // Verify 3 concept buttons in YouTube tab
    await expect(page.getByRole("button", { name: "1. Object vs Dish" })).toBeVisible();
    await expect(page.getByRole("button", { name: "2. Extreme Macro" })).toBeVisible();
    await expect(page.getByRole("button", { name: "3. Character" })).toBeVisible();

    // Open Customizer Studio & Mobile Preview tab
    await page.getByRole("button", { name: /Open Customizer Studio & Mobile Preview/i }).click();
    await expect(page.getByText(/High-CTR Thumbnail Studio & AI Prompts/i)).toBeVisible();

    // Switch across all 3 concept cards and check Mobile preview concept indicator updates
    const c1Card = page.getByRole("button", { name: /1\. Object vs Final Dish/i });
    const c2Card = page.getByRole("button", { name: /2\. Extreme Macro Transformation/i });
    const c3Card = page.getByRole("button", { name: /3\. Character Presentation/i });

    await c1Card.click();
    await expect(page.getByText(/Concept:\s*OBJECT VS FINAL DISH/i)).toBeVisible();

    await c2Card.click();
    await expect(page.getByText(/Concept:\s*EXTREME MACRO TRANSFORMATION/i)).toBeVisible();

    await c3Card.click();
    await expect(page.getByText(/Concept:\s*CHARACTER PRESENTATION/i)).toBeVisible();

    // Verify Sub-Tab 3 ("3. AI Prompt") reflects each concept cleanly and remains text-free
    await page.getByRole("button", { name: /3\. AI Prompt/i }).click();
    await expect(page.getByText(/Base AI prompt stays 100% text-free/i)).toBeVisible();

    await c1Card.click();
    const promptArea = page.locator("textarea[readonly]").last();
    const c1Prompt = await promptArea.inputValue();
    expect(c1Prompt).toContain("50/50 side-by-side split-screen comparison");
    expect(c1Prompt).toContain("Strictly text-free base artwork");
    expect(c1Prompt).not.toContain("DO NOT EAT THIS!");

    await c2Card.click();
    const c2Prompt = await promptArea.inputValue();
    expect(c2Prompt).toContain("extreme macro");
    expect(c2Prompt).toContain("Strictly text-free base artwork");
    expect(c2Prompt).not.toContain("DO NOT EAT THIS!");

    await c3Card.click();
    const c3Prompt = await promptArea.inputValue();
    expect(c3Prompt).toContain("Dual-Handed Props & Invariant Composition");
    expect(c3Prompt).toContain("Strictly text-free base artwork");
    expect(c3Prompt).not.toContain("DO NOT EAT THIS!");

    // Change headline overlay in Tab 1 and verify AI artwork prompt stays unaffected & text-free
    await page.getByRole("button", { name: /1\. Main Headline/i }).click();
    const customHeadline = "CRUNCHY GOLD EDITION";
    const headlineInput = page.locator('input[placeholder*="DO NOT EAT THIS"]');
    await headlineInput.fill(customHeadline);

    await page.getByRole("button", { name: /3\. AI Prompt/i }).click();
    const afterHeadlinePrompt = await promptArea.inputValue();
    expect(afterHeadlinePrompt).not.toContain(customHeadline);
    expect(afterHeadlinePrompt).toContain("Strictly text-free base artwork");

    // Verify 16:9 Mobile Feed vs 9:16 Shorts Shelf previews
    await expect(page.getByText("200×112 Mobile Feed")).toBeVisible();
    await page.getByRole("button", { name: /9:16 Shorts\/Reels/i }).click();
    await expect(page.getByText("112×200 Shorts Shelf")).toBeVisible();
    const portraitPrompt = await promptArea.inputValue();
    expect(portraitPrompt).toContain("9:16");

    // Generate mocked AI thumbnail image via POST and verify DOM image & separate overlay layers render
    await c1Card.click();
    const [genRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes(`/api/projects/${nokiaProjectId}/thumbnail`) && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: /Re-Generate Text-Free Art/i }).click(),
    ]);
    expect(genRes.status()).toBe(200);
    const genJson = await genRes.json();
    expect(genJson.data.thumbnail.concept).toBe("OBJECT_VS_FINAL_DISH");
    expect(genJson.data.thumbnail.prompt).toContain("Strictly text-free base artwork");
    expect(genJson.data.thumbnail.prompt).not.toContain(customHeadline);

    await expect(page.locator('img[alt="Thumbnail Preview"]')).toBeVisible();
    await expect(page.locator('img[alt="Mobile Thumbnail Preview"]')).toBeVisible();
    await expect(page.getByText(customHeadline).first()).toBeVisible();
  });

  test("2. Confirmed credits, safety disclaimer, synthetic disclosure, and live metadata validation", async ({
    page,
  }) => {
    await page.goto(`/projects/${nokiaProjectId}/edit`);
    await page.getByRole("button", { name: /5\. YouTube Launch/i }).click();
    await expect(page.getByText(/Launch Metadata Validation/i)).toBeVisible();

    // Initially aligned on 25 Nokia Biryani project
    await expect(page.getByText("Aligned")).toBeVisible();
    await expect(page.getByText(/Qty:\s*25/i)).toBeVisible();
    await expect(page.getByText(/Dish:\s*Biryani/i)).toBeVisible();

    // Verify unrelated creator tags & unconfirmed credits are absent by default
    const ytDescArea = page.locator("textarea").filter({ hasText: "THE CONCEPT:" }).first();
    const initialDesc = await ytDescArea.inputValue();
    expect(initialDesc).not.toContain("CineFlow AI Studio");
    expect(initialDesc).not.toContain("Google Flow & Veo");
    expect(initialDesc).toContain("AI-GENERATED / ALTERED CONTENT DISCLOSURE");

    const ytTagsInput = page.locator('input[readonly]').first();
    const tagsVal = await ytTagsInput.inputValue();
    expect(tagsVal).not.toContain("Bayashi ASMR");
    expect(tagsVal).not.toContain("Zach Choi ASMR");

    // Add confirmed credit and verify description updates immediately
    await page.locator('input[placeholder*="Sound by Studio Name"]').fill("Audio by Foley Lab");
    await page.getByRole("button", { name: /^Add$/i }).click();
    await expect(ytDescArea).toHaveValue(/CONFIRMED PRODUCTION CREDITS:[\s\S]*Audio by Foley Lab/);

    // Edit safety disclaimer text and toggle synthetic disclosure
    const disclaimerInput = page
      .locator("label", { hasText: "Include Safety Disclaimer" })
      .locator("..")
      .locator('input[type="text"]')
      .first();
    await disclaimerInput.fill("ARTWORK ONLY — CUSTOM SAFETY NOTICE.");
    await expect(ytDescArea).toHaveValue(/ARTWORK ONLY — CUSTOM SAFETY NOTICE\./);

    const syntheticCheckbox = page
      .locator("label", { hasText: "Include Synthetic / Altered Content Disclosure Reminder" })
      .locator('input[type="checkbox"]');
    await syntheticCheckbox.uncheck();
    expect(await ytDescArea.inputValue()).not.toContain("AI-GENERATED / ALTERED CONTENT DISCLOSURE");

    // Save settings via PATCH and confirm reload restores them
    const [patchRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes(`/api/projects/${nokiaProjectId}/thumbnail`) && res.request().method() === "PATCH",
      ),
      page.getByRole("button", { name: /Save Settings/i }).click(),
    ]);
    expect(patchRes.status()).toBe(200);

    await page.reload();
    const [reloadGetRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes(`/api/projects/${nokiaProjectId}/thumbnail`) && res.request().method() === "GET",
      ),
      page.getByRole("button", { name: /5\. YouTube Launch/i }).click(),
    ]);
    expect(reloadGetRes.status()).toBe(200);

    const reloadedDescArea = page.locator("textarea").filter({ hasText: "THE CONCEPT:" }).first();
    await expect(reloadedDescArea).toHaveValue(/Audio by Foley Lab/);
    await expect(reloadedDescArea).toHaveValue(/ARTWORK ONLY — CUSTOM SAFETY NOTICE\./);
    expect(await reloadedDescArea.inputValue()).not.toContain("AI-GENERATED / ALTERED CONTENT DISCLOSURE");
  });

  test("3. Preserves historical YOUTUBE_THUMBNAIL artifacts intact without injecting viral headline text", async ({
    page,
  }) => {
    await page.goto(`/projects/${historicalProjectId}/edit`);

    const [getRes] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes(`/api/projects/${historicalProjectId}/thumbnail`) &&
          res.request().method() === "GET",
      ),
      page.getByRole("button", { name: /5\. YouTube Launch/i }).click(),
    ]);
    expect(getRes.status()).toBe(200);
    const json = await getRes.json();

    expect(json.data.thumbnail.prompt).toBe(
      "Historical saved Game Boy tempura artwork prompt without text overlay.",
    );
    expect(json.data.thumbnail.headlineText).toBe("DO NOT EAT THIS!");
    expect(json.data.launchKit.concepts.OBJECT_VS_FINAL_DISH).toBeDefined();
    expect(json.data.launchKit.concepts.EXTREME_MACRO_TRANSFORMATION).toBeDefined();
    expect(json.data.launchKit.concepts.CHARACTER_PRESENTATION).toBeDefined();
  });
});
