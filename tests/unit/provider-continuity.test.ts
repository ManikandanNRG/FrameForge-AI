import { describe, it, expect, vi, afterEach } from "vitest";
import { KlingVideoProvider } from "@/lib/providers/kling-video";
import { FluxImageProvider } from "@/lib/providers/flux-image";
import { OpenAIImageProvider } from "@/lib/providers/openai-image";

describe("Phase 3 Stage 3 — Provider Capability Checks & Reference Compatibility (Mocked)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports supportsImageInput: false on Flux/OpenAI and supportsImageToVideo: true on Kling", async () => {
    const fluxCaps = await new FluxImageProvider().getCapabilities("flux-schnell");
    const openaiCaps = await new OpenAIImageProvider("sk-test").getCapabilities("dall-e-3");
    const klingCaps = await new KlingVideoProvider("test:key").getCapabilities("kling-v3");

    expect(fluxCaps.supportsImageInput).toBe(false);
    expect(openaiCaps.supportsImageInput).toBe(false);
    expect(klingCaps.supportsImageToVideo).toBe(true);
  });

  it("routes Kling submit to image2video when a readable HTTPS/data reference image is passed and keeps text2video otherwise", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ code: 0, message: "ok", data: { task_id: "kling-task-123" } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const kling = new KlingVideoProvider("ak:sk");

    // Without reference image -> text2video endpoint
    const t2vRef = await kling.submit({
      modelId: "kling-v3",
      prompt: "Ghibli meadow pan",
      durationSeconds: 5,
      aspectRatio: "16:9",
    });
    expect(t2vRef.providerJobId).toBe("kling-task-123");
    expect(String(fetchMock.mock.calls[0][0])).toContain("/v1/videos/text2video");

    // With reference image URL -> image2video endpoint & i2v: prefix for matching polling endpoint
    const i2vRef = await kling.submit({
      modelId: "kling-v3",
      prompt: "Animate hero frame smoothly",
      durationSeconds: 5,
      aspectRatio: "16:9",
      referenceImageStorageKeys: ["https://example.com/still-frame.jpg"],
    });
    expect(i2vRef.providerJobId).toBe("i2v:kling-task-123");
    expect(String(fetchMock.mock.calls[1][0])).toContain("/v1/videos/image2video");

    await kling.getJob(i2vRef.providerJobId);
    expect(String(fetchMock.mock.calls[2][0])).toContain("/v1/videos/image2video/kling-task-123");

    // Unreadable local reference file falls back gracefully to text2video rather than crashing
    const fallbackRef = await kling.submit({
      modelId: "kling-v3",
      prompt: "Fallback prompt with canonical description",
      durationSeconds: 5,
      referenceImageStorageKeys: ["D:\\nonexistent\\missing-frame.png"],
    });
    expect(fallbackRef.providerJobId).toBe("kling-task-123");
    expect(String(fetchMock.mock.calls[3][0])).toContain("/v1/videos/text2video");
  });
});
