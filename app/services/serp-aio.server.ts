import { meteredFetch } from "./api-usage.server";
export interface GoogleAiOverviewResult {
  hasOverview: boolean;
  text: string;
  references: Array<{ title: string; link: string; source?: string; snippet?: string }>;
  engineLabel: string;
}

export function hasSerpApiKey(): boolean {
  return Boolean(process.env.SERPAPI_API_KEY && process.env.SERPAPI_API_KEY.trim());
}

/**
 * Query the real Google AI Overview block through SerpApi's two-step flow:
 * 1) engine=google with json_restrictor=ai_overview
 * 2) if Google returns only ai_overview.page_token, fetch it via engine=google_ai_overview
 * Returns hasOverview=false when Google shows no AI Overview for the query.
 */
export async function queryGoogleAiOverview(query: string, country?: string, usageShop?: string): Promise<GoogleAiOverviewResult> {
  const apiKey = process.env.SERPAPI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error("Google AI Overview engine requires SERPAPI_API_KEY to be configured.");
  }
  const engineLabel = "Live Google AI Overview (SerpApi)";

  const firstParams = new URLSearchParams({
    engine: "google",
    q: query,
    api_key: apiKey,
    no_cache: "true",
    json_restrictor: "ai_overview",
  });
  if (country) firstParams.set("gl", country.toLowerCase());
  const firstRes = await meteredFetch(usageShop, "serp", "google_ai_overview", `https://serpapi.com/search.json?${firstParams.toString()}`, {
    signal: AbortSignal.timeout(25000),
  });
  if (!firstRes.ok) {
    throw new Error(`SerpApi Google AI Overview error (HTTP ${firstRes.status})`);
  }
  const firstJson = (await firstRes.json()) as {
    error?: string;
    ai_overview?: Record<string, unknown>;
  };
  if (firstJson.error) {
    throw new Error(`SerpApi error: ${String(firstJson.error).slice(0, 160)}`);
  }

  let overview = firstJson.ai_overview;
  if (!overview) {
    return { hasOverview: false, text: "", references: [], engineLabel };
  }

  // Some queries only return a short-lived page_token first; fetch the full overview immediately.
  if (typeof overview.page_token === "string" && overview.page_token) {
    const secondParams = new URLSearchParams({
      engine: "google_ai_overview",
      page_token: overview.page_token,
      api_key: apiKey,
      no_cache: "true",
    });
    const secondRes = await meteredFetch(usageShop, "serp", "google_ai_overview", `https://serpapi.com/search.json?${secondParams.toString()}`, {
      signal: AbortSignal.timeout(25000),
    });
    if (secondRes.ok) {
      const secondJson = (await secondRes.json()) as {
        ai_overview?: Record<string, unknown>;
      };
      if (secondJson.ai_overview) overview = secondJson.ai_overview;
    }
  }

  const blocks = Array.isArray(overview.text_blocks)
    ? (overview.text_blocks as Array<Record<string, unknown>>)
    : [];
  const parts: string[] = [];
  for (const block of blocks) {
    if (typeof block.snippet === "string" && block.snippet.trim()) parts.push(block.snippet.trim());
    else if (typeof block.text === "string" && block.text.trim()) parts.push(block.text.trim());
    if (typeof block.title === "string" && block.title.trim() && typeof block.snippet !== "string") {
      parts.unshift(block.title.trim());
    }
    if (Array.isArray(block.list)) {
      for (const item of block.list as Array<Record<string, unknown>>) {
        if (item && typeof item.snippet === "string" && item.snippet.trim()) {
          parts.push(
            `${typeof item.title === "string" && item.title.trim() ? `${item.title.trim()}: ` : ""}${item.snippet.trim()}`
          );
        }
      }
    }
  }

  const refsRaw = Array.isArray(overview.references)
    ? (overview.references as Array<Record<string, unknown>>)
    : [];
  const references = refsRaw
    .map((ref) => ({
      title: String(ref.title || ""),
      link: String(ref.link || ""),
      source: typeof ref.source === "string" ? ref.source : undefined,
      snippet: typeof ref.snippet === "string" ? ref.snippet : undefined,
    }))
    .filter((ref) => ref.link || ref.title);

  const text = parts.join("\n").trim();
  return { hasOverview: text.length > 0, text, references, engineLabel };
}
