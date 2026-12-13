export interface ImageTemplate {
  id: string;
  name: string;
  nameZh: string;
  badge: string;
  description: string;
  descriptionZh: string;
  accent: string;
  transparent?: boolean;
  promptTemplate: string;
}

export const IMAGE_TEMPLATES: ImageTemplate[] = [
  {
    id: "studio_white",
    name: "Studio Pure White",
    nameZh: "纯白棚拍主图",
    badge: "Google Shopping Best",
    description: "Clean pure white background with soft commercial studio lighting and natural contact shadow.",
    descriptionZh: "符合 Google Shopping 与 AI 购物卡片偏好的纯白棚拍主图，柔和阴影更显高级。",
    accent: "#64748b",
    promptTemplate:
      "Commercial e-commerce product photography. Keep the exact original product unchanged in shape, color, texture, and branding. Place it centered on a seamless pure white studio background (#FFFFFF) with soft diffused studio lighting and a subtle, realistic contact shadow underneath. Ultra-sharp, high-conversion Shopify main product image.",
  },
  {
    id: "minimalist_marble",
    name: "Minimalist Marble",
    nameZh: "极简大理石台面",
    badge: "High Conversion",
    description: "Luxury warm beige/white marble surface with soft architectural morning sunlight.",
    descriptionZh: "轻奢米白大理石台面搭配柔和自然光影，适合美妆、家居、数码、配饰等品类。",
    accent: "#0ea5e9",
    promptTemplate:
      "High-end editorial e-commerce product photography. Keep the exact original product completely unchanged in design, logo, and proportions. Place it gracefully on a polished light cream marble pedestal with soft warm morning window light casting gentle organic shadows, clean minimalist luxury aesthetic, shallow depth of field.",
  },
  {
    id: "warm_lifestyle",
    name: "Warm Lifestyle",
    nameZh: "自然光生活场景",
    badge: "AI Visual Pick",
    description: "Natural daylight lifestyle setting that helps shoppers visualize real-world use.",
    descriptionZh: "真实自然光生活化场景，大幅提升独立站详情页与社媒点击率。",
    accent: "#10b981",
    promptTemplate:
      "Authentic lifestyle e-commerce product photography. Keep the exact original product unchanged. Place it naturally in a bright, inviting modern sunlit environment matching its category, with warm natural daylight, clean curated background slightly blurred, magazine-quality composition.",
  },
  {
    id: "dark_luxury",
    name: "Dark Luxury Spotlight",
    nameZh: "暗黑质感聚光",
    badge: "Premium Look",
    description: "Dramatic obsidian slate surface with crisp rim lighting for high-ticket items.",
    descriptionZh: "深邃黑曜石台面搭配轮廓光，适合高客单价数码、运动、轻奢单品。",
    accent: "#6366f1",
    promptTemplate:
      "Dramatic luxury commercial product photography. Keep the exact original product completely unchanged. Place it on a matte dark charcoal slate surface with precision studio rim lighting, subtle reflective glow, moody obsidian background, flagship brand campaign quality.",
  },
  {
    id: "transparent_cutout",
    name: "Transparent Cutout PNG",
    nameZh: "透明底高清抠图",
    badge: "Transparent PNG",
    description: "Clean isolated product on a transparent background ready for ads & banners.",
    descriptionZh: "输出原生透明背景高清 PNG，方便直接用于广告图、海报与多平台复用。",
    accent: "#f59e0b",
    transparent: true,
    promptTemplate:
      "Isolated e-commerce product cutout on a completely transparent background. Keep the exact original product unchanged with crisp clean edges, balanced studio lighting, no background objects, commercial catalog quality.",
  },
];

async function fetchImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "image/jpeg";
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${contentType};base64,${buf.toString("base64")}`;
  } catch (err) {
    console.error("Failed to fetch source image as base64:", err);
    return null;
  }
}

export interface DynamicVisualConcept {
  id: string;
  title: string;
  benchmarkRef: string;
  whyItConverts: string;
  prompt: string;
}

export interface CategoryVisualPlan {
  benchmarkInsight: string;
  concepts: DynamicVisualConcept[];
}

/**
 * 分析同类目头部店铺的视觉拍摄风格，为当前商品动态生成 3 套专属高转化拍摄方案
 */
export async function suggestCategoryVisualConcepts(params: {
  productTitle: string;
  productType?: string;
  price?: string;
  description?: string;
}): Promise<CategoryVisualPlan> {
  const openrouterKey = process.env.OPENROUTER_API_KEY;
  const fallbackKey = process.env.LLM_API_KEY;

  const apiKey = openrouterKey || fallbackKey;
  const baseUrl = openrouterKey
    ? "https://openrouter.ai/api/v1"
    : (process.env.LLM_API_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = openrouterKey
    ? process.env.OPENROUTER_PERPLEXITY_MODEL || "perplexity/sonar"
    : process.env.LLM_MODEL || "gpt-4o-mini";

  const fallbackPlan: CategoryVisualPlan = {
    benchmarkInsight: `Top-ranking stores selling "${params.productType || params.productTitle}" pair crisp studio hero shots with authentic real-world action scenes that highlight texture, scale, and use environment.`,
    concepts: [
      {
        id: "cat_hero",
        title: "Category Leader Editorial Hero",
        benchmarkRef: "Top DTC Brand Style",
        whyItConverts: "Clean directional lighting + subtle category-matched backdrop boosts CTR in Google Shopping & AI cards.",
        prompt: `Commercial flagship e-commerce hero photography for ${params.productTitle}. Keep the exact original product completely unchanged in shape, color, texture, and branding. Place it in a clean, category-authentic editorial studio setting with crisp directional lighting and natural depth of field.`,
      },
      {
        id: "cat_action",
        title: "Real-World Usage Scene",
        benchmarkRef: "High-Converting Lifestyle Ad",
        whyItConverts: "Helps shoppers instantly picture using the product in its natural environment.",
        prompt: `Authentic high-conversion lifestyle product photography for ${params.productTitle}. Keep the exact original product unchanged. Place it naturally in its real-world outdoor or indoor usage environment with crisp natural daylight, realistic shadows, and magazine-grade composition.`,
      },
      {
        id: "cat_detail",
        title: "Premium Texture & Craft Showcase",
        benchmarkRef: "Flagship PDP Gallery",
        whyItConverts: "Highlights build quality and justifies premium pricing.",
        prompt: `Luxury commercial product photography for ${params.productTitle}. Keep the exact original product completely unchanged. Dramatic architectural lighting highlighting material craftsmanship on a matching tactile surface, ultra-sharp 2K catalog quality.`,
      },
    ],
  };

  if (!apiKey) return fallbackPlan;

  const prompt = `You are a top e-commerce Creative Director & Visual Search SEO strategist.
Analyze how top-ranking Shopify / DTC brands in this exact product category shoot their highest-converting product photos:
- Product Title: ${params.productTitle}
- Category: ${params.productType || "General E-commerce"}
- Price: ${params.price || "N/A"}
- Description: ${(params.description || "").slice(0, 600)}

Return ONLY valid JSON (no markdown fences) with:
{
  "benchmarkInsight": "1-2 concise sentences summarizing how top-ranking brands in this exact niche photograph their products to win clicks in Google Shopping & AI Search.",
  "concepts": [
    {
      "id": "concept_1",
      "title": "Short catchy concept name (3-5 words)",
      "benchmarkRef": "Inspired by [2-3 top real brands in this niche]",
      "whyItConverts": "1 concise sentence on why this style improves visual search & conversion",
      "prompt": "Detailed English commercial photography prompt for Seedream image editing. MUST start with: Keep the exact original product completely unchanged in shape, color, logo, and proportions. Describe the exact category-authentic background, props, lighting, angle, and mood. No text overlays, no watermarks."
    }
  ]
}
Provide exactly 3 distinct, non-generic concepts tailored specifically to this product category.`;

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Return strict JSON only. No markdown fences." },
          { role: "user", content: prompt },
        ],
      }),
    });
    if (!res.ok) return fallbackPlan;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = (data.choices?.[0]?.message?.content || "{}")
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
    const parsed = JSON.parse(raw) as Partial<CategoryVisualPlan>;
    if (Array.isArray(parsed.concepts) && parsed.concepts.length > 0) {
      return {
        benchmarkInsight: String(parsed.benchmarkInsight || fallbackPlan.benchmarkInsight),
        concepts: parsed.concepts.slice(0, 3).map((c, idx) => ({
          id: String(c.id || `concept_${idx + 1}`),
          title: String(c.title || `Custom Concept ${idx + 1}`),
          benchmarkRef: String(c.benchmarkRef || "Category Leader Style"),
          whyItConverts: String(c.whyItConverts || ""),
          prompt: String(c.prompt || ""),
        })),
      };
    }
    return fallbackPlan;
  } catch (err) {
    console.error("suggestCategoryVisualConcepts failed:", err);
    return fallbackPlan;
  }
}

export async function generateTemplateProductImage(params: {
  sourceImageUrl?: string;
  productTitle: string;
  productType?: string;
  templateId: string;
  customPrompt?: string;
  customNote?: string;
}): Promise<{ imageUrl: string; size: string; model: string }> {
  const apiKey = process.env.ARK_API_KEY;
  const model = process.env.ARK_IMAGE_MODEL || "doubao-seedream-5-5-261028";

  if (!apiKey) {
    throw new Error(
      "Missing ARK_API_KEY environment variable on server. Please configure ARK_API_KEY in Cloud Run."
    );
  }

  const template =
    IMAGE_TEMPLATES.find((t) => t.id === params.templateId) || IMAGE_TEMPLATES[0];

  const extra = params.customNote?.trim()
    ? ` Additional merchant preference: ${params.customNote.trim()}.`
    : "";

  const basePrompt = params.customPrompt?.trim()
    ? params.customPrompt.trim()
    : template.promptTemplate;

  const prompt = `${basePrompt} Product: "${params.productTitle}"${
    params.productType ? ` (${params.productType})` : ""
  }.${extra} No text overlays, no watermarks.`;

  const body: Record<string, unknown> = {
    model,
    prompt,
    size: "2K",
    response_format: "url",
    output_format: "png",
    stream: false,
    watermark: false,
  };

  if (template.transparent) {
    body.background = "transparent";
  }

  // 先由 Cloud Run 拉取 Shopify 商品原图转 Base64，避免国内 API 跨境拉取 Shopify CDN 超时
  if (params.sourceImageUrl) {
    const dataUrl = await fetchImageAsDataUrl(params.sourceImageUrl);
    if (dataUrl) {
      body.image = dataUrl;
    }
  }

  const res = await fetch(
    "https://ark.cn-beijing.volces.com/api/v3/images/generations",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    }
  );

  const json = (await res.json()) as {
    data?: Array<{ url?: string; size?: string }>;
    error?: { message?: string; code?: string };
  };

  if (!res.ok || !json.data?.[0]?.url) {
    throw new Error(
      json.error?.message || `Seedream API error (HTTP ${res.status})`
    );
  }

  return {
    imageUrl: json.data[0].url,
    size: json.data[0].size || "2K",
    model,
  };
}
