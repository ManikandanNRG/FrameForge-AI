import { afterAll, beforeAll, describe, it, expect } from "vitest";
import { prisma } from "@/lib/db/client";

describe("Series & Episodic Architecture Engine", () => {
  let seededOwnerId: string | null = null;
  let seededSeriesId: string | null = null;
  const seededProjectIds: string[] = [];

  beforeAll(async () => {
    const existing = await prisma.series.findFirst({
      where: { slug: "inedible-tech-asmr" },
      include: { episodes: true },
    });
    if (existing && existing.episodes.length >= 2) {
      return;
    }

    const owner =
      (await prisma.user.findFirst({ where: { email: "owner@local" } })) ??
      (await prisma.user.create({
        data: { email: `series-fixture-${Date.now()}@local`, displayName: "Series Fixture Owner" },
      }));
    if (owner.email.startsWith("series-fixture-")) {
      seededOwnerId = owner.id;
    }

    const series =
      existing ??
      (await prisma.series.create({
        data: {
          ownerId: owner.id,
          slug: "inedible-tech-asmr",
          title: "The Shadow Alchemist — Inedible ASMR",
          visualStyle: "CULINARY_MACRO_ASMR",
          genre: "Culinary & Cooking ASMR",
          tone: "Hypnotic, Acoustic, Surreal",
          dialogueMode: "PURE_ASMR_FOLEY",
          aspectRatio: "PORTRAIT_9_16",
          targetRuntime: 60,
          storyLanguage: "English",
        },
      }));
    if (!existing) {
      seededSeriesId = series.id;
    }

    const hasEp1 = existing?.episodes.some((e) => e.episodeNumber === 1);
    if (!hasEp1) {
      const ep1 = await prisma.project.create({
        data: {
          ownerId: owner.id,
          seriesId: series.id,
          episodeNumber: 1,
          title: "Episode 1: The Mechanical Keyboard Stir-Fry",
          sourceIdea: "Transform a gaming mechanical keyboard into wok stir-fry noodles",
          visualStyle: "CULINARY_MACRO_ASMR",
          dialogueMode: "PURE_ASMR_FOLEY",
          aspectRatio: "PORTRAIT_9_16",
          targetRuntime: 20,
          studioEnvironment: "Dark Cyberpunk Scrapyard & Industrial Wok Burner",
        },
      });
      seededProjectIds.push(ep1.id);
    }

    const hasEp2 = existing?.episodes.some((e) => e.episodeNumber === 2);
    if (!hasEp2) {
      const ep2 = await prisma.project.create({
        data: {
          ownerId: owner.id,
          seriesId: series.id,
          episodeNumber: 2,
          title: "Episode 2: The Vintage Game Boy Tempura (ASMR)",
          sourceIdea: "Transform a retro handheld Game Boy into crisp tempura",
          visualStyle: "CULINARY_MACRO_ASMR",
          dialogueMode: "PURE_ASMR_FOLEY",
          aspectRatio: "PORTRAIT_9_16",
          targetRuntime: 20,
          studioEnvironment: "Dark Walnut Butcher Block & Tempura Oil Pot",
        },
      });
      seededProjectIds.push(ep2.id);
    }
  });

  afterAll(async () => {
    if (seededProjectIds.length > 0) {
      await prisma.project.deleteMany({ where: { id: { in: seededProjectIds } } });
    }
    if (seededSeriesId) {
      await prisma.series.deleteMany({ where: { id: seededSeriesId } });
    }
    if (seededOwnerId) {
      await prisma.user.deleteMany({ where: { id: seededOwnerId } });
    }
  });

  it("verifies Inedible ASMR series exists with linked episodes", async () => {
    const series = await prisma.series.findFirst({
      where: { slug: "inedible-tech-asmr" },
      include: {
        episodes: {
          orderBy: { episodeNumber: "asc" },
        },
      },
    });

    expect(series).toBeDefined();
    expect(series?.slug).toBe("inedible-tech-asmr");
    expect(series?.visualStyle).toBe("CULINARY_MACRO_ASMR");
    expect(series?.dialogueMode).toBe("PURE_ASMR_FOLEY");
    expect(series?.aspectRatio).toBe("PORTRAIT_9_16");
    expect(series?.targetRuntime).toBe(60);

    // Should have linked Episode 1 & Episode 2
    expect(series?.episodes.length).toBeGreaterThanOrEqual(2);

    const ep1 = series?.episodes.find((e) => e.episodeNumber === 1);
    expect(ep1?.title).toContain("Mechanical Keyboard");
    expect(ep1?.studioEnvironment).toBe("Dark Cyberpunk Scrapyard & Industrial Wok Burner");

    const ep2 = series?.episodes.find((e) => e.episodeNumber === 2);
    expect(ep2?.title).toContain("Vintage Game Boy");
    expect(ep2?.studioEnvironment).toBe("Dark Walnut Butcher Block & Tempura Oil Pot");
  });

  it("creates and inherits series DNA for a new episode with custom studio environment", async () => {
    const series = await prisma.series.findFirst({
      where: { slug: "inedible-tech-asmr" },
    });
    expect(series).toBeDefined();

    // Simulate creating Episode 3 with Teppanyaki Studio Override
    const customStudio = "Japanese Teppanyaki Flat-Top Griddle & Dual Steel Spatulas";
    const ep3 = await prisma.project.create({
      data: {
        ownerId: series!.ownerId,
        seriesId: series!.id,
        episodeNumber: 3,
        title: "Episode 3: The Sony Walkman Teppanyaki (ASMR)",
        sourceIdea: "A rogue masked chef cooks a vintage Sony Walkman cassette player into acoustic yakisoba noodles on a scorching hot teppanyaki flat-top grill.",
        visualStyle: series!.visualStyle,
        genre: series!.genre,
        tone: series!.tone,
        dialogueMode: series!.dialogueMode,
        aspectRatio: series!.aspectRatio,
        targetRuntime: series!.targetRuntime,
        storyLanguage: series!.storyLanguage,
        studioEnvironment: customStudio,
      },
      include: {
        series: true,
      },
    });

    try {
      expect(ep3.episodeNumber).toBe(3);
      expect(ep3.series?.slug).toBe("inedible-tech-asmr");
      expect(ep3.visualStyle).toBe("CULINARY_MACRO_ASMR");
      expect(ep3.aspectRatio).toBe("PORTRAIT_9_16");
      expect(ep3.dialogueMode).toBe("PURE_ASMR_FOLEY");
      expect(ep3.targetRuntime).toBe(60);
      expect(ep3.studioEnvironment).toBe(customStudio);
    } finally {
      // Clean up test episode
      await prisma.project.delete({ where: { id: ep3.id } });
    }
  });

  it("creates an episode with custom user inputs (language, runtime, aspect ratio, visual style, genre, tone)", async () => {
    const series = await prisma.series.findFirst({
      where: { slug: "inedible-tech-asmr" },
    });
    expect(series).toBeDefined();

    const customEpisode = await prisma.project.create({
      data: {
        ownerId: series!.ownerId,
        seriesId: series!.id,
        episodeNumber: 3,
        title: "Episode 3: The Vintage Mechanical Watch (ASMR)",
        sourceIdea: "A chef meticulously disassembles a luxury mechanical watch, frying its gears and mainsprings over a smoking iron skillet.",
        visualStyle: "CULINARY_MACRO_ASMR",
        genre: "Culinary & Cooking ASMR",
        tone: "Satisfying, Crisp & Hypnotic",
        dialogueMode: "PURE_ASMR_FOLEY",
        aspectRatio: "PORTRAIT_9_16",
        targetRuntime: 30,
        storyLanguage: "Tamil",
        studioEnvironment: "Heavy Iron Skillet on Charcoal Burner",
      },
      include: {
        series: true,
      },
    });

    try {
      expect(customEpisode.episodeNumber).toBe(3);
      expect(customEpisode.series?.slug).toBe("inedible-tech-asmr");
      expect(customEpisode.targetRuntime).toBe(30);
      expect(customEpisode.storyLanguage).toBe("Tamil");
      expect(customEpisode.studioEnvironment).toBe("Heavy Iron Skillet on Charcoal Burner");
    } finally {
      await prisma.project.delete({ where: { id: customEpisode.id } });
    }
  });
});
