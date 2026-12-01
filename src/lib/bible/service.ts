import { prisma } from "@/lib/db/client";
import { logger } from "@/lib/logger";
import type { TextGenerationProvider } from "@/lib/providers/types";
import { ProductionBibleSchema } from "./schemas";
import { resolveProjectCreativeProfile } from "@/lib/workflows";
import { getTransformationArtifactState } from "@/lib/workflows/inedible/transformation-service";
import {
  filterValidEquipmentText,
  formatTransformationSummaryText,
} from "@/lib/workflows/inedible/transformation-graph";

export async function extractBible(
  provider: TextGenerationProvider,
  modelId: string,
  projectId: string,
  screenplayText: string,
  jobId: string,
): Promise<void> {
  logger.info({ projectId }, "bible extraction starting");

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { series: true },
  });
  if (!project) throw new Error("Project not found");

  const resolved = resolveProjectCreativeProfile(project, project.series);
  const { profile, module } = resolved;
  const directives = module.getPromptDirectives(profile);
  const isInedible = module.id === "inedible-kitchen";
  const isRealCulinary = !isInedible && directives.allowCulinaryAsmrRules;
  const isVintage =
    module.id === "historical-documentary" ||
    profile.visualStyle === "VINTAGE_FILM" ||
    /\b(1900|vintage|old years|historical|period|colonial)\b/i.test(
      `${project.sourceIdea || ""} ${project.genre || ""}`,
    );

  let transformationBibleContext = "";
  if (isInedible) {
    const tState = await getTransformationArtifactState(project.id);
    if (tState.design) {
      const eq = tState.design.dish.equipmentKit;
      const equipLines = [
        filterValidEquipmentText(eq.prepTools) ? `- Prep Tools: ${eq.prepTools}` : null,
        filterValidEquipmentText(eq.searingVessel) ? `- Searing Vessel: ${eq.searingVessel}` : null,
        filterValidEquipmentText(eq.mainCookingVessel)
          ? `- Main Cooking Vessel: ${eq.mainCookingVessel}`
          : null,
        filterValidEquipmentText(eq.utensils) ? `- Utensils: ${eq.utensils}` : null,
        filterValidEquipmentText(eq.servingPlatter) ? `- Serving Platter: ${eq.servingPlatter}` : null,
      ]
        .filter(Boolean)
        .join("\n");
      transformationBibleContext = `
APPROVED OBJECT-TO-DISH TRANSFORMATION DESIGN LOCK (MUST ANCHOR PROPS & LOCATIONS):
${formatTransformationSummaryText(tState.design)}
LOCKED EQUIPMENT & PROPS TO EXTRACT:
${equipLines}
`;
    }
  }

  const workflowGuidance = [
    ...directives.bibleDirectives,
    `World Environment Target: ${profile.worldEnvironment}`,
    `Lighting Profile: ${profile.lighting.subjectExposure}, Key=${profile.lighting.keyLight}, ColorTemp=${profile.lighting.colorTemperature}`,
    profile.characterIdentity.wardrobeLock
      ? `Character Wardrobe Lock: ${profile.characterIdentity.wardrobeLock}`
      : "",
    directives.negativeGuards.length > 0
      ? `Avoid / Negative Continuity Guards: ${directives.negativeGuards.join(", ")}`
      : "",
  ]
    .filter(Boolean)
    .map((line) => `- ${line}`)
    .join("\n");

  const modeSpecificBlock =
    isInedible || isRealCulinary
      ? `CRITICAL WORKSTATION & CONTINUITY DIRECTIVES (${module.displayName}):
- For CHARACTER: Preserve authentic physical presence, hand craftsmanship, and exact wardrobe lock (${profile.characterIdentity.wardrobeLock || "rolled linen sleeves, trim nails"}).
- For LOCATION: Define the Master Workstation matching "${profile.worldEnvironment}" and "${profile.lighting.subjectExposure}".
- For PROPS: Extract exact recurring tools, cookware vessels, and hero objects with material specificity.${transformationBibleContext}`
      : isVintage
      ? `CRITICAL PERIOD & WARDROBE AUTHENTICITY DIRECTIVES (${module.displayName}):
1. STRICT HISTORICAL TIME-PERIOD ACCURACY:
   - Check Film Idea & Historical Era carefully; all characters' garments, fabrics, accessories, and hairstyles MUST be 100% period-accurate to that exact era and culture.
   - Strictly avoid modern clothes, modern buildings, or anachronistic technology unless explicitly scripted.`
      : `WORKFLOW-SPECIFIC PRODUCTION BIBLE DIRECTIVES (${module.displayName}):
${workflowGuidance}`;

  const result = await provider.generateStructured({
    modelId,
    systemPrompt: `You are an elite film production designer, costume historian, and character artist creating the definitive Visual Consistency Bible for a film.
Workflow Profile: ${module.displayName} (${module.id})
Audio Policy: ${profile.audio.mode}
Film Title: "${project.title}"
Film Source Idea & Premise: "${project.sourceIdea}"
Visual Style: ${profile.visualStyle.replace(/_/g, " ")} | Genre: ${profile.genre} | Tone: ${project.tone || "Unspecified"}

For modern AI video tools (Google Flow, Veo, Kling, FLUX), character and prop consistency requires exact physical descriptions that remain stable across every shot.
Return JSON only.`,
    userPrompt: `Extract all characters, locations, key props, and visual style notes from this screenplay:

Film Idea & Context: "${project.sourceIdea}"
Visual Style: "${profile.visualStyle}"

Screenplay:
${screenplayText.slice(0, 8000)}

${modeSpecificBlock}

For each CHARACTER provide:
- name: Single-word or standard character name suitable for @mentions
- role: Protagonist / Antagonist / Supporting
- age: Estimated age
- appearance: Ultra-detailed physical description tailored strictly to this character's traits
- wardrobe: EXACT clothing itemization matching the workflow profile and historical/world setting
- personality: Demeanor, physical posture, vocal cadence
- googleFlowCharacterPrompt: Standalone character visual portrait prompt matching ${profile.visualStyle}
- voiceProfile: Precise voice directing instructions (for PURE_ASMR_FOLEY write "Pure ASMR Foley, no spoken dialogue")

For each LOCATION provide:
- name: Location name
- description: Detailed architectural/environmental description matching ${profile.worldEnvironment}
- lighting: Signature lighting matching ${profile.lighting.subjectExposure}

For each PROP provide:
- name: Prop name
- description: Physical appearance, materials, dimensions, and continuity rules
- owner: Character who uses it

Return JSON matching: { characters: [{name, role, age, appearance, wardrobe, personality, arc?, googleFlowCharacterPrompt?, voiceProfile?}], locations: [{name, description, lighting, timeOfDayVariants?}], props: [{name, description, owner?}] }`,
    schema: ProductionBibleSchema,
  });

  const bible = result.data;

  // Preserve previously attached canonical AssetMedia references if same-named assets are re-extracted
  const existingAssets = await prisma.productionAsset.findMany({
    where: { projectId },
    include: { mediaAssets: true },
  });
  const priorMediaByName = new Map(
    existingAssets
      .filter((a) => a.mediaAssets.length > 0)
      .map((a) => [`${a.assetType}:${a.name.toLowerCase()}`, a]),
  );

  await prisma.productionAsset.deleteMany({ where: { projectId } });

  const defaultStyleSuffix = isInedible || isRealCulinary
    ? `Ultra-high-definition macro culinary cinema, ${profile.lighting.subjectExposure}, zero murky shadows.`
    : isVintage
    ? `Authentic historical 35mm archival film portrait, ${profile.lighting.subjectExposure}, period-accurate attire.`
    : `${profile.visualStyle.toLowerCase().replace(/_/g, " ")}, ${profile.lighting.subjectExposure}.`;

  for (const c of bible.characters) {
    const consistencyAnchor = `${c.name}: ${c.appearance}. Wardrobe: ${
      c.wardrobe || profile.characterIdentity.wardrobeLock || "consistent wardrobe"
    }. Demeanor: ${c.personality}.`;
    const cleanTag = `@${c.name.replace(/[^a-zA-Z0-9]/g, "")}`;
    const prior = priorMediaByName.get(`CHARACTER:${c.name.toLowerCase()}`);

    const created = await prisma.productionAsset.create({
      data: {
        projectId,
        assetType: "CHARACTER",
        name: c.name,
        description: c.appearance,
        attributes: JSON.stringify({
          role: c.role,
          age: c.age,
          wardrobe: c.wardrobe,
          personality: c.personality,
          arc: c.arc,
          characterTag: cleanTag,
          googleFlowCharacterPrompt:
            c.googleFlowCharacterPrompt ||
            `${c.name}, ${c.appearance}, wearing ${c.wardrobe || "consistent attire"}. ${defaultStyleSuffix}`,
          voiceProfile:
            c.voiceProfile ||
            (profile.audio.mode === "PURE_ASMR_FOLEY"
              ? "Pure ASMR Foley, no spoken dialogue."
              : `Authentic ${profile.audio.mode} voice direction in ${project.storyLanguage || "English"}.`),
          consistencyAnchor,
          workflowModuleId: module.id,
        }),
        continuityRules: JSON.stringify(profile.characterIdentity.continuityNotes ?? []),
        approvalStatus: "DRAFT",
      },
    });

    if (prior && prior.mediaAssets.length > 0) {
      let restoredCanonicalId: string | null = null;
      for (const m of prior.mediaAssets) {
        const cloned = await prisma.assetMedia.create({
          data: {
            assetId: created.id,
            filename: m.filename,
            storagePath: m.storagePath,
            mimeType: m.mimeType,
            fileSize: m.fileSize,
            checksum: m.checksum,
            isCanonical: m.isCanonical,
            source: m.source,
            providerId: m.providerId,
            modelId: m.modelId,
            prompt: m.prompt,
          },
        });
        if (m.id === prior.canonicalMediaId || m.isCanonical) {
          restoredCanonicalId = cloned.id;
        }
      }
      if (restoredCanonicalId) {
        await prisma.productionAsset.update({
          where: { id: created.id },
          data: { canonicalMediaId: restoredCanonicalId },
        });
      }
    }
  }

  for (const l of bible.locations) {
    await prisma.productionAsset.create({
      data: {
        projectId,
        assetType: "LOCATION",
        name: l.name,
        description: l.description,
        attributes: JSON.stringify({
          lighting: l.lighting || profile.lighting.subjectExposure,
          timeOfDayVariants: l.timeOfDayVariants,
          workflowModuleId: module.id,
        }),
        continuityRules: JSON.stringify([
          `Maintain consistent environment geometry (${l.name}) and lighting (${l.lighting || profile.lighting.colorTemperature}).`,
        ]),
        approvalStatus: "DRAFT",
      },
    });
  }

  for (const p of bible.props ?? []) {
    await prisma.productionAsset.create({
      data: {
        projectId,
        assetType: "PROP",
        name: p.name,
        description: p.description,
        attributes: JSON.stringify({
          owner: p.owner,
          workflowModuleId: module.id,
        }),
        continuityRules: JSON.stringify([
          `Preserve exact material appearance and dimensions of ${p.name} across all shots.`,
        ]),
        approvalStatus: "DRAFT",
      },
    });
  }

  await prisma.project.update({
    where: { id: projectId },
    data: { currentStage: "BIBLE" },
  });

  logger.info({ projectId, workflowModule: module.id }, "bible extraction complete");
}
