/**
 * Scene Reference Image Search (spec §8 — Visual Reference Layer)
 *
 * Fetches real web images to help the creator visualise each screenplay scene.
 * Images are reference-only and must NEVER be used in production.
 *
 * Provider priority:
 *  1. Pexels API  (PEXELS_API_KEY in .env)   — free, 200 req/hour, safe license
 *  2. Unsplash API (UNSPLASH_ACCESS_KEY)      — free, 50 req/hour
 *  3. No-key fallback: returns empty array    — UI shows "Add PEXELS_API_KEY" hint
 */

export interface SceneReferenceImage {
  url: string;         // Displayable image URL (medium res, ≤ 400px wide)
  thumbUrl: string;    // Thumbnail (≤ 200px wide)
  fullUrl: string;     // Full-resolution source for zoom
  sourceUrl: string;   // Page URL on the provider's site
  sourceDomain: string;
  photographer?: string;
  alt: string;
}

export interface SceneReferenceResult {
  images: SceneReferenceImage[];
  query: string;         // The keywords we searched for
  provider: "pexels" | "unsplash" | "none";
  total: number;
}

/**
 * Extracts 3-5 visual keywords from a scene action string.
 * Avoids abstract words; keeps concrete visual nouns and adjectives.
 */
export function extractSceneSearchQuery(
  actionText: string,
  heroObject?: string | null,
  dishName?: string | null,
): string {
  const STOP_WORDS = new Set([
    "the","a","an","and","or","in","on","at","to","for","of","with","from",
    "as","is","are","was","were","be","been","being","have","has","had",
    "do","does","did","will","would","could","should","may","might","shall",
    "not","no","nor","so","yet","but","if","then","than","that","this",
    "these","those","it","its","their","they","them","he","she","we","us",
    "i","my","your","his","her","our","by","up","out","off","down","over",
    "into","onto","upon","about","after","before","between","through","during",
    "slowly","carefully","gently","quickly","firmly","while","then","also",
    "each","both","all","any","some","every","only","just","even","here",
    "there","now","still","already","around","across","against","along",
    "pulls","places","lifts","sets","moves","takes","uses","begins","starts",
    "reveals","shows","displays","opens","closes","turns","rotates",
  ]);

  // Weight words from hero object name highly
  const heroWords = (heroObject || "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP_WORDS.has(w));

  // Extract visual nouns from action text
  const actionWords = actionText
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP_WORDS.has(w));

  // Combine, dedup, prefer hero words first
  const seen = new Set<string>();
  const combined: string[] = [];
  for (const w of [...heroWords.slice(0, 2), ...actionWords]) {
    if (!seen.has(w)) {
      seen.add(w);
      combined.push(w);
    }
    if (combined.length >= 5) break;
  }

  // Fallback: if dish name given, include key dish term
  if (combined.length < 2 && dishName) {
    const dishWords = dishName.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/)
      .filter((w) => w.length > 3 && !STOP_WORDS.has(w) && !seen.has(w));
    combined.push(...dishWords.slice(0, 2));
  }

  return combined.slice(0, 4).join(" ") || (heroObject || "vintage object") + " photography";
}

/** Fetch images from Pexels */
async function searchPexels(
  query: string,
  count: number,
): Promise<SceneReferenceImage[]> {
  const apiKey = process.env.PEXELS_API_KEY;
  if (!apiKey) return [];

  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=${count}&orientation=landscape`;
  const res = await fetch(url, {
    headers: { Authorization: apiKey },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return [];

  const data = await res.json();
  return (data.photos || []).slice(0, count).map((p: any) => ({
    url: p.src?.medium || p.src?.small,
    thumbUrl: p.src?.small,
    fullUrl: p.src?.large2x || p.src?.large,
    sourceUrl: p.url,
    sourceDomain: "pexels.com",
    photographer: p.photographer,
    alt: p.alt || query,
  }));
}

/** Fetch images from Unsplash */
async function searchUnsplash(
  query: string,
  count: number,
): Promise<SceneReferenceImage[]> {
  const accessKey = process.env.UNSPLASH_ACCESS_KEY;
  if (!accessKey) return [];

  const url = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&per_page=${count}&orientation=landscape`;
  const res = await fetch(url, {
    headers: { Authorization: `Client-ID ${accessKey}` },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return [];

  const data = await res.json();
  return (data.results || []).slice(0, count).map((p: any) => ({
    url: p.urls?.regular || p.urls?.small,
    thumbUrl: p.urls?.thumb || p.urls?.small,
    fullUrl: p.urls?.full,
    sourceUrl: p.links?.html,
    sourceDomain: "unsplash.com",
    photographer: p.user?.name,
    alt: p.alt_description || query,
  }));
}

/**
 * Main function: search for scene reference images.
 * Tries Pexels first, then Unsplash, then returns empty.
 */
export async function searchSceneReferenceImages(params: {
  actionText: string;
  heroObject?: string | null;
  dishName?: string | null;
  count?: number;
}): Promise<SceneReferenceResult> {
  const count = Math.min(params.count ?? 3, 6);
  const query = extractSceneSearchQuery(params.actionText, params.heroObject, params.dishName);

  // Try Pexels first
  if (process.env.PEXELS_API_KEY) {
    const images = await searchPexels(query, count);
    if (images.length > 0) {
      return { images, query, provider: "pexels", total: images.length };
    }
  }

  // Try Unsplash
  if (process.env.UNSPLASH_ACCESS_KEY) {
    const images = await searchUnsplash(query, count);
    if (images.length > 0) {
      return { images, query, provider: "unsplash", total: images.length };
    }
  }

  return { images: [], query, provider: "none", total: 0 };
}
