export interface ShopifyProductInput {
  id: string;
  title: string;
  handle: string;
  description: string;
  vendor: string;
  productType: string;
  tags: string[];
  price: string;
  maxPrice?: string;
  currencyCode: string;
  sku?: string;
  /** Structured product spec facts (from Shopify product options / metafields). */
  material?: string;
  size?: string;
  color?: string;
  inStock?: boolean;
  variantCount?: number;
  imageUrl?: string;
  imageId?: string;
  imageAltText?: string;
  hasGeoMetafield: boolean;
}

export interface GeoAuditResult {
  score: number;
  issues: string[];
}

/**
 * 计算单个商品的 AI 搜索可见度 (GEO) 分数 (0-100)
 */
export function auditProductGeo(product: ShopifyProductInput): GeoAuditResult {
  let score = 0;
  const issues: string[] = [];

  // 1. 标题与基础信息清晰度 (15分)
  if (product.title.trim().length >= 15) {
    score += 15;
  } else {
    score += 6;
    issues.push("Product title is too short for AI shopping context");
  }

  // 2. 描述长度与结构化信息 (30分)
  const descLen = (product.description || "").trim().length;
  if (descLen >= 200) {
    score += 30;
  } else if (descLen >= 80) {
    score += 15;
    issues.push("Description lacks detailed specs/use-cases for LLMs");
  } else {
    issues.push("Description is missing or too thin for AI retrieval");
  }

  // 3. 品牌/分类/标签元数据完整性 (20分)
  let metaScore = 0;
  if (product.vendor) metaScore += 7;
  else issues.push("Missing vendor/brand attribute");

  if (product.productType) metaScore += 7;
  else issues.push("Missing product type/category");

  if (product.tags.length >= 2) metaScore += 6;
  else issues.push("Add at least 2 semantic tags for AI categorization");
  score += metaScore;

  // 4. 图片与视觉检索 Alt-Text (15分)
  if (product.imageUrl) {
    score += 7;
    if (product.imageAltText && product.imageAltText.trim().length >= 10) {
      score += 8;
    } else {
      issues.push("Missing AI-searchable product image alt text");
    }
  } else {
    issues.push("Missing product featured image");
  }

  // 5. 有效定价信号 (10分)
  if (parseFloat(product.price || "0") > 0) {
    score += 10;
  } else {
    issues.push("Missing valid product price");
  }

  // 6. 已注入 GEO JSON-LD Schema (10分，不再占 30 分避免自我循环)
  if (product.hasGeoMetafield) {
    score += 10;
  } else {
    issues.push("Missing AI-optimized JSON-LD Schema & FAQ block");
  }

  return {
    score: Math.min(100, score),
    issues,
  };
}

/**
 * 构建符合 Google / ChatGPT / Perplexity 规范的 Product + FAQPage JSON-LD
 */
export function buildProductJsonLd(params: {
  shopDomain: string;
  product: ShopifyProductInput;
  aiSummary: string;
  imageAltText?: string;
  faqs: Array<{ question: string; answer: string }>;
}): string {
  const { shopDomain, product, aiSummary, imageAltText, faqs } = params;
  const productUrl = `https://${shopDomain}/products/${product.handle}`;
  const altCaption =
    (imageAltText || product.imageAltText || "").trim() ||
    `${product.title} — ${product.productType || "product"} by ${product.vendor || shopDomain}`;

  const graph: Record<string, unknown>[] = [
    {
      "@type": "Product",
      name: product.title,
      description: aiSummary || product.description,
      url: productUrl,
      ...(product.sku ? { sku: product.sku } : {}),
      ...(product.material ? { material: product.material } : {}),
      ...(product.size ? { size: product.size } : {}),
      ...(product.color ? { color: product.color } : {}),
      ...(product.imageUrl
        ? {
            image: [
              {
                "@type": "ImageObject",
                url: product.imageUrl,
                contentUrl: product.imageUrl,
                name: product.title,
                caption: altCaption,
                description: altCaption,
              },
            ],
          }
        : {}),
      brand: {
        "@type": "Brand",
        name: product.vendor || shopDomain,
      },
      category: product.productType || "General",
      offers: (() => {
        const availability =
          product.inStock === false
            ? "https://schema.org/OutOfStock"
            : "https://schema.org/InStock";
        const minP = parseFloat(product.price || "0");
        const maxP = parseFloat(product.maxPrice || product.price || "0");
        if (!Number.isNaN(maxP) && maxP > minP + 0.001) {
          return {
            "@type": "AggregateOffer",
            url: productUrl,
            priceCurrency: product.currencyCode || "USD",
            lowPrice: product.price || "0.00",
            highPrice: product.maxPrice,
            offerCount: product.variantCount || 2,
          };
        }
        return {
          "@type": "Offer",
          url: productUrl,
          priceCurrency: product.currencyCode || "USD",
          price: product.price || "0.00",
          itemCondition: "https://schema.org/NewCondition",
          availability,
        };
      })(),
    },
  ];

  const validFaqs = faqs.filter(
    (item) => item.question.trim() && item.answer.trim()
  );

  if (validFaqs.length > 0) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: validFaqs.map((item) => ({
        "@type": "Question",
        name: item.question.trim(),
        acceptedAnswer: {
          "@type": "Answer",
          text: item.answer.trim(),
        },
      })),
    });
  }

  return JSON.stringify(
    {
      "@context": "https://schema.org",
      "@graph": graph,
    },
    null,
    2
  );
}

/**
 * 生成标准 llms.txt 内容
 */
export function buildLlmsTxt(params: {
  shopDomain: string;
  brandSummary: string;
  shippingPolicyText: string;
  returnPolicyText: string;
  collections?: Array<{ title: string; handle: string }>;
  products: Array<{
    title: string;
    handle: string;
    aiSummary: string;
    faqs?: Array<{ question: string; answer: string }>;
  }>;
  full?: boolean;
}): string {
  const {
    shopDomain,
    brandSummary,
    shippingPolicyText,
    returnPolicyText,
    collections = [],
    products,
    full = false,
  } = params;

  const lines: string[] = [
    `# ${shopDomain}${full ? " (Full AI Knowledge Base)" : ""}`,
    "",
    `> ${brandSummary || `Official online store for ${shopDomain}.`}`,
    "",
    "## Store Policies",
    `- Shipping: ${shippingPolicyText || "Standard & express shipping available at checkout."}`,
    `- Returns: ${returnPolicyText || "Please refer to our refund policy page for return eligibility."}`,
    "",
  ];

  if (collections.length > 0) {
    lines.push("## Collections");
    for (const c of collections.slice(0, 30)) {
      lines.push(
        `- [${c.title}](https://${shopDomain}/collections/${c.handle})`
      );
    }
    lines.push("");
  }

  lines.push("## Featured Products");

  for (const p of products.slice(0, 100)) {
    const summary = (p.aiSummary || "High quality product available online.")
      .replace(/\s+/g, " ")
      .slice(0, full ? 500 : 180);
    lines.push(
      `- [${p.title}](https://${shopDomain}/products/${p.handle}): ${summary}`
    );
    if (full && p.faqs && p.faqs.length > 0) {
      for (const faq of p.faqs) {
        lines.push(`  - Q: ${faq.question}`);
        lines.push(`    A: ${faq.answer}`);
      }
    }
  }

  return lines.join("\n");
}
