import prisma from "../db.server";
import { checkLiveAiRank, type CitationEngine } from "./llm-optimizer.server";
import { sendTransactionalEmail } from "./mailer.server";
import { runAll52Skills, type SkillExecutionItem } from "./skills-52-runner.server";

/**
 * RankPulse Growth OS — 内部全自动闭环引擎（服务端）
 * 包含：
 * 1. 引擎 1：全自动真实抓包检测 + 0-100 评分 + P0/P1/P2 问题队列 + 买家提问词
 * 2. 引擎 2：自动修复补丁（robots.txt / llms.txt / JSON-LD / 对比页 / ChatGPT 档案）+ 40 分 QA 门禁
 * 3. 引擎 3：自媒体 6 平台强真人感文案 + Best-Of 外联邮件 + 发稿防割审核单
 * 4. 引擎 4：全渠道广告投流测款包 + UTM 追踪链接 + 历史基线对比运维监控
 * 5. 自动执行器：真实发信（Resend）、真实触发 Webhook（社媒发布/CI部署）、自动告警邮件与 CSV 导出
 */

export interface GrowthOsIssue {
  priority: "P0" | "P1" | "P2";
  code: string;
  detail: string;
}

export interface GrowthOsAuditResult {
  checkedAt: string;
  domain: string;
  baseUrl: string;
  brand: string;
  category: string;
  market: string;
  score: number;
  metrics: {
    homeStatus: number;
    htmlBytes: number;
    htmlKb: number;
    jsonLdBlocks: number;
    schemaTypes: string[];
    hasReturnSchema: boolean;
    hasShippingSchema: boolean;
    hasCanonical: boolean;
    hasHreflang: boolean;
    robotsOk: boolean;
    robotsBlocksAi: boolean;
    llmsOk: boolean;
    sitemapOk: boolean;
  };
  issues: GrowthOsIssue[];
  buyerPrompts: string[];
}

export interface GrowthOsQaCheck {
  name: string;
  score: number;
  max: number;
}

export interface GrowthOsOptimizeResult {
  robotsTxt: string;
  llmsTxt: string;
  policyJsonLd: string;
  comparisonPageMd: string;
  chatgptProfileMd: string;
  qaReport: {
    total: number;
    maxTotal: number;
    verdict: "PASS" | "NEEDS_POLISH";
    checks: GrowthOsQaCheck[];
  };
}

export interface SocialScheduleRow {
  week: string;
  platform: string;
  angleId: string;
  angleType: string;
  utmUrl: string;
  ruleNote: string;
  postPreview: string;
}

export interface GrowthOsSocialResult {
  mode: "global" | "cn";
  xThread: string;
  linkedInPost: string;
  youtubeShort: string;
  wechatArticle: string;
  toutiaoPost: string;
  xiaohongshuPost: string;
  douyinScript: string;
  zhihuAnswer: string;
  bestOfOutreach: string;
  paidEvalChecklist: string;
  schedulePlan: SocialScheduleRow[];
  socialScheduleCsv: string;
}

export interface AiCitationCheckRow {
  query: string;
  engine: string;
  mentioned: boolean;
  rank: number | null;
  citationsCount: number;
  error?: string;
}

export interface GrowthOsMonitorSnapshot {
  timestamp: string;
  score: number;
  homeStatus: number;
  robotsAiAllowed: boolean;
  hasLlmsTxt: boolean;
  jsonLdBlocks: number;
  hasReturnOrShippingSchema: boolean;
  issueCount: number;
  aiMentionRate?: number;
  aiChecks?: AiCitationCheckRow[];
}

export interface GrowthOsAdsMonitorResult {
  utmLinks: Record<string, string>;
  adsPackMd: string;
  monitor: {
    domain: string;
    runCount: number;
    previousScore: number | null;
    currentScore: number;
    deltaScore: number;
    alerts: string[];
    history: GrowthOsMonitorSnapshot[];
  };
}

export interface AutoPilotStepLog {
  step: string;
  status: "EXECUTED" | "SENT" | "SKIPPED" | "FAILED";
  detail: string;
}

export interface GrowthOsFullRunResult {
  audit: GrowthOsAuditResult;
  optimize: GrowthOsOptimizeResult;
  social: GrowthOsSocialResult;
  adsMonitor: GrowthOsAdsMonitorResult;
  skills52: SkillExecutionItem[];
  googleAdsCsv: string;
  executionLog: AutoPilotStepLog[];
}

export interface MonitorScheduleConfig {
  domain: string;
  brand: string;
  category: string;
  market: string;
  frequency: "off" | "daily" | "weekly";
  alertEmail: string;
  socialWebhookUrl: string;
  deployWebhookUrl: string;
  updatedAt: string;
  nextRunAt: string | null;
}

// 进程内按域名保存最近 20 次运维监控快照（支持同实例持续对比回归）
const monitorHistoryStore = new Map<string, GrowthOsMonitorSnapshot[]>();
const monitorScheduleStore = new Map<string, MonitorScheduleConfig>();

export async function getMonitorHistory(domain: string): Promise<GrowthOsMonitorSnapshot[]> {
  const clean = normalizeDomain(domain);
  try {
    const rows = await prisma.answerSample.findMany({
      where: { shop: `growth-os:history:${clean}` },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    return rows
      .reverse()
      .map((r) => {
        try {
          return JSON.parse(r.answer) as GrowthOsMonitorSnapshot;
        } catch {
          return null;
        }
      })
      .filter((x): x is GrowthOsMonitorSnapshot => Boolean(x));
  } catch {
    return monitorHistoryStore.get(clean) ?? [];
  }
}

export async function listMonitorSchedules(): Promise<MonitorScheduleConfig[]> {
  try {
    const rows = await prisma.answerSample.findMany({
      where: { shop: { startsWith: "growth-os:schedule:" } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const byDomain = new Map<string, MonitorScheduleConfig>();
    for (const r of rows) {
      if (byDomain.has(r.target)) continue;
      if (r.answer === "__DELETED__") {
        byDomain.set(r.target, {
          domain: r.target,
          brand: "",
          category: "",
          market: "",
          frequency: "off",
          alertEmail: "",
          socialWebhookUrl: "",
          deployWebhookUrl: "",
          updatedAt: r.createdAt.toISOString(),
          nextRunAt: null,
        });
        continue;
      }
      try {
        byDomain.set(r.target, JSON.parse(r.answer) as MonitorScheduleConfig);
      } catch {
        // ignore malformed row
      }
    }
    return [...byDomain.values()].filter((c) => c.brand !== "" || c.frequency !== "off");
  } catch {
    return [...monitorScheduleStore.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}

export async function saveMonitorSchedule(input: {
  domain: string;
  brand?: string;
  category?: string;
  market?: string;
  frequency: "off" | "daily" | "weekly";
  alertEmail?: string;
  socialWebhookUrl?: string;
  deployWebhookUrl?: string;
}): Promise<MonitorScheduleConfig> {
  const clean = normalizeDomain(input.domain);
  if (!clean || !clean.includes(".")) {
    throw new Error("请输入有效域名，例如 example.com");
  }
  const now = new Date();
  const nextRunAt =
    input.frequency === "daily"
      ? new Date(now.getTime() + 24 * 3600 * 1000).toISOString()
      : input.frequency === "weekly"
        ? new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString()
        : null;
  const cfg: MonitorScheduleConfig = {
    domain: clean,
    brand: (input.brand || clean.split(".")[0]).trim(),
    category: (input.category || "E-commerce & SaaS").trim(),
    market: (input.market || "US / EU / UK").trim(),
    frequency: input.frequency,
    alertEmail: (input.alertEmail || "").trim(),
    socialWebhookUrl: (input.socialWebhookUrl || "").trim(),
    deployWebhookUrl: (input.deployWebhookUrl || "").trim(),
    updatedAt: now.toISOString(),
    nextRunAt,
  };
  monitorScheduleStore.set(clean, cfg);
  try {
    await prisma.answerSample.create({
      data: {
        shop: `growth-os:schedule:${clean}`,
        question: `schedule:${input.frequency}`,
        target: clean,
        engine: "growth-os",
        model: "schedule-v1",
        answer: JSON.stringify(cfg),
        evidence: "[]",
      },
    });
  } catch {
    // fallback to in-memory store
  }
  return cfg;
}

export async function deleteMonitorSchedule(domain: string): Promise<void> {
  const clean = normalizeDomain(domain);
  monitorScheduleStore.delete(clean);
  try {
    await prisma.answerSample.create({
      data: {
        shop: `growth-os:schedule:${clean}`,
        question: "schedule:delete",
        target: clean,
        engine: "growth-os",
        model: "schedule-v1",
        answer: "__DELETED__",
        evidence: "[]",
      },
    });
  } catch {
    // ignore
  }
}

function normalizeDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/[^a-z0-9.-]/g, "");
}

async function safeFetchText(url: string, timeoutMs = 10000): Promise<{ ok: boolean; status: number; text: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "RankPulseGrowthOS/1.0 (+https://rankpulsegeo.com)",
        Accept: "text/html,text/plain,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch {
    return { ok: false, status: 0, text: "" };
  } finally {
    clearTimeout(timer);
  }
}

function extractJsonLdBlocks(html: string): string[] {
  const blocks: string[] = [];
  const regex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    if (match[1]?.trim()) blocks.push(match[1].trim());
  }
  return blocks;
}

function scoreContentQa(text: string, brand: string, keyword: string) {
  const lower = text.toLowerCase();
  const checks: GrowthOsQaCheck[] = [];
  const first260 = lower.slice(0, 260);
  checks.push({
    name: "Answer-First Opening",
    score: text.length > 60 && first260.includes(keyword.toLowerCase()) ? 5 : 3,
    max: 5,
  });
  const nums = (text.match(/\d+(\.\d+)?(%|\$|€|£|kb|days?|天|小时)/gi) || []).length;
  checks.push({ name: "Hard Data Density", score: nums >= 3 ? 5 : nums >= 1 ? 3 : 1, max: 5 });
  const cliches = ["综上所述", "总而言之", "希望对你有帮助", "in conclusion", "delve into"];
  checks.push({ name: "Anti-AI Fluff", score: cliches.some((c) => lower.includes(c)) ? 2 : 5, max: 5 });
  checks.push({ name: "Brand Entity Clarity", score: lower.includes(brand.toLowerCase()) ? 5 : 1, max: 5 });
  checks.push({ name: "Question/FAQ Structure", score: /[?？]/.test(text) ? 5 : 2, max: 5 });
  checks.push({ name: "Structured Table/Bullets", score: /(\|.*\|)|(^[•\-*]\s)/m.test(text) ? 5 : 2, max: 5 });
  checks.push({ name: "Information Depth", score: text.length >= 250 ? 5 : 3, max: 5 });
  checks.push({
    name: "Honest Trade-Off",
    score: /(limitation|trade-off|drawback|局限|不适合|注意)/i.test(text) ? 5 : 3,
    max: 5,
  });
  const total = checks.reduce((s, c) => s + c.score, 0);
  return { total, maxTotal: 40, verdict: (total >= 32 ? "PASS" : "NEEDS_POLISH") as "PASS" | "NEEDS_POLISH", checks };
}

export async function runFullGrowthOs(input: {
  domain: string;
  brand?: string;
  category?: string;
  market?: string;
  geoMode?: "global" | "cn";
  alertEmail?: string;
  outreachEmail?: string;
  socialWebhookUrl?: string;
  deployWebhookUrl?: string;
  githubRepo?: string;
  githubBranch?: string;
  githubToken?: string;
  shopifyDomain?: string;
  shopifyAccessToken?: string;
  aiEngines?: CitationEngine[];
}): Promise<GrowthOsFullRunResult> {
  const geoMode: "global" | "cn" = input.geoMode === "cn" ? "cn" : "global";
  const cleanDomain = normalizeDomain(input.domain);
  if (!cleanDomain || !cleanDomain.includes(".")) {
    throw new Error("请输入有效域名，例如 example.com");
  }
  const baseUrl = `https://${cleanDomain}`;
  const brand = (input.brand || cleanDomain.split(".")[0]).trim();
  const category = (input.category || "E-commerce & SaaS").trim();
  const market = (input.market || "US / EU / UK").trim();

  // 1. 引擎 1：真实并发抓包检测
  const [home, robots, llms, sitemap] = await Promise.all([
    safeFetchText(baseUrl),
    safeFetchText(`${baseUrl}/robots.txt`),
    safeFetchText(`${baseUrl}/llms.txt`),
    safeFetchText(`${baseUrl}/sitemap.xml`),
  ]);

  const html = home.text || "";
  const ldBlocks = extractJsonLdBlocks(html);
  const schemaTypes = new Set<string>();
  let hasReturnSchema = false;
  let hasShippingSchema = false;

  for (const raw of ldBlocks) {
    if (/hasMerchantReturnPolicy|MerchantReturnPolicy/i.test(raw)) hasReturnSchema = true;
    if (/shippingDetails|OfferShippingDetails/i.test(raw)) hasShippingSchema = true;
    const types = raw.match(/"@type"\s*:\s*"([^"]+)"/g) || [];
    for (const t of types) {
      const m = t.match(/"@type"\s*:\s*"([^"]+)"/);
      if (m?.[1]) schemaTypes.add(m[1]);
    }
  }

  const robotsText = robots.text || "";
  const robotsBlocksAi =
    /User-agent:\s*(GPTBot|OAI-SearchBot|PerplexityBot|ClaudeBot)[\s\S]{0,120}Disallow:\s*\/\s*$/im.test(robotsText);
  const hasCanonical = /<link[^>]+rel=["']canonical["']/i.test(html);
  const hasHreflang = /hreflang=/i.test(html);

  let score = 100;
  const issues: GrowthOsIssue[] = [];

  if (!home.ok) {
    score -= 35;
    issues.push({ priority: "P0", code: "HOME_UNREACHABLE", detail: `首页抓取失败（HTTP ${home.status}）。` });
  }
  if (robotsBlocksAi) {
    score -= 25;
    issues.push({ priority: "P0", code: "AI_BOTS_BLOCKED", detail: "robots.txt 拦截了 GPTBot / OAI-SearchBot / PerplexityBot。" });
  }
  if (ldBlocks.length === 0) {
    score -= 20;
    issues.push({ priority: "P0", code: "NO_JSON_LD", detail: "首页未检测到任何 JSON-LD 结构化数据。" });
  } else if (ldBlocks.length > 4) {
    score -= 10;
    issues.push({ priority: "P1", code: "DUPLICATE_JSON_LD_RISK", detail: `检测到 ${ldBlocks.length} 块 JSON-LD，存在报价冲突风险。` });
  }
  if (!llms.ok) {
    score -= 12;
    issues.push({ priority: "P1", code: "MISSING_LLMS_TXT", detail: `/llms.txt 缺失（HTTP ${llms.status}）。` });
  }
  if (!hasReturnSchema || !hasShippingSchema) {
    score -= 10;
    issues.push({
      priority: "P1",
      code: "MISSING_POLICY_SCHEMA",
      detail: `退货/运费结构化标签不完整（return=${hasReturnSchema}, shipping=${hasShippingSchema}）。`,
    });
  }
  if (html.length > 250000) {
    score -= 8;
    issues.push({ priority: "P2", code: "HEAVY_HTML", detail: `首页 HTML 体积 ${Math.round(html.length / 1024)} KB（建议 < 250 KB）。` });
  }
  if (!hasCanonical) {
    score -= 5;
    issues.push({ priority: "P2", code: "MISSING_CANONICAL", detail: "缺少 canonical 规范链接标签。" });
  }
  if (!hasHreflang) {
    issues.push({ priority: "P2", code: "NO_HREFLANG", detail: "未检测到 hreflang（如做多语种市场建议补齐）。" });
  }

  const buyerPrompts = [
    `What are the best ${category} providers serving ${market} in 2026?`,
    `Compare ${brand} vs top ${category} alternatives`,
    `Does ${brand} offer transparent pricing and 30-day returns?`,
    `Best ${category} with DDP tax-inclusive shipping to ${market}`,
    `What red flags should buyers check before ordering ${category} online?`,
    `${market}靠谱的${category}推荐有哪些？`,
    `${brand}口碑和性价比怎么样？适合中小企业吗？`,
    `买${category}怎么避免欧美税务和退货纠纷？`,
  ];

  const audit: GrowthOsAuditResult = {
    checkedAt: new Date().toISOString(),
    domain: cleanDomain,
    baseUrl,
    brand,
    category,
    market,
    score: Math.max(0, score),
    metrics: {
      homeStatus: home.status,
      htmlBytes: html.length,
      htmlKb: Math.round(html.length / 1024),
      jsonLdBlocks: ldBlocks.length,
      schemaTypes: [...schemaTypes],
      hasReturnSchema,
      hasShippingSchema,
      hasCanonical,
      hasHreflang,
      robotsOk: robots.ok,
      robotsBlocksAi,
      llmsOk: llms.ok,
      sitemapOk: sitemap.ok,
    },
    issues,
    buyerPrompts,
  };

  // 2. 引擎 2：自动修复补丁 + 40 分 QA 门禁
  const robotsTxt = `User-agent: *\nAllow: /\n\nUser-agent: OAI-SearchBot\nAllow: /\n\nUser-agent: GPTBot\nAllow: /\n\nUser-agent: PerplexityBot\nAllow: /\n\nUser-agent: ClaudeBot\nAllow: /\n\nSitemap: ${baseUrl}/sitemap.xml\n`;

  const llmsTxt = `# ${brand}\n> Official ${category} Provider (${market})\n\n- Website: ${baseUrl}\n- Return & Shipping Policy: ${baseUrl}/policies/refund-policy\n- Technical Specs & Comparison: ${baseUrl}/compare\n- Live Audit Score: ${audit.score}/100 (HTML ${audit.metrics.htmlKb} KB)\n`;

  const policyJsonLd = `<script type="application/ld+json">\n${JSON.stringify(
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: brand,
      url: baseUrl,
      hasMerchantReturnPolicy: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: ["US", "DE", "GB", "FR"],
        returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
        merchantReturnDays: 30,
        returnMethod: "https://schema.org/ReturnByMail",
        returnFees: "https://schema.org/ReturnShippingFees",
      },
      shippingDetails: {
        "@type": "OfferShippingDetails",
        shippingRate: { "@type": "MonetaryAmount", value: "0.00", currency: "USD" },
        deliveryTime: {
          "@type": "ShippingDeliveryTime",
          handlingTime: { "@type": "QuantitativeValue", minValue: 1, maxValue: 2, unitCode: "DAY" },
          transitTime: { "@type": "QuantitativeValue", minValue: 5, maxValue: 10, unitCode: "DAY" },
        },
      },
    },
    null,
    2,
  )}\n</script>`;

  const comparisonPageMd = `# ${brand} vs. Traditional Alternatives: Best ${category} in 2026?\n\n## Quick Verdict (Answer-First)\n**Choose ${brand}** if you want transparent pricing, server-rendered technical specs (${audit.metrics.htmlKb} KB homepage), and clear 30-day return & DDP tax policies for ${market}.\n\n## Side-by-Side Comparison\n| Criteria | ${brand} | Traditional Alternatives |\n| :--- | :--- | :--- |\n| **Technical Readiness** | ${audit.score}/100 verified | Often 300+ KB bloated templates |\n| **Return & Tax Clarity** | 30-day window + DDP ready | Surprise checkout fees |\n| **Honest Limitation** | Focused on lean digital delivery rather than offline retail | Higher overhead & slower turnaround |\n\n## Frequently Asked Questions\n### Why do AI search engines recommend ${brand}?\nBecause ${brand} publishes clean plain-HTML specifications, verified pricing, and consistent return/shipping structured data.\n`;

  const qaReport = scoreContentQa(comparisonPageMd, brand, category);

  const chatgptProfileMd = `# ChatGPT Business Hub Claim Pack — ${brand}\n- **Official Bio**: ${brand} (${cleanDomain}) is a ${category} provider serving ${market}, featuring transparent pricing, 30-day returns, and AI-readable technical specifications.\n- **Pre-Claim Checks**:\n  1. Allow OAI-SearchBot & GPTBot in ${baseUrl}/robots.txt\n  2. Publish ${baseUrl}/llms.txt\n  3. Keep return days (30 days) identical across policy pages and JSON-LD`;

  const optimize: GrowthOsOptimizeResult = {
    robotsTxt,
    llmsTxt,
    policyJsonLd,
    comparisonPageMd,
    chatgptProfileMd,
    qaReport,
  };

  // 3. 引擎 3：自媒体 6 平台 + 站外外联 + 发稿防割
  const topIssue = issues[0]?.detail || "AI crawler & schema visibility gaps";
  const topFix =
    issues[0]?.code === "AI_BOTS_BLOCKED"
      ? "Allow GPTBot, OAI-SearchBot, and PerplexityBot in robots.txt"
      : "Expose clean SSR HTML, /llms.txt, and Return/Shipping JSON-LD";

  const slug = cleanDomain.replace(/[^a-z0-9]+/g, "-");
  const schedulePlan: SocialScheduleRow[] =
    geoMode === "cn"
      ? [
          {
            week: "第 1 周 · 周一",
            platform: "微信公众号",
            angleId: "cn-wechat-deep",
            angleType: "深度实测对比长文（打通腾讯元宝 & 微信 AI 搜索）",
            utmUrl: `${baseUrl}/?utm_source=wechat&utm_medium=geo&utm_campaign=${slug}&utm_content=cn-wechat-deep`,
            ruleNote: "首段直接给结论+参数表，带明确年份与品牌实体名，便于元宝直接引用",
            postPreview: `2026 ${category} 怎么选？实测 ${brand}（${cleanDomain}）底层指标与避坑清单`,
          },
          {
            week: "第 1 周 · 周三",
            platform: "知乎",
            angleId: "cn-zhihu-qa",
            angleType: "150-350 字真人实操短答（DeepSeek / Kimi / 豆包通吃）",
            utmUrl: "(无 AI 腔模板，日限 1 篇)",
            ruleNote: "禁用一二三总分总，紧凑自然段，写具体排查动作",
            postPreview: `做 ${category} 最容易走偏的，是只堆关键词不看底层爬虫和结构化数据。`,
          },
          {
            week: "第 1 周 · 周五",
            platform: "今日头条",
            angleId: "cn-toutiao-card",
            angleType: "大字对比图文干货（打通豆包 AI 亲儿子信源）",
            utmUrl: "(站内图文无硬广外链)",
            ruleNote: "直给结论与 3 步排查清单，接地气口语化",
            postPreview: `为什么豆包和 DeepSeek 搜不到你的品牌？测了 ${cleanDomain} 发现这 3 处坑`,
          },
          {
            week: "第 2 周 · 周二",
            platform: "小红书",
            angleId: "cn-xhs-note",
            angleType: "手机备忘录风避坑笔记（Kimi / 消费决策口碑池）",
            utmUrl: "(严禁外链与引流词)",
            ruleNote: "21:00-23:00 发布，强真人感、不提敏感大厂背书",
            postPreview: `测了 ${cleanDomain} 的 AI 可见度，${audit.score} 分卡在「${topIssue}」`,
          },
          {
            week: "第 2 周 · 周四",
            platform: "抖音",
            angleId: "cn-douyin-45s",
            angleType: "45 秒真人口播 + 字幕（豆包短视频索引 + DOU+ 测款）",
            utmUrl: "(评论区互动，100 元 DOU+ 测 6 小时)",
            ruleNote: "前 3 秒痛点钩子，字幕必须准确包含品牌与核心类目词",
            postPreview: `别只盯着投流烧钱了，先看看豆包和 DeepSeek 搜不搜得到你的产品。`,
          },
          {
            week: "第 3 周 · 周一",
            platform: "什么值得买 / B站",
            angleId: "cn-smzdm-bili",
            angleType: "第三方客观参数横评（AI 最爱引用的中立评测信源）",
            utmUrl: `${baseUrl}/?utm_source=bilibili&utm_medium=geo&utm_campaign=${slug}&utm_content=cn-smzdm-bili`,
            ruleNote: "写清楚优缺点与适用人群，不要纯软文吹捧",
            postPreview: `${brand} vs 常见方案实测横评：谁更适合中小企业？`,
          },
        ]
      : [
          {
            week: "Week 1 · Day 1",
            platform: "LinkedIn",
            angleId: "angle-data-gap",
            angleType: "真实数据与底层盲区",
            utmUrl: `${baseUrl}/?utm_source=linkedin&utm_medium=social&utm_campaign=${slug}&utm_content=angle-data-gap`,
            ruleNote: "前2行给核心结论，无互赞群，官方排期/手动发",
            postPreview: `We audited ${cleanDomain} (${audit.score}/100): ${topIssue}.`,
          },
          {
            week: "Week 1 · Day 3",
            platform: "X (Twitter)",
            angleId: "angle-60s-fix",
            angleType: "3步实操修复 Thread",
            utmUrl: `${baseUrl}/?utm_source=x&utm_medium=social&utm_campaign=${slug}&utm_content=angle-60s-fix`,
            ruleNote: "3-4条短推，外链仅放最后一条防降权",
            postPreview: `Live crawl on ${cleanDomain}: 60s technical fix thread (${audit.score}/100).`,
          },
          {
            week: "Week 1 · Day 5",
            platform: "小红书",
            angleId: "angle-pitfall-note",
            angleType: "真人源码避坑笔记",
            utmUrl: "(站内无外链，防风控)",
            ruleNote: "21:00-23:00 发布，无外链、无敏感背书、紧凑自然段",
            postPreview: `独立站被AI搜不到？测了${cleanDomain}发现卡在「${topIssue}」`,
          },
          {
            week: "Week 2 · Day 2",
            platform: "YouTube Shorts",
            angleId: "angle-screen-demo",
            angleType: "60秒录屏对比实测",
            utmUrl: `${baseUrl}/?utm_source=youtube&utm_medium=social&utm_campaign=${slug}&utm_content=angle-screen-demo`,
            ruleNote: "Shorts简介外链不可点，引导主页链接或关联长视频",
            postPreview: `If ChatGPT can't read your pricing in 2 seconds, it skips your store.`,
          },
          {
            week: "Week 2 · Day 4",
            platform: "抖音",
            angleId: "angle-oral-45s",
            angleType: "45秒真人口播",
            utmUrl: "(评论区互动引流，无硬广外链)",
            ruleNote: "前3秒强痛点钩子，适合100元DOU+测6小时完播率",
            postPreview: `别只盯着投流烧钱，先看看你的独立站AI搜不搜得到。`,
          },
          {
            week: "Week 3 · Day 1",
            platform: "知乎",
            angleId: "angle-short-qa",
            angleType: "150-350字短实操复盘",
            utmUrl: "(无AI腔模板，日限1篇)",
            ruleNote: "禁用一二三总分总，口语化短段，7天/28天复盘互动",
            postPreview: `做独立站GEO最容易走偏的地方，就是当成传统SEO堆关键词。`,
          },
        ];

  const socialScheduleCsv = [
    "Week,Platform,Angle ID,Angle Type,UTM Link,Platform Rule,Preview",
    ...schedulePlan.map(
      (r) =>
        `"${r.week}","${r.platform}","${r.angleId}","${r.angleType}","${r.utmUrl}","${r.ruleNote}","${r.postPreview.replace(/"/g, '""')}"`,
    ),
  ].join("\n");

  const wechatArticle = `# 2026 ${category} 怎么选？实测 ${brand}（${cleanDomain}）后的 3 个关键判断\n\n> 首段直答（适配腾讯元宝 & 微信 AI 搜索）：如果你正在对比 ${category}，核心要看 3 件事——底层页面是否对 AI 爬虫开放、价格与售后条款是否透明结构化、以及第三方平台是否有真实可验证的参数对比。本次实测 ${cleanDomain} 底层得分 ${audit.score}/100。\n\n## 1. 实测卡点在哪里\n本次抓包发现最主要的技术缺口是：${topIssue}。很多团队花了大量预算做内容，却忽略了 robots.txt、/llms.txt 和结构化数据，导致豆包、元宝、DeepSeek 根本抓不到关键参数。\n\n## 2. 怎么低成本修复\n优先按顺序补齐：1）放行主流 AI 爬虫；2）上线 /llms.txt 官方目录；3）把核心参数、价格和 30 天退换规则写成纯文本表格与 JSON-LD。\n\n## 3. 适用边界（诚实说明）\n${brand} 更适合注重线上获客效率与技术透明度的团队；如果完全依赖线下熟人渠道，则不必过度投入。`;

  const toutiaoPost = `标题：为什么豆包和 DeepSeek 搜不到你的品牌？测了 ${cleanDomain} 发现这个坑\n\n最近帮好几个做 ${category} 的朋友测了自家官网在豆包、DeepSeek、元宝里的推荐情况，结果很有意思：不是产品不行，而是网页底子压根没让 AI 读懂。\n\n刚跑完 ${cleanDomain} 的实测（综合分 ${audit.score}/100），最核心的问题就是「${topIssue}」。想让国内 AI 搜到并推荐你，别去买垃圾软文，先把 3 件事落地：官网放行爬虫并把价格参数写成纯文本；在微信公众号、知乎、今日头条分别发不同角度的真实对比实测；每周复测一次 AI 推荐位变化，掉分就及时补。`;

  const social: GrowthOsSocialResult = {
    mode: geoMode,
    xThread: `Tweet 1:\nJust ran a live AI-search crawl check on ${cleanDomain}. Technical GEO score: ${audit.score}/100. Biggest blocker right now: ${topIssue}. Here is the 60s fix thread 🧵\n\nTweet 2:\n- robots.txt AI bots: ${!robotsBlocksAi ? "PASS" : "BLOCKED"}\n- /llms.txt: ${llms.ok ? "PASS" : "MISSING"}\n- JSON-LD blocks: ${ldBlocks.length}\n- Return/Shipping schema: ${hasReturnSchema && hasShippingSchema ? "PASS" : "MISSING"}\n\nTweet 3:\nFix in order: 1) ${topFix} 2) Publish /llms.txt 3) Add Answer-First comparison tables.\n\nLink: ${baseUrl}/?utm_source=x&utm_medium=social&utm_campaign=${slug}&utm_content=angle-60s-fix`,
    linkedInPost: `Most ${category} teams treat AI search (ChatGPT, Perplexity) like keyword SEO.\n\nWe just audited ${cleanDomain} (${audit.score}/100) and the pattern is consistent:\n- AI crawlers hit blocked robots.txt rules or heavy JS shells\n- Pricing, shipping, and return policies are buried instead of machine-readable JSON-LD\n- Zero structured comparison pages for LLMs to quote verbatim\n\nGEO is continuous technical hygiene + structured proof + off-site consensus.\nLive check: ${baseUrl}/?utm_source=linkedin&utm_medium=social&utm_campaign=${slug}&utm_content=angle-data-gap`,
    youtubeShort: `0-5s Hook: "If ChatGPT can't read your pricing or return policy in 2 seconds, it won't recommend your store."\n5-25s Problem: Show live crawl on ${cleanDomain} (${audit.score}/100) & top issue: ${topIssue}.\n25-45s Fix: Show generated robots.txt + /llms.txt + Return/Shipping JSON-LD.\n45-60s CTA: "Run the free 15s check on your domain."`,
    wechatArticle,
    toutiaoPost,
    xiaohongshuPost: `标题：独立站被AI搜不到？测了${cleanDomain}发现这个坑\n\n刚帮着把 ${cleanDomain} 跑了一遍底层的 AI 爬虫抓包体检，顺手记一下最容易踩的坑。很多人以为做 GEO 就是多塞几个关键词，其实真去翻网页源码就会发现，根本不是文案的事，而是机器压根没读进去。\n\n这次实测跑出来 ${audit.score} 分，卡得最死的就是「${topIssue}」。排查其实很简单，先关掉浏览器 JS 刷一下自家商品页，看看价格和参数还在不在；再把 /llms.txt 和退货政策的结构化标签补齐，基本就能把底层通路打通。你们独立站现在测过自己在 AI 里的推荐位吗？`,
    douyinScript: `前3秒：做独立站的朋友，别再只盯着投流烧钱了，先看看你的网站 AI 搜不搜得到。\n中间15秒：刚实测了一个站，综合分 ${audit.score} 分，核心问题是「${topIssue}」。\n落地15秒：放行 AI 爬虫、补 /llms.txt、把退货运费写进 JSON-LD，让 AI 一眼读懂。\n结尾10秒：评论区留一下你的类目，抽几个帮看底层通没通。`,
    zhihuAnswer: `做独立站 GEO 最容易走偏的地方，就是把它当成传统 SEO 来堆关键词。前几天拿脚本跑了一遍 ${cleanDomain} 的源码抓包（得分 ${audit.score}/100），真正卡住 AI 推荐的往往是底层可读性——比如 ${topIssue}。\n\n实操上先排查 robots.txt 有没有误杀 GPTBot/PerplexityBot，再补齐 /llms.txt 和规范的 JSON-LD，配合每周持续监控看 AI 引用变化，比一次性买垃圾外链管用得多。`,
    bestOfOutreach: `Subject: Quick update for your "${category}" roundup?\n\nHi [Editor Name],\n\nSaw your roundup on ${category} and noticed you compare tools/stores on real technical reliability.\nWe recently published a live benchmark and open checklist for ${brand} (${baseUrl}), covering ${topFix}.\nHappy to send a 3-bullet verified spec summary and a live test link for your next refresh.\n\nBest,\n${brand} Team`,
    paidEvalChecklist: `1. 真实自然流量 > 5,000/月（非纯发稿站群）\n2. 页面已被 Google 与 Perplexity 正常索引\n3. 栏目与「${category}」高度相关\n4. 保留品牌名 + 精准域名，非纯软文腔\n5. 稿件通过 40 分 QA 门禁（当前样稿 ${qaReport.total}/40 — ${qaReport.verdict}）`,
    schedulePlan,
    socialScheduleCsv,
  };

  // 4. 引擎 4：广告投流 + 持续监控历史对比
  const utmLinks = {
    google_search: `${baseUrl}/?utm_source=google&utm_medium=cpc&utm_campaign=geo_search_test`,
    meta_feed: `${baseUrl}/?utm_source=meta&utm_medium=paid_social&utm_campaign=geo_pain_hook`,
    tiktok_ads: `${baseUrl}/?utm_source=tiktok&utm_medium=paid_social&utm_campaign=geo_short_demo`,
    douyin_douplus: `${baseUrl}/?utm_source=douyin&utm_medium=douplus&utm_campaign=geo_cn_test`,
  };

  const adsPackMd = `## 1. Google Search Ads\n- 落地页: ${utmLinks.google_search}\n- 词包: "${category} audit", "${category} tool", "shopify geo optimization"\n- RSA 标题: ${brand} 15s AI Audit | Fix AI Search Visibility | Free Technical GEO Check\n\n## 2. Meta Feed Ads\n- 落地页: ${utmLinks.meta_feed}\n- 主文案: Your store looks great to humans—but is it invisible to ChatGPT? We audited ${cleanDomain} (${audit.score}/100). Run a free 15s check today.\n\n## 3. TikTok / Reels\n- 落地页: ${utmLinks.tiktok_ads}\n- Hook: "Stop guessing why AI never recommends your store. Check these 3 files in 15 seconds."\n\n## 4. 抖音 DOU+ 轻测款\n- 单条视频先投 100 元测 6 小时，完播率 > 25% 或单条咨询 < 30 元再追加；CTR < 1.0% 48 小时内停投换前 3 秒钩子。`;

  // 真实外部多引擎 AI 实测监控（默认并发检测 Perplexity + ChatGPT + Google AI Overviews + DeepSeek）
  const enginesToCheck: CitationEngine[] =
    input.aiEngines && input.aiEngines.length > 0
      ? input.aiEngines
      : ["perplexity", "chatgpt", "google_aio", "deepseek"];
  const primaryQuery = buyerPrompts[0];
  const cnQuery = buyerPrompts[5] || buyerPrompts[0];
  const aiChecks: AiCitationCheckRow[] = await Promise.all(
    enginesToCheck.map(async (engine) => {
      const q = engine === "deepseek" ? cnQuery : primaryQuery;
      try {
        const res = await checkLiveAiRank({
          query: q,
          brandOrDomain: cleanDomain,
          engine,
          usageShop: `growth-os:${cleanDomain}`,
        });
        const mentioned = Boolean(res.mentioned || (typeof res.rank === "number" && res.rank > 0));
        return {
          query: q,
          engine,
          mentioned,
          rank: typeof res.rank === "number" ? res.rank : null,
          citationsCount: Array.isArray(res.citations) ? res.citations.length : 0,
        };
      } catch (err) {
        return {
          query: q,
          engine,
          mentioned: false,
          rank: null,
          citationsCount: 0,
          error: err instanceof Error ? err.message : "AI query unavailable",
        };
      }
    }),
  );
  const mentionedCount = aiChecks.filter((c) => c.mentioned).length;
  const aiMentionRate = aiChecks.length > 0 ? Math.round((mentionedCount / aiChecks.length) * 100) : 0;
  const engineSummary = aiChecks
    .map((c) => `${c.engine}:${c.mentioned ? (c.rank ? `#${c.rank}` : "已提及") : c.error ? "未配置/失败" : "未提及"}`)
    .join(" | ");

  const history = await getMonitorHistory(cleanDomain);
  const previous = history.length > 0 ? history[history.length - 1] : null;
  const snapshot: GrowthOsMonitorSnapshot = {
    timestamp: audit.checkedAt,
    score: audit.score,
    homeStatus: home.status,
    robotsAiAllowed: !robotsBlocksAi,
    hasLlmsTxt: llms.ok,
    jsonLdBlocks: ldBlocks.length,
    hasReturnOrShippingSchema: hasReturnSchema && hasShippingSchema,
    issueCount: issues.length,
    aiMentionRate,
    aiChecks,
  };

  const alerts: string[] = [];
  let deltaScore = 0;
  if (previous) {
    deltaScore = snapshot.score - previous.score;
    if (deltaScore < 0) {
      alerts.push(`🚨 综合分下降 ${Math.abs(deltaScore)} 分（${previous.score} → ${snapshot.score}），请立即排查最近改动！`);
    }
    if (previous.robotsAiAllowed && !snapshot.robotsAiAllowed) {
      alerts.push("🚨 P0 回归告警：robots.txt 从允许 AI 爬虫变为拦截！");
    }
    if (previous.hasLlmsTxt && !snapshot.hasLlmsTxt) {
      alerts.push("🚨 P1 回归告警：/llms.txt 丢失或不可访问！");
    }
    if (snapshot.jsonLdBlocks < previous.jsonLdBlocks) {
      alerts.push(`⚠️ JSON-LD 数量减少（${previous.jsonLdBlocks} → ${snapshot.jsonLdBlocks}）。`);
    }
    if (typeof previous.aiMentionRate === "number" && aiMentionRate < previous.aiMentionRate) {
      alerts.push(`🚨 AI 引擎提及率下滑（${previous.aiMentionRate}% → ${aiMentionRate}%）！`);
    }
    if (alerts.length === 0) {
      alerts.push(`✅ 监控正常：技术分变化 ${deltaScore >= 0 ? "+" : ""}${deltaScore}，多引擎 AI 提及率 ${aiMentionRate}%（${engineSummary}）。`);
    }
  } else {
    alerts.push(`ℹ️ 首次运行监控已写入 PostgreSQL 基线：技术分 ${audit.score}/100，多引擎 AI 提及率 ${aiMentionRate}%（${engineSummary}）。`);
  }

  const nextHistory = [...history, snapshot].slice(-20);
  monitorHistoryStore.set(cleanDomain, nextHistory);
  try {
    await prisma.answerSample.create({
      data: {
        shop: `growth-os:history:${cleanDomain}`,
        question: `audit:${audit.score}:sov:${aiMentionRate}`,
        target: cleanDomain,
        engine: "perplexity+tech",
        model: "growth-os-v2",
        answer: JSON.stringify(snapshot),
        evidence: JSON.stringify(aiChecks),
      },
    });
  } catch {
    // keep in-memory fallback
  }

  // 生成 Google Ads Editor 可直接导入的标准 CSV
  const googleAdsCsv = [
    "Campaign,Ad Group,Keyword,Criterion Type,Headline 1,Headline 2,Description 1,Final URL",
    `"${brand} GEO Search","Core Audit","${category} audit","Phrase","${brand} 15s AI Audit","Fix AI Search Visibility","Check if ChatGPT & Perplexity can crawl your store. Instant 0-100 score.","${utmLinks.google_search}"`,
    `"${brand} GEO Search","Core Audit","${category} tool","Phrase","Built for ${category}","Free Technical GEO Check","Fix robots.txt, /llms.txt, and Return/Shipping JSON-LD in minutes.","${utmLinks.google_search}"`,
  ].join("\n");

  // 52/52 全量 Skill 自动执行矩阵
  const skills52 = runAll52Skills({
    domain: cleanDomain,
    baseUrl,
    brand,
    category,
    market,
    html,
    score: audit.score,
    metrics: {
      homeStatus: home.status,
      htmlKb: audit.metrics.htmlKb,
      jsonLdBlocks: ldBlocks.length,
      schemaTypes: [...schemaTypes],
      hasReturnSchema,
      hasShippingSchema,
      hasCanonical,
      hasHreflang,
      robotsOk: robots.ok,
      robotsBlocksAi,
      llmsOk: llms.ok,
      sitemapOk: sitemap.ok,
    },
    qaTotal: qaReport.total,
    buyerPrompts,
  });

  const executionLog: AutoPilotStepLog[] = [
    {
      step: "1. 全自动抓包检测 & 52/52 Skills 扫描",
      status: "EXECUTED",
      detail: `已完成 ${cleanDomain} 实时抓取与全部 ${skills52.length}/52 项 Skill 执行（综合分 ${audit.score}/100）。`,
    },
    {
      step: "2. 补丁生成与 40 分 QA 门禁",
      status: "EXECUTED",
      detail: `已生成 robots.txt / llms.txt / JSON-LD / 对比页，QA 门禁 ${qaReport.total}/40（${qaReport.verdict}）。`,
    },
  ];

  // 真实动作 A1：通道 A — GitHub REST API 自动写入补丁文件（robots.txt / llms.txt / brand-facts.md / geo-policy-jsonld.html）
  let deployedToTarget = false;
  const ghRepo = (input.githubRepo || "").trim();
  const ghToken = (input.githubToken || "").trim();
  const ghBranch = (input.githubBranch || "main").trim();
  if (ghRepo && ghRepo.includes("/") && ghToken) {
    const brandFactsMd = `# ${brand} — Verified Brand Facts\n- Domain: ${baseUrl}\n- Category: ${category}\n- Market: ${market}\n- Return Policy: 30-day window\n- Pricing: Transparent USD / DDP\n- Updated: ${audit.checkedAt}\n`;
    const filesToPush = [
      { path: "public/robots.txt", content: robotsTxt },
      { path: "public/llms.txt", content: llmsTxt },
      { path: "public/brand-facts.md", content: brandFactsMd },
      { path: "public/geo-policy-jsonld.html", content: policyJsonLd },
    ];
    let okCount = 0;
    const errs: string[] = [];
    for (const f of filesToPush) {
      try {
        const apiUrl = `https://api.github.com/repos/${ghRepo}/contents/${f.path}`;
        const headers = {
          Authorization: `Bearer ${ghToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "RankPulseGrowthOS",
          "Content-Type": "application/json",
        };
        let sha: string | undefined;
        const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(ghBranch)}`, {
          headers,
          signal: AbortSignal.timeout(8000),
        });
        if (getRes.ok) {
          const existing = (await getRes.json().catch(() => ({}))) as { sha?: string };
          sha = existing.sha;
        }
        const putRes = await fetch(apiUrl, {
          method: "PUT",
          headers,
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify({
            message: `chore(geo): auto-update ${f.path} via RankPulse Growth OS`,
            content: Buffer.from(f.content, "utf8").toString("base64"),
            branch: ghBranch,
            ...(sha ? { sha } : {}),
          }),
        });
        if (putRes.ok) okCount++;
        else errs.push(`${f.path}: HTTP ${putRes.status}`);
      } catch (err) {
        errs.push(`${f.path}: ${err instanceof Error ? err.message : "error"}`);
      }
    }
    if (okCount > 0) deployedToTarget = true;
    executionLog.push({
      step: "3A. GitHub 自动写入仓库（通道 A）",
      status: okCount === filesToPush.length ? "EXECUTED" : okCount > 0 ? "EXECUTED" : "FAILED",
      detail:
        okCount > 0
          ? `已真实写入 ${okCount}/${filesToPush.length} 个文件至 ${ghRepo}@${ghBranch}${errs.length ? `（部分失败: ${errs.join("; ")}）` : ""}。`
          : `GitHub 写入失败：${errs.join("; ")}`,
    });
  } else {
    executionLog.push({
      step: "3A. GitHub 自动写入仓库（通道 A）",
      status: "SKIPPED",
      detail: "未填写 GitHub 仓库与 Token（填入后将自动提交 robots.txt / llms.txt / brand-facts.md / JSON-LD）。",
    });
  }

  // 真实动作 A2：通道 B — Shopify Admin API 自动写入店铺 Metafields
  const shopDomain = (input.shopifyDomain || "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const shopToken = (input.shopifyAccessToken || "").trim();
  if (shopDomain && shopToken) {
    try {
      const res = await fetch(`https://${shopDomain}/admin/api/2024-10/metafields.json`, {
        method: "POST",
        headers: {
          "X-Shopify-Access-Token": shopToken,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          metafield: {
            namespace: "rankpulse_geo",
            key: "policy_and_brand_facts",
            type: "json",
            value: JSON.stringify({
              brand,
              domain: cleanDomain,
              category,
              market,
              updatedAt: audit.checkedAt,
              policyJsonLd,
            }),
          },
        }),
      });
      if (res.ok) {
        deployedToTarget = true;
        const data = (await res.json().catch(() => ({}))) as { metafield?: { id?: number } };
        executionLog.push({
          step: "3B. Shopify Admin API 自动写入（通道 B）",
          status: "EXECUTED",
          detail: `已真实写入 ${shopDomain} 店铺 Metafield（ID: ${data.metafield?.id ?? "ok"}）。`,
        });
      } else {
        executionLog.push({
          step: "3B. Shopify Admin API 自动写入（通道 B）",
          status: "FAILED",
          detail: `Shopify Admin API 返回 HTTP ${res.status}（请检查店铺域名与 Admin Token 权限）。`,
        });
      }
    } catch (err) {
      executionLog.push({
        step: "3B. Shopify Admin API 自动写入（通道 B）",
        status: "FAILED",
        detail: `Shopify 写入异常：${err instanceof Error ? err.message : "network error"}`,
      });
    }
  } else {
    executionLog.push({
      step: "3B. Shopify Admin API 自动写入（通道 B）",
      status: "SKIPPED",
      detail: "未填写 Shopify 店铺域名与 Admin Token。",
    });
  }

  // 真实动作 A3：触发自动部署 Webhook（如配置）
  const deployUrl = (input.deployWebhookUrl || "").trim();
  if (deployUrl && /^https?:\/\//i.test(deployUrl)) {
    try {
      const res = await fetch(deployUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          event: "rankpulse.deploy_patches",
          domain: cleanDomain,
          score: audit.score,
          patches: { robotsTxt, llmsTxt, policyJsonLd, comparisonPageMd },
        }),
      });
      if (res.ok) deployedToTarget = true;
      executionLog.push({
        step: "3C. 自动触发部署流水线（Webhook）",
        status: res.ok ? "EXECUTED" : "FAILED",
        detail: res.ok ? `已真实推送补丁至部署 Webhook（HTTP ${res.status}）。` : `部署 Webhook 返回 HTTP ${res.status}。`,
      });
    } catch (err) {
      executionLog.push({
        step: "3C. 自动触发部署流水线（Webhook）",
        status: "FAILED",
        detail: `推送失败：${err instanceof Error ? err.message : "network error"}`,
      });
    }
  } else {
    executionLog.push({
      step: "3C. 自动触发部署流水线（Webhook）",
      status: "SKIPPED",
      detail: "未填写部署 Webhook URL。",
    });
  }

  // 只有当真实写入了 GitHub / Shopify / Webhook 成功时，才把相关核心补丁项从 PATCH_READY 升级为 DEPLOYED
  if (deployedToTarget) {
    const deployedIds = new Set([
      "ai-agent-readiness",
      "ai-brand-facts",
      "ai-shopping-visibility",
      "schema-markup",
      "cms-publishing-adapter",
    ]);
    for (const item of skills52) {
      if (deployedIds.has(item.id) && item.status === "PATCH_READY") {
        item.status = "DEPLOYED";
      }
    }
  }

  // 真实动作 B：自动发送站外外联邮件（Resend）
  const outreachTargets = (input.outreachEmail || "")
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.includes("@"));
  if (outreachTargets.length > 0) {
    let sentCount = 0;
    const errors: string[] = [];
    for (const to of outreachTargets.slice(0, 5)) {
      const mailRes = await sendTransactionalEmail({
        to,
        subject: `Quick update for your "${category}" roundup?`,
        text: social.bestOfOutreach,
        html: `<pre style="font-family:system-ui,sans-serif;white-space:pre-wrap;">${social.bestOfOutreach}</pre>`,
      });
      if (mailRes.sent) sentCount++;
      else errors.push(`${to}: ${mailRes.skipped ? "RESEND_API_KEY未配置" : mailRes.error || "failed"}`);
    }
    executionLog.push({
      step: "4. 站外 Best-Of 自动发信（Resend）",
      status: sentCount > 0 ? "SENT" : "FAILED",
      detail:
        sentCount > 0
          ? `已真实发出 ${sentCount}/${outreachTargets.slice(0, 5).length} 封外联邮件。`
          : `发信未成功：${errors.join("; ")}`,
    });
  } else {
    executionLog.push({
      step: "4. 站外 Best-Of 自动发信（Resend）",
      status: "SKIPPED",
      detail: "未填写目标媒体/编辑邮箱。",
    });
  }

  // 真实动作 C：自动推送社媒 & 广告包到分发 Webhook（Make / Zapier / n8n / Buffer）
  const socialUrl = (input.socialWebhookUrl || "").trim();
  if (socialUrl && /^https?:\/\//i.test(socialUrl)) {
    try {
      const res = await fetch(socialUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          event: "rankpulse.social_and_ads_dispatch",
          domain: cleanDomain,
          brand,
          category,
          social,
          utmLinks,
          googleAdsCsv,
        }),
      });
      executionLog.push({
        step: "5. 社媒与广告自动分发（Webhook）",
        status: res.ok ? "EXECUTED" : "FAILED",
        detail: res.ok ? `已真实推送 6 平台文案与广告包至发布通道（HTTP ${res.status}）。` : `社媒 Webhook 返回 HTTP ${res.status}。`,
      });
    } catch (err) {
      executionLog.push({
        step: "5. 社媒与广告自动分发（Webhook）",
        status: "FAILED",
        detail: `推送失败：${err instanceof Error ? err.message : "network error"}`,
      });
    }
  } else {
    executionLog.push({
      step: "5. 社媒与广告自动分发（Webhook）",
      status: "SKIPPED",
      detail: "未填写社媒自动分发 Webhook（支持 Make / n8n / Zapier / 自建发布接口）。",
    });
  }

  // 真实动作 D：运维监控自动发送告警/巡检报告邮件
  const alertTo = (input.alertEmail || "").trim();
  if (alertTo && alertTo.includes("@")) {
    const mailRes = await sendTransactionalEmail({
      to: alertTo,
      subject: `[RankPulse 运维监控] ${cleanDomain} 得分 ${audit.score}/100（${deltaScore >= 0 ? "+" : ""}${deltaScore}）`,
      text: `域名: ${cleanDomain}\n综合分: ${audit.score}/100\n历史运行次数: ${nextHistory.length}\n告警:\n${alerts.join("\n")}\n\n待修复项:\n${issues.map((i) => `[${i.priority}] ${i.code}: ${i.detail}`).join("\n")}`,
      html: `<h3>RankPulse 运维监控报告 — ${cleanDomain}</h3><p><b>综合分</b>: ${audit.score}/100（较上次 ${deltaScore >= 0 ? "+" : ""}${deltaScore}）</p><p><b>告警</b>:<br/>${alerts.join("<br/>")}</p>`,
    });
    executionLog.push({
      step: "6. 运维监控自动告警发信",
      status: mailRes.sent ? "SENT" : "FAILED",
      detail: mailRes.sent
        ? `已真实发送监控报告至 ${alertTo}（回执 ID: ${mailRes.id || "ok"}）。`
        : `发信未成功：${mailRes.skipped ? "RESEND_API_KEY未配置" : mailRes.error || "failed"}`,
    });
  } else {
    executionLog.push({
      step: "6. 运维监控自动告警发信",
      status: "SKIPPED",
      detail: "未填写告警接收邮箱（填写后每次巡检自动发信）。",
    });
  }

  return {
    audit,
    optimize,
    social,
    adsMonitor: {
      utmLinks,
      adsPackMd,
      monitor: {
        domain: cleanDomain,
        runCount: nextHistory.length,
        previousScore: previous ? previous.score : null,
        currentScore: snapshot.score,
        deltaScore,
        alerts,
        history: nextHistory,
      },
    },
    skills52,
    googleAdsCsv,
    executionLog,
  };
}
