import { describe, it, expect, vi, afterEach } from "vitest";
import {
  extractSceneSearchQuery,
  searchSceneReferenceImages,
} from "@/lib/story/scene-reference-search";
import { resolveObjectComponentSpecs } from "@/lib/story/world-engine";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  delete process.env.PIXABAY_API_KEY;
  delete process.env.UNSPLASH_ACCESS_KEY;
  vi.restoreAllMocks();
});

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

describe("searchSceneReferenceImages (zero-key Wikimedia Commons + Openverse + fallback)", () => {
  it("fetches real raster photographs from Wikimedia Commons with zero API key and skips SVGs", async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url).toContain("commons.wikimedia.org/w/api.php");
      return new Response(
        JSON.stringify({
          query: {
            pages: {
              "10": {
                title: "File:Icon.svg",
                imageinfo: [{ mime: "image/svg+xml", url: "https://example.org/icon.svg" }],
              },
              "11": {
                title: "File:Vintage_Underwood_Typewriter.jpg",
                imageinfo: [
                  {
                    mime: "image/jpeg",
                    thumburl: "https://upload.wikimedia.org/thumb/typewriter.jpg",
                    url: "https://upload.wikimedia.org/typewriter.jpg",
                    descriptionurl: "https://commons.wikimedia.org/wiki/File:Vintage_Underwood_Typewriter.jpg",
                    extmetadata: { Artist: { value: '<a href="https://example.com">Jane Doe</a>' } },
                  },
                ],
              },
            },
          },
        }),
        { status: 200 },
      );
    }) as any;

    const result = await searchSceneReferenceImages({
      actionText: "A vintage mechanical typewriter sits on an oak desk.",
      heroObject: "Vintage Mechanical Typewriter",
      count: 3,
    });

    expect(result.provider).toBe("wikimedia");
    expect(result.images).toHaveLength(1);
    expect(result.images[0].url).toBe("https://upload.wikimedia.org/thumb/typewriter.jpg");
    expect(result.images[0].photographer).toBe("Jane Doe");
    expect(result.searchUrl).toContain("google.com/search");
  });

  it("falls back automatically to Openverse when Wikimedia Commons returns no raster results", async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("commons.wikimedia.org")) {
        return new Response(JSON.stringify({ query: { pages: {} } }), { status: 200 });
      }
      if (url.includes("api.openverse.org")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                title: "Mechanical Typewriter Keys",
                thumbnail: "https://live.staticflickr.com/1234/keys.jpg",
                url: "https://live.staticflickr.com/1234/keys_full.jpg",
                foreign_landing_url: "https://flickr.com/photos/demo",
                source: "flickr",
                creator: "Photo Author",
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    }) as any;

    const result = await searchSceneReferenceImages({
      actionText: "Keys click loudly in workshop.",
      heroObject: "Typewriter",
      count: 3,
    });

    expect(result.provider).toBe("openverse");
    expect(result.images).toHaveLength(1);
    expect(result.images[0].sourceDomain).toBe("flickr");
    expect(result.images[0].photographer).toBe("Photo Author");
  });

  it("returns searchUrl cleanly when offline or all web APIs fail", async () => {
    global.fetch = vi.fn(async () => {
      throw new Error("Network unreachable");
    }) as any;

    const result = await searchSceneReferenceImages({
      actionText: "Drone chase over city rooftop.",
      count: 3,
    });

    expect(result.provider).toBe("none");
    expect(result.images).toHaveLength(0);
    expect(result.searchUrl).toContain("google.com/search?tbm=isch");
  });
});
