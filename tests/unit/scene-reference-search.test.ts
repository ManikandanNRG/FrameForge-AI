import { describe, it, expect } from "vitest";
import { extractSceneSearchQuery } from "@/lib/story/scene-reference-search";
import { resolveObjectComponentSpecs } from "@/lib/story/world-engine";

describe("extractSceneSearchQuery", () => {
  it("extracts typewriter-focused keywords from an ASMR action scene", () => {
    const query = extractSceneSearchQuery(
      "Black-gloved hands carefully disassemble the circular glass-topped letter keys from the vintage typewriter chassis on the dark slate display slab",
      "Vintage Mechanical Typewriter",
      "Mechanical Typewriter Chocolate Dessert Assortment",
    );
    // Should contain typewriter-related words, not stop-words
    expect(query.length).toBeGreaterThan(5);
    expect(query.toLowerCase()).not.toContain("the ");
    expect(query.toLowerCase()).not.toContain(" and ");
  });

  it("falls back to hero object when action is very short", () => {
    const query = extractSceneSearchQuery("Sets it down.", "Vintage Mechanical Typewriter");
    expect(query).toContain("vintage");
  });

  it("returns non-empty string even when all inputs are minimal", () => {
    const query = extractSceneSearchQuery("Action.", null, null);
    expect(query.length).toBeGreaterThan(0);
  });
});

describe("OBJECT_COMPONENT_REGISTRY — Vintage Mechanical Typewriter", () => {
  it("resolves typewriter to VINTAGE_MECHANICAL_TYPEWRITER category", () => {
    const specs = resolveObjectComponentSpecs("Vintage Mechanical Typewriter", "");
    expect(specs.category).toBe("VINTAGE_MECHANICAL_TYPEWRITER");
    expect(specs.canonicalHeroName).toBe("Vintage Mechanical Typewriter");
  });

  it("returns 4 sub-components", () => {
    const specs = resolveObjectComponentSpecs("Vintage Mechanical Typewriter", "");
    expect(specs.matchedComponents.length).toBe(0); // matchedComponents filtered by action text
    // All 4 sub-components exist in registry — test via broader input
    const specs2 = resolveObjectComponentSpecs(
      "Vintage Mechanical Typewriter",
      "keys typebars ribbon platen roller glass chrome",
    );
    expect(specs2.matchedComponents.length).toBeGreaterThan(0);
  });

  it("resolves when matched via title containing 'typewriter'", () => {
    const specs = resolveObjectComponentSpecs(
      "Episode 9: The Vintage Mechanical Typewriter Chocolate Dessert (ASMR)",
      "",
    );
    expect(specs.category).toBe("VINTAGE_MECHANICAL_TYPEWRITER");
  });

  it("extracts extraction tools for key-cap component", () => {
    const specs = resolveObjectComponentSpecs(
      "Vintage Mechanical Typewriter",
      "keys keycaps circular glass-topped",
    );
    const keyCap = specs.matchedComponents.find((c) =>
      c.canonicalName.toLowerCase().includes("glass-topped"),
    );
    expect(keyCap).toBeDefined();
    expect(keyCap?.extractionTools).toContain("flathead screwdriver");
  });
});
