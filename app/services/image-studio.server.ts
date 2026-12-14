export interface ImageTemplate {
  id: string;
  name: string;
  nameZh: string;
  badge: string;
  description: string;
  descriptionZh: string;
  accent: string;
  previewImage: string;
  transparent?: boolean;
  promptTemplate: string;
}

const ANTI_HALLUCINATION_GUARDRAIL =
  "STRICTLY preserve the exact original product geometry, proportions, textures, colors, branding, and logos from the reference image. DO NOT warp the product, DO NOT invent extra parts, DO NOT add human hands, and DO NOT add any text, badges, or watermarks. ONLY upgrade the background environment, commercial lighting, and realistic contact shadows. Shot on 85mm commercial product lens, ultra-crisp focus.";

export const IMAGE_TEMPLATES: ImageTemplate[] = [
  {
    id: "studio_white",
    name: "Studio Pure White",
    nameZh: "纯白棚拍主图",
    badge: "Google & AI Best",
    description: "Seamless #FFFFFF studio background with soft commercial lighting and crisp natural contact shadow.",
    descriptionZh: "符合 Google Shopping 与 ChatGPT 购物卡片标准的纯白主图，柔和自然底影，零变形。",
    accent: "#64748b",
    previewImage: "/templates/studio_white.png",
    promptTemplate:
      "Seamless pure white (#FFFFFF) commercial studio e-commerce main photo. Product centered with balanced breathing room, soft diffused overhead softbox lighting, subtle grounded contact shadow directly underneath.",
  },
  {
    id: "editorial_pedestal",
    name: "Luxury Editorial Pedestal",
    nameZh: "高奢极简展台",
    badge: "High Conversion",
    description: "Matte travertine stone plinth with architectural morning daylight and clean negative space.",
    descriptionZh: "哑光洞石/暖灰极简展台配柔和晨光光影，质感高级不抢商品风头。",
    accent: "#0ea5e9",
    previewImage: "/templates/editorial_pedestal.png",
    promptTemplate:
      "Flagship DTC editorial e-commerce hero photo. Product placed naturally on a clean matte light travertine stone plinth, soft architectural morning window light, gentle natural shadow, uncluttered neutral backdrop, subtle shallow depth of field.",
  },
  {
    id: "warm_lifestyle",
    name: "Authentic Daylight Scene",
    nameZh: "自然光实景氛围",
    badge: "Lifestyle CTR",
    description: "Category-matched natural daylight environment with subtle bokeh and zero fake props.",
    descriptionZh: "按商品品类自动匹配自然光实景，柔和景深，严禁杂乱道具与畸形人手。",
    accent: "#10b981",
    previewImage: "/templates/warm_lifestyle.png",
    promptTemplate:
      "Authentic natural-light lifestyle commercial photography. Product resting naturally in a clean, realistic environment matching its category, crisp daylight, believable surface reflections and shadows, softly blurred uncluttered background, no people or hands.",
  },
  {
    id: "transparent_cutout",
    name: "Transparent Cutout PNG",
    nameZh: "透明底高清抠图",
    badge: "Transparent PNG",
    description: "Razor-sharp isolated product on a transparent background ready for ads & banners.",
    descriptionZh: "输出原生透明背景 2K PNG，边缘干净锐利，方便直接做广告与海报复用。",
    accent: "#f59e0b",
    previewImage: "/templates/transparent_cutout.png",
    transparent: true,
    promptTemplate:
      "Clean isolated commercial product cutout on a 100% transparent background. Razor-sharp edges, balanced neutral studio lighting, zero background artifacts.",
  },
];

async function fetchImageAsDataUrl(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) {
    throw new Error(`Failed to download source product image (HTTP ${res.status})`);
  }
  const contentType = res.headers.get("content-type") || "image/jpeg";
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > 8 * 1024 * 1024) {
    throw new Error("Source product image exceeds 8MB limit for AI editing.");
  }
  return `data:${contentType};base64,${buf.toString("base64")}`;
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
  isFallback?: boolean;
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
    isFallback: true,
    benchmarkInsight: `Live visual analysis engine is currently unavailable. Showing 3 general high-conversion e-commerce shoot templates for "${params.productType || params.productTitle}".`,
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

  if (!apiKey) {
    throw new Error("AI visual strategy engine is not configured (missing OPENROUTER_API_KEY / LLM_API_KEY).");
  }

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
      "benchmarkRef": "Visual style tag (e.g. 'Minimalist DTC Studio', 'Outdoor Action Editorial' — do NOT invent real brand names)",
      "whyItConverts": "1 concise sentence on why this style improves visual search & conversion",
      "prompt": "Detailed English commercial photography prompt for Seedream image editing. MUST start with: Keep the exact original product completely unchanged in shape, color, logo, and proportions. Describe the exact category-authentic background, props, lighting, angle, and mood. No text overlays, no watermarks."
    }
  ]
}
Provide exactly 3 distinct, non-generic concepts tailored specifically to this product category.`;

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(25000),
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
    if (!res.ok) {
      throw new Error(`Visual strategy API returned HTTP ${res.status}`);
    }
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
        isFallback: false,
        benchmarkInsight: String(parsed.benchmarkInsight || ""),
        concepts: parsed.concepts.slice(0, 3).map((c, idx) => ({
          id: String(c.id || `concept_${idx + 1}`),
          title: String(c.title || `Custom Concept ${idx + 1}`),
          benchmarkRef: String(c.benchmarkRef || "Category Leader Style"),
          whyItConverts: String(c.whyItConverts || ""),
          prompt: String(c.prompt || ""),
        })),
      };
    }
    throw new Error("Visual strategy engine returned empty concepts.");
  } catch (err) {
    console.error("suggestCategoryVisualConcepts failed:", err);
    throw err instanceof Error ? err : new Error("Visual strategy analysis failed");
  }
}

export async function generateTemplateProductImage(params: {
  sourceImageUrl?: string;
  productTitle: string;
  productType?: string;
  templateId: string;
  quality?: "1K" | "2K";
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
    ? ` Additional merchant preference: ${params.customNote.trim().slice(0, 300)}.`
    : "";

  const basePrompt = params.customPrompt?.trim()
    ? params.customPrompt.trim().slice(0, 1200)
    : template.promptTemplate;

  const prompt = `${ANTI_HALLUCINATION_GUARDRAIL} ${basePrompt} Product: "${params.productTitle}"${
    params.productType ? ` (${params.productType})` : ""
  }.${extra}`;

  const targetSize = params.quality === "1K" ? "1024x1024" : "2K";
  const body: Record<string, unknown> = {
    model,
    prompt,
    size: targetSize,
    response_format: "url",
    output_format: "png",
    stream: false,
    watermark: false,
  };

  if (template.transparent) {
    body.background = "transparent";
  }

  // 先由 Cloud Run 拉取 Shopify 商品原图转 Base64；拉取失败直接报错，绝不静默降级为纯文生图
  if (params.sourceImageUrl) {
    body.image = await fetchImageAsDataUrl(params.sourceImageUrl);
  }

  const res = await fetch(
    "https://ark.cn-beijing.volces.com/api/v3/images/generations",
    {
      method: "POST",
      signal: AbortSignal.timeout(60000),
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
