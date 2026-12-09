import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { z } from "zod";
import {
  GeminiTextProvider,
  GEMINI_DEFAULT_MODEL,
  rankGeminiCandidates,
  resetGeminiModelCacheForTests,
} from "@/lib/providers/gemini-text";

describe("Adaptive Gemini Auto-Discovery & Version Switching", () => {
  beforeEach(() => {
    resetGeminiModelCacheForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetGeminiModelCacheForTests();
  });

  it("ranks future Gemini versions above older ones by semantic version and prefers GA Flash-Lite", () => {
    const ranked = rankGeminiCandidates([
      "models/gemini-2.5-pro",
      "models/gemini-3.1-flash-lite",
      "models/gemini-3.5-flash-lite",
      "models/gemini-4.0-flash-lite-preview",
      "models/gemini-4.2-flash-lite",
      "models/gemini-10.0-flash-lite",
      "models/gemini-flash-lite-latest",
      "models/gemini-3.8-flash",
      "models/gemma-4-31b-it",
      "models/imagen-3.0",
      "models/gemini-2.5-flash-preview-tts",
    ]);

    expect(ranked[0]).toBe("gemini-10.0-flash-lite");
    expect(ranked[1]).toBe("gemini-4.2-flash-lite");
    expect(ranked[2]).toBe("gemini-3.5-flash-lite");
    expect(ranked[3]).toBe("gemini-3.1-flash-lite");
    expect(ranked).not.toContain("gemma-4-31b-it");
    expect(ranked).not.toContain("imagen-3.0");
    expect(ranked).not.toContain("gemini-2.5-flash-preview-tts");
  });

  it("auto-discovers newest live model on cold start, handles 404 retirement, and switches to newly released versions automatically", async () => {
    let listModelsResponse = ["models/gemini-3.5-flash-lite", "models/gemini-3.1-flash-lite"];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (String(url).includes("/v1beta/models?")) {
        return new Response(
          JSON.stringify({
            models: listModelsResponse.map((name) => ({
              name,
              supportedGenerationMethods: ["generateContent"],
            })),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${String(url)}`);
    });

    const provider = new GeminiTextProvider("test-key-auto-switch");
    const calledModels: string[] = [];
    let retire35 = false;

    // Intercept client.getGenerativeModel to simulate Google retiring 3.5 and rolling out 4.0
    const clientAny = (provider as any).client;
    vi.spyOn(clientAny, "getGenerativeModel").mockImplementation((params: unknown) => {
      const { model } = params as { model: string };
      return {
        generateContent: async () => {
          calledModels.push(model);
          if (model === "gemini-3.5-flash-lite" && retire35) {
            throw new Error("[404 Not Found] models/gemini-3.5-flash-lite is no longer available");
          }
          return {
            response: {
              text: () => JSON.stringify({ reply: `ok from ${model}` }),
            },
          };
        },
      };
    });

    const Schema = z.object({ reply: z.string() });

    // 1. Cold start with "auto": discovers 3.5-flash-lite and succeeds immediately
    const r1 = await provider.generateStructured({
      systemPrompt: "Return JSON",
      userPrompt: "Hi",
      schema: Schema,
      modelId: GEMINI_DEFAULT_MODEL,
    });
    expect(GEMINI_DEFAULT_MODEL).toBe("auto");
    expect(r1.data.reply).toBe("ok from gemini-3.5-flash-lite");
    expect(calledModels).toEqual(["gemini-3.5-flash-lite"]);

    // 2. Later, Google retires 3.5-flash-lite (404) and introduces gemini-4.0-flash-lite in ListModels
    retire35 = true;
    listModelsResponse = ["models/gemini-4.0-flash-lite", "models/gemini-3.1-flash-lite"];

    const r2 = await provider.generateStructured({
      systemPrompt: "Return JSON",
      userPrompt: "Next message",
      schema: Schema,
      modelId: GEMINI_DEFAULT_MODEL,
    });
    expect(r2.data.reply).toBe("ok from gemini-4.0-flash-lite");

    // 3. Subsequent call goes directly to newly pinned gemini-4.0-flash-lite without hitting retired 3.5
    calledModels.length = 0;
    const r3 = await provider.generateStructured({
      systemPrompt: "Return JSON",
      userPrompt: "Third message",
      schema: Schema,
      modelId: GEMINI_DEFAULT_MODEL,
    });
    expect(r3.data.reply).toBe("ok from gemini-4.0-flash-lite");
    expect(calledModels).toEqual(["gemini-4.0-flash-lite"]);
  });
});
