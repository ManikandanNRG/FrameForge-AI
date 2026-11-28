import { prisma } from "@/lib/db/client";

export interface PaidConfirmationSummary {
  requiresConfirmation: boolean;
  consumesPaidCredits: boolean;
  providerId: string;
  providerLabel: string;
  modelId: string;
  kind: "IMAGE_GENERATION" | "VIDEO_GENERATION";
  count: number;
  estimatedCostNote: string;
  limitationNote: string;
}

/**
 * Assesses whether a media generation batch invokes a paid provider or credit-consuming
 * engine, returning transparent provider, model, count, and pricing details for UI/chat confirmation.
 */
export async function assessMediaGenerationCost(params: {
  ownerId: string;
  kind: "IMAGE_GENERATION" | "VIDEO_GENERATION";
  count: number;
  preferredImageProvider?: "flux" | "openai";
  useMock?: boolean;
}): Promise<PaidConfirmationSummary> {
  if (params.useMock) {
    return {
      requiresConfirmation: false,
      consumesPaidCredits: false,
      providerId: "mock",
      providerLabel: "Mock Test Provider",
      modelId: "mock-model",
      kind: params.kind,
      count: params.count,
      estimatedCostNote: "$0.00 (Mocked provider — no live API call)",
      limitationNote: "Mocked run for automated verification.",
    };
  }

  if (params.kind === "IMAGE_GENERATION") {
    if (params.preferredImageProvider === "openai") {
      const openaiConn = await prisma.providerConnection.findFirst({
        where: { ownerId: params.ownerId, providerId: "openai", isEnabled: true, status: "CONNECTED" },
      });
      if (openaiConn) {
        const approxUsd = (params.count * 0.04).toFixed(2);
        return {
          requiresConfirmation: true,
          consumesPaidCredits: true,
          providerId: "openai",
          providerLabel: "OpenAI Images",
          modelId: "dall-e-3",
          kind: "IMAGE_GENERATION",
          count: params.count,
          estimatedCostNote: `~$${approxUsd} USD estimated (${params.count} × $0.04 standard 1024px DALL·E 3)`,
          limitationNote: "Uses funded OpenAI billing credits.",
        };
      }
    }

    return {
      requiresConfirmation: false,
      consumesPaidCredits: false,
      providerId: "flux",
      providerLabel: "FLUX.1 Schnell",
      modelId: "flux-schnell",
      kind: "IMAGE_GENERATION",
      count: params.count,
      estimatedCostNote: "$0.00 (Free FLUX.1 image endpoint)",
      limitationNote: "Subject to public endpoint rate limits; fallback to OpenAI requires billing.",
    };
  }

  const klingConn = await prisma.providerConnection.findFirst({
    where: { ownerId: params.ownerId, providerId: "kling", isEnabled: true },
  });
  return {
    requiresConfirmation: true,
    consumesPaidCredits: true,
    providerId: klingConn ? "kling" : "kling (not configured)",
    providerLabel: "Kling AI Video",
    modelId: "kling-v3",
    kind: "VIDEO_GENERATION",
    count: params.count,
    estimatedCostNote: `${params.count * 10}–${params.count * 35} Kling credits (~10 standard / 25–35 pro credits per clip × ${params.count} clip${params.count === 1 ? "" : "s"})`,
    limitationNote: klingConn
      ? "Requires active Kling AI API credits; rate-limited per account tier."
      : "No Kling AI key configured in Settings → Providers yet.",
  };
}
