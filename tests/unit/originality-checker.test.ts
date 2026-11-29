import { describe, expect, it } from "vitest";
import {
  evaluateEpisodeOriginality,
  type OriginalityEpisodeInput,
} from "@/lib/story/originality-checker";

function makeInedibleEpisode(overrides: Partial<OriginalityEpisodeInput>): OriginalityEpisodeInput {
  return {
    id: "ep-default",
    ownerId: "user-1",
    seriesId: "series-1",
    episodeNumber: 1,
    title: "Episode Default",
    description: null,
    sourceIdea: "Transform object",
    genre: "ASMR Culinary",
    tone: "Surreal",
    visualStyle: "CULINARY_MACRO_ASMR",
    dialogueMode: "PURE_ASMR_FOLEY",
    targetRuntime: 40,
    aspectRatio: "PORTRAIT_9_16",
    studioEnvironment: null,
    chefWardrobeOverride: null,
    workflowModule: "inedible-kitchen",
    creativeProfileJson: null,
    scenes: [],
    artifacts: [],
    ...overrides,
  };
}

describe("Phase 7 — Workflow-Isolated Cross-Episode Originality Engine", () => {
  it("reports INSUFFICIENT_DATA transparently when zero prior episodes exist without numeric score or monetization claims", () => {
    const target = makeInedibleEpisode({
      id: "ep-1",
      title: "Copper Kettle Ramen",
      sourceIdea: "Antique Copper Kettle into Saffron Broth Noodles",
    });

    const report = evaluateEpisodeOriginality({
      target,
      peers: [],
      comparisonScope: "SERIES",
    });

    expect(report.overallStatus).toBe("INSUFFICIENT_DATA");
    expect(report.comparedEpisodeCount).toBe(0);
    expect((report as unknown as Record<string, unknown>).score).toBeUndefined();
    expect(report.truthfulnessDisclaimer).toMatch(/cannot prove originality/i);
    expect(report.truthfulnessDisclaimer).toMatch(/predict YouTube monetization/i);
  });

  it("detects POTENTIAL_OVERLAP when hero object, transformation, dish, and hook overlap a previous series episode", () => {
    const prevEp = makeInedibleEpisode({
      id: "ep-prev",
      episodeNumber: 1,
      title: "Mechanical Keyboard Stir-Fry",
      scenes: [
        {
          sceneNumber: 1,
          heading: "HOOK",
          actionSummary: "Violent cleaver slam onto mechanical keyboard shattering neon keycaps with spark burst",
        },
        {
          sceneNumber: 2,
          heading: "FINAL",
          actionSummary: "Serving sizzling neon keycap noodle stir-fry onto brass plate",
        },
      ],
      artifacts: [
        {
          artifactType: "TRANSFORMATION_DESIGN",
          versions: [
            {
              contentText: "v1",
              contentJson: JSON.stringify({
                heroObject: { name: "Mechanical Gaming Keyboard" },
                components: [{ id: "c1", name: "RGB Keycaps" }],
                fictionalIngredients: [
                  {
                    sourceComponentIds: ["c1"],
                    name: "Crunchy RGB Keycap Cubes",
                    transformationMethod: "Cleaver shatter and wok blister fry",
                  },
                ],
                finalDish: { name: "Voltage Keycap Stir-Fry Noodles" },
              }),
            },
          ],
        },
      ],
    });

    const overlappingEp = makeInedibleEpisode({
      id: "ep-new",
      episodeNumber: 2,
      title: "Another Mechanical Keyboard Stir-Fry",
      scenes: [
        {
          sceneNumber: 1,
          heading: "HOOK",
          actionSummary: "Violent cleaver slam onto mechanical keyboard shattering keycaps with spark burst",
        },
        {
          sceneNumber: 2,
          heading: "FINAL",
          actionSummary: "Serving sizzling keycap noodle stir-fry onto brass plate",
        },
      ],
      artifacts: [
        {
          artifactType: "TRANSFORMATION_DESIGN",
          versions: [
            {
              contentText: "v1",
              contentJson: JSON.stringify({
                heroObject: { name: "Mechanical Gaming Keyboard" },
                components: [{ id: "c1", name: "RGB Keycaps" }],
                fictionalIngredients: [
                  {
                    sourceComponentIds: ["c1"],
                    name: "Crunchy RGB Keycap Cubes",
                    transformationMethod: "Cleaver shatter and wok blister fry",
                  },
                ],
                finalDish: { name: "Voltage Keycap Stir-Fry Noodles" },
              }),
            },
          ],
        },
      ],
    });

    const report = evaluateEpisodeOriginality({
      target: overlappingEp,
      peers: [prevEp],
      comparisonScope: "SERIES",
    });

    expect(report.overallStatus).toBe("POTENTIAL_OVERLAP");
    const objCheck = report.checks.find((c) => c.checkKey === "OBJECT_SELECTION");
    expect(objCheck?.status).toBe("POTENTIAL_OVERLAP");
    expect(objCheck?.overlapsWith[0]?.projectId).toBe("ep-prev");
    const dishCheck = report.checks.find((c) => c.checkKey === "FICTIONAL_FINAL_DISH");
    expect(dishCheck?.status).toBe("POTENTIAL_OVERLAP");
  });

  it("marks genuinely fresh Inedible Kitchen episode as DISTINCTIVE", () => {
    const prevEp = makeInedibleEpisode({
      id: "ep-1",
      title: "Mechanical Keyboard Stir-Fry",
      scenes: [
        {
          sceneNumber: 1,
          heading: "HOOK",
          actionSummary: "Heavy anvil crush of backlit switches and copper coils",
        },
        {
          sceneNumber: 2,
          heading: "FINAL",
          actionSummary: "Coiled glowing copper ramen bowl reveal",
        },
      ],
      artifacts: [
        {
          artifactType: "TRANSFORMATION_DESIGN",
          versions: [
            {
              contentText: "v1",
              contentJson: JSON.stringify({
                heroObject: { name: "Mechanical Keyboard" },
                components: [{ id: "c1", name: "Copper Springs" }],
                fictionalIngredients: [
                  {
                    sourceComponentIds: ["c1"],
                    name: "Coil Noodles",
                    transformationMethod: "Heat coil torsion stretch",
                  },
                ],
                finalDish: { name: "Circuit Board Ramen" },
              }),
            },
          ],
        },
      ],
    });

    const freshEp = makeInedibleEpisode({
      id: "ep-2",
      episodeNumber: 2,
      title: "Brass Compass Honey Baklava",
      scenes: [
        {
          sceneNumber: 1,
          heading: "HOOK",
          actionSummary: "Precision jeweler chisel uncrimping maritime brass compass bevel slowly",
        },
        {
          sceneNumber: 2,
          heading: "FINAL",
          actionSummary: "Syrup drizzle across layered magnetized amber pastry tower",
        },
      ],
      artifacts: [
        {
          artifactType: "TRANSFORMATION_DESIGN",
          versions: [
            {
              contentText: "v1",
              contentJson: JSON.stringify({
                heroObject: { name: "Maritime Brass Compass" },
                components: [{ id: "c1", name: "Sapphire Pivot Jewel" }],
                fictionalIngredients: [
                  {
                    sourceComponentIds: ["c1"],
                    name: "Amber Compass Flake Layers",
                    transformationMethod: "Hydraulic rolling sheet press glaze",
                  },
                ],
                finalDish: { name: "Cardinal Gold Baklava" },
              }),
            },
          ],
        },
      ],
    });

    const report = evaluateEpisodeOriginality({
      target: freshEp,
      peers: [prevEp],
      comparisonScope: "SERIES",
    });

    expect(report.overallStatus).toBe("DISTINCTIVE");
    expect(report.checks.every((c) => c.status === "DISTINCTIVE")).toBe(true);
  });

  it("isolates non-Inedible workflows from Inedible Kitchen checks", () => {
    const ghibliTarget: OriginalityEpisodeInput = {
      id: "g-1",
      ownerId: "user-1",
      seriesId: null,
      episodeNumber: null,
      title: "Whispering Lantern Spirit",
      description: "Young messenger returns lost lantern to mountain shrine",
      sourceIdea: "Spirited mountain railway journey at dusk",
      genre: "Fantasy Animation",
      tone: "Heartfelt",
      visualStyle: "GHIBLI_ANIME",
      dialogueMode: "DIALOGUE",
      targetRuntime: 90,
      aspectRatio: "LANDSCAPE_16_9",
      studioEnvironment: null,
      chefWardrobeOverride: null,
      workflowModule: "ghibli-storytelling",
      creativeProfileJson: null,
      scenes: [
        {
          sceneNumber: 1,
          heading: "EXT. MOUNTAIN STATION - DUSK",
          actionSummary: "Mei clutches paper lantern watching mist coil over sunken rails",
        },
        {
          sceneNumber: 2,
          heading: "EXT. CEDAR SHRINE - NIGHT",
          actionSummary: "Lantern flame illuminates forgotten shrine steps gently",
        },
      ],
      artifacts: [],
    };

    const ghibliPeer: OriginalityEpisodeInput = {
      ...ghibliTarget,
      id: "g-0",
      title: "The Tidal Clockmaker",
      description: "Elderly clockmaker repairs submerged tide-organ",
      sourceIdea: "Coastal village wind and coral bells",
      scenes: [
        {
          sceneNumber: 1,
          heading: "EXT. PIER - DAWN",
          actionSummary: "waves lap brass tidal pipes along deserted jetty",
        },
        {
          sceneNumber: 2,
          heading: "INT. BELLTOWER",
          actionSummary: "chimes echo across harbor fog as lighthouse wakes",
        },
      ],
    };

    const report = evaluateEpisodeOriginality({
      target: ghibliTarget,
      peers: [ghibliPeer],
      comparisonScope: "OWNER_WORKFLOW",
    });

    expect(report.workflowModule).toBe("ghibli-storytelling");
    expect(report.checks.some((c) => c.checkKey === "FICTIONAL_FINAL_DISH")).toBe(false);
    expect(report.checks.some((c) => c.checkKey === "OBJECT_SELECTION")).toBe(false);
    expect(report.checks.some((c) => c.checkKey === "PREMISE_CONCEPT")).toBe(true);
    expect(report.overallStatus).toBe("DISTINCTIVE");
    expect(report.coverageStatus).toBe("COMPLETE");
    expect(report.isCoverageTruncated).toBe(false);
  });

  it("never reports DISTINCTIVE when relevant history was excluded (PARTIAL_COVERAGE vs INSUFFICIENT_DATA)", () => {
    const prevEp = makeInedibleEpisode({
      id: "ep-1",
      title: "Copper Kettle Ramen",
      scenes: [
        { sceneNumber: 1, heading: "HOOK", actionSummary: "Torque wrench bends copper kettle spout" },
        { sceneNumber: 2, heading: "FINAL", actionSummary: "Amber kettle broth reveal" },
      ],
      artifacts: [
        {
          artifactType: "TRANSFORMATION_DESIGN",
          versions: [
            {
              contentText: "v1",
              contentJson: JSON.stringify({
                heroObject: { name: "Antique Copper Kettle" },
                components: [{ id: "c1", name: "Patina Spout" }],
                fictionalIngredients: [
                  { sourceComponentIds: ["c1"], name: "Spun Copper Strands", transformationMethod: "Wire drawing lathe" },
                ],
                finalDish: { name: "Oxide Saffron Ramen" },
              }),
            },
          ],
        },
      ],
    });

    const targetEp = makeInedibleEpisode({
      id: "ep-55",
      episodeNumber: 55,
      title: "Porcelain Typewriter Risotto",
      scenes: [
        { sceneNumber: 1, heading: "HOOK", actionSummary: "Carriage bell snap slices porcelain keys cleanly" },
        { sceneNumber: 2, heading: "FINAL", actionSummary: "Pearlescent ceramic ink risotto reveal" },
      ],
      artifacts: [
        {
          artifactType: "TRANSFORMATION_DESIGN",
          versions: [
            {
              contentText: "v1",
              contentJson: JSON.stringify({
                heroObject: { name: "Porcelain Typewriter" },
                components: [{ id: "c1", name: "Ceramic Letter Stems" }],
                fictionalIngredients: [
                  { sourceComponentIds: ["c1"], name: "Ivory Risotto Grains", transformationMethod: "Porcelain roller shatter" },
                ],
                finalDish: { name: "Monochrome Ink Risotto" },
              }),
            },
          ],
        },
      ],
    });

    const truncatedReport = evaluateEpisodeOriginality({
      target: targetEp,
      peers: [prevEp],
      comparisonScope: "SERIES",
      totalEligibleInScope: 62,
      comparisonLimit: 50,
    });

    expect(truncatedReport.overallStatus).toBe("PARTIAL_COVERAGE");
    expect(truncatedReport.overallStatus).not.toBe("DISTINCTIVE");
    expect(truncatedReport.coverageStatus).toBe("TRUNCATED");
    expect(truncatedReport.isCoverageTruncated).toBe(true);
    expect(truncatedReport.comparedEpisodeCount).toBe(1);
    expect(truncatedReport.totalEligibleInScope).toBe(62);
    expect(truncatedReport.excludedEpisodeCount).toBe(61);
    expect(truncatedReport.warnings[0]).toMatch(/Comparison coverage truncated/i);

    const noHistoryReport = evaluateEpisodeOriginality({
      target: targetEp,
      peers: [],
      comparisonScope: "SERIES",
      totalEligibleInScope: 0,
      comparisonLimit: 50,
    });
    expect(noHistoryReport.overallStatus).toBe("INSUFFICIENT_DATA");
    expect(noHistoryReport.coverageStatus).toBe("NO_HISTORY");
    expect(noHistoryReport.isCoverageTruncated).toBe(false);
  });

  it("reads canonical TransformationDesignSchema fields (dish.dishName, ingredients, steps) across series episodes cleanly", () => {
    const ep1 = makeInedibleEpisode({
      id: "ep-prev-canonical-1",
      episodeNumber: 1,
      title: "Episode 1: Mechanical Keyboard Stir-Fry (ASMR)",
      sourceIdea: "Transform mechanical keyboard with @TheShadowAlchemist",
      scenes: [
        { sceneNumber: 1, heading: "HOOK", actionSummary: "Inside the bright sunlit kitchen butcher block workstation, @TheShadowAlchemist places keyboard switches creating a masterpiece." },
        { sceneNumber: 2, heading: "REVEAL", actionSummary: "Shadow Alchemist presents Keyboard Stir-Fry masterpiece." },
      ],
      artifacts: [
        {
          artifactType: "TRANSFORMATION_DESIGN",
          versions: [
            {
              contentText: "v1",
              contentJson: JSON.stringify({
                heroObject: { name: "Mechanical Gaming Keyboard" },
                components: [{ id: "c1", name: "RGB Keycaps", extractionMethod: "Prying keycaps individually" }],
                ingredients: [{ sourceComponentIds: ["c1"], name: "Crispy Keycap Cubes", visualStateAfterTransform: "Blistered keycaps" }],
                steps: [{ order: 1, method: "Wok flash tossing" }],
                dish: { dishName: "Voltage Keycap Stir-Fry", culinaryConcept: "Wok flash fry of keyboard switches" },
              }),
            },
          ],
        },
      ],
    });
    const ep2 = makeInedibleEpisode({
      id: "ep-prev-canonical-2",
      episodeNumber: 2,
      title: "Episode 2: Game Boy Tempura (ASMR)",
      sourceIdea: "Transform handheld Game Boy with @TheShadowAlchemist",
      scenes: [
        { sceneNumber: 1, heading: "HOOK", actionSummary: "Inside the bright sunlit kitchen butcher block workstation, @TheShadowAlchemist places Game Boy shell creating a masterpiece." },
        { sceneNumber: 2, heading: "REVEAL", actionSummary: "Shadow Alchemist presents Game Boy Tempura masterpiece." },
      ],
      artifacts: [
        {
          artifactType: "TRANSFORMATION_DESIGN",
          versions: [
            {
              contentText: "v1",
              contentJson: JSON.stringify({
                heroObject: { name: "Handheld Game Boy" },
                components: [{ id: "c1", name: "Plastic Shell Buttons", extractionMethod: "Precision unscrewing shell" }],
                ingredients: [{ sourceComponentIds: ["c1"], name: "Golden Batter Shells", visualStateAfterTransform: "Crispy fried shell" }],
                steps: [{ order: 1, method: "Deep golden oil crisping" }],
                dish: { dishName: "Retro Handheld Tempura", culinaryConcept: "Tempura battering retro cartridge" },
              }),
            },
          ],
        },
      ],
    });
    const epPrev = makeInedibleEpisode({
      id: "ep-prev-canonical",
      episodeNumber: 4,
      title: "Episode 4: Bulk Vintage Nokia Phones — Village Feast (ASMR)",
      sourceIdea: "Transform bulk vintage Nokia phones into village feast with @TheShadowAlchemist",
      scenes: [
        {
          sceneNumber: 1,
          heading: "OBJECT REVEAL",
          actionSummary:
            "Inside the bright sunlit kitchen butcher block workstation, @TheShadowAlchemist places intact vintage Nokia phones onto the counter creating a visual masterpiece.",
        },
        {
          sceneNumber: 2,
          heading: "FINAL REVEAL",
          actionSummary:
            "Shadow Alchemist presents Nokia Copper Lachha Thali masterpiece in slow macro.",
        },
      ],
      artifacts: [
        {
          artifactType: "TRANSFORMATION_DESIGN",
          versions: [
            {
              contentText: "v1",
              contentJson: JSON.stringify({
                heroObject: { name: "Vintage Nokia 1100 Phones" },
                components: [{ id: "c1", name: "Copper Antenna Ribbon", extractionMethod: "Peeling copper antenna trace" }],
                ingredients: [
                  {
                    sourceComponentIds: ["c1"],
                    name: "Golden Spiced Copper Lachha Noodles",
                    visualStateAfterTransform: "Crisp blistered tawa ribbons",
                  },
                ],
                steps: [
                  { order: 1, method: "Searing copper ribbons across high-heat village tawa" },
                ],
                dish: { dishName: "Nokia Copper Ribbon Village Thali", culinaryConcept: "Searing copper ribbon noodles" },
              }),
            },
          ],
        },
      ],
    });

    const epTypewriter = makeInedibleEpisode({
      id: "ep-typewriter",
      episodeNumber: 9,
      title: "Episode 9: The Vintage Mechanical Typewriter Chocolate Dessert (ASMR)",
      sourceIdea: "Transform vintage typewriter into chocolate dessert with @TheShadowAlchemist",
      scenes: [
        {
          sceneNumber: 1,
          heading: "OBJECT REVEAL",
          actionSummary:
            "Inside the bright sunlit kitchen butcher block workstation, @TheShadowAlchemist places intact mechanical typewriter creating a surreal visual masterpiece.",
        },
        {
          sceneNumber: 2,
          heading: "FINAL REVEAL",
          actionSummary:
            "Shadow Alchemist presents Mechanical Typewriter Chocolate Dessert Assortment masterpiece.",
        },
      ],
      artifacts: [
        {
          artifactType: "TRANSFORMATION_DESIGN",
          versions: [
            {
              contentText: "v1",
              contentJson: JSON.stringify({
                heroObject: { name: "Episode 9: Vintage Mechanical Typewriter (ASMR)" },
                components: [{ id: "comp_1", name: "Glass-topped circular letter keys", extractionMethod: "Unscrewing vintage typebars cleanly" }],
                ingredients: [
                  {
                    sourceComponentIds: ["comp_1"],
                    name: "Glossy domed chocolate truffles",
                    visualStateAfterTransform: "Tempered dark chocolate truffle domes",
                  },
                ],
                steps: [
                  { order: 1, method: "Tempering chocolate wafers on cold marble slab" },
                ],
                dish: { dishName: "Mechanical Typewriter Chocolate Dessert Assortment", culinaryConcept: "Tempering dark cocoa typography confections" },
              }),
            },
          ],
        },
      ],
    });

    const report = evaluateEpisodeOriginality({
      target: epTypewriter,
      peers: [ep1, ep2, epPrev],
      comparisonScope: "SERIES",
    });

    const componentCheck = report.checks.find((c) => c.checkKey === "COMPONENT_MAPPING");
    const dishCheck = report.checks.find((c) => c.checkKey === "FICTIONAL_FINAL_DISH");
    const conceptCheck = report.checks.find((c) => c.checkKey === "TRANSFORMATION_CONCEPT");
    expect(componentCheck?.status).toBe("DISTINCTIVE");
    expect(dishCheck?.status).toBe("DISTINCTIVE");
    expect(conceptCheck?.status).toBe("DISTINCTIVE");
    expect(report.overallStatus).toBe("DISTINCTIVE");
  });

  it("dynamically filters custom recurring series branding across >= 3 peers while still catching repeated custom steps[].method", () => {
    const makeBrandPeer = (idx: number, objName: string, dishName: string, method: string, stepAction: string) =>
      makeInedibleEpisode({
        id: `brand-ep-${idx}`,
        episodeNumber: idx,
        title: `Episode ${idx}: ${objName}`,
        sourceIdea: `Professor Gizmo Workshop featuring ${objName}`,
        scenes: [
          {
            sceneNumber: 1,
            heading: "OPENING",
            actionSummary: `Inside Professor Gizmo Clockwork Atelier, gloved artisan inspects ${stepAction}.`,
          },
          {
            sceneNumber: 2,
            heading: "REVEAL",
            actionSummary: `Professor Gizmo Clockwork Atelier presents ${dishName} showcase.`,
          },
        ],
        artifacts: [
          {
            artifactType: "TRANSFORMATION_DESIGN",
            versions: [
              {
                contentText: "v1",
                contentJson: JSON.stringify({
                  heroObject: { name: objName },
                  components: [{ id: "c1", name: `${objName} Core`, extractionMethod: method }],
                  ingredients: [{ sourceComponentIds: ["c1"], name: `${dishName} Layer` }],
                  steps: [{ order: 1, method }],
                  dish: { dishName, culinaryConcept: `Artisan concept turning ${objName} into ${dishName}` },
                }),
              },
            ],
          },
        ],
      });

    const peers = [
      makeBrandPeer(1, "Brass Astrolabe", "Saffron Honey Tart", "Acid etch spiral lamination", "celestial rings"),
      makeBrandPeer(2, "Porcelain Barometer", "Vanilla Custard Shell", "Centrifuge vacuum whip", "mercury glass tube"),
      makeBrandPeer(3, "Copper Telegraph Key", "Espresso Praline Wafer", "Torch blister tempering", "morse spring lever"),
    ];

    // 1. Fresh episode with different object + custom method should NOT get tripped by "Professor Gizmo Clockwork Atelier"
    const freshEpisode = makeBrandPeer(
      4,
      "Obsidian Phonograph Horn",
      "Blackberry Velvet Mille-Feuille",
      "Cryogenic liquid-nitrogen shatter pressing",
      "acoustic horn flutes",
    );
    const freshReport = evaluateEpisodeOriginality({
      target: freshEpisode,
      peers,
      comparisonScope: "SERIES",
    });
    expect(freshReport.overallStatus).toBe("DISTINCTIVE");

    // 2. Episode repeating the exact custom steps[].method from Ep 1 should STILL flag overlap on TRANSFORMATION_CONCEPT
    const repeatedMethodEpisode = makeInedibleEpisode({
      id: "brand-ep-repeat",
      episodeNumber: 5,
      title: "Silver Sextant Mirror",
      scenes: [
        { sceneNumber: 1, heading: "OPENING", actionSummary: "Diamond scribe scores silvered mirror" },
        { sceneNumber: 2, heading: "REVEAL", actionSummary: "Mirrored glaze confection slice" },
      ],
      artifacts: [
        {
          artifactType: "TRANSFORMATION_DESIGN",
          versions: [
            {
              contentText: "v1",
              contentJson: JSON.stringify({
                heroObject: { name: "Silver Maritime Sextant" },
                components: [{ id: "c1", name: "Vernier Mirror Plate", extractionMethod: "Optical polish split" }],
                ingredients: [{ sourceComponentIds: ["c1"], name: "Mirrored Glaze Pastry" }],
                steps: [{ order: 1, method: "Acid etch spiral lamination" }],
                dish: { dishName: "Silvered Specular Mille-Crepe" },
              }),
            },
          ],
        },
      ],
    });
    const repeatReport = evaluateEpisodeOriginality({
      target: repeatedMethodEpisode,
      peers,
      comparisonScope: "SERIES",
    });
    const conceptCheck = repeatReport.checks.find((c) => c.checkKey === "TRANSFORMATION_CONCEPT");
    expect(conceptCheck?.status).not.toBe("DISTINCTIVE");
  });
});
