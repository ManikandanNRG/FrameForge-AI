import { describe, it, expect } from "vitest";
import { resolveContinuityFromInputs } from "@/lib/production/continuity-resolver";
import { discoverTransformationDesignDeterministic } from "@/lib/workflows/inedible/transformation-graph";

describe("Phase 3 Stage 1 — Workflow-Isolated Continuity Resolver", () => {
  it("isolates Ghibli storytelling continuity from Inedible Kitchen rules and resolves ShotAssetReferences", () => {
    const ctx = resolveContinuityFromInputs({
      project: {
        id: "proj-ghibli",
        title: "Sky Meadow",
        sourceIdea: "Two kids fly a paper glider across green hills",
        workflowModule: "ghibli-storytelling",
        visualStyle: "GHIBLI_ANIME",
        dialogueMode: "VOICEOVER",
      },
      shot: {
        id: "shot-1",
        shotNumber: 2,
        actionDescription: "[@Meera] holds the hand-painted wooden kite on the hilltop",
      },
      scene: { sceneNumber: 1, location: "Windy Hilltop" },
      assets: [
        {
          id: "char-1",
          assetType: "CHARACTER",
          name: "Meera",
          description: "Young girl with short hair and round backpack",
          attributes: JSON.stringify({ wardrobe: "blue linen pinafore and canvas shoes" }),
          canonicalMediaId: "media-char-1",
          mediaAssets: [{ id: "media-char-1", storagePath: "/media/meera.png", isCanonical: true }],
        },
        {
          id: "prop-1",
          assetType: "PROP",
          name: "Paper Glider",
          description: "Handmade white balsa-and-paper glider with red stripe",
          continuityRules: JSON.stringify(["Keep red wingtip stripe intact across scenes"]),
          mediaAssets: [{ id: "media-prop-1", storagePath: "/media/glider.png", isCanonical: true }],
        },
        {
          id: "loc-1",
          assetType: "LOCATION",
          name: "Emerald Hilltop",
          description: "Breezy sunlit meadow overlooking cumulus clouds",
          attributes: JSON.stringify({ lighting: "Warm golden afternoon key lighting" }),
        },
      ],
      shotAssetRefs: [
        { assetId: "char-1", role: "CHARACTER" },
        { assetId: "prop-1", role: "PROP" },
        { assetId: "loc-1", role: "LOCATION" },
      ],
      previousShot: {
        shotNumber: 1,
        actionDescription: "Meera runs up the grassy slope holding the glider",
      },
    });

    expect(ctx.resolvedProfile.module.id).toBe("ghibli-storytelling");
    expect(ctx.directives.allowInedibleObjectRules).toBe(false);
    expect(ctx.characterName).toBe("Meera");
    expect(ctx.wardrobeLock).toBe("blue linen pinafore and canvas shoes");
    expect(ctx.propLocks[0]).toContain("Paper Glider");
    expect(ctx.locationDescription).toContain("Breezy sunlit meadow");
    expect(ctx.lighting).toContain("Warm golden afternoon");
    expect(ctx.referenceMedia).toHaveLength(2);
    expect(ctx.fictionalSafetyStatement).toBeNull();
    expect(ctx.negativeGuards).toContain("photorealistic live-action");
    expect(ctx.previousShotSummary).toContain("Shot 1");
  });

  it("supports legacy projects without ShotAssetReference rows via fallback name matching", () => {
    const ctx = resolveContinuityFromInputs({
      project: {
        id: "proj-legacy",
        title: "Pudukkottai Chronicles",
        sourceIdea: "1900s vintage documentary about Pudukkottai railway",
        visualStyle: "VINTAGE_FILM",
        genre: "Historical Documentary",
        dialogueMode: "VOICEOVER",
      },
      shot: {
        id: "shot-legacy-1",
        shotNumber: 1,
        actionDescription: "Steam locomotive pulls past Ayyanar at the stone station platform",
      },
      assets: [
        {
          id: "char-legacy",
          assetType: "CHARACTER",
          name: "Ayyanar",
          description: "Elderly stationmaster in 1900s attire",
          attributes: JSON.stringify({ wardrobe: "hand-spun unbleached khadi veshti and turban" }),
        },
        {
          id: "loc-legacy",
          assetType: "LOCATION",
          name: "Pudukkottai Station",
          description: "1900s lime-plastered stone railway station",
        },
      ],
    });

    expect(ctx.resolvedProfile.module.id).toBe("historical-documentary");
    expect(ctx.characterName).toBe("Ayyanar");
    expect(ctx.locationDescription).toContain("stone railway station");
    expect(ctx.wardrobeLock).toContain("khadi veshti");
  });

  it("propagates approved TransformationDesign equipment locks and fictional safety policy for Inedible Kitchen only", () => {
    const design = discoverTransformationDesignDeterministic({
      title: "Mechanical Keyboard Stir-Fry",
      sourceIdea: "Transform a gaming mechanical keyboard into noodles",
    });

    const ctx = resolveContinuityFromInputs({
      project: {
        id: "proj-inedible",
        title: "Keyboard Stir-Fry",
        sourceIdea: "Transform a gaming mechanical keyboard into noodles",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
      },
      shot: {
        id: "shot-ined-1",
        shotNumber: 1,
        actionDescription: "Chef places mechanical keyboard on bright oak workbench",
      },
      assets: [],
      transformationDesign: design,
    });

    expect(ctx.resolvedProfile.module.id).toBe("inedible-kitchen");
    expect(ctx.heroObject).toContain("Keyboard");
    expect(ctx.fictionalSafetyStatement).toContain("CONCEPTUAL ARTWORK & ASMR");
    expect(ctx.heroPropLock).toContain(design.dish.dishName);
    expect(ctx.negativeGuards).toContain("eating");
  });
});
