import { describe, it, expect } from "vitest";
import type { z } from "zod";
import { prisma } from "@/lib/db/client";
import { generateStory } from "@/lib/story/service";
import type { TextGenerationProvider, StructuredTextInput } from "@/lib/providers/types";
import type { ProjectBrief } from "@/lib/story/prompts";

describe("generateStory runtime chunking strategy", () => {
  it("uses sequential multi-step generation for 180s (3 min) films so huge screenplays do not time out in one monolithic JSON call", async () => {
    const owner = await prisma.user.create({
      data: { email: `story-chunk-${Date.now()}@test.local`, displayName: "Test Owner" },
    });
    const project = await prisma.project.create({
      data: {
        ownerId: owner.id,
        title: "3-Min Tamil Narrative Test",
        sourceIdea: "A village inventor builds a solar water pump",
        targetRuntime: 180,
        storyLanguage: "Tamil",
      },
    });

    const callPrompts: string[] = [];
    const mockProvider: TextGenerationProvider = {
      id: "mock",
      listModels: async () => [{ id: "mock-1", displayName: "Mock" }],
      getCapabilities: async () => ({ structuredOutput: true, contextLimit: 128000 }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      generateStructured: async <S extends z.ZodType<any, any, any>>(input: StructuredTextInput<S>) => {
        callPrompts.push(input.userPrompt);
        // Return valid minimal data depending on which prompt is being served
        if (callPrompts.length === 1) {
          return { data: { logline: "A short logline", premise: "A premise." } as any, providerJobId: null, usage: null };
        }
        if (callPrompts.length === 2) {
          return { data: { synopsis: "A full synopsis." } as any, providerJobId: null, usage: null };
        }
        if (callPrompts.length === 3) {
          return {
            data: {
              act1: "Setup",
              act2: "Confrontation",
              act3: "Resolution",
              beats: [{ beatNumber: 1, title: "Opening", summary: "Starts", act: 1 }],
            } as any,
            providerJobId: null,
            usage: null,
          };
        }
        if (callPrompts.length === 4) {
          return {
            data: {
              characters: [
                {
                  name: "Kavin",
                  role: "Protagonist",
                  description: "Young inventor",
                  motivation: "Save village crops",
                  arc: "Doubt to triumph",
                },
              ],
            } as any,
            providerJobId: null,
            usage: null,
          };
        }
        return {
          data: {
            title: "3-Min Tamil Narrative Test",
            totalEstimatedDurationSeconds: 180,
            scenes: [
              {
                sceneNumber: 1,
                heading: "EXT. VILLAGE FIELD - DAY",
                location: "Village Field",
                timeOfDay: "DAY",
                action: "Kavin adjusts the copper mirror.",
                dialogue: '[@Kavin] speaks: "இது வேலை செய்யும்!"',
                voiceover: "",
                audioScript: "Wind across dry fields",
                estimatedDurationSeconds: 8,
              },
            ],
          } as any,
          providerJobId: null,
          usage: null,
        };
      },
    };

    const brief: ProjectBrief = {
      title: project.title,
      sourceIdea: project.sourceIdea,
      genre: "Drama",
      visualStyle: "PHOTOREALISTIC_CINEMATIC",
      dialogueMode: "DIALOGUE",
      targetRuntimeMinutes: 3,
      targetRuntimeSeconds: 180,
      storyLanguage: "Tamil",
    };

    await generateStory(mockProvider, "mock-1", project.id, brief, "job-test-180");

    // Sequential pipeline executes 5 focused steps instead of 1 giant combined prompt
    expect(callPrompts.length).toBe(5);
    const saved = await prisma.storyArtifact.findMany({ where: { projectId: project.id } });
    expect(saved.length).toBeGreaterThanOrEqual(5);

    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.delete({ where: { id: owner.id } });
  });

  it("uses fast single-call combined generation for short <= 90s films", async () => {
    const owner = await prisma.user.create({
      data: { email: `story-short-${Date.now()}@test.local`, displayName: "Test Owner" },
    });
    const project = await prisma.project.create({
      data: {
        ownerId: owner.id,
        title: "20s Short Test",
        sourceIdea: "ASMR watch dessert",
        targetRuntime: 20,
        storyLanguage: "English",
      },
    });

    let calls = 0;
    const mockProvider: TextGenerationProvider = {
      id: "mock",
      listModels: async () => [{ id: "mock-1", displayName: "Mock" }],
      getCapabilities: async () => ({ structuredOutput: true, contextLimit: 128000 }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      generateStructured: async () => {
        calls++;
        return {
          data: {
            logline: "Logline",
            premise: "Premise",
            synopsis: "Synopsis",
            outline: "Outline",
            characters: "Chef",
            screenplay: {
              title: "20s Short Test",
              totalEstimatedDurationSeconds: 20,
              scenes: [
                {
                  sceneNumber: 1,
                  heading: "INT. KITCHEN - DAY",
                  location: "Kitchen",
                  timeOfDay: "DAY",
                  action: "Hands place watch on slab.",
                  dialogue: "",
                  voiceover: "",
                  audioScript: "Metallic clack",
                  estimatedDurationSeconds: 4,
                },
              ],
            },
          } as any,
          providerJobId: null,
          usage: null,
        };
      },
    };

    const brief: ProjectBrief = {
      title: project.title,
      sourceIdea: project.sourceIdea,
      genre: "ASMR",
      visualStyle: "CULINARY_MACRO_ASMR",
      dialogueMode: "PURE_ASMR_FOLEY",
      targetRuntimeMinutes: 1,
      targetRuntimeSeconds: 20,
      storyLanguage: "English",
    };

    await generateStory(mockProvider, "mock-1", project.id, brief, "job-test-20");
    expect(calls).toBe(1);

    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.delete({ where: { id: owner.id } });
  });
});
