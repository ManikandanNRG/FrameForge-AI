import { expect, test } from "@playwright/test";
import { rmSync } from "node:fs";
import path from "node:path";
import { createE2EPrisma, loginStudio } from "./helpers";
import { listWorkflowModules, resolveProjectCreativeProfile } from "../../src/lib/workflows";

const prisma = createE2EPrisma();
const createdProjectIds: string[] = [];

async function cleanupProject(projectId: string) {
  await prisma.project.deleteMany({ where: { id: projectId } }).catch(() => {});
  try {
    rmSync(path.resolve(process.cwd(), "media", "projects", projectId), {
      recursive: true,
      force: true,
    });
  } catch {}
}

test.describe.serial("FrameForge Studio Phase 4 Browser E2E Workflows (Mocked)", () => {
  test.beforeEach(async ({ page }) => {
    await loginStudio(page);
  });

  test.afterAll(async () => {
    for (const id of createdProjectIds) {
      await cleanupProject(id);
    }
    await prisma.$disconnect();
  });

  test("1. New project creation (AI-first UI + expandable manual settings)", async ({ page }) => {
    await page.goto("/projects/new");

    await expect(page.getByRole("heading", { name: /New project/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Customize manually/i })).toBeVisible();
    await expect(page.getByText("Workflow Profile")).not.toBeVisible();

    await page.getByRole("button", { name: /Customize manually/i }).click();
    await expect(page.getByText("Workflow Profile")).toBeVisible();
    await expect(page.getByText("Dialogue / Audio Mode")).toBeVisible();
    await expect(page.locator("option[value='HYBRID']")).toHaveCount(1);
    await expect(page.locator("option[value='historical-documentary']")).toHaveCount(1);

    await page
      .locator("textarea")
      .fill("A tranquil 1920 historical documentary on Malabar spice merchant vessels");
    await page.getByRole("button", { name: /Auto-detect Settings from Idea/i }).click();
    await expect(page.getByText(/✓ Auto-detected:/i)).toBeVisible();

    const titleInput = page.locator("input[placeholder*='Pudukkottai']");
    if (!(await titleInput.inputValue()).trim()) {
      await titleInput.fill("Malabar Spice Merchant Vessels");
    }

    const pipelineToggle = page.locator("input[type='checkbox']");
    await pipelineToggle.uncheck();

    await Promise.all([
      page.waitForURL(/\/projects\/[^/]+$/),
      page.getByRole("button", { name: /^Create project$/i }).click(),
    ]);

    const projId = page.url().split("/projects/")[1];
    createdProjectIds.push(projId);
    expect(projId).toBeTruthy();
  });

  test("2. AI Director Studio conversation (propose -> confirm -> create)", async ({ page }) => {
    await page.goto("/projects");

    await page.locator("button[title='Open AI Director Co-Pilot']").click();
    await expect(page.getByText(/AI Director Co-Pilot/i).first()).toBeVisible();

    const chatInput = page.getByPlaceholder(/Ask, paste screenshot/i);
    await chatInput.fill(
      "Plan a 60s historical documentary film about the 1920 Malabar spice trade",
    );
    await chatInput.press("Enter");

    const approveBtn = page.getByRole("button", { name: /Approve & Create Project/i }).first();
    await expect(approveBtn).toBeVisible();
    await expect(page.getByText(/Awaiting Approval/i).first()).toBeVisible();

    await approveBtn.click();
    await expect(page.getByText(/Actions Executed:/i).first()).toBeVisible();

    const openLink = page.locator("a", { hasText: /Open Ep/i }).first();
    await expect(openLink).toBeVisible();
    const href = await openLink.getAttribute("href");
    expect(href).toMatch(/\/projects\/[^/]+/);
    if (href) {
      const pid = href.split("/projects/")[1]?.split("/")[0];
      if (pid) createdProjectIds.push(pid);
    }
  });

  test("3. Inedible Kitchen automatic CAS transformation approval (known object without manual designer)", async ({
    page,
  }) => {
    await page.goto("/projects/new");
    await page.locator("input[placeholder*='Pudukkottai']").fill("Quartz Sashimi E2E");
    await page
      .locator("textarea")
      .fill("Slicing a glowing crystal glass quartz block into shimmering sashimi fillets");

    await Promise.all([
      page.waitForURL(/\/projects\/[^/]+\/storyboard/),
      page.getByRole("button", { name: /Create & Generate 1-Click Film/i }).click(),
    ]);

    const projId = page.url().split("/projects/")[1].split("/")[0];
    createdProjectIds.push(projId);

    const tArt = await prisma.storyArtifact.findFirst({
      where: { projectId: projId, artifactType: "TRANSFORMATION_DESIGN" },
      include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
    });
    expect(tArt).not.toBeNull();
    expect(tArt?.approvalStatus).toBe("APPROVED");
    expect(tArt?.versions[0]).toBeTruthy();

    const sceneCount = await prisma.scene.count({ where: { projectId: projId } });
    expect(sceneCount).toBeGreaterThan(0);
  });

  test("4. Inedible Kitchen unfamiliar object held in DRAFT -> conversational clarification -> CAS approval & continuation", async ({
    page,
  }) => {
    await page.goto("/projects/new");
    await page.locator("input[placeholder*='Pudukkottai']").fill("Brass Gramophone Feast E2E");
    await page
      .locator("textarea")
      .fill("Cooking an antique Brass Gramophone into an inedible non-food South Indian dish");

    await Promise.all([
      page.waitForURL(/\/projects\/[^/]+\/story\?clarify=1/),
      page.getByRole("button", { name: /Create & Generate 1-Click Film/i }).click(),
    ]);

    const projId = page.url().split("/projects/")[1].split("/")[0];
    createdProjectIds.push(projId);

    await expect(page.getByText(/Transformation Gate Active/i)).toBeVisible();

    const draftArtifact = await prisma.storyArtifact.findFirst({
      where: { projectId: projId, artifactType: "TRANSFORMATION_DESIGN" },
    });
    expect(draftArtifact?.approvalStatus).toBe("DRAFT");

    const drawerInput = page.getByPlaceholder(/Ask, paste screenshot/i);
    if (!(await drawerInput.isVisible().catch(() => false))) {
      await page.locator("button[title='Open AI Director Co-Pilot']").first().click();
    }
    await expect(drawerInput).toBeVisible();
    await drawerInput.fill(
      "The outer horn is spun antique brass and dark walnut wood base; inside are copper gears and steel springs; turn it into crispy spiral tempura.",
    );
    await drawerInput.press("Enter");

    await expect(
      page.getByText(/Got it — updating the Transformation Design|Actions Executed:/i).first(),
    ).toBeVisible();

    await expect
      .poll(async () => {
        const refreshed = await prisma.storyArtifact.findFirst({
          where: { projectId: projId, artifactType: "TRANSFORMATION_DESIGN" },
        });
        return refreshed?.approvalStatus ?? null;
      })
      .toBe("APPROVED");

    await expect
      .poll(async () => prisma.scene.count({ where: { projectId: projId } }))
      .toBeGreaterThan(0);
  });

  test("5-9. Story, Production Bible (incl. STYLE_REFERENCE + canonical ref), Storyboard CLIP_PLAN_TRACE, prompt tabs & continuity", async ({
    page,
  }) => {
    // Reuse a fresh full-package Inedible project created via /projects/new
    await page.goto("/projects/new");
    await page.locator("input[placeholder*='Pudukkottai']").fill("Quartz Geode Desserts E2E");
    await page
      .locator("textarea")
      .fill("Slicing a crystal quartz geode stone into glistening festive dessert threads");
    await Promise.all([
      page.waitForURL(/\/projects\/[^/]+\/storyboard/),
      page.getByRole("button", { name: /Create & Generate 1-Click Film/i }).click(),
    ]);
    const projId = page.url().split("/projects/")[1].split("/")[0];
    createdProjectIds.push(projId);

    // 5. Story & Screenplay verification
    await page.goto(`/projects/${projId}/story`);
    await expect(page.getByText(/Scene 1/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Show Raw View/i })).toBeVisible();

    // 6. Production Bible: seed STYLE_REFERENCE alongside extracted assets, verify grouping + canonical generation on both
    const existingAssets = await prisma.productionAsset.findMany({ where: { projectId: projId } });
    expect(existingAssets.length).toBeGreaterThan(0);

    await prisma.productionAsset.createMany({
      data: [
        {
          projectId: projId,
          assetType: "STYLE_REFERENCE",
          name: "5600K Prismatic Studio Palette",
          description: "High-visibility daylight culinary workshop aesthetic with crisp refractions.",
          attributes: JSON.stringify({ palette: "Bright cyan, warm amber, steel" }),
          approvalStatus: "APPROVED",
        },
        {
          projectId: projId,
          assetType: "COSTUME",
          name: "Artisan Apron & Rolled Linen",
          description: "Charcoal linen shirt with rolled sleeves above the forearm.",
          attributes: "{}",
          approvalStatus: "APPROVED",
        },
        {
          projectId: projId,
          assetType: "VEHICLE",
          name: "Studio Prep Cart",
          description: "Brushed stainless steel rolling prep cart.",
          attributes: "{}",
          approvalStatus: "APPROVED",
        },
      ],
    });

    await page.goto(`/projects/${projId}/bible`);
    await expect(page.getByText("STYLE REFERENCES")).toBeVisible();
    await expect(page.getByText("COSTUMES")).toBeVisible();
    await expect(page.getByText("VEHICLES")).toBeVisible();

    // Generate canonical visual reference for STYLE_REFERENCE (non-character asset)
    await page.getByRole("button", { name: /5600K Prismatic Studio Palette/i }).click();
    await page.getByRole("button", { name: /Generate Reference Image/i }).click();
    await expect(page.getByRole("button", { name: /Regenerate Reference \(FLUX\.1\)/i })).toBeVisible();

    // Generate canonical portrait for CHARACTER asset too
    const firstChar = existingAssets.find((a) => a.assetType === "CHARACTER");
    if (firstChar) {
      await page.getByRole("button", { name: firstChar.name }).first().click();
      await page.getByRole("button", { name: /Generate Character Portrait/i }).click();
      await expect(page.getByRole("button", { name: /Regenerate Reference \(FLUX\.1\)/i })).toBeVisible();
    }

    // 7, 8, 9. Storyboard CLIP_PLAN_TRACE, ShotAssetReference continuity, duration pills & prompt views
    const firstScene = await prisma.scene.findFirst({
      where: { projectId: projId },
      orderBy: [{ sceneNumber: "asc" }],
    });
    const firstShot = await prisma.shot.findFirst({
      where: { projectId: projId, sceneId: firstScene?.id },
      orderBy: [{ shotNumber: "asc" }],
    });
    expect(firstScene).not.toBeNull();
    expect(firstShot).not.toBeNull();
    const styleAsset = await prisma.productionAsset.findFirst({
      where: { projectId: projId, assetType: "STYLE_REFERENCE" },
    });
    if (firstShot && styleAsset) {
      await prisma.shotAssetReference.upsert({
        where: { shotId_assetId: { shotId: firstShot.id, assetId: styleAsset.id } },
        update: { role: "STYLE_REF" },
        create: { shotId: firstShot.id, assetId: styleAsset.id, role: "STYLE_REF" },
      });
    }

    await page.goto(`/projects/${projId}/storyboard`);
    // Inedible Kitchen defaults to the 0:00-0:03 Pre-Scene Hook; click Scene 1 Shot 1 (S1.1)
    await page.locator("button", { hasText: /^S1\.1/i }).first().click();

    await expect(page.getByText(/Clip Steps:/i)).toBeVisible();
    await expect(page.getByText(/STYLE_REF: 5600K Prismatic Studio Palette/i)).toBeVisible();

    // Duration pills (5s -> 10s)
    await page.getByRole("button", { name: /⏱️\s*10s/i }).click();
    await expect
      .poll(async () => {
        const updatedShot = await prisma.shot.findUnique({ where: { id: firstShot!.id } });
        return updatedShot?.targetDurationSeconds;
      })
      .toBe(10);

    // Image & Video prompt tabs (Google Flow Image / Video / Direct / Kling)
    await expect(page.getByText(/Google Flow Image Prompt \(Start Frame\)/i).first()).toBeVisible();
    await page.getByRole("button", { name: /2\. Google Flow Video/i }).click();
    await expect(page.getByText(/Google Flow Video Motion \(Veo I2V\)/i).first()).toBeVisible();
    await page.getByRole("button", { name: /3\. Google Flow Direct/i }).click();
    await expect(page.getByText(/Google Flow Direct Video \(Text-to-Video\)/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Kling", exact: true }).click();
    await expect(page.getByText(/Kling/i).first()).toBeVisible();
  });

  test("10. Generation failure, live UI Retry recovery, Cancel, and Paid Generation Confirmation modal", async ({
    page,
  }) => {
    const owner = await prisma.user.findFirstOrThrow();
    const project = await prisma.project.create({
      data: {
        ownerId: owner.id,
        title: "E2E Retry & Paid Gate Project",
        sourceIdea: "A crisp miniature workshop shot for retry and paid confirmation testing",
        workflowModule: "general-cinema",
        dialogueMode: "VOICEOVER",
        visualStyle: "PHOTOREALISTIC_CINEMATIC",
        targetRuntime: 30,
        storyLanguage: "English",
        aspectRatio: "LANDSCAPE_16_9",
      },
    });
    createdProjectIds.push(project.id);

    const scene = await prisma.scene.create({
      data: {
        projectId: project.id,
        sceneNumber: 1,
        heading: "INT. WORKSHOP - DAY",
        actionSummary: "Precision closeup of brass calipers resting beside optical glass.",
        approvalStatus: "APPROVED",
      },
    });
    const shot = await prisma.shot.create({
      data: {
        projectId: project.id,
        sceneId: scene.id,
        shotNumber: 1,
        shotSize: "CLOSE_UP",
        cameraMovement: "SLOW_PUSH",
        actionDescription: "Close-up pan across brass calipers under studio softbox.",
        imagePrompt: "Photorealistic macro close-up of brass calipers on slate workbench.",
        videoPrompt: "Slow dolly push over brass calipers under warm key light.",
        targetDurationSeconds: 5,
        approvalStatus: "APPROVED",
      },
    });

    // Seed FAILED IMAGE_GENERATION job so UI displays Retry Failed Clip, and Retry executes offline MockImageProvider
    const failedJob = await prisma.generationJob.create({
      data: {
        projectId: project.id,
        jobType: "IMAGE_GENERATION",
        status: "FAILED",
        attemptCount: 1,
        maxAttempts: 3,
        retryable: true,
        errorCode: "PROVIDER_TIMEOUT",
        errorMessage: "Simulated transient timeout",
        requestPayload: JSON.stringify({ projectId: project.id, shotId: shot.id }),
        idempotencyKey: `e2e-failed-${shot.id}-${Date.now()}`,
      },
    });

    await page.goto(`/projects/${project.id}/storyboard`);
    await page.locator("button", { hasText: /Close-up pan across brass calipers/i }).first().click();
    await expect(page.getByText(/Simulated transient timeout/i)).toBeVisible();
    const retryBtn = page.getByRole("button", { name: /Retry Failed Clip/i });
    await expect(retryBtn).toBeVisible();

    await retryBtn.click();

    // Retry creates a new IMAGE_GENERATION job that succeeds offline via MockImageProvider -> IMAGE_READY
    await expect
      .poll(async () => {
        const jobs = await prisma.generationJob.findMany({
          where: { projectId: project.id, jobType: "IMAGE_GENERATION" },
          orderBy: { createdAt: "desc" },
        });
        return jobs[0]?.id !== failedJob.id ? jobs[0]?.status : "STILL_OLD";
      })
      .toBe("SUCCEEDED");

    await page.reload();
    await page.locator("button", { hasText: /Close-up pan across brass calipers/i }).first().click();
    await expect(page.getByRole("button", { name: /Animate to Video/i })).toBeVisible();

    // Paid Generation Confirmation modal: clicking Animate to Video opens 409 modal without submitting live Kling job
    await page.getByRole("button", { name: /Animate to Video/i }).click();
    await expect(page.getByText("Confirm Paid Video Generation")).toBeVisible();
    await expect(page.getByText(/Kling AI Video/i)).toBeVisible();
    await expect(page.getByText(/kling-v3/i)).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText("Confirm Paid Video Generation")).not.toBeVisible();

    // Seed an active QUEUED job and verify Cancel endpoint cancels it cleanly
    const queuedJob = await prisma.generationJob.create({
      data: {
        projectId: project.id,
        jobType: "VIDEO_GENERATION",
        status: "QUEUED",
        attemptCount: 0,
        maxAttempts: 3,
        requestPayload: JSON.stringify({ projectId: project.id, shotId: shot.id }),
        idempotencyKey: `e2e-cancel-${shot.id}-${Date.now()}`,
      },
    });

    const cancelRes = await page.request.post(`/api/projects/${project.id}/shots/${shot.id}/retry`, {
      data: { action: "cancel", kind: "VIDEO" },
    });
    expect(cancelRes.ok()).toBe(true);
    const cancelJson = await cancelRes.json();
    expect(cancelJson.data.cancelledCount).toBe(1);

    const cancelledRow = await prisma.generationJob.findUnique({ where: { id: queuedJob.id } });
    expect(["CANCELLED", "CANCEL_REQUESTED"]).toContain(cancelledRow?.status);
  });

  test("11. Non-Inedible workflow isolation (Ghibli, Documentary, Wildlife, General, Custom — zero Inedible leakage)", async ({
    page,
  }) => {
    const owner = await prisma.user.findFirstOrThrow();
    const nonInedibleModules = ["ghibli-storytelling", "historical-documentary", "wildlife-documentary", "general-cinema", "custom"] as const;

    for (const wf of nonInedibleModules) {
      const resolved = resolveProjectCreativeProfile(
        { workflowModule: wf, title: `${wf} Test`, sourceIdea: "Independent story without kitchens" },
        null,
      );
      expect(resolved.module.id).not.toBe("inedible-kitchen");
      if (wf !== "custom") {
        expect(resolved.module.id).toBe(wf);
      }
      const directives = resolved.module.getPromptDirectives(resolved.profile);
      expect(directives.allowCulinaryAsmrRules).toBe(false);
    }

    // Browser UI verification on Ghibli Storytelling project: AI Director quick actions & Launch Kit
    const ghibliProj = await prisma.project.create({
      data: {
        ownerId: owner.id,
        title: "Lantern Valley Skies",
        sourceIdea: "A hand-painted animated journey across mist-covered mountain shrines",
        workflowModule: "ghibli-storytelling",
        dialogueMode: "DIALOGUE",
        visualStyle: "ANIME_CINEMATIC",
        targetRuntime: 60,
        storyLanguage: "English",
        aspectRatio: "LANDSCAPE_16_9",
      },
    });
    createdProjectIds.push(ghibliProj.id);

    await page.goto(`/projects/${ghibliProj.id}/edit`);
    await page.locator("button[title='Open AI Director Co-Pilot']").first().click();
    await expect(
      page.getByRole("button", { name: /Orchestrate Story, Bible & Storyboard/i }),
    ).toBeVisible();
    await expect(page.getByText(/Prepare Video Generation \(Cost Check\)/i)).toBeVisible();
    await expect(page.getByText(/Audit ASMR QC & Hook/i)).not.toBeVisible();
    await expect(page.getByText(/Enforce Inedible Quartz/i)).not.toBeVisible();
    await expect(page.getByText(/Cricket Bat and Ball/i)).not.toBeVisible();

    // Launch Kit modal: open from nav CTA and confirm zero Inedible contamination
    await page.locator("button[title='Close Chat']").click();
    const launchBtn = page.getByRole("button", { name: /5\. YouTube Launch/i });
    await launchBtn.click();
    await expect(page.getByText(/5\. YouTube Launch & Film Export Kit/i)).toBeVisible();
    await expect(page.getByText(/Shadow Alchemist/i)).not.toBeVisible();

    const allMods = listWorkflowModules();
    expect(allMods.length).toBeGreaterThanOrEqual(5);
  });

  test("12. Historical project compatibility & Edit FFmpeg preflight check", async ({ page }) => {
    await page.goto("/projects");
    await expect
      .poll(async () => page.locator("a[href^='/projects/']").count())
      .toBeGreaterThanOrEqual(10);

    const existingProject = await prisma.project.findFirst({
      where: {
        id: { notIn: createdProjectIds },
      },
      orderBy: { createdAt: "asc" },
    });
    expect(existingProject).not.toBeNull();

    await page.goto(`/projects/${existingProject!.id}/edit`);
    const healthRes = await page.request.get("/api/health");
    expect(healthRes.ok()).toBe(true);
    const healthJson = await healthRes.json();
    expect(healthJson.data.exportCapabilities).toBeDefined();
    if (!healthJson.data.exportCapabilities.available) {
      await expect(page.getByText(/FFmpeg/i).first()).toBeVisible();
    }
  });
});
