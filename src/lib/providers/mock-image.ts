import type {
  CostEstimate,
  ImageCapabilities,
  ImageGenerationProvider,
  ImageInput,
  ModelDescriptor,
  ProviderJobReference,
  ProviderJobStatus,
  ProviderMediaResult,
} from "./types";

// 1x1 transparent PNG
const MOCK_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

export const MOCK_IMAGE_MODELS: ModelDescriptor[] = [
  { id: "mock-flux", displayName: "Mock FLUX.1 (test only — offline PNG)" },
];

/**
 * Deterministic offline ImageGenerationProvider for automated tests.
 * Returns a valid inline 1x1 PNG data URI with zero external network or paid calls.
 */
export class MockImageProvider implements ImageGenerationProvider {
  readonly id = "mock-image";

  async listModels(): Promise<ModelDescriptor[]> {
    return MOCK_IMAGE_MODELS;
  }

  async getCapabilities(): Promise<ImageCapabilities> {
    return {
      maxWidth: 1024,
      maxHeight: 1024,
      formats: ["png"],
      supportsImageInput: false,
    };
  }

  async estimateCost(input: ImageInput): Promise<CostEstimate> {
    return {
      providerId: this.id,
      modelId: input.modelId,
      amountMinor: 0,
      currency: "USD",
      basis: "mock free tier",
      isEstimate: false,
      pricingSource: "mock://offline",
      pricingVerifiedAt: "2026-11-28",
    };
  }

  async generate(): Promise<ProviderJobReference> {
    return { providerJobId: `mock-img-${Date.now()}` };
  }

  async getJob(): Promise<ProviderJobStatus> {
    return { state: "SUCCEEDED", progressPercent: 100, errorCode: null };
  }

  async fetchResults(): Promise<ProviderMediaResult[]> {
    return [
      {
        storageKey: `data:image/png;base64,${MOCK_PNG_BASE64}`,
        mimeType: "image/png",
        width: 1024,
        height: 1024,
        durationSeconds: null,
      },
    ];
  }
}
