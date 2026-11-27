import { describe, it, expect } from "vitest";
import { z } from "zod";
import { MockTextProvider } from "@/lib/providers/mock-text";
import {
  CoercedTextSchema,
  ScreenplaySchema,
  StoryOptionSchema,
  TwoStoryOptionsSchema,
} from "@/lib/story/schemas";

describe("MockTextProvider — Zod pipe / preprocess / transform support", () => {
  const provider = new MockTextProvider();

  it("generates validated fixtures for z.preprocess and .transform() schemas", async () => {
    const PreprocessedSchema = z.preprocess(
      (val) => {
        if (typeof val === "object" && val && "rawName" in val) {
          return { ...(val as Record<string, unknown>), normalized: true };
        }
        return val;
      },
      z.object({
        rawName: z.string().min(10),
        normalized: z.boolean().optional(),
      }),
    );

    const preRes = await provider.generateStructured({
      modelId: "mock-model",
      systemPrompt: "test",
      userPrompt: "test",
      schema: PreprocessedSchema,
    });
    expect(preRes.data.rawName.length).toBeGreaterThanOrEqual(10);
    expect(preRes.data.normalized).toBe(true);

    const TransformSchema = z
      .object({
        baseCount: z.number(),
        items: z.array(z.string()).min(2),
      })
      .transform((v) => ({
        ...v,
        doubled: v.baseCount * 2,
      }));

    const txRes = await provider.generateStructured({
      modelId: "mock-model",
      systemPrompt: "test",
      userPrompt: "test",
      schema: TransformSchema,
    });
    expect(txRes.data.doubled).toBe(txRes.data.baseCount * 2);
    expect(txRes.data.items.length).toBeGreaterThanOrEqual(2);
  });

  it("supports TwoStoryOptionsSchema, StoryOptionSchema, ScreenplaySchema, and CoercedTextSchema", async () => {
    const optsRes = await provider.generateStructured({
      modelId: "mock-model",
      systemPrompt: "test",
      userPrompt: "test",
      schema: TwoStoryOptionsSchema,
    });
    expect(optsRes.data.optionA.optionId).toBe("A");
    expect(optsRes.data.optionB.optionId).toBe("B");
    expect(optsRes.data.optionA.scenes.length).toBeGreaterThan(0);

    const optRes = await provider.generateStructured({
      modelId: "mock-model",
      systemPrompt: "test",
      userPrompt: "test",
      schema: StoryOptionSchema,
    });
    expect(optRes.data.optionId).toBe("A");

    const spRes = await provider.generateStructured({
      modelId: "mock-model",
      systemPrompt: "test",
      userPrompt: "test",
      schema: ScreenplaySchema,
    });
    expect(spRes.data.scenes.length).toBeGreaterThan(0);

    const txtRes = await provider.generateStructured({
      modelId: "mock-model",
      systemPrompt: "test",
      userPrompt: "test",
      schema: z.object({ text: CoercedTextSchema }),
    });
    expect(typeof txtRes.data.text).toBe("string");
  });

  it("still enforces schema validation and never weakens strict refinements", async () => {
    const ImpossibleSchema = z
      .object({ title: z.string() })
      .refine(() => false, { message: "Strict check must still fail" });

    await expect(
      provider.generateStructured({
        modelId: "mock-model",
        systemPrompt: "test",
        userPrompt: "test",
        schema: ImpossibleSchema,
      }),
    ).rejects.toThrow(/Strict check must still fail/);
  });
});
