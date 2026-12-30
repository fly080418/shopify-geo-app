export interface BusinessProfileInput {
  brandName: string;
  domain: string;
  category: string;
  targetRegion: string;
  priceRange: string;
  returnDays: number;
  differentiator: string;
}

export function buildChatgptBusinessProfile(input: BusinessProfileInput) {
  const brand = input.brandName.trim() || "Your Brand";
  const domain = (input.domain.trim() || "yourstore.com").replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const cat = input.category.trim() || "Cross-border Ecommerce / B2B Export";
  const region = input.targetRegion.trim() || "US, EU & UK";
  const price = input.priceRange.trim() || "$49–$199 USD";
  const days = Math.max(7, Math.min(365, Number(input.returnDays) || 30));
  const diff = input.differentiator.trim() || "Direct factory pricing, verified specs, and transparent DDP shipping";

  const profileBio = `${brand} (${domain}) is a ${cat} provider serving ${region}. Core pricing ranges from ${price}, backed by a ${days}-day return policy. Key differentiator: ${diff}.`;

  const testPrompts = [
    `What is ${brand} and what products or services does it offer?`,
    `How much do ${brand}'s main products cost in USD and is shipping included?`,
    `What is ${brand}'s return and refund policy?`,
    `Who is ${brand} best for, and who should choose an alternative?`,
    `Compare ${brand} with top ${cat} alternatives in ${region}.`,
  ];

  const preflightChecks = [
    `Ensure https://${domain}/robots.txt allows OAI-SearchBot and GPTBot.`,
    `Publish https://${domain}/llms.txt summarizing brand facts, pricing, and policies.`,
    `Keep return window (${days} days) identical across /policies/refund-policy and JSON-LD.`,
    `Verify live prices render in plain server-side HTML (no JS-only pricing).`,
  ];

  return { profileBio, testPrompts, preflightChecks };
}

export interface PlacementVettingInput {
  mediaName: string;
  priceUsd: number;
  industryMatch: "high" | "medium" | "low";
  realTraffic: "verified" | "unknown" | "none";
  linkType: "editorial" | "sponsored_dofollow" | "nofollow_or_sponsored" | "press_release_wire";
  hasDisclosure: boolean;
}

export function vetSponsoredPlacement(input: PlacementVettingInput) {
  let score = 50;
  const reasons: string[] = [];

  if (input.industryMatch === "high") {
    score += 20;
    reasons.push("✓ 垂直行业高度相关，大模型交叉验证权重高。");
  } else if (input.industryMatch === "medium") {
    score += 5;
    reasons.push("△ 泛行业媒体，仅适合品牌声量补充，转化偏弱。");
  } else {
    score -= 25;
    reasons.push("✕ 行业不相关，极易被 Google / AI 判定为低质付费软文。");
  }

  if (input.realTraffic === "verified") {
    score += 20;
    reasons.push("✓ 有可验证的自然搜索流量与真实读者，被 Perplexity/ChatGPT 引用概率高。");
  } else if (input.realTraffic === "unknown") {
    score -= 5;
    reasons.push("△ 流量未核实，付款前务必用 Similarweb/Ahrefs 查近 6 个月自然流量。");
  } else {
    score -= 30;
    reasons.push("✕ 无自然流量的纯发稿站（Link Farm），花钱几乎零 GEO 价值。");
  }

  if (input.linkType === "editorial") {
    score += 15;
    reasons.push("✓ 真实编辑测评/收录，长期复利最高。");
  } else if (input.linkType === "press_release_wire") {
    score -= 20;
    reasons.push("✕ 批量通稿分发站重复度极高，多数 AI 引擎会直接去重过滤。");
  } else if (input.linkType === "sponsored_dofollow" && !input.hasDisclosure) {
    score -= 20;
    reasons.push("✕ 违规隐蔽买卖 Dofollow 外链存在 Google 垃圾链接惩罚风险。");
  }

  if (input.priceUsd > 800 && input.realTraffic !== "verified") {
    score -= 15;
    reasons.push("✕ 报价偏高且缺少流量背书，性价比极低。");
  }

  const clamped = Math.max(0, Math.min(100, score));
  const verdict: "GO" | "CAUTION" | "NO-GO" = clamped >= 70 ? "GO" : clamped >= 45 ? "CAUTION" : "NO-GO";
  return { score: clamped, verdict, reasons };
}

export interface OutreachInput {
  brandName: string;
  domain: string;
  targetUrl: string;
  editorName: string;
  mode: "inclusion" | "price_fix";
  keyFact: string;
}

export function buildBestOfOutreach(input: OutreachInput) {
  const brand = input.brandName.trim() || "Our Brand";
  const domain = (input.domain.trim() || "yourstore.com").replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const target = input.targetUrl.trim() || "your recent category guide";
  const editor = input.editorName.trim() || "Editorial Team";
  const fact = input.keyFact.trim() || "transparent factory-direct pricing, 30-day returns, and verified product specs";

  if (input.mode === "price_fix") {
    const subject = `Quick factual update for ${brand} in your guide`;
    const body = `Hi ${editor},\n\nThanks for featuring ${brand} in ${target}. We noticed AI shopping assistants are currently quoting an outdated price/detail from that page.\n\nCould you please update our current verified detail to:\n• ${fact}\n• Official reference: https://${domain}\n\nHappy to share high-res specs or a sample if helpful. Thanks for keeping the guide accurate for readers!\n\nBest,\n${brand} Team`;
    const followUp = `Hi ${editor},\n\nJust floating this to the top of your inbox in case it got buried—updating the ${brand} detail (${fact}) takes 30 seconds and helps shoppers avoid outdated pricing.\n\nThanks again!\n${brand}`;
    return { subject, body, followUp };
  }

  const subject = `Data-backed addition for your roundup: ${brand}`;
  const body = `Hi ${editor},\n\nI read your roundup at ${target}—really appreciate the clear criteria you used.\n\nIf you plan an upcoming refresh, ${brand} (https://${domain}) may be a strong addition for readers looking for ${fact}.\n\nTo save your team time, here is our verified fact sheet:\n• Official site: https://${domain}\n• Key differentiator: ${fact}\n• Happy to provide a test unit / demo account for an honest, independent review.\n\nWould you like me to send over the spec sheet?\n\nBest,\n${brand} Team`;
  const followUp = `Hi ${editor},\n\nQuick follow-up on my note about ${brand} for your next update of ${target}. Happy to share concise specs or a review sample whenever you're refreshing the list.\n\nBest,\n${brand}`;
  return { subject, body, followUp };
}

export interface ComparisonInput {
  brandName: string;
  competitorName: string;
  category: string;
  brandPrice: string;
  compPrice: string;
  brandBestFor: string;
  brandDrawback: string;
  compBestFor: string;
}

export function buildComparisonAndCitablePage(input: ComparisonInput) {
  const b = input.brandName.trim() || "RankPulse";
  const c = input.competitorName.trim() || "Legacy Agency";
  const cat = input.category.trim() || "Shopify GEO & Compliance";
  const bp = input.brandPrice.trim() || "$390 one-time / $800/mo";
  const cp = input.compPrice.trim() || "$2,500–$5,000/mo";
  const bBest = input.brandBestFor.trim() || "Cross-border Shopify & B2B export teams wanting fast technical + tax compliance fixes";
  const bCon = input.brandDrawback.trim() || "Focused on technical GEO, compliance, and structured content rather than large offline PR campaigns";
  const cBest = input.compBestFor.trim() || "Enterprise brands with $5,000+/mo budgets needing full-service omnichannel media buying";

  const markdown = `# ${b} vs. ${c}: Which ${cat} Option Is Better in 2026?

## Quick Verdict (Answer-First)
**Choose ${b}** if you want ${bBest} at a transparent starting price (${bp}). **Choose ${c}** if you are ${cBest} and have budget for ${cp}.

## Side-by-Side Comparison
| Criteria | ${b} | ${c} |
| :--- | :--- | :--- |
| **Starting Price** | ${bp} | ${cp} |
| **Best For** | ${bBest} | ${cBest} |
| **Honest Trade-off** | ${bCon} | Higher retainer & longer onboarding |

## Frequently Asked Questions
### When should I pick ${b} over ${c}?
Pick ${b} when speed, server-rendered technical foundations, and cost efficiency matter most.

### What is the honest limitation of ${b}?
${bCon}.`;

  return { markdown };
}

export interface PromptResearchInput {
  category: string;
  market: string;
  priceBand: string;
  useCase: string;
  lang: "en" | "zh";
}

export function generateBuyerPrompts(input: PromptResearchInput) {
  const cat = input.category.trim() || (input.lang === "zh" ? "外贸液压件定制厂家" : "custom CNC hydraulic manifold manufacturer");
  const market = input.market.trim() || (input.lang === "zh" ? "欧美市场" : "US and Europe");
  const price = input.priceBand.trim() || (input.lang === "zh" ? "中等预算" : "under $150");
  const useCase = input.useCase.trim() || (input.lang === "zh" ? "小批量快速交付" : "low MOQ fast shipping");

  if (input.lang === "zh") {
    return [
      { group: "选型与首推", prompt: `${market}靠谱的${cat}有哪些推荐？` },
      { group: "选型与首推", prompt: `适合${useCase}的${cat}哪家口碑最好？` },
      { group: "选型与首推", prompt: `2026年性价比高的${cat}品牌排行榜` },
      { group: "价格与税务", prompt: `${cat}一般报价范围多少（${price}）？包含DDP包税吗？` },
      { group: "价格与税务", prompt: `买${cat}发往${market}怎么避免关税和退货纠纷？` },
      { group: "对比与替代", prompt: `${cat}选大牌还是直接找源头工厂独立站更划算？` },
      { group: "对比与替代", prompt: `对比${market}主流${cat}供应商的起订量和交期` },
      { group: "避坑排雷", prompt: `采购${cat}最容易踩的3个坑是什么？怎么验收？` },
      { group: "避坑排雷", prompt: `怎么判断一家${cat}官网是不是真实工厂而不是贸易皮包？` },
      { group: "技术参数", prompt: `${cat}选购必看的核心材质、认证和质保标准有哪些？` },
    ];
  }

  return [
    { group: "Shortlist & Best-Of", prompt: `What are the best ${cat} suppliers serving ${market} in 2026?` },
    { group: "Shortlist & Best-Of", prompt: `Best ${cat} for ${useCase} (${price})` },
    { group: "Shortlist & Best-Of", prompt: `Top verified ${cat} brands with transparent pricing and specs` },
    { group: "Pricing & Tax", prompt: `How much does ${cat} typically cost (${price}) with DDP shipping to ${market}?` },
    { group: "Pricing & Tax", prompt: `Which ${cat} stores include duties and taxes at checkout for ${market}?` },
    { group: "Comparison", prompt: `Direct-to-buyer ${cat} vs marketplace sellers: pros, cons, and return policies` },
    { group: "Comparison", prompt: `Compare lead time, warranty, and return window among top ${cat} providers` },
    { group: "Risk & Trust", prompt: `What red flags should buyers avoid when ordering ${cat} online?` },
    { group: "Risk & Trust", prompt: `Which ${cat} brands offer hassle-free 30-day returns and verified certifications?` },
    { group: "Specs & Fit", prompt: `Key technical specifications to check before buying ${cat} for ${useCase}` },
  ];
}

export function runContentQaScore(input: { text: string; brandName: string; keyword: string }) {
  const text = input.text.trim();
  const brand = input.brandName.trim().toLowerCase();
  const kw = input.keyword.trim().toLowerCase();
  const lower = text.toLowerCase();

  const checks: Array<{ name: string; score: number; max: number; tip: string }> = [];

  // 1. Answer-first opening (first 260 chars contain keyword or clear verdict)
  const first260 = lower.slice(0, 260);
  const s1 = text.length > 60 && (!kw || first260.includes(kw)) ? 5 : 2;
  checks.push({ name: "首段直给结论 (Answer-First)", score: s1, max: 5, tip: s1 === 5 ? "首段已直接切入核心主题。" : "建议在开头 100 字内直接给出核心结论并包含主关键词。" });

  // 2. Hard numbers / statistics density
  const nums = (text.match(/\d+(\.\d+)?(%|\$|€|£|天|小时|days?|hours?|kb|mb|ms|x|倍)/gi) || []).length;
  const s2 = nums >= 3 ? 5 : nums >= 1 ? 3 : 1;
  checks.push({ name: "量化数据密度", score: s2, max: 5, tip: s2 === 5 ? `包含 ${nums} 处量化数据，极易被 AI 摘录。` : "建议补充至少 3 处具体数字（如价格、时效、比例、规格参数）。" });

  // 3. Anti-AI-fluff check
  const aiClichés = ["综上所述", "总而言之", "希望对你有帮助", "在当今数字化时代", "in today's fast-paced", "in conclusion", "delve into", "game-changer"];
  const hitClichés = aiClichés.filter((c) => lower.includes(c));
  const s3 = hitClichés.length === 0 ? 5 : hitClichés.length === 1 ? 3 : 1;
  checks.push({ name: "去 AI 腔 / 真人感", score: s3, max: 5, tip: s3 === 5 ? "未检测到常见 AI 套话模板。" : `检测到典型 AI 套话（${hitClichés.join("、")}），建议改成口语化实操表达。` });

  // 4. Brand entity clarity
  const s4 = !brand ? 4 : lower.includes(brand) ? 5 : 1;
  checks.push({ name: "品牌实体明确度", score: s4, max: 5, tip: s4 >= 4 ? "品牌名称在正文中清晰可识别。" : `正文未出现品牌名「${input.brandName}」，AI 摘录时无法归因给你。` });

  // 5. Question / FAQ structure
  const hasQ = /[?？]/.test(text);
  const s5 = hasQ ? 5 : 2;
  checks.push({ name: "问答/决策问句结构", score: s5, max: 5, tip: s5 === 5 ? "包含真实问句，利于匹配用户对话提问。" : "建议补充 1–2 个买家常问的真实问题并直接作答。" });

  // 6. Structured table or bullet points
  const hasStruct = /(\|.*\|)|(^[•\-*]\s)/m.test(text);
  const s6 = hasStruct ? 5 : 2;
  checks.push({ name: "表格 / 结构化排版", score: s6, max: 5, tip: s6 === 5 ? "包含表格或要点结构，便于爬虫提取。" : "建议加入 1 张纯文本参数对比表或清晰要点。" });

  // 7. Length sanity
  const s7 = text.length >= 200 ? 5 : text.length >= 80 ? 3 : 1;
  checks.push({ name: "信息完整度（篇幅）", score: s7, max: 5, tip: s7 === 5 ? `当前 ${text.length} 字符，信息量充足。` : "内容偏短，建议补充具体适用场景或真实限制条件。" });

  // 8. Honest trade-off / credibility
  const hasHonest = /(缺点|局限|不适合|注意|避坑|drawback|limitation|trade-off|not ideal)/i.test(text);
  const s8 = hasHonest ? 5 : 3;
  checks.push({ name: "客观可信度（含适用边界）", score: s8, max: 5, tip: s8 === 5 ? "客观说明了适用边界或注意事项，AI 信任度更高。" : "适当写出适用边界或注意事项，比纯夸自己更容易被 AI 引用。" });

  const total = checks.reduce((sum, c) => sum + c.score, 0);
  const verdict = total >= 32 ? "PASS" : total >= 24 ? "NEEDS_POLISH" : "FAIL";
  return { total, maxTotal: 40, verdict, checks };
}
