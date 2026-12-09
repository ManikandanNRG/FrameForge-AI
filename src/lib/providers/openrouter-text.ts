import { createHash } from "node:crypto";
import OpenAI from "openai";
import { z } from "zod";
import type {
  TextGenerationProvider,
  TextCapabilities,
  ModelDescriptor,
  GenerationResult,
  StructuredTextInput,
} from "./types";

export const OPENROUTER_TEXT_MODELS: ModelDescriptor[] = [
  { id: "openrouter/free", displayName: "OpenRouter Auto Free ✓ (Always-Available Free Router)" },
  { id: "google/gemma-4-31b-it:free", displayName: "Gemma 4 31B [100% Free] ✓" },
  { id: "google/gemma-4-26b-a4b-it:free", displayName: "Gemma 4 26B [100% Free] ✓" },
  { id: "nvidia/nemotron-3.5-super-vl:free", displayName: "Nemotron 3.5 Super [100% Free] ✓" },
  { id: "openai/gpt-4o-mini", displayName: "GPT-4o mini (Paid, optional)" },
  { id: "deepseek/deepseek-chat", displayName: "DeepSeek V3 (Paid, optional)" },
];

export const OPENROUTER_DEFAULT_MODEL = "openrouter/free";

const OPENROUTER_TIMEOUT_MS = 30_000;
const OPENROUTER_TOTAL_BUDGET_MS = 75_000;
const OR_CATALOG_TTL_MS = 30 * 60 * 1000;
const OR_TRANSIENT_COOLDOWN_MS = 10 * 60 * 1000;
const OR_DEPRECATED_COOLDOWN_MS = 12 * 60 * 60 * 1000;

let cachedOpenRouterFreeModels: { text: string[]; vision: string[]; fetchedAt: number } | null = null;
const provenOrModelByKey = new Map<string, string>();
const orCooldownByKey = new Map<string, number>();

function orKeyHash(apiKey: string): string {
  return createHash("sha256").update(apiKey || "anon").digest("hex").slice(0, 16);
}

function isOrCoolingDown(kHash: string, modelId: string): boolean {
  const key = `${kHash}:${modelId}`;
  const until = orCooldownByKey.get(key);
  if (!until) return false;
  if (Date.now() >= until) {
    orCooldownByKey.delete(key);
    return false;
  }
  return true;
}

function markOrFailure(kHash: string, modelId: string, ms: number): void {
  orCooldownByKey.set(`${kHash}:${modelId}`, Date.now() + ms);
  if (provenOrModelByKey.get(kHash) === modelId) {
    provenOrModelByKey.delete(kHash);
  }
}

async function discoverOpenRouterFreeModels(
  forceRefresh = false,
): Promise<{ text: string[]; vision: string[] }> {
  if (
    !forceRefresh &&
    cachedOpenRouterFreeModels &&
    Date.now() - cachedOpenRouterFreeModels.fetchedAt < OR_CATALOG_TTL_MS
  ) {
    return {
      text: cachedOpenRouterFreeModels.text,
      vision: cachedOpenRouterFreeModels.vision,
    };
  }
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", {
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) {
      return cachedOpenRouterFreeModels
        ? { text: cachedOpenRouterFreeModels.text, vision: cachedOpenRouterFreeModels.vision }
        : { text: [], vision: [] };
    }
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        pricing?: { prompt?: string; completion?: string };
        architecture?: { input_modalities?: string[]; modality?: string };
      }>;
    };
    const freeAll = (json.data || []).filter(
      (m) =>
        m.id &&
        m.id.endsWith(":free") &&
        m.pricing?.prompt === "0" &&
        m.pricing?.completion === "0",
    );
    const vision = freeAll
      .filter(
        (m) =>
          (m.architecture?.input_modalities || []).includes("image") ||
          /vl|vision|gemma-4|gemini|qwen.*vl/i.test(m.id!),
      )
      .map((m) => m.id!)
      .slice(0, 6);
    const text = freeAll
      .filter((m) => !/vision|vl|image|audio/i.test(m.id!))
      .map((m) => m.id!)
      .slice(0, 6);
    cachedOpenRouterFreeModels = { text, vision, fetchedAt: Date.now() };
    return { text, vision };
  } catch {
    return cachedOpenRouterFreeModels
      ? { text: cachedOpenRouterFreeModels.text, vision: cachedOpenRouterFreeModels.vision }
      : { text: [], vision: [] };
  }
}

function extractJsonText(raw: string): string {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const stripped = withoutThink
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const firstBrace = stripped.indexOf("{");
  const lastBrace = stripped.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return stripped.slice(firstBrace, lastBrace + 1);
  }
  return stripped;
}

export class OpenRouterTextProvider implements TextGenerationProvider {
  readonly id = "openrouter";
  private client: OpenAI;
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    this.client = new OpenAI({
      apiKey,
      baseURL: "https://openrouter.ai/api/v1",
      timeout: OPENROUTER_TIMEOUT_MS,
      maxRetries: 0,
      defaultHeaders: {
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "AI Filmmaking Studio",
      },
    });
  }

  async listModels(): Promise<ModelDescriptor[]> {
    return OPENROUTER_TEXT_MODELS;
  }

  async getCapabilities(_modelId: string): Promise<TextCapabilities> {
    return { structuredOutput: true, contextLimit: 128000 };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async generateStructured<S extends z.ZodType<any, any, any>>(
    input: StructuredTextInput<S>,
  ): Promise<GenerationResult<z.infer<S>>> {
    const kHash = orKeyHash(this.apiKey);
    const totalBudgetMs = input.timeoutMs ? Math.max(input.timeoutMs, 10_000) : OPENROUTER_TOTAL_BUDGET_MS;
    const perCallTimeoutMs = Math.min(input.timeoutMs ?? OPENROUTER_TIMEOUT_MS, totalBudgetMs);
    const hasImages = Boolean(input.attachments && input.attachments.length > 0);
    const liveCatalog = await discoverOpenRouterFreeModels(false);
    const proven = hasImages ? undefined : provenOrModelByKey.get(kHash);

    const rawCandidates = (
      hasImages
        ? [
            ...liveCatalog.vision,
            "google/gemma-4-31b-it:free",
            "google/gemma-4-26b-a4b-it:free",
            "nvidia/nemotron-3.5-super-vl:free",
            input.modelId,
          ]
        : [
            proven,
            input.modelId,
            "openrouter/free",
            ...liveCatalog.text,
            "google/gemma-4-31b-it:free",
            "google/gemma-4-26b-a4b-it:free",
          ]
    ).filter((v, i, a): v is string => Boolean(v) && a.indexOf(v) === i);

    const activeCandidates = rawCandidates.filter((id) => !isOrCoolingDown(kHash, id));
    const candidateModels = activeCandidates.length > 0 ? activeCandidates : rawCandidates;

    let lastError: string | null = null;
    let discovered = false;
    const deadline = Date.now() + totalBudgetMs;

    for (let idx = 0; idx < candidateModels.length && idx < 7; idx++) {
      if (Date.now() >= deadline) {
        lastError = lastError || "OpenRouter timeout budget exceeded";
        break;
      }

      const activeModelId = candidateModels[idx];
      let useJsonMode = true;
      for (let attempt = 0; attempt <= 1; attempt++) {
        const remaining = deadline - Date.now();
        if (remaining < 2000) break;

        const hasMoreCandidates = idx < Math.min(candidateModels.length, 7) - 1;
        const attemptBudgetMs = hasMoreCandidates
          ? Math.min(perCallTimeoutMs, remaining, Math.max(9_000, Math.floor(remaining * 0.6)))
          : Math.min(perCallTimeoutMs, remaining);

        try {
          const repairNote =
            attempt > 0
              ? `\n\nPrevious attempt note: ${lastError}. Return ONLY valid JSON with no extra prose.`
              : "";

          const userContent: OpenAI.Chat.Completions.ChatCompletionUserMessageParam["content"] =
            hasImages
              ? [
                  { type: "text", text: input.userPrompt + repairNote },
                  ...input.attachments!.map((att) => ({
                    type: "image_url" as const,
                    image_url: { url: `data:${att.mimeType};base64,${att.base64Data}` },
                  })),
                ]
              : input.userPrompt + repairNote;

          const response = await this.client.chat.completions.create(
            {
              model: activeModelId,
              ...(useJsonMode ? { response_format: { type: "json_object" } } : {}),
              messages: [
                { role: "system", content: input.systemPrompt },
                { role: "user", content: userContent },
              ],
              temperature: 0.7,
            },
            { timeout: attemptBudgetMs }
          );

          const raw = response.choices[0]?.message?.content ?? "";
          const cleaned = extractJsonText(raw);

          let parsed: unknown;
          try {
            parsed = JSON.parse(cleaned);
          } catch (e) {
            lastError = `JSON parse failed: ${e}`;
            continue;
          }

          const validated = input.schema.safeParse(parsed);
          if (validated.success) {
            if (!hasImages) provenOrModelByKey.set(kHash, activeModelId);
            return {
              data: validated.data,
              providerJobId: response.id,
              usage: response.usage
                ? {
                    promptTokens: response.usage.prompt_tokens,
                    completionTokens: response.usage.completion_tokens,
                  }
                : null,
            };
          }

          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          lastError = JSON.stringify((validated as any).error?.issues?.slice(0, 3));
        } catch (apiErr: any) {
          lastError = apiErr instanceof Error ? apiErr.message : String(apiErr);
          if (useJsonMode && (lastError.includes("400") || lastError.includes("response_format"))) {
            // Some free upstream models don't support response_format; retry once without it
            useJsonMode = false;
            continue;
          }
          if (lastError.includes("404") || /no endpoints|not found/i.test(lastError)) {
            markOrFailure(kHash, activeModelId, OR_DEPRECATED_COOLDOWN_MS);
          } else {
            markOrFailure(kHash, activeModelId, OR_TRANSIENT_COOLDOWN_MS);
          }
          if (!discovered && (lastError.includes("429") || lastError.includes("404"))) {
            discovered = true;
            const liveFree = await discoverOpenRouterFreeModels(true);
            const pool = hasImages ? liveFree.vision : liveFree.text;
            for (const m of pool) {
              if (!candidateModels.includes(m) && !isOrCoolingDown(kHash, m)) {
                candidateModels.push(m);
              }
            }
          }
          break; // Switch to next candidate model immediately
        }
      }
    }

    throw Object.assign(
      new Error(`OPENROUTER_GENERATION_FAILED: ${lastError}`),
      { code: "OUTPUT_VALIDATION_FAILED" },
    );
  }
}

/** Test an OpenRouter API key — uses openrouter/free first, falls back to free models. */
export async function testOpenRouterKey(
  apiKey: string,
): Promise<{ ok: boolean; model: string; error?: string }> {
  const client = new OpenAI({
    apiKey,
    baseURL: "https://openrouter.ai/api/v1",
    timeout: 12_000,
    maxRetries: 0,
    defaultHeaders: {
      "HTTP-Referer": "http://localhost:3000",
      "X-Title": "AI Filmmaking Studio",
    },
  });

  const testModels = ["openrouter/free", "google/gemma-4-31b-it:free", "openai/gpt-4o-mini"];
  let lastErr = "";

  for (const model of testModels) {
    try {
      const res = await client.chat.completions.create({
        model,
        messages: [{ role: "user", content: 'Reply with JSON: {"ok":true}' }],
        max_tokens: 30,
      });

      return { ok: true, model: res.model || model };
    } catch (e: unknown) {
      lastErr = e instanceof Error ? e.message : String(e);
      if (
        lastErr.includes("402") ||
        lastErr.includes("404") ||
        lastErr.includes("429") ||
        lastErr.includes("credit") ||
        lastErr.includes("balance")
      ) {
        continue;
      }
      return { ok: false, model: "", error: lastErr };
    }
  }

  return { ok: false, model: "", error: lastErr };
}
