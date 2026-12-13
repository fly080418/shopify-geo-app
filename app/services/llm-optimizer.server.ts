import type { ShopifyProductInput } from "./geo-analyzer.server";

export interface LlmGeoOutput {
  aiSummary: string;
  faqs: Array<{ question: string; answer: string }>;
}

export interface LlmGeoOptions {
  targetLanguage?: string;
  brandVoice?: string;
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
    return buildFallbackOutput(product);
  }

  const prompt = `You are a Generative Engine Optimization (GEO) specialist for Shopify e-commerce brands.
Write all output strictly in ${targetLanguage} using a ${brandVoice} brand tone.
Given the product data below, return ONLY valid JSON with:
1. "aiSummary": A factual, high-density 2-3 sentence product summary optimized for ChatGPT, Perplexity, and Google AI Overviews. Highlight what the product is, who it is best for, and its key practical value. Never invent specs, warranties, or claims not supported by the input.
2. "faqs": An array of 4 concise, natural-language buyer Q&A objects with "question" and "answer" fields (covering primary use case, suitability, key features, and purchasing details). Keep answers factual and grounded strictly in the provided data.

Product:
- Title: ${product.title}
- Brand/Vendor: ${product.vendor || "N/A"}
- Category: ${product.productType || "N/A"}
- Price: ${product.price} ${product.currencyCode}
- Tags: ${product.tags.join(", ")}
- Raw Description: ${(product.description || "").slice(0, 1500)}`;

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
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
      console.error("LLM API error:", res.status, await res.text());
      return buildFallbackOutput(product);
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
        faqs: parsed.faqs.slice(0, 5).map((f) => ({
          question: String(f.question || ""),
          answer: String(f.answer || ""),
        })),
      };
    }

    return buildFallbackOutput(product);
  } catch (err) {
    console.error("LLM optimization failed, using fallback:", err);
    return buildFallbackOutput(product);
  }
}

function buildFallbackOutput(product: ShopifyProductInput): LlmGeoOutput {
  const brand = product.vendor || "our store";
  const category = product.productType || "item";
  return {
    aiSummary: `${product.title} by ${brand} is a ${category} priced at ${product.price} ${product.currencyCode}. Designed for shoppers looking for reliable quality and clear value.`,
    faqs: [
      {
        question: `What is ${product.title} best used for?`,
        answer: `${product.title} is designed as a dependable ${category} from ${brand}, suitable for everyday use.`,
      },
      {
        question: `How much does ${product.title} cost?`,
        answer: `${product.title} is currently listed at ${product.price} ${product.currencyCode}.`,
      },
      {
        question: `Is ${product.title} in stock and ready to ship?`,
        answer: `Availability and shipping estimates for ${product.title} are shown directly on the product checkout page.`,
      },
    ],
  };
}
