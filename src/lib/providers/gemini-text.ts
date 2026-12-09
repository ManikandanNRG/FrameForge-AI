import { createHash } from "node:crypto";
import { GoogleGenerativeAI, type GenerativeModel, type Part } from "@google/generative-ai";
import { z } from "zod";
import type {
  TextGenerationProvider, TextCapabilities,
  ModelDescriptor, GenerationResult, StructuredTextInput,
} from "./types";

/**
 * Google Gemini text generation adapter with adaptive per-key model discovery.
 * Automatically discovers live models available to the user's API key via Google's
 * ListModels endpoint, upgrades to newer Flash-Lite / Flash releases as Google ships
 * them, pins the last proven working model for fast zero-overhead calls, and demotes
 * deprecated (404) or overloaded (503/429/timeout) models automatically.
 */

export const GEMINI_TEXT_MODELS: ModelDescriptor[] = [
  { id: "auto", displayName: "Gemini Auto Latest ✓ (Automatically Selects Newest Active Model)" },
  { id: "gemini-flash-lite-latest", displayName: "Gemini Flash-Lite Latest (Google Rolling Alias)" },
  { id: "gemini-flash-latest", displayName: "Gemini Flash Latest (Google Rolling Alias)" },
  { id: "gemini-3.5-flash-lite", displayName: "Gemini 3.5 Flash-Lite (Fallback Seed)" },
];

export const GEMINI_DEFAULT_MODEL = "auto";

const SEED_FALLBACK_MODELS = [
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
];

const DEFAULT_PER_CALL_TIMEOUT_MS = 28_000;
const TOTAL_BUDGET_MS = 65_000;
const LIST_MODELS_CACHE_TTL_MS = 30 * 60 * 1000; // Refresh live catalog every 30 min
const PROVEN_MODEL_TTL_MS = 6 * 60 * 60 * 1000; // Pin verified fast model up to 6 hours
const MODEL_TRANSIENT_COOLDOWN_MS = 10 * 60 * 1000;
const MODEL_DEPRECATED_COOLDOWN_MS = 12 * 60 * 60 * 1000;

interface DiscoveredCatalogEntry {
  models: string[];
  fetchedAt: number;
}

interface ProvenModelEntry {
  modelId: string;
  verifiedAt: number;
}

const discoveredCatalogByKey = new Map<string, DiscoveredCatalogEntry>();
const provenModelByKey = new Map<string, ProvenModelEntry>();
const modelCooldownByKey = new Map<string, number>();

function keyFingerprint(apiKey: string): string {
  return createHash("sha256").update(apiKey || "anon").digest("hex").slice(0, 16);
}

function cooldownCacheKey(keyHash: string, modelId: string): string {
  return `${keyHash}:${modelId}`;
}

function isModelCoolingDown(keyHash: string, modelId: string): boolean {
  const until = modelCooldownByKey.get(cooldownCacheKey(keyHash, modelId));
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownByKey.delete(cooldownCacheKey(keyHash, modelId));
    return false;
  }
  return true;
}

function markModelFailure(keyHash: string, modelId: string, cooldownMs: number): void {
  modelCooldownByKey.set(cooldownCacheKey(keyHash, modelId), Date.now() + cooldownMs);
  const proven = provenModelByKey.get(keyHash);
  if (proven?.modelId === modelId) {
    provenModelByKey.delete(keyHash);
  }
}

function getProvenModel(keyHash: string): string | undefined {
  const entry = provenModelByKey.get(keyHash);
  if (!entry) return undefined;
  if (Date.now() - entry.verifiedAt > PROVEN_MODEL_TTL_MS) {
    provenModelByKey.delete(keyHash);
    return undefined;
  }
  if (isModelCoolingDown(keyHash, entry.modelId)) {
    provenModelByKey.delete(keyHash);
    return undefined;
  }
  return entry.modelId;
}

function setProvenModel(keyHash: string, modelId: string): void {
  provenModelByKey.set(keyHash, { modelId, verifiedAt: Date.now() });
}

/** Exported for deterministic unit test isolation. */
export function resetGeminiModelCacheForTests(): void {
  discoveredCatalogByKey.clear();
  provenModelByKey.clear();
  modelCooldownByKey.clear();
}

export interface ParsedGeminiVersion {
  tier: number;
  major: number;
  minor: number;
  isStable: boolean;
}

/**
 * Parses Gemini model IDs cleanly so future versions (e.g. gemini-4.2-flash-lite,
 * gemini-10.0-flash) sort above older ones by true semantic version and stability.
 */
export function parseGeminiModelRank(modelId: string): ParsedGeminiVersion {
  const lower = modelId.toLowerCase();
  const verMatch = lower.match(/gemini-(\d+)(?:\.(\d+))?/);
  const major = verMatch ? parseInt(verMatch[1], 10) : 0;
  const minor = verMatch && verMatch[2] ? parseInt(verMatch[2], 10) : 0;
  const isStable = !/(?:-preview|-exp|-experimental|-00\d)$/i.test(lower);

  if (verMatch && /flash-lite/i.test(lower)) {
    return { tier: 0, major, minor, isStable };
  }
  if (lower === "gemini-flash-lite-latest") {
    return { tier: 1, major: 999, minor: 999, isStable: true };
  }
  if (verMatch && /flash/i.test(lower)) {
    return { tier: 2, major, minor, isStable };
  }
  if (lower === "gemini-flash-latest") {
    return { tier: 3, major: 999, minor: 999, isStable: true };
  }
  if (!/pro/i.test(lower)) {
    return { tier: 4, major, minor, isStable };
  }
  return { tier: 5, major, minor, isStable };
}

/**
 * Ranks available text-capable Gemini models so newest GA Flash-Lite & rolling
 * aliases come first, ahead of heavier general Flash / Pro / experimental tiers.
 */
export function rankGeminiCandidates(names: string[]): string[] {
  const filtered = names
    .map((n) => n.replace(/^models\//, "").trim())
    .filter(Boolean)
    .filter(
      (name) =>
        !/embedding|aqa|imagen|veo|tts|robotics|omni|transcribe|image|lyria|antigravity|deep-research|computer-use|nano-banana|gemma-/i.test(
          name
        )
    );

  const unique = Array.from(new Set(filtered));
  unique.sort((a, b) => {
    const ra = parseGeminiModelRank(a);
    const rb = parseGeminiModelRank(b);
    if (ra.tier !== rb.tier) return ra.tier - rb.tier;
    if (ra.isStable !== rb.isStable) return ra.isStable ? -1 : 1;
    if (ra.major !== rb.major) return rb.major - ra.major;
    if (ra.minor !== rb.minor) return rb.minor - ra.minor;
    return b.localeCompare(a);
  });

  return unique;
}

function isNewerSameOrBetterFlashLite(candidate: string, currentProven: string): boolean {
  const rc = parseGeminiModelRank(candidate);
  const rp = parseGeminiModelRank(currentProven);
  if (rc.tier !== 0 || !rc.isStable) return false;
  if (rp.tier !== 0) return true;
  if (!rp.isStable) return true;
  if (rc.major !== rp.major) return rc.major > rp.major;
  return rc.minor > rp.minor;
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

async function generateWithTimeout(
  model: GenerativeModel,
  prompt: string | Part[],
  timeoutMs: number
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      model.generateContent(prompt, { timeout: timeoutMs }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Gemini request timed out after ${timeoutMs}ms`)),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Queries Gemini's ListModels endpoint (cached per API key for 30 minutes)
 * to discover live models that support generateContent for this API key.
 */
export async function discoverGeminiModels(
  apiKey: string,
  forceRefresh = false,
): Promise<string[]> {
  const keyHash = keyFingerprint(apiKey);
  const cached = discoveredCatalogByKey.get(keyHash);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < LIST_MODELS_CACHE_TTL_MS) {
    return cached.models;
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(5_000) }
    );
    if (!res.ok) return cached?.models ?? [];
    const json = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };
    const usable = (json.models || [])
      .filter((m) => m.name && (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => m.name!.replace(/^models\//, ""));

    const ranked = rankGeminiCandidates(usable);
    if (ranked.length > 0) {
      discoveredCatalogByKey.set(keyHash, { models: ranked, fetchedAt: Date.now() });
    }
    return ranked;
  } catch {
    return cached?.models ?? [];
  }
}

async function resolveOrderedCandidates(
  apiKey: string,
  requestedModel?: string,
  forceRefresh = false,
): Promise<string[]> {
  const keyHash = keyFingerprint(apiKey);
  const proven = getProvenModel(keyHash);
  const explicit =
    requestedModel && requestedModel !== "auto" && !isModelCoolingDown(keyHash, requestedModel)
      ? requestedModel
      : undefined;

  // Always check live catalog when no proven model exists OR the 30-min catalog cache expired
  const cachedCatalog = discoveredCatalogByKey.get(keyHash);
  const needsCatalogFetch =
    forceRefresh ||
    !cachedCatalog ||
    Date.now() - cachedCatalog.fetchedAt >= LIST_MODELS_CACHE_TTL_MS;

  const discovered = needsCatalogFetch
    ? await discoverGeminiModels(apiKey, forceRefresh)
    : cachedCatalog.models;

  const newestTop = discovered.find((m) => !isModelCoolingDown(keyHash, m));
  const shouldPromoteNewerVersion =
    Boolean(proven && newestTop && newestTop !== proven && isNewerSameOrBetterFlashLite(newestTop, proven!));

  const merged = [
    explicit,
    ...(shouldPromoteNewerVersion ? [newestTop, proven] : [proven, newestTop]),
    ...discovered,
    ...SEED_FALLBACK_MODELS,
  ].filter((v, i, a): v is string => Boolean(v) && a.indexOf(v) === i);

  const active = merged.filter((id) => !isModelCoolingDown(keyHash, id));
  return active.length > 0 ? active : merged;
}

export class GeminiTextProvider implements TextGenerationProvider {
  readonly id = "gemini";
  private client: GoogleGenerativeAI;
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    this.client = new GoogleGenerativeAI(apiKey);
  }

  async listModels(): Promise<ModelDescriptor[]> {
    const live = await discoverGeminiModels(this.apiKey, false);
    if (live.length === 0) return GEMINI_TEXT_MODELS;
    return [
      GEMINI_TEXT_MODELS[0],
      ...live.slice(0, 6).map((id) => ({
        id,
        displayName: `${id} ✓ (Live on API Key)`,
      })),
    ];
  }

  async getCapabilities(_modelId: string): Promise<TextCapabilities> {
    return { structuredOutput: true, contextLimit: 1000000 };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async generateStructured<S extends z.ZodType<any, any, any>>(
    input: StructuredTextInput<S>,
  ): Promise<GenerationResult<z.infer<S>>> {
    const keyHash = keyFingerprint(this.apiKey);
    const totalBudgetMs = input.timeoutMs ? Math.max(input.timeoutMs, 10_000) : TOTAL_BUDGET_MS;
    const perCallTimeoutMs = Math.min(input.timeoutMs ?? DEFAULT_PER_CALL_TIMEOUT_MS, totalBudgetMs);

    const candidateModels = await resolveOrderedCandidates(this.apiKey, input.modelId, false);
    let lastError: string | null = null;
    let forcedRefreshDone = false;
    const deadline = Date.now() + totalBudgetMs;

    for (let idx = 0; idx < candidateModels.length && idx < 6; idx++) {
      if (Date.now() >= deadline) {
        lastError = lastError || "Gemini provider timeout budget exceeded";
        break;
      }

      const activeModelId = candidateModels[idx];
      for (let attempt = 0; attempt <= 1; attempt++) {
        const remaining = deadline - Date.now();
        if (remaining < 2000) break;

        // Bound each model's timeout when multiple candidates exist so one hung model never starves fallbacks
        const hasMoreCandidates = idx < Math.min(candidateModels.length, 6) - 1;
        const attemptBudgetMs = hasMoreCandidates
          ? Math.min(
              perCallTimeoutMs,
              remaining,
              idx === 0
                ? Math.max(9_000, Math.floor(totalBudgetMs * 0.55))
                : Math.max(7_000, Math.floor(remaining * 0.6))
            )
          : Math.min(perCallTimeoutMs, remaining);

        try {
          const model: GenerativeModel = this.client.getGenerativeModel({
            model: activeModelId,
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.7,
            },
            systemInstruction: input.systemPrompt,
          });

          const repairNote = attempt > 0
            ? `\n\nPrevious attempt produced invalid output: ${lastError}. Return valid JSON only.`
            : "";

          const userContent: string | Part[] =
            input.attachments && input.attachments.length > 0
              ? [
                  { text: input.userPrompt + repairNote },
                  ...input.attachments.map((att) => ({
                    inlineData: {
                      mimeType: att.mimeType,
                      data: att.base64Data,
                    },
                  })),
                ]
              : input.userPrompt + repairNote;

          const response = await generateWithTimeout(
            model,
            userContent,
            attemptBudgetMs
          );
          const raw = response.response.text();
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
            setProvenModel(keyHash, activeModelId);
            return {
              data: validated.data,
              providerJobId: null,
              usage: null,
            };
          }
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          lastError = JSON.stringify((validated as any).error?.issues?.slice(0, 3));
        } catch (apiErr: any) {
          const msg = apiErr instanceof Error ? apiErr.message : String(apiErr);
          lastError = msg;
          const isDeprecatedOrMissing =
            msg.includes("404") ||
            /not found|no longer available|deprecated/i.test(msg);

          if (isDeprecatedOrMissing) {
            markModelFailure(keyHash, activeModelId, MODEL_DEPRECATED_COOLDOWN_MS);
            if (!forcedRefreshDone) {
              forcedRefreshDone = true;
              const liveModels = await discoverGeminiModels(this.apiKey, true);
              const freshRanked = liveModels.filter(
                (m) => !candidateModels.slice(0, idx + 1).includes(m) && !isModelCoolingDown(keyHash, m)
              );
              const remainingExisting = candidateModels
                .slice(idx + 1)
                .filter((m) => !freshRanked.includes(m) && !isModelCoolingDown(keyHash, m));
              candidateModels.splice(
                idx + 1,
                candidateModels.length - (idx + 1),
                ...rankGeminiCandidates([...freshRanked, ...remainingExisting])
              );
            }
            break;
          }
          if (
            msg.includes("503") ||
            msg.includes("500") ||
            msg.includes("high demand") ||
            msg.includes("429") ||
            msg.includes("timed out") ||
            msg.includes("aborted")
          ) {
            markModelFailure(keyHash, activeModelId, MODEL_TRANSIENT_COOLDOWN_MS);
            break;
          }
        }
      }
    }

    throw Object.assign(
      new Error(`GEMINI_GENERATION_FAILED: ${lastError}`),
      { code: "OUTPUT_VALIDATION_FAILED" },
    );
  }
}

/** Test a Gemini API key — auto-discovers live active models for the key first. */
export async function testGeminiKey(
  apiKey: string,
): Promise<{ ok: boolean; model: string; error?: string }> {
  const keyHash = keyFingerprint(apiKey);
  const discovered = await discoverGeminiModels(apiKey, true);
  const candidates = Array.from(new Set([...discovered, ...SEED_FALLBACK_MODELS]));

  const client = new GoogleGenerativeAI(apiKey);

  for (let i = 0; i < candidates.length && i < 8; i++) {
    const modelId = candidates[i];
    try {
      const model = client.getGenerativeModel({
        model: modelId,
        generationConfig: { responseMimeType: "application/json" },
      });
      const result = await generateWithTimeout(
        model,
        'Reply with exactly: {"ok":true}',
        9_000
      );
      const text = result.response.text();
      if (text) {
        setProvenModel(keyHash, modelId);
        return { ok: true, model: modelId };
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("404") || /not found|no longer available|deprecated/i.test(msg)) {
        markModelFailure(keyHash, modelId, MODEL_DEPRECATED_COOLDOWN_MS);
        continue;
      }
      if (
        msg.includes("503") ||
        msg.includes("500") ||
        msg.includes("high demand") ||
        msg.includes("429") ||
        msg.includes("timed out") ||
        msg.includes("aborted")
      ) {
        markModelFailure(keyHash, modelId, MODEL_TRANSIENT_COOLDOWN_MS);
        continue;
      }
      return { ok: false, model: "", error: msg };
    }
  }

  return { ok: false, model: "", error: "No compatible Gemini model found for this API key." };
}
