import { z } from "zod";
import type { TextGenerationProvider, TextCapabilities, ModelDescriptor, GenerationResult, StructuredTextInput } from "./types";

export class MockTextProvider implements TextGenerationProvider {
  readonly id = "mock";
  async listModels(): Promise<ModelDescriptor[]> {
    return [{ id: "mock-model", displayName: "Mock (test only — no AI call)" }];
  }
  async getCapabilities(_modelId: string): Promise<TextCapabilities> {
    return { structuredOutput: true, contextLimit: 4096 };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async generateStructured<S extends z.ZodType<any, any, any>>(
    input: StructuredTextInput<S>,
  ): Promise<GenerationResult<z.infer<S>>> {
    const rawFixture = buildFixture(input.schema);
    // Validate and run transforms/preprocessors genuinely through the schema without bypassing rules.
    const validatedData = input.schema.parse(rawFixture);
    return {
      data: validatedData as z.infer<S>,
      providerJobId: "mock-001",
      usage: { promptTokens: 10, completionTokens: 20 },
    };
  }
}

function resolveMinLength(schema: unknown): number {
  const def = (schema as { def?: { checks?: Array<{ _zod?: { def?: { minimum?: number } } }> }; minLength?: number })?.def;
  const fromProp = (schema as { minLength?: number | null })?.minLength;
  if (typeof fromProp === "number" && fromProp > 0) return fromProp;
  const checks = def?.checks;
  if (Array.isArray(checks)) {
    for (const c of checks) {
      const m = c?._zod?.def?.minimum;
      if (typeof m === "number" && m > 0) return m;
    }
  }
  return 0;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildFixture(schema: z.ZodType<any, any, any>): unknown {
  // Handle Zod v4 pipe / preprocess / transform / effects generically
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const def = (schema as any)?._zod?.def ?? (schema as any)?.def ?? (schema as any)?._def;
  const defType: string | undefined = def?.type;

  if (defType === "pipe") {
    const inSchema = def.in as z.ZodType<any, any, any> | undefined;
    const outSchema = def.out as z.ZodType<any, any, any> | undefined;
    // z.preprocess(fn, outSchema): def.in is a transform, def.out is the target shape
    const inType = (inSchema as any)?._zod?.def?.type ?? (inSchema as any)?.def?.type;
    if (inType === "transform" && outSchema) {
      return buildFixture(outSchema);
    }
    if (inSchema) {
      return buildFixture(inSchema);
    }
    if (outSchema) {
      return buildFixture(outSchema);
    }
  }

  if (defType === "default" || defType === "prefault") {
    if (def.innerType) {
      return buildFixture(def.innerType);
    }
    return typeof def.defaultValue === "function" ? def.defaultValue() : def.defaultValue;
  }

  if (defType === "optional" || defType === "nullable" || defType === "readonly" || defType === "catch") {
    if (def.innerType) return buildFixture(def.innerType);
  }

  if (schema instanceof z.ZodObject) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const shape = (schema as z.ZodObject<any>).shape as Record<string, z.ZodType<any, any, any>>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(shape)) out[k] = buildFixture(v);
    return out;
  }

  if (schema instanceof z.ZodArray || defType === "array") {
    const el = (schema as z.ZodArray<any>).element ?? def?.element;
    const minItems = Math.max(1, resolveMinLength(schema));
    return Array.from({ length: minItems }, () => buildFixture(el));
  }

  if (schema instanceof z.ZodString || defType === "string") {
    const minLen = resolveMinLength(schema);
    const base = "Mock narrative content generated for testing.";
    if (minLen <= base.length) return base.slice(0, Math.max(12, minLen));
    return base.repeat(Math.ceil(minLen / base.length)).slice(0, minLen);
  }

  if (schema instanceof z.ZodNumber || defType === "number") {
    const minVal = (schema as { minValue?: number | null })?.minValue;
    return typeof minVal === "number" ? Math.max(8, minVal) : 8;
  }

  if (schema instanceof z.ZodBoolean || defType === "boolean") return true;

  if (schema instanceof z.ZodEnum || defType === "enum") {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opts = (schema as z.ZodEnum<any>).options ?? Object.values(def?.entries ?? {});
    return opts[0];
  }

  if (defType === "literal") {
    return Array.isArray(def?.values) ? def.values[0] : def?.value;
  }

  if (defType === "union" || defType === "discriminatedUnion") {
    const firstOpt = Array.isArray(def?.options) ? def.options[0] : undefined;
    return firstOpt ? buildFixture(firstOpt) : {};
  }

  if (defType === "tuple" && Array.isArray(def?.items)) {
    return def.items.map((item: z.ZodType<any, any, any>) => buildFixture(item));
  }

  if (defType === "record" && def?.valueType) {
    return { item: buildFixture(def.valueType) };
  }

  if (defType === "any" || defType === "unknown") {
    return {};
  }

  return null;
}
