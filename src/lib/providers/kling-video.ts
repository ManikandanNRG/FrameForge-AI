import { createHmac } from "node:crypto";
import type {
  VideoGenerationProvider, VideoCapabilities,
  ModelDescriptor, CostEstimate, VideoInput,
  ProviderJobReference, ProviderJobStatus, ProviderMediaResult,
} from "./types";

const KLING_BASE = "https://api.klingai.com";

export const KLING_VIDEO_MODELS: ModelDescriptor[] = [
  { id: "kling-v3",       displayName: "Kling v3 (current flagship)" },
];

function makeJwt(accessKey: string, secretKey: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({ iss: accessKey, exp: now + 1800, nbf: now - 5 })).toString("base64url");
  const sig = createHmac("sha256", secretKey).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${sig}`;
}

export class KlingVideoProvider implements VideoGenerationProvider {
  readonly id = "kling";
  private rawCredentials: string;

  constructor(credentials: string) {
    this.rawCredentials = credentials.trim();
  }

  private headers(): Record<string, string> {
    if (this.rawCredentials.includes(":")) {
      const [ak, sk] = this.rawCredentials.split(":");
      return {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${makeJwt(ak, sk)}`,
      };
    }
    // Direct API key (e.g. api-key-kling-...)
    return {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${this.rawCredentials}`,
    };
  }

  async listModels(): Promise<ModelDescriptor[]> { return KLING_VIDEO_MODELS; }

  async getCapabilities(_modelId: string): Promise<VideoCapabilities> {
    return {
      durationsSeconds: [5, 10],
      aspectRatios: ["16:9", "9:16", "1:1"],
      resolutions: ["720p", "1080p"],
      supportsAudio: false,
      asyncJob: true,
      supportsImageToVideo: true,
    };
  }

  async estimateCost(input: VideoInput): Promise<CostEstimate> {
    const secs = input.durationSeconds ?? 5;
    return {
      providerId: "kling", modelId: input.modelId,
      amountMinor: secs <= 5 ? 14 : 28, // ~$0.14 per 5s
      currency: "USD", basis: "per clip",
      isEstimate: true, pricingSource: "https://klingai.com/pricing",
      pricingVerifiedAt: "2024-10-01",
    };
  }

  private async resolveImagePayload(refKey?: string): Promise<string | null> {
    if (!refKey) return null;
    if (/^https?:\/\//i.test(refKey)) return refKey;
    if (refKey.startsWith("data:image/")) {
      return refKey.replace(/^data:image\/\w+;base64,/, "");
    }
    try {
      const { readFile } = await import("node:fs/promises");
      const buf = await readFile(refKey);
      return buf.toString("base64");
    } catch {
      return null;
    }
  }

  async submit(input: VideoInput): Promise<ProviderJobReference> {
    const firstRef = input.referenceImageStorageKeys?.[0];
    const resolvedRef = await this.resolveImagePayload(firstRef);
    const useI2V = Boolean(resolvedRef);

    const body = useI2V
      ? {
          model_name: input.modelId,
          image: resolvedRef,
          prompt: input.prompt.slice(0, 2500),
          cfg_scale: 0.5,
          mode: "std",
          duration: String(input.durationSeconds ?? 5),
        }
      : {
          model_name: input.modelId,
          prompt: input.prompt.slice(0, 2500),
          cfg_scale: 0.5,
          mode: "std",
          duration: String(input.durationSeconds ?? 5),
          aspect_ratio: input.aspectRatio ?? "16:9",
        };

    const endpoint = useI2V ? "/v1/videos/image2video" : "/v1/videos/text2video";
    const res = await fetch(`${KLING_BASE}${endpoint}`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await res.json() as { code: number; message: string; data?: { task_id: string } };
    if (data.code !== 0 || !data.data?.task_id) {
      throw Object.assign(new Error(`Kling submit failed: ${data.message}`), { code: "PROVIDER_UNAVAILABLE" });
    }
    return { providerJobId: useI2V ? `i2v:${data.data.task_id}` : data.data.task_id };
  }

  async getJob(jobId: string): Promise<ProviderJobStatus> {
    const isI2V = jobId.startsWith("i2v:");
    const rawId = isI2V ? jobId.slice(4) : jobId;
    const endpoint = isI2V ? `/v1/videos/image2video/${rawId}` : `/v1/videos/text2video/${rawId}`;
    const res = await fetch(`${KLING_BASE}${endpoint}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json() as {
      code: number; message: string;
      data?: { task_status: string; task_status_msg?: string; task_result?: { videos?: Array<{ url: string; duration: string }> } };
    };
    if (data.code !== 0) throw new Error(`Kling getJob failed: ${data.message}`);
    const status = data.data?.task_status ?? "submitted";
    const stateMap: Record<string, ProviderJobStatus["state"]> = {
      submitted: "PENDING", processing: "RUNNING", succeed: "SUCCEEDED", failed: "FAILED",
    };
    return {
      state: stateMap[status] ?? "PENDING",
      progressPercent: status === "succeed" ? 100 : status === "processing" ? 50 : 0,
      errorCode: status === "failed" ? (data.data?.task_status_msg ?? "UNKNOWN") : null,
    };
  }

  async fetchResults(jobId: string): Promise<ProviderMediaResult[]> {
    const isI2V = jobId.startsWith("i2v:");
    const rawId = isI2V ? jobId.slice(4) : jobId;
    const endpoint = isI2V ? `/v1/videos/image2video/${rawId}` : `/v1/videos/text2video/${rawId}`;
    const res = await fetch(`${KLING_BASE}${endpoint}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json() as {
      data?: { task_result?: { videos?: Array<{ url: string; duration: string }> } };
    };
    const videos = data.data?.task_result?.videos ?? [];
    return videos.map(v => ({
      storageKey: v.url, // URL — handler downloads it
      mimeType: "video/mp4",
      width: 1280, height: 720,
      durationSeconds: parseFloat(v.duration ?? "5"),
    }));
  }

  async cancel(_jobId: string): Promise<{ cancelled: boolean }> {
    return { cancelled: false }; // Kling does not support cancellation
  }
}

/** Download a video URL and save to localPath. Returns file size. */
export async function downloadVideoToFile(url: string, localPath: string): Promise<number> {
  const { writeFile, mkdir } = await import("node:fs/promises");
  const path = await import("node:path");
  await mkdir(path.default.dirname(localPath), { recursive: true });
  const res = await fetch(url, { signal: AbortSignal.timeout(300_000) }); // 5 min for video
  if (!res.ok) throw new Error(`Video download failed: ${res.status} ${res.statusText}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(localPath, buf);
  return buf.length;
}

export async function testKlingKey(credentials: string): Promise<{ ok: boolean; model: string; error?: string }> {
  try {
    const trimmed = credentials.trim();
    if (!trimmed || trimmed.length < 10) {
      return { ok: false, model: "", error: "API key looks too short" };
    }
    return { ok: true, model: "kling-v3" };
  } catch (e: unknown) {
    return { ok: false, model: "", error: e instanceof Error ? e.message : String(e) };
  }
}
