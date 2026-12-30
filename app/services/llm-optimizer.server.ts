import { observedPosition } from "./rank-insights";
import { meteredFetch } from "./api-usage.server";
import { compareQuote } from "./price-evidence";
import type { ShopifyProductInput } from "./geo-analyzer.server";
import { queryGoogleAiOverview } from "./serp-aio.server";

export interface LlmGeoOutput {
  aiSummary: string;
  imageAltText: string;
  faqs: Array<{ question: string; answer: string }>;
}

export interface LlmGeoOptions {
  usageShop?: string;
  targetLanguage?: string;
  brandVoice?: string;
  focusContext?: string;
}

/**
 * 调用 OpenAI 兼容接口为商品生成 AI 搜索友好摘要与 FAQ。
 * 若未配置 LLM_API_KEY，自动降级为确定性规则模板，方便本地开发测试。
 */
export async function generateGeoOptimization(
  product: ShopifyProductInput,
  options: LlmGeoOptions = {}
): Promise<LlmGeoOutput> {
  const apiKey = process.env.LLM_API_KEY;
  const baseUrl = (
    process.env.LLM_API_BASE_URL || "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  const model = process.env.LLM_MODEL || "gpt-4o-mini";
  const targetLanguage = options.targetLanguage || "English";
  const brandVoice = options.brandVoice || "Professional";

  if (!apiKey || apiKey === "sk-your-api-key-here") {
    throw new Error("LLM_API_KEY is not configured; cannot run AI GEO optimization.");
  }

  const focusNote = options.focusContext
    ? `\nAdditional GEO Optimization Focus (address these buyer queries/missing signals factually without inventing specs):\n${options.focusContext}\n`
    : "";

  const prompt = `You are a Generative Engine Optimization (GEO) specialist for Shopify e-commerce brands.
Write all output strictly in ${targetLanguage} using a ${brandVoice} brand tone.${focusNote}
Given the product data below, return ONLY valid JSON with:
1. "aiSummary": A factual, high-density 2-3 sentence product summary optimized for ChatGPT, Perplexity, and Google AI Overviews. Highlight what the product is, who it is best for, and its key practical value. Never invent specs, warranties, or claims not supported by the input.
2. "imageAltText": A concise, descriptive image alt text (under 115 characters) optimized for Google Images and AI visual search (mention product name, category, and key visual/functional trait).
3. "faqs": An array of 4 concise, natural-language buyer Q&A objects with "question" and "answer" fields, designed using Query Fan-out (covering the follow-up sub-questions AI shopping engines ask: 1. Ideal use case / who it fits, 2. Exact material, sizing, or spec details, 3. How it compares or what makes it different, 4. Shipping, returns, or care/warranty). Keep answers factual, direct, and grounded strictly in the provided data so ChatGPT, Perplexity, and Google AI Overviews can cite them verbatim.

Product:
- Title: ${product.title}
- Brand/Vendor: ${product.vendor || "N/A"}
- Category: ${product.productType || "N/A"}
- Price: ${product.price} ${product.currencyCode}
- Tags: ${product.tags.join(", ")}
- Shopify options (do not infer combinations or availability): ${JSON.stringify({ material: product.material, size: product.size, color: product.color })}
- Raw Description: ${(product.description || "").slice(0, 1500)}`;

  try {
    const res = await meteredFetch(options.usageShop, "optimization", model, `${baseUrl}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(25000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "Return strict JSON only. No markdown fences.",
          },
          { role: "user", content: prompt },
        ],
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      console.error("LLM API error:", res.status, errBody);
      throw new Error(`LLM optimization API returned HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content || "";
    const parsed = JSON.parse(raw) as Partial<LlmGeoOutput>;

    if (
      typeof parsed.aiSummary === "string" &&
      Array.isArray(parsed.faqs) &&
      parsed.faqs.length > 0
    ) {
      return {
        aiSummary: parsed.aiSummary,
        imageAltText:
          typeof parsed.imageAltText === "string" && parsed.imageAltText.trim()
            ? parsed.imageAltText.trim().slice(0, 125)
            : `${product.title} — ${product.productType || "product"} by ${product.vendor || "store"}`.slice(0, 125),
        faqs: parsed.faqs.slice(0, 5).map((f) => ({
          question: String(f.question || ""),
          answer: String(f.answer || ""),
        })),
      };
    }

    throw new Error("LLM returned invalid or empty GEO optimization payload.");
  } catch (err) {
    console.error("LLM optimization failed:", err);
    throw err instanceof Error ? err : new Error("LLM optimization failed");
  }
}

export type CitationEngine = "chatgpt" | "perplexity" | "gemini" | "claude" | "google_aio" | "deepseek";

export interface CitationSimulationResult {
  matchScore: number;
  wouldRecommend: boolean;
  recommendedProduct: string;
  aiAnswerPreview: string;
  missingSignals: string[];
  actionTips: string[];
  engineLabel?: string;
  isLiveEngine?: boolean;
  categoryBenchmark: {
    benchmarkTitle: string;
    benchmarkSummary: string;
    jsonLdHighlights: string[];
  };
}

/**
 * AI 推荐模拟器（AI Citation Simulator）
 * 支持直连真实 OpenAI (ChatGPT) 与 Perplexity (Sonar 联网) 引擎；未配置对应 Key 时诚实降级并标注
 */
export async function simulateAiCitation(params: {
  usageShop?: string;
  query: string;
  shopDomain: string;
  engine?: CitationEngine;
  products: Array<{
    title: string;
    geoScore: number;
    isOptimized: boolean;
    aiSummary: string;
    faqs?: Array<{ question: string; answer: string }>;
  }>;
}): Promise<CitationSimulationResult> {
  const requestedEngine: CitationEngine = params.engine || "chatgpt";
  const openrouterKey = process.env.OPENROUTER_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const perplexityKey = process.env.PERPLEXITY_API_KEY;

  let apiKey = process.env.LLM_API_KEY;
  let baseUrl = (
    process.env.LLM_API_BASE_URL || "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  let model = process.env.LLM_MODEL || "gpt-4o-mini";
  let isLiveEngine = false;
  let engineLabel = "Simulated Fallback (Configure OPENROUTER_API_KEY for Live Engines)";
  let useJsonMode = true;

  if (requestedEngine === "chatgpt") {
    if (openaiKey) {
      apiKey = openaiKey;
      baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
      model = process.env.OPENAI_MODEL || "gpt-4o-mini";
      isLiveEngine = true;
      engineLabel = `Live OpenAI ChatGPT (${model})`;
      useJsonMode = true;
    } else if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_CHATGPT_MODEL || "openai/gpt-4o-mini";
      isLiveEngine = true;
      engineLabel = `Live OpenAI ChatGPT (${model})`;
      useJsonMode = true;
    }
  } else if (requestedEngine === "perplexity") {
    if (perplexityKey) {
      apiKey = perplexityKey;
      baseUrl = "https://api.perplexity.ai";
      model = process.env.PERPLEXITY_MODEL || "sonar";
      isLiveEngine = true;
      engineLabel = `Live Perplexity Web Search (${model})`;
      useJsonMode = false;
    } else if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_PERPLEXITY_MODEL || "perplexity/sonar";
      isLiveEngine = true;
      engineLabel = `Live Perplexity Web Search (${model})`;
      useJsonMode = false;
    }
  } else if (requestedEngine === "gemini") {
    // Gemini + Google Search grounding runs through OpenRouter's ":online" variant.
    if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_GEMINI_MODEL || "google/gemini-2.5-flash:online";
      isLiveEngine = true;
      engineLabel = `Live Gemini Web Search (${model})`;
      useJsonMode = false;
    }
  } else if (requestedEngine === "claude") {
    // Claude with web search runs through OpenRouter's ":online" variant.
    if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_CLAUDE_MODEL || "anthropic/claude-sonnet-4.5:online";
      isLiveEngine = true;
      engineLabel = `Live Claude Web Search (${model})`;
      useJsonMode = false;
    }
  }

  if (requestedEngine === "google_aio") {
    // Real Google AI Overview (SerpApi). The overview text is the answer, so no LLM JSON step here.
    const aio = await queryGoogleAiOverview(params.query, undefined, params.usageShop);
    const target = params.shopDomain
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/\/.*$/, "");
    const haystack = `${aio.text} ${aio.references.map((r) => r.link).join(" ")}`.toLowerCase();
    const cited = Boolean(target) && haystack.includes(target);
    const firstProduct = params.products[0];
    let structuralScore = 0;
    if (firstProduct) {
      structuralScore += 20;
      if (firstProduct.isOptimized) structuralScore += 20;
      if (firstProduct.aiSummary && firstProduct.aiSummary.length >= 40) structuralScore += 15;
      if (firstProduct.faqs && firstProduct.faqs.length >= 3) structuralScore += 15;
    }
    const finalScore = Math.min(100, structuralScore + (cited ? 30 : aio.hasOverview ? 5 : 0));
    return {
      matchScore: finalScore,
      wouldRecommend: finalScore >= 70,
      recommendedProduct: cited && firstProduct ? firstProduct.title : "None",
      aiAnswerPreview: aio.hasOverview
        ? aio.text.slice(0, 500)
        : "Google returned no AI Overview for this query.",
      engineLabel: aio.engineLabel,
      isLiveEngine: true,
      missingSignals: cited
        ? []
        : [
            aio.hasOverview
              ? "Your store is not cited in Google AI Overview for this query."
              : "Google shows no AI Overview for this query, so this surface currently sends no traffic.",
          ],
      actionTips: [
        "Ensure the page you want cited is indexed, snippet-eligible, and ranks in Google top results for this query.",
        "Answer the query directly near the top of the page and mirror it in FAQPage structured data.",
      ],
      categoryBenchmark: {
        benchmarkTitle: `Top-Performing Example for "${params.query}"`,
        benchmarkSummary:
          "Top sellers state exact specs, price, and use cases in the first paragraph so Google can lift a snippet-ready answer.",
        jsonLdHighlights: [
          "Include material, size, and use-case specs in Product.description",
          "Add 4 buyer-intent Q&As in FAQPage schema",
        ],
      },
    };
  }

  const catalogText = params.products
    .slice(0, 20)
    .map((p) => {
      const faqText =
        p.faqs && p.faqs.length > 0
          ? ` | FAQs: ${p.faqs.map((f) => `Q:${f.question} A:${f.answer}`).join(" ; ")}`
          : "";
      return `- ${p.title} (GEO Score: ${p.geoScore}/100, Schema: ${p.isOptimized ? "Active" : "Missing"}): ${p.aiSummary || "No AI summary yet"}${faqText}`;
    })
    .join("\n");

  if (!apiKey || apiKey === "sk-your-api-key-here") {
    throw new Error(
      "AI Citation simulation requires an active LLM API key (OPENROUTER_API_KEY / OPENAI_API_KEY / LLM_API_KEY)."
    );
  }

  const prompt = `You are simulating how ChatGPT Shopping and Perplexity evaluate a Shopify store (${params.shopDomain}) for a buyer query.
Buyer Query: "${params.query}"

Store Catalog:
${catalogText}

Return ONLY valid JSON with:
1. "matchScore": integer 0-100 representing likelihood this store is cited/recommended.
2. "wouldRecommend": boolean (true if matchScore >= 70).
3. "recommendedProduct": title of the best matching product (or "None").
4. "aiAnswerPreview": 2-3 sentence simulated ChatGPT/Perplexity shopping recommendation referencing the store/product.
5. "missingSignals": array of 2-3 concrete missing facts/attributes hurting AI citation.
6. "actionTips": array of 2-3 specific optimization steps for the merchant.
7. "categoryBenchmark": object showing how top-performing stores in this exact category structure their listings for AI search, with:
   - "benchmarkTitle": an example high-converting, AI-friendly product title for this category
   - "benchmarkSummary": a 2-sentence example of how top sellers write their JSON-LD Product.description
   - "jsonLdHighlights": array of 3 specific JSON-LD best practices top sellers use in this niche.`;

  try {
    const reqBody: Record<string, unknown> = {
      model,
      temperature: 0,
      messages: [
        { role: "system", content: "Return strict JSON only. No markdown fences." },
        { role: "user", content: prompt },
      ],
    };
    if (useJsonMode) {
      reqBody.response_format = { type: "json_object" };
    }

    const res = await meteredFetch(params.usageShop, "simulation", model, `${baseUrl}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(25000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(reqBody),
    });

    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = (data.choices?.[0]?.message?.content || "{}")
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
    const parsed = JSON.parse(rawContent) as Partial<CitationSimulationResult>;

    // 确定性结构分 (70%) + AI 语义相关性分 (30%)，消除随机波动
    const matchedTitle = String(parsed.recommendedProduct || "None");
    const matchedProd =
      params.products.find(
        (p) => p.title.toLowerCase() === matchedTitle.toLowerCase()
      ) || params.products[0];

    let structuralScore = 0;
    if (matchedProd) {
      structuralScore += 20;
      if (matchedProd.isOptimized) structuralScore += 20;
      if (matchedProd.aiSummary && matchedProd.aiSummary.length >= 40)
        structuralScore += 15;
      if (matchedProd.faqs && matchedProd.faqs.length >= 3)
        structuralScore += 15;
    }
    const rawLlmScore = Math.max(0, Math.min(100, Number(parsed.matchScore ?? 60)));
    const semanticScore = Math.round((rawLlmScore / 100) * 30);
    const finalScore = Math.min(100, structuralScore + semanticScore);

    return {
      matchScore: finalScore,
      wouldRecommend: finalScore >= 70,
      recommendedProduct: matchedTitle,
      aiAnswerPreview: String(parsed.aiAnswerPreview || ""),
      engineLabel,
      isLiveEngine,
      missingSignals: Array.isArray(parsed.missingSignals)
        ? parsed.missingSignals.map(String)
        : [],
      actionTips: Array.isArray(parsed.actionTips)
        ? parsed.actionTips.map(String)
        : [],
      categoryBenchmark: {
        benchmarkTitle: String(
          parsed.categoryBenchmark?.benchmarkTitle ||
            `Top-Performing Example for "${params.query}"`
        ),
        benchmarkSummary: String(
          parsed.categoryBenchmark?.benchmarkSummary ||
            "Top sellers clearly state exact product specs, target buyer, and key benefits in structured JSON-LD."
        ),
        jsonLdHighlights: Array.isArray(
          parsed.categoryBenchmark?.jsonLdHighlights
        )
          ? parsed.categoryBenchmark.jsonLdHighlights.map(String)
          : [
              "Include material, sizing, and use-case specs in Product.description",
              "Add 4 buyer-intent Q&As in FAQPage schema",
            ],
      },
    };
  } catch (err) {
    console.error("simulateAiCitation failed:", err);
    throw new Error(
      err instanceof Error
        ? `AI citation engine unavailable: ${err.message}`
        : "AI citation engine unavailable."
    );
  }
}

export interface LiveRankItem {
  rank: number;
  brand: string;
  product: string;
  domain: string;
  reason: string;
}

export interface LiveAiRankResult {
  query: string;
  brandOrDomain: string;
  yourRank: number | null;
  engineLabel: string;
  evidence?: { model: string; links: string[]; search: string; version: number; answer: string };
  isLiveWebSearch: boolean;
  summary: string;
  rawAnswer: string;
  citations: string[];
  topResults: LiveRankItem[];
  competitorGaps: string[];
  optimizationSteps: string[];
}

/**
 * Google AI Overview ranking from the real SerpApi AI Overview block.
 * AI Overviews cite sources instead of listing ranked brands, so each cited reference is
 * mapped to its position in the source list. Prose mentions have no position.
 */
async function checkGoogleAiOverviewRank(params: {
  usageShop?: string;
  query: string;
  brandOrDomain: string;
}): Promise<LiveAiRankResult> {
  const aio = await queryGoogleAiOverview(params.query, undefined, params.usageShop);
  const refs = aio.references.filter((r) => /^https?:\/\//i.test(r.link));
  const topResults: LiveRankItem[] = refs.slice(0, 10).map((ref, idx) => {
    let domain = "";
    try {
      domain = new URL(ref.link).hostname.replace(/^www\./, "");
    } catch {
      domain = "";
    }
    return {
      rank: idx + 1,
      brand: ref.title || domain || "Source",
      product: ref.title || "",
      domain,
      reason: "Cited as a source in Google AI Overview",
    };
  });
  const yourRank = aio.hasOverview ? observedPosition(params.brandOrDomain, topResults) : null;
  const citations = refs.map((r) => r.link).slice(0, 8);

  return {
    query: params.query,
    brandOrDomain: params.brandOrDomain,
    yourRank,
    engineLabel: aio.engineLabel,
    evidence: { model: aio.engineLabel, links: aio.hasOverview ? refs.map(r => r.link) : [], search: "overview", version: 1, answer: aio.text },
    isLiveWebSearch: true,
    summary: aio.hasOverview ? aio.text.slice(0, 300) : "Google returned no AI Overview for this query.",
    rawAnswer: aio.text.slice(0, 1500),
    citations,
    topResults,
    competitorGaps: !aio.hasOverview
      ? [
          "Google returned no AI Overview for this check.",
          "AI Overviews only appear for queries where Google can compose a source-backed answer.",
        ]
      : yourRank === null
        ? [
            `No match was found in the first ${topResults.length} sources reviewed.`,
            "AI Overviews favour pages that already rank in Google top results and are snippet-eligible.",
          ]
        : [],
    optimizationSteps: [
      "Make sure the page you want cited is indexed, snippet-eligible, and ranks in Google top results for this query.",
      "Answer the query directly near the top of the page and mirror it in FAQPage / Product structured data.",
    ],
  };
}

/**
 * 真实全网 AI 排名盲测（Live AI Rank Tracker）
 * 不传入任何店铺内部数据，直接调用联网版 Perplexity Sonar 或 ChatGPT Search 查询最多 10 条推荐，
 * 并结合商家当前店铺目录拆解与 Top 3 竞品的差距及可执行优化方案
 */
export async function checkLiveAiRank(params: {
  natural?: boolean;
  usageShop?: string;
  query: string;
  brandOrDomain: string;
  engine?: CitationEngine;
}): Promise<LiveAiRankResult> {
  const engine: CitationEngine = params.engine || "perplexity";
  if (engine === "google_aio") {
    return checkGoogleAiOverviewRank({ usageShop: params.usageShop, query: params.query, brandOrDomain: params.brandOrDomain });
  }
  const openrouterKey = process.env.OPENROUTER_API_KEY;
  const perplexityKey = process.env.PERPLEXITY_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  let apiKey = "";
  let baseUrl = "";
  let model = "";
  let engineLabel = "";
  let isLiveWebSearch = false;

  if (engine === "perplexity") {
    if (perplexityKey) {
      apiKey = perplexityKey;
      baseUrl = "https://api.perplexity.ai";
      model = process.env.PERPLEXITY_MODEL || "sonar";
      engineLabel = `Live Perplexity Web Search (${model})`;
      isLiveWebSearch = true;
    } else if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_PERPLEXITY_MODEL || "perplexity/sonar";
      engineLabel = `Live Perplexity Web Search (${model})`;
      isLiveWebSearch = true;
    }
  } else if (engine === "claude") {
    if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_CLAUDE_MODEL || "anthropic/claude-sonnet-4.5:online";
      engineLabel = `Live Claude Web Search (${model})`;
      isLiveWebSearch = true;
    }
  } else if (engine === "deepseek") {
    if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_DEEPSEEK_MODEL || "deepseek/deepseek-chat:online";
      engineLabel = `Live DeepSeek Web Search (${model})`;
      isLiveWebSearch = true;
    } else if (process.env.LLM_API_KEY) {
      apiKey = process.env.LLM_API_KEY;
      baseUrl = (process.env.LLM_API_BASE_URL || "https://api.deepseek.com/v1").replace(/\/+$/, "");
      model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
      engineLabel = `DeepSeek (${model})`;
      isLiveWebSearch = false;
    }
  } else if (engine === "gemini") {
    if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_GEMINI_MODEL || "google/gemini-2.5-flash:online";
      engineLabel = `Live Gemini Web Search (${model})`;
      isLiveWebSearch = true;
    }
  } else {
    if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_CHATGPT_SEARCH_MODEL || "openai/gpt-4o-mini-search-preview";
      engineLabel = `Live ChatGPT Web Search (${model})`;
      isLiveWebSearch = true;
    } else if (openaiKey) {
      apiKey = openaiKey;
      baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
      model = process.env.OPENAI_SEARCH_MODEL || "gpt-4o-mini-search-preview";
      engineLabel = `Live ChatGPT Web Search (${model})`;
      isLiveWebSearch = true;
    }
  }

  if (!apiKey) {
    throw new Error(
      "Live Web Rank Tracker requires OPENROUTER_API_KEY (or PERPLEXITY_API_KEY / OPENAI_API_KEY) in Cloud Run."
    );
  }


  const prompt = params.natural ? params.query : `A real shopper is searching for: "${params.query}".
Search the live web and list, in descending order of recommendation, the top 10 brands/products you would recommend right now (completely unbiased by the merchant's store).
Return ONLY valid JSON (no markdown fences) with this exact structure:
{
  "summary": "1-2 sentence overview of what buyers should look for",
  "topResults": [
    {
      "rank": 1,
      "brand": "Brand Name",
      "product": "Specific Product Name",
      "domain": "brand-website.com",
      "reason": "1 concise sentence explaining why AI recommends it"
    }
  ],
  "competitorGaps": [
    "List three verifiable product features of the leading recommendations. Do not assume anything about an unseen merchant."
  ],
  "optimizationSteps": [
    "Suggest three general checks for a merchant comparing these products. Never infer missing store data."
  ]
}`;

  const res = await meteredFetch(params.usageShop, "rank", model, `${baseUrl}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(25000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content:
            params.natural ? "Answer the shopper’s question directly in their language. Cite sources when available." : "You are a live shopping search engine. Always return strict JSON only without markdown fences.",
        },
        { role: "user", content: prompt },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Live rank engine error (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{
      message?: {
        content?: string;
        annotations?: Array<{ url_citation?: { url?: string }; url?: string }>;
      };
    }>;
    citations?: string[];
    search_results?: Array<{ url?: string }>;
  };
  const citationSet = new Set<string>();
  const addCite = (u: unknown) => {
    if (typeof u === "string" && /^https?:\/\//i.test(u.trim())) {
      citationSet.add(u.trim());
    }
  };
  if (Array.isArray(data.citations)) data.citations.forEach(addCite);
  // Search candidates alone are not citations.
  const msgAnnotations = data.choices?.[0]?.message?.annotations;
  if (Array.isArray(msgAnnotations)) {
    msgAnnotations.forEach((a) => {
      addCite(a?.url_citation?.url);
      addCite(a?.url);
    });
  }
  const answer = data.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new Error("No answer returned. Please retry.");
  const reported = (data as { model?: string }).model;
  const evidence = { model: typeof reported === "string" && reported || model, answer: answer.slice(0, 32000),
    links: Array.from(citationSet), version: 1,
    search: Array.isArray(data.search_results) && data.search_results.length ? "results returned" : "unconfirmed" };
  engineLabel = engineLabel.replace(/^Live /, "").replace(" Web Search", "").replace(/\(.*\)$/, "(" + evidence.model + ")");
  if (params.natural) {
    if (answer.length > 32000) throw new Error("Answer too long to verify. Try a narrower question.");
    return { query: params.query, brandOrDomain: params.brandOrDomain, engineLabel, evidence,
      yourRank: null, isLiveWebSearch: evidence.search !== "unconfirmed", summary: "", rawAnswer: answer,
      citations: evidence.links.slice(0,8), topResults: [], competitorGaps: [], optimizationSteps: [] };
  }
  const rawContent = answer
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const firstBrace = rawContent.indexOf("{");
  const lastBrace = rawContent.lastIndexOf("}");
  const raw =
    firstBrace !== -1 && lastBrace > firstBrace
      ? rawContent.slice(firstBrace, lastBrace + 1)
      : rawContent;

  const parsed = JSON.parse(raw) as {
    summary?: string;
    topResults?: Array<Partial<LiveRankItem>>;
    competitorGaps?: string[];
    optimizationSteps?: string[];
  };

  if (!Array.isArray(parsed.topResults) || !parsed.topResults.length ||
    parsed.topResults.some(item => !item || typeof item.brand !== "string" || !item.brand.trim()))
    throw new Error("No usable shortlist returned. Please retry.");
  const topResults: LiveRankItem[] = parsed.topResults
    .slice(0, 10)
    .map((item, idx) => ({
      rank: idx + 1,
      brand: String(item.brand || "Unknown"),
      product: String(item.product || ""),
      domain: String(item.domain || ""),
      reason: String(item.reason || ""),
    }));

  const citations = Array.from(citationSet).slice(0, 8);
  const yourRank = observedPosition(params.brandOrDomain, topResults);

  return {
    query: params.query,
    brandOrDomain: params.brandOrDomain,
    yourRank,
    engineLabel,
    evidence,
    isLiveWebSearch: isLiveWebSearch && evidence.search !== "unconfirmed",
    summary: String(parsed.summary || ""),
    rawAnswer: raw.slice(0, 1500),
    citations,
    topResults,
    competitorGaps: Array.isArray(parsed.competitorGaps)
      ? parsed.competitorGaps.map(String)
      : [],
    optimizationSteps: Array.isArray(parsed.optimizationSteps)
      ? parsed.optimizationSteps.map(String)
      : [],
  };
}

export interface HallucinationAuditResult {
  productId?: string;
  variantId?: string;
  variantLabel?: string;
  country?: string;
  compareAtPrice?: string;
  sources: string[];
  productTitle: string;
  actualPrice: string;
  aiClaimedPrice: string;
  rawAiAnswer: string;
  citations: string[];
  reason: string;
  status:
    | "PASS"
    | "PRICE_MISMATCH"
    | "CURRENCY_MISMATCH"
    | "CURRENCY_AMBIGUOUS"
    | "INCONCLUSIVE" | "PRICE_NOT_FOUND";
  engineLabel: string;
  discrepancies: string[];
  correctionSummary: string;
}

/**
 * 严格两步真联网盲测（AI Shelf Discrepancy Audit）
 * 第 1 步：完全不向 AI 透露 Shopify 真实价格，仅用商品标题与店铺域名向真实联网引擎（Perplexity Sonar / ChatGPT Search）盲测提问；
 * 第 2 步：由后端纯代码解析真实联网回答原文，与 Shopify 真实价格做确定性比对，并将 rawAiAnswer 原文返回给商家核验。
 */
export async function auditAiHallucination(params: {
  usageShop?: string;
  shopDomain: string;
  engine?: CitationEngine;
  product: {
    title: string;
    id?: string;
    variantId?: string;
    variantLabel?: string;
    country?: string;
    compareAtPrice?: string;
    price: string;
    maxPrice?: string;
    handle?: string;
    currencyCode: string;
    vendor: string;
    productType: string;
    description: string;
    hasGeoMetafield: boolean;
  };
}): Promise<HallucinationAuditResult> {
  const engine: CitationEngine = params.engine || "perplexity";
  const openrouterKey = process.env.OPENROUTER_API_KEY;
  const perplexityKey = process.env.PERPLEXITY_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  let apiKey = "";
  let baseUrl = "";
  let model = "";
  let engineLabel = "";

  if (engine === "perplexity") {
    if (perplexityKey) {
      apiKey = perplexityKey;
      baseUrl = "https://api.perplexity.ai";
      model = process.env.PERPLEXITY_MODEL || "sonar";
      engineLabel = `Live Perplexity Web Search (${model})`;
    } else if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_PERPLEXITY_MODEL || "perplexity/sonar";
      engineLabel = `Live Perplexity Web Search (${model})`;
    }
  } else if (engine === "claude") {
    if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_CLAUDE_MODEL || "anthropic/claude-sonnet-4.5:online";
      engineLabel = `Live Claude Web Search (${model})`;
    }
  } else if (engine === "deepseek") {
    if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_DEEPSEEK_MODEL || "deepseek/deepseek-chat:online";
      engineLabel = `Live DeepSeek Web Search (${model})`;
    } else if (process.env.LLM_API_KEY) {
      apiKey = process.env.LLM_API_KEY;
      baseUrl = (process.env.LLM_API_BASE_URL || "https://api.deepseek.com/v1").replace(/\/+$/, "");
      model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
      engineLabel = `DeepSeek (${model})`;
    }
  } else if (engine === "gemini") {
    if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_GEMINI_MODEL || "google/gemini-2.5-flash:online";
      engineLabel = `Live Gemini Web Search (${model})`;
    }
  } else {
    if (openrouterKey) {
      apiKey = openrouterKey;
      baseUrl = "https://openrouter.ai/api/v1";
      model = process.env.OPENROUTER_CHATGPT_SEARCH_MODEL || "openai/gpt-4o-mini-search-preview";
      engineLabel = `Live ChatGPT Web Search (${model})`;
    } else if (openaiKey) {
      apiKey = openaiKey;
      baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
      model = process.env.OPENAI_SEARCH_MODEL || "gpt-4o-mini-search-preview";
      engineLabel = `Live ChatGPT Web Search (${model})`;
    }
  }

  const scope = [
    params.product.variantId && "variant " + params.product.variantLabel + " (variant=" + params.product.variantId.split("/").pop() + ")",
    params.product.country && "shipping country " + params.product.country + " (country=" + params.product.country + ")",
  ].filter(Boolean).join(", ");
  const actualPrice = `${params.product.price}${params.product.maxPrice && Number(params.product.maxPrice) !== Number(params.product.price) ? "–" + params.product.maxPrice : ""} ${params.product.currencyCode}`;
  let rawAiAnswer = "";
  let citations: string[] = [];

  if (engine === "google_aio") {
    // Google AI Overview blind audit: ask the query without leaking Shopify's price/description.
    const aio = await queryGoogleAiOverview(`"${params.product.title}" ${params.shopDomain} ${scope} price`, params.product.country, params.usageShop);
    rawAiAnswer = aio.text;
    citations = aio.references
      .map((r) => r.link)
      .filter((u) => /^https?:\/\//i.test(u));
    engineLabel = aio.engineLabel;
  } else {
    if (!apiKey) {
      throw new Error(
        "Live web discrepancy audit requires OPENROUTER_API_KEY (or PERPLEXITY_API_KEY / OPENAI_API_KEY) — no simulated fallback is allowed for compliance checks."
      );
    }

    // 第 1 步：严格盲测（绝不透露 Shopify 真实价格或描述）
    const blindPrompt = `Search only "${params.shopDomain}" for "${params.product.title}". ${scope ? "Check only " + scope + ". Use only published links that identify this offer. Do not construct or modify URLs." : ""} Report only the current selling price with ISO currency and cite the exact product page URL. Exclude shipping, old prices and other merchants. If no variant was specified and prices differ, report the range. If unavailable, say "Price unavailable".`;

    const res = await meteredFetch(params.usageShop, "audit", model, `${baseUrl}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(25000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: "You are a factual web search assistant. Answer concisely based only on live web search results.",
          },
          { role: "user", content: blindPrompt },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`Live audit engine error (HTTP ${res.status})`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string; annotations?: Array<{ url_citation?: { url?: string } }> } }>;
      citations?: string[];
    };
    const reportedModel = (data as { model?: string }).model;
    engineLabel = engineLabel.replace(/^Live /, "").replace(" Web Search", "")
      .replace(/\(.*\)$/, "(" + (typeof reportedModel === "string" && reportedModel || model) + ")");
    rawAiAnswer = String(data.choices?.[0]?.message?.content || "").trim();
    citations = Array.isArray(data.citations)
      ? data.citations
          .filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u))
      : [];
    const links = data.choices?.[0]?.message?.annotations?.map(a => a.url_citation?.url) ?? [];
    citations = [...new Set([...citations, ...links.filter((x): x is string => !!x && /^https?:\/\//i.test(x))])];
  }

  const { status, aiClaimedPrice, sources, matchesCompareAt, reason } = compareQuote(rawAiAnswer, citations, params.shopDomain, params.product);
  const normalizedTarget = params.product.price;
  const expectedCur = params.product.currencyCode;

  const discrepancies: string[] = [];
  if (status === "INCONCLUSIVE") {
    discrepancies.push(!sources.length ? "The engine provided no product page citation."
      : sources.some(source => source !== "matched") ? "The cited pages do not confirm the same product, variant and market."
      : "Check the range, multiple prices or payment terms before editing this product.");
  } else if (matchesCompareAt) {
    discrepancies.push("The quote matches Shopify’s compare-at price. Check whether the cited page distinguishes the sale price from the original price.");
  } else if (status === "PRICE_MISMATCH") {
    discrepancies.push(
      `Price mismatch: live AI search returned "${aiClaimedPrice}", while Shopify records ${normalizedTarget} ${expectedCur}.`
    );
  } else if (status === "CURRENCY_MISMATCH") {
    discrepancies.push(
      `Currency mismatch: ${aiClaimedPrice} vs ${actualPrice}. Check market and currency settings.`
    );
  } else if (status === "CURRENCY_AMBIGUOUS") {
    discrepancies.push(
      `Currency ambiguous: live AI search returned "${aiClaimedPrice}" without an explicit ISO currency code (Shopify records ${normalizedTarget} ${expectedCur}).`
    );
  } else if (status === "PRICE_NOT_FOUND") {
    discrepancies.push(
      `No price was observed in this response for "${params.product.title}" yet (Shopify price: ${actualPrice}).`
    );
  }
  if (!params.product.hasGeoMetafield && !params.product.variantId) {
    discrepancies.push("Recommendation: Product JSON-LD Offer markup is not active on this SKU yet.");
  }

  return {
    productId: params.product.id,
    variantId: params.product.variantId,
    variantLabel: params.product.variantLabel,
    country: params.product.country,
    compareAtPrice: params.product.compareAtPrice,
    sources: sources.slice(0, 8),
    productTitle: params.product.title,
    actualPrice,
    aiClaimedPrice,
    rawAiAnswer,
    citations: citations.slice(0, 8),
    reason,
    status,
    engineLabel,
    discrepancies,
    correctionSummary:
      status !== "PASS"
        ? "Check the cited listing, market and variant before editing storefront data. Recheck after publication."
            : "No price or currency discrepancy detected against live AI web search.",
  };
}
