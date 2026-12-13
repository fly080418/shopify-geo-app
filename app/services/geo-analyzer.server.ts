export interface ShopifyProductInput {
  id: string;
  title: string;
  handle: string;
  description: string;
  vendor: string;
  productType: string;
  tags: string[];
  price: string;
  currencyCode: string;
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

  // 1. 标题与基础信息清晰度 (20分)
  if (product.title.trim().length >= 15) {
    score += 20;
  } else {
    score += 8;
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

  // 4. 是否已生成并注入 GEO 结构化 Schema + FAQ (30分)
  if (product.hasGeoMetafield) {
    score += 30;
  } else {
    issues.push("Missing AI-optimized JSON-LD Schema & FAQ block");
  }

  // 5. 图片视觉检索 Alt-Text 检查
  if (product.imageUrl && (!product.imageAltText || product.imageAltText.trim().length < 10)) {
    issues.push("Missing AI-searchable product image alt text");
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
      offers: {
        "@type": "Offer",
        url: productUrl,
        priceCurrency: product.currencyCode || "USD",
        price: product.price || "0.00",
        itemCondition: "https://schema.org/NewCondition",
        availability: "https://schema.org/InStock",
      },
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
