import { expect, test } from "@playwright/test";
import { rmSync } from "node:fs";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { createE2EPrisma, loginStudio } from "./helpers";

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

function createSolidPng(width: number, height: number, rgb: [number, number, number]): Buffer {
  const rowSize = 1 + width * 4;
  const raw = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * rowSize;
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      raw[px] = rgb[0];
      raw[px + 1] = rgb[1];
      raw[px + 2] = rgb[2];
      raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function parsePngDimensions(buf: Buffer): { width: number; height: number } {
  const sig = buf.subarray(0, 8);
  expect(sig.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
  expect(buf.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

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

  test("4. Canvas PNG export renders artwork + headline + badge overlays at 16:9 and 9:16 dimensions while keeping prompt text-free", async ({
    page,
  }) => {
    const fs = await import("node:fs/promises");

    await page.goto(`/projects/${nokiaProjectId}/edit`);
    await page.getByRole("button", { name: /5\. YouTube Launch/i }).click();
    await page.getByRole("button", { name: /Open Customizer Studio & Mobile Preview/i }).click();

    // Verify AI prompt stays text-free before & after setting overlay text
    await page.getByRole("button", { name: /1\. Main Headline/i }).click();
    const customHeadline = "CRUNCHY NOKIA MASTER";
    await page.locator('input[placeholder*="DO NOT EAT THIS"]').fill(customHeadline);

    // 1. 16:9 Export Mode with realistic 1280x720 cobalt-blue artwork (#145AB4)
    await page.getByRole("button", { name: /16:9 YouTube/i }).click();
    const landscapePng = createSolidPng(1280, 720, [20, 90, 180]);
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "realistic-16x9.png",
      mimeType: "image/png",
      buffer: landscapePng,
    });
    await expect(page.locator('img[alt="Thumbnail Preview"]')).toBeVisible();

    const download16x9Promise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download Master \(With Graphics\)/i }).click();
    const download16x9 = await download16x9Promise;
    expect(download16x9.suggestedFilename()).toBe(`thumbnail_viral_16x9_${nokiaProjectId}.png`);

    const exported16x9Path = await download16x9.path();
    expect(exported16x9Path).toBeTruthy();
    const exported16x9Buf = await fs.readFile(exported16x9Path!);
    const dim16x9 = parsePngDimensions(exported16x9Buf);
    expect(dim16x9).toEqual({ width: 1280, height: 720 });
    expect(dim16x9.width / dim16x9.height).toBeCloseTo(16 / 9, 3);

    // Inspect decoded pixel bands of exported 16:9 PNG inside Chromium canvas
    const inspect16x9 = await page.evaluate(async (dataUri) => {
      const img = new Image();
      img.src = dataUri;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Failed to decode exported 16:9 PNG"));
      });
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0);

      // Center artwork pixel should remain cobalt blue (~20, 90, 180)
      const centerPx = Array.from(ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data);

      // Top headline band (y 0..18%): check non-cobalt overlay pixels (bright yellow/orange/red/black stroke)
      const topData = ctx.getImageData(Math.floor(c.width * 0.15), 0, Math.floor(c.width * 0.7), Math.floor(c.height * 0.22)).data;
      let headlineOverlayPixels = 0;
      for (let i = 0; i < topData.length; i += 4) {
        if (Math.abs(topData[i] - 20) > 25 || Math.abs(topData[i + 1] - 90) > 25 || Math.abs(topData[i + 2] - 180) > 25) {
          headlineOverlayPixels++;
        }
      }

      // Bottom quote band (y 74..92%): caution-badge fills hazard-yellow (#FACC15 -> R>=220, G>=180, B<=50)
      const botData = ctx.getImageData(Math.floor(c.width * 0.2), Math.floor(c.height * 0.74), Math.floor(c.width * 0.6), Math.floor(c.height * 0.18)).data;
      let yellowBadgePixels = 0;
      for (let i = 0; i < botData.length; i += 4) {
        if (botData[i] >= 220 && botData[i + 1] >= 180 && botData[i + 2] <= 60) {
          yellowBadgePixels++;
        }
      }

      return { width: c.width, height: c.height, centerPx, headlineOverlayPixels, yellowBadgePixels };
    }, `data:image/png;base64,${exported16x9Buf.toString("base64")}`);

    expect(inspect16x9.centerPx[0]).toBeGreaterThanOrEqual(15);
    expect(inspect16x9.centerPx[0]).toBeLessThanOrEqual(25);
    expect(inspect16x9.centerPx[2]).toBeGreaterThanOrEqual(170);
    expect(inspect16x9.headlineOverlayPixels).toBeGreaterThan(500);
    expect(inspect16x9.yellowBadgePixels).toBeGreaterThan(500);

    // 2. 9:16 Export Mode with realistic 720x1280 emerald-teal artwork (#0F826E)
    await page.getByRole("button", { name: /9:16 Shorts\/Reels/i }).click();
    const portraitPng = createSolidPng(720, 1280, [15, 130, 110]);
    await fileInput.setInputFiles({
      name: "realistic-9x16.png",
      mimeType: "image/png",
      buffer: portraitPng,
    });
    await expect(page.locator('img[alt="Thumbnail Preview"]')).toBeVisible();

    const download9x16Promise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download Master \(With Graphics\)/i }).click();
    const download9x16 = await download9x16Promise;
    expect(download9x16.suggestedFilename()).toBe(`thumbnail_viral_9x16_${nokiaProjectId}.png`);

    const exported9x16Path = await download9x16.path();
    expect(exported9x16Path).toBeTruthy();
    const exported9x16Buf = await fs.readFile(exported9x16Path!);
    const dim9x16 = parsePngDimensions(exported9x16Buf);
    expect(dim9x16).toEqual({ width: 720, height: 1280 });
    expect(dim9x16.width / dim9x16.height).toBeCloseTo(9 / 16, 3);

    const inspect9x16 = await page.evaluate(async (dataUri) => {
      const img = new Image();
      img.src = dataUri;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Failed to decode exported 9:16 PNG"));
      });
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0);

      const centerPx = Array.from(ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data);
      const topData = ctx.getImageData(Math.floor(c.width * 0.05), 0, Math.floor(c.width * 0.9), Math.floor(c.height * 0.2)).data;
      let headlineOverlayPixels = 0;
      for (let i = 0; i < topData.length; i += 4) {
        if (Math.abs(topData[i] - 15) > 25 || Math.abs(topData[i + 1] - 130) > 25 || Math.abs(topData[i + 2] - 110) > 25) {
          headlineOverlayPixels++;
        }
      }

      const botData = ctx.getImageData(Math.floor(c.width * 0.1), Math.floor(c.height * 0.74), Math.floor(c.width * 0.8), Math.floor(c.height * 0.18)).data;
      let yellowBadgePixels = 0;
      for (let i = 0; i < botData.length; i += 4) {
        if (botData[i] >= 220 && botData[i + 1] >= 180 && botData[i + 2] <= 60) {
          yellowBadgePixels++;
        }
      }
      return { centerPx, headlineOverlayPixels, yellowBadgePixels };
    }, `data:image/png;base64,${exported9x16Buf.toString("base64")}`);

    expect(inspect9x16.centerPx[1]).toBeGreaterThanOrEqual(125);
    expect(inspect9x16.centerPx[2]).toBeGreaterThanOrEqual(105);
    expect(inspect9x16.headlineOverlayPixels).toBeGreaterThan(500);
    expect(inspect9x16.yellowBadgePixels).toBeGreaterThan(500);

    // 3. Confirm AI prompt remains strictly text-free despite exported canvas overlay
    await page.getByRole("button", { name: /3\. AI Prompt/i }).click();
    const promptVal = await page.locator("textarea[readonly]").last().inputValue();
    expect(promptVal).toContain("Strictly text-free base artwork");
    expect(promptVal).not.toContain(customHeadline);
    expect(promptVal).not.toContain("DO NOT EAT THIS!");
  });
});
