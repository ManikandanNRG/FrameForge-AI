/**
 * Scene Reference Image Search (spec §8 — Visual Reference Layer)
 *
 * Fetches real web images to help the creator visualise each screenplay scene.
 * Images are reference-only and must NEVER be used in production.
 *
 * Provider priority:
 *  1. Pixabay API  (PIXABAY_API_KEY in .env, optional)   — free 500 req/day
 *  2. Unsplash API (UNSPLASH_ACCESS_KEY, optional)        — free 50 req/hour
 *  3. Wikimedia Commons API (no key required)             — free public domain / CC photos
 *  4. Openverse Public API  (no key required)             — free Creative Commons photo search
 *
 * Always includes a `searchUrl` so the user can open full Google Images results in one click.
 */

export interface SceneReferenceImage {
  url: string;         // Displayable image URL (medium res)
  thumbUrl: string;    // Thumbnail (≤ 200px wide)
  fullUrl: string;     // Full-resolution source
  sourceUrl: string;   // Page URL on the provider's site
  sourceDomain: string;
  photographer?: string;
  alt: string;
}

export interface SceneReferenceResult {
  images: SceneReferenceImage[];
  query: string;
  provider: "pixabay" | "unsplash" | "wikimedia" | "openverse" | "none";
  searchUrl: string;
  total: number;
}

/**
 * Extracts 2-4 visual keywords from a scene action string.
 * Drops grammatical stop-words and camera/technical filler so web photo searches stay concrete.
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
    "reveals","shows","displays","opens","closes","turns","rotates","tight",
    "camera","shot","angle","macro","closeup","close","framing","scene","seconds",
    "duration","lighting","cinematic","asmr","foley","sound","audio","frame",
  ]);

  const heroWords = (heroObject || "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP_WORDS.has(w));

  const actionWords = actionText
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP_WORDS.has(w));

  const seen = new Set<string>();
  const combined: string[] = [];
  for (const w of [...heroWords.slice(0, 2), ...actionWords]) {
    if (!seen.has(w)) {
      seen.add(w);
      combined.push(w);
    }
    if (combined.length >= 4) break;
  }

  if (combined.length < 2 && dishName) {
    const dishWords = dishName
      .toLowerCase()
      .replace(/[^a-z\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 3 && !STOP_WORDS.has(w) && !seen.has(w));
    combined.push(...dishWords.slice(0, 2));
  }

  return combined.slice(0, 4).join(" ") || (heroObject || "vintage object") + " photography";
}

function stripHtmlTags(input: string): string {
  return input.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

/** Fetch images from Pixabay (optional key, free 500 req/day) */
async function searchPixabay(
  query: string,
  count: number,
): Promise<SceneReferenceImage[]> {
  const apiKey = process.env.PIXABAY_API_KEY;
  if (!apiKey) return [];

  const url = `https://pixabay.com/api/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(query)}&image_type=photo&orientation=horizontal&per_page=${count}&safesearch=true`;
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) return [];

  const data = await res.json();
  return (data.hits || []).slice(0, count).map((p: any) => ({
    url: p.webformatURL,
    thumbUrl: p.previewURL,
    fullUrl: p.largeImageURL || p.webformatURL,
    sourceUrl: p.pageURL,
    sourceDomain: "pixabay.com",
    photographer: p.user,
    alt: query,
  }));
}

/** Fetch images from Unsplash (optional key) */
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
 * Fetch real photographs from Wikimedia Commons (NO API key required).
 * Restricts results to photographic raster MIME types (jpeg/png/webp).
 */
async function searchWikimediaCommons(
  query: string,
  count: number,
): Promise<SceneReferenceImage[]> {
  try {
    const fetchLimit = Math.min(count * 3, 12);
    const params = new URLSearchParams({
      action: "query",
      generator: "search",
      gsrnamespace: "6",
      gsrsearch: `${query} filetype:bitmap`,
      gsrlimit: String(fetchLimit),
      prop: "imageinfo",
      iiprop: "url|mime|extmetadata",
      iiurlwidth: "480",
      format: "json",
      origin: "*",
    });
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
      headers: {
        "User-Agent": "FrameForgeAIStudio/1.0 (https://localhost; scene-reference)",
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];

    const data = await res.json();
    const pages = Object.values((data?.query?.pages || {}) as Record<string, any>);
    const results: SceneReferenceImage[] = [];

    for (const page of pages) {
      const info = page?.imageinfo?.[0];
      if (!info) continue;
      const mime = String(info.mime || "").toLowerCase();
      if (mime !== "image/jpeg" && mime !== "image/png" && mime !== "image/webp") {
        continue;
      }
      const displayUrl = info.thumburl || info.url;
      if (!displayUrl) continue;

      const rawArtist = info.extmetadata?.Artist?.value;
      const photographer = typeof rawArtist === "string" ? stripHtmlTags(rawArtist).slice(0, 60) : undefined;
      const titleClean = String(page.title || query).replace(/^File:/i, "").replace(/\.[^.]+$/, "").replace(/_/g, " ");

      results.push({
        url: displayUrl,
        thumbUrl: displayUrl,
        fullUrl: info.url || displayUrl,
        sourceUrl: info.descriptionurl || info.url,
        sourceDomain: "commons.wikimedia.org",
        photographer: photographer || undefined,
        alt: titleClean || query,
      });

      if (results.length >= count) break;
    }

    return results;
  } catch {
    return [];
  }
}

/**
 * Fetch real Creative Commons web images from Openverse (NO API key required).
 */
async function searchOpenverse(
  query: string,
  count: number,
): Promise<SceneReferenceImage[]> {
  try {
    const params = new URLSearchParams({
      q: query,
      page_size: String(Math.min(count * 2, 10)),
      mature: "false",
    });
    const res = await fetch(`https://api.openverse.org/v1/images/?${params.toString()}`, {
      headers: {
        "User-Agent": "FrameForgeAIStudio/1.0 (https://localhost; scene-reference)",
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];

    const data = await res.json();
    const items = (data?.results || []) as Array<any>;
    return items
      .filter((item) => item?.thumbnail || item?.url)
      .slice(0, count)
      .map((item) => ({
        url: item.thumbnail || item.url,
        thumbUrl: item.thumbnail || item.url,
        fullUrl: item.url || item.thumbnail,
        sourceUrl: item.foreign_landing_url || item.url,
        sourceDomain: String(item.source || "openverse.org"),
        photographer: item.creator || undefined,
        alt: item.title || query,
      }));
  } catch {
    return [];
  }
}

/**
 * Build a Google Images search URL for the query — works with zero API keys.
 */
function buildSearchUrl(query: string): string {
  return `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(query + " photography")}`;
}

/**
 * Main function: search for scene reference images.
 * Uses optional Pixabay/Unsplash keys if present, otherwise automatically queries
 * zero-key Wikimedia Commons and Openverse web photo APIs.
 */
export async function searchSceneReferenceImages(params: {
  actionText: string;
  heroObject?: string | null;
  dishName?: string | null;
  count?: number;
}): Promise<SceneReferenceResult> {
  const count = Math.min(params.count ?? 3, 6);
  const query = extractSceneSearchQuery(params.actionText, params.heroObject, params.dishName);
  const searchUrl = buildSearchUrl(query);

  if (process.env.PIXABAY_API_KEY) {
    const images = await searchPixabay(query, count);
    if (images.length > 0) {
      return { images, query, provider: "pixabay", searchUrl, total: images.length };
    }
  }

  if (process.env.UNSPLASH_ACCESS_KEY) {
    const images = await searchUnsplash(query, count);
    if (images.length > 0) {
      return { images, query, provider: "unsplash", searchUrl, total: images.length };
    }
  }

  // Zero-key web photo search (Wikimedia Commons -> Openverse)
  const wikiImages = await searchWikimediaCommons(query, count);
  if (wikiImages.length > 0) {
    return { images: wikiImages, query, provider: "wikimedia", searchUrl, total: wikiImages.length };
  }

  const openverseImages = await searchOpenverse(query, count);
  if (openverseImages.length > 0) {
    return { images: openverseImages, query, provider: "openverse", searchUrl, total: openverseImages.length };
  }

  // Fallback query with broader hero object term if specific multi-word search yielded nothing
  if (params.heroObject && params.heroObject.trim().length > 2) {
    const fallbackQuery = params.heroObject.trim().split(/\s+/).slice(0, 3).join(" ");
    if (fallbackQuery.toLowerCase() !== query.toLowerCase()) {
      const broadWiki = await searchWikimediaCommons(fallbackQuery, count);
      if (broadWiki.length > 0) {
        return { images: broadWiki, query: fallbackQuery, provider: "wikimedia", searchUrl: buildSearchUrl(fallbackQuery), total: broadWiki.length };
      }
      const broadOv = await searchOpenverse(fallbackQuery, count);
      if (broadOv.length > 0) {
        return { images: broadOv, query: fallbackQuery, provider: "openverse", searchUrl: buildSearchUrl(fallbackQuery), total: broadOv.length };
      }
    }
  }

  return {
    images: [],
    query,
    provider: "none",
    searchUrl,
    total: 0,
  };
}
