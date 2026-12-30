import { useState } from "react";
import { LANDING_COPY, LANG_LABELS, usePersistedLang, type LandingLang } from "../utils/landing-i18n";
import { freeTools } from "../services/free-tools";
import { DEFAULT_SITE_URL, publicSiteUrl } from "../services/site-url";
import type { HeadersFunction, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { redirect } from "@remix-run/node";
import { Link, useLoaderData, useRouteError } from "@remix-run/react";
import { PublicView, StoreLink } from "../components/PublicMetrics";
import { listingUrl } from "../services/acquisition";
import { boundary } from "@shopify/shopify-app-remix/server";
import { publicPageHeaders } from "../services/security-headers.server";

import discoveryStyles from "../styles/discovery.css?url";

export const links = () => [{ rel: "stylesheet", href: discoveryStyles }];

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  const SITE_URL = data?.origin ?? DEFAULT_SITE_URL;
  const title = "RankPulse — Turnkey Independent Store Build, Tax Compliance & AI Search (GEO)";
  const desc =
    "Launch and grow your cross-border independent store in one workflow: B2B/Shopify store setup, US/EU/UK return & tax compliance, and live ChatGPT & Perplexity GEO monitoring. Free tools & 15s check.";
  const image = `${SITE_URL}/og-image`;
  return [
    { title },
    { name: "description", content: desc },
    { tagName: "link", rel: "canonical", href: SITE_URL },
    { property: "og:title", content: title },
    { property: "og:description", content: desc },
    { property: "og:type", content: "website" },
    { property: "og:url", content: SITE_URL },
    { property: "og:image", content: image },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: desc },
    { name: "twitter:image", content: image },
  ];
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (url.searchParams.has("shop") || url.searchParams.has("host")) {
    throw redirect("/app" + url.search, { headers: { "Cache-Control": "private, no-store" } });
  }
  return { origin: publicSiteUrl(), listing: listingUrl(process.env.SHOPIFY_APP_STORE_URL) };
};

const jsonLd = (SITE_URL: string) => ({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      name: "RankPulse",
      url: SITE_URL,
      description:
        "End-to-end independent store platform: turnkey B2B & Shopify store setup, return/shipping/tax compliance (US Nexus, EU IOSS, UK VAT), and AI Search (GEO) visibility & price-error monitoring.",
    },
    {
      "@type": "SoftwareApplication",
      name: "RankPulse: Store Compliance & AI GEO",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web, Shopify",
      url: SITE_URL,
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        description: "Free policy/tax compliance generators and 15-second live AI search audit without login.",
      },
    },
  ],
});

export default function LandingPage() {
  const [stageTab, setStageTab] = useState<0 | 1 | 2>(0);
  const [rechecked, setRechecked] = useState(false);
  const [lang, setLang] = usePersistedLang();
  const t = LANDING_COPY[lang];
  const zh = lang === "zh";
  const { listing, origin } = useLoaderData<typeof loader>();

  const pipeline = zh
    ? [
        {
          n: "01",
          tag: "建站 · 0 → 1",
          title: "独立站搭建（外贸 B2B / Shopify DTC）",
          desc: "告别纯图片画册和臃肿慢模板。从第一天起就把服务端价格直出、纯文本 HTML 参数表和极速移动端做好，兼顾买家转化与搜索引擎/AI 可读性。",
          bullets: [
            "外贸 B2B 询盘站（多语言目录 + 防垃圾询盘）",
            "Shopify DTC 精装站（0 KB 主题冗余污染）",
            "底层 robots.txt + /llms.txt + 唯一 JSON-LD",
          ],
          primaryTo: "/build?utm_source=home_stage1",
          primaryLabel: "查看建站起步包 →",
          secondaryTo: "/cases",
          secondaryLabel: "看实战案例",
        },
        {
          n: "02",
          tag: "合规 · 避坑防风控",
          title: "退货、运费与欧美税务合规",
          desc: "独立站上线最容易踩的坑是收税配错导致弃单、或政策缺失触发 PayPal/Stripe 拒付风控。用我们的免费工具或全包配置一次扫清。",
          bullets: [
            "美国州税 Economic Nexus / 欧盟 IOSS €150 / 英国 VAT £135",
            "一键生成标准英文 Return & Shipping/Tax 政策页",
            "自动输出 hasMerchantReturnPolicy + shippingDetails JSON-LD",
          ],
          primaryTo: "/tools/shopify-policy-tax-generator?utm_source=home_stage2",
          primaryLabel: "免费生成政策与 JSON-LD →",
          secondaryTo: "/tools/shopify-tax-threshold-checker",
          secondaryLabel: "自测欧美税款门槛",
        },
        {
          n: "03",
          tag: "获客 · GEO 持续增长",
          title: "AI 搜索（GEO）排名与错价监控",
          desc: "站点建好并合规后，15 秒实测 ChatGPT 和 Perplexity 有没有推荐你、有没有引用过期旧文章报错价格，并支持在 Shopify App 内一键修复与自动复测。",
          bullets: [
            "免登录 15 秒实时体检：排名 + 引用来源 + 源码盲区",
            "Price Guard 监控 AI 报价与店铺真实美元售价差异",
            "Shopify App 一键同步结构化数据 + 错价告警",
          ],
          primaryTo: "/check?utm_source=home_stage3",
          primaryLabel: "免费跑 15 秒 AI 体检 →",
          secondaryTo: "/sample-report",
          secondaryLabel: "看示例报告",
        },
      ]
    : [
        {
          n: "01",
          tag: "STAGE 01 · BUILD",
          title: "Independent Store Setup (B2B & Shopify DTC)",
          desc: "Skip bloated templates and image-only catalogs. Launch with server-rendered prices, plain-HTML spec tables, fast mobile UX, and clean crawler foundations.",
          bullets: [
            "Export B2B inquiry storefronts & high-converting Shopify DTC setups",
            "Zero-bloat theme architecture with plain-text specs & no-JS pricing",
            "Built-in AI-ready robots.txt, /llms.txt & conflict-free JSON-LD",
          ],
          primaryTo: "/build?utm_source=home_stage1",
          primaryLabel: "Explore Store Setup Packs →",
          secondaryTo: "/cases",
          secondaryLabel: "Case studies",
        },
        {
          n: "02",
          tag: "STAGE 02 · COMPLIANCE",
          title: "Return, Shipping & US/EU/UK Tax Compliance",
          desc: "Prevent surprise checkout drop-offs and PayPal/Stripe holds. Configure economic nexus, EU IOSS / UK VAT DDP rules, and structured policy schemas right from day one.",
          bullets: [
            "US Sales Tax Nexus, EU IOSS (€150) & UK VAT (£135) guardrails",
            "Copy-ready English Return, Refund, Shipping & Tax policy pages",
            "Auto-generated hasMerchantReturnPolicy & shippingDetails JSON-LD",
          ],
          primaryTo: "/tools/shopify-policy-tax-generator?utm_source=home_stage2",
          primaryLabel: "Free Policy & Tax Generator →",
          secondaryTo: "/tools/shopify-tax-threshold-checker",
          secondaryLabel: "Tax threshold checker",
        },
        {
          n: "03",
          tag: "STAGE 03 · AI GROWTH (GEO)",
          title: "AI Search Visibility & Price Error Guard",
          desc: "Once your store is live and compliant, audit in 15 seconds whether ChatGPT & Perplexity recommend your products, catch wrong AI prices, and fix schema gaps.",
          bullets: [
            "No-login 15s live check: AI rank, cited sources & crawler blockers",
            "Price Guard compares live store USD prices against AI quotes",
            "Shopify App for 1-click schema sync & recurring price alerts",
          ],
          primaryTo: "/check?utm_source=home_stage3",
          primaryLabel: "Run Free 15s AI Check →",
          secondaryTo: "/sample-report",
          secondaryLabel: "Sample report",
        },
      ];

  const sixModules = zh
    ? [
        {
          id: "01",
          count: "14 项核心",
          title: "AEO / GEO & AI 搜索专项",
          desc: "围绕 ChatGPT、Perplexity、DeepSeek 与 Google AI 概览，从爬虫就绪度、商品错价核查到第三方榜单引用全覆盖。",
          tags: ["AI 搜索可见度", "AI 购物错价监控", "AI 爬虫与 /llms.txt", "品牌官方事实库", "高可引用页面改造", "买家提问词挖掘", "Query Fan-Out 覆盖", "ChatGPT 商家档案", "Best-Of 榜单外联", "AI 渠道流量归因", "MCP 目录曝光"],
          to: "/skills",
          cta: "打开 GEO 工具库 →",
        },
        {
          id: "02",
          count: "5 项占位",
          title: "Parasite SEO（借壳大平台占位）",
          desc: "用高权重第三方平台为独立站背书，同时内置买发稿/买软文防割审核，避免花冤枉钱买垃圾通稿。",
          tags: ["大平台占位总策略", "Reddit / Quora 高权重问答", "LinkedIn 面向 AI 发帖", "YouTube 字幕被 AI 引用", "付费发稿/外链防割审核"],
          to: "/skills",
          cta: "试用发稿防割审核 →",
        },
        {
          id: "03",
          count: "5 项出海",
          title: "电商、本地与出海合规专项",
          desc: "专为跨境 Shopify 与外贸 B2B 独立站打造，把欧美退货税务合规、多语言国际站与结构化 Schema 一次配齐。",
          tags: ["电商独立站全站审计", "多语言/多国家 hreflang", "Product & 退货运费 JSON-LD", "欧美税款门槛 (Nexus/IOSS)", "本地商家 AI 可见度"],
          to: "/tools/shopify-policy-tax-generator",
          cta: "生成合规政策与 JSON-LD →",
        },
        {
          id: "04",
          count: "10 项内容",
          title: "内容策划、对比页与 40 分质检",
          desc: "拒绝 AI 套话水文：从搜索意图匹配、X vs Y 竞品对比页、高转化落地页到发布前 40 分制真人感质检。",
          tags: ["X vs Y 竞品对比页", "高转化落地页写作", "文章大纲 Brief", "40 分制防 AI 腔质检", "主题集群规划", "搜索意图匹配", "网页一键转社媒帖", "E-E-A-T 信任审查"],
          to: "/compare",
          cta: "看对比页示范 →",
        },
        {
          id: "05",
          count: "9 项技术",
          title: "技术 SEO 与站内底层优化",
          desc: "确保 Google 与所有 AI 爬虫抓得到、读得懂、加载快：无 JS 价格直出、干净内链、Sitemap 与改版零掉量。",
          tags: ["技术 SEO 体检", "单页站内优化", "Title/Meta 点击率优化", "站内内链规划", "图片 Alt 与压缩", "XML Sitemap 校验", "关键词内耗排查", "改版/换域名迁移检查"],
          to: "/check?utm_source=home_matrix",
          cta: "跑 15 秒技术体检 →",
        },
        {
          id: "06",
          count: "9 项增长",
          title: "增长策略、启动与持续监控",
          desc: "从新手 90 天战略规划、全站内容盘点、外链质量诊断，到多词批量监测与改动前后数据归因复盘。",
          tags: ["新手起步导航器", "90 天 SEO/GEO 战略", "机会词与竞品挖掘", "全站内容盘点表", "程序化 SEO 规划", "外链质量诊断", "效果复盘与变更监控", "改动数据归因分析"],
          to: "/build?utm_source=home_matrix",
          cta: "预约 0→1 落地评估 →",
        },
      ]
    : [
        {
          id: "01",
          count: "14 Core Skills",
          title: "AEO / GEO & AI Search",
          desc: "Full coverage across ChatGPT, Perplexity, DeepSeek & Google AI Overviews—from crawler readiness and AI price guard to Best-Of citations.",
          tags: ["AI Search Visibility", "AI Shopping & Price Guard", "AI Agent Readiness", "Brand Fact Sheets", "AI-Citable Pages", "Buyer Prompt Research", "Query Fan-Out", "ChatGPT Business Profile", "Best-Of Outreach", "AI Traffic Analytics", "MCP Directory"],
          to: "/skills",
          cta: "Open GEO Toolkit →",
        },
        {
          id: "02",
          count: "5 Authority Skills",
          title: "Parasite SEO & Authority Placements",
          desc: "Earn citations on high-authority third-party platforms while vetting paid guest posts and press releases before you spend.",
          tags: ["Parasite SEO Plan", "Reddit & Quora Answers", "LinkedIn for AI Search", "YouTube for AI Answers", "Sponsored Placement Vetting"],
          to: "/skills",
          cta: "Try Placement Vetting →",
        },
        {
          id: "03",
          count: "5 Store Skills",
          title: "Ecommerce, International & Compliance",
          desc: "Purpose-built for Shopify DTC and B2B export storefronts: US/EU/UK tax guardrails, return/shipping JSON-LD, and international hreflang.",
          tags: ["Ecommerce SEO Audit", "Hreflang International", "Schema & ReturnPolicy JSON-LD", "US Nexus / EU IOSS / UK VAT", "Local AI Visibility"],
          to: "/tools/shopify-policy-tax-generator",
          cta: "Policy & JSON-LD Generator →",
        },
        {
          id: "04",
          count: "10 Content Skills",
          title: "Content Strategy, Comparisons & QA",
          desc: "Zero AI fluff: Answer-First comparison pages, conversion landing pages, topic clusters, and 40-point pre-publish QA.",
          tags: ["X vs Y Comparison Writer", "Landing Page Writer", "SEO Content Brief", "40-Point Content QA", "Topic Cluster Map", "Search Intent Match", "Page to Social Posts", "E-E-A-T Trust Review"],
          to: "/compare",
          cta: "See Comparison Demo →",
        },
        {
          id: "05",
          count: "9 Tech Skills",
          title: "Technical SEO & On-Page Foundations",
          desc: "Keep your store fast, crawlable, and conflict-free: server-rendered HTML, clean internal links, XML sitemaps, and safe migrations.",
          tags: ["Technical SEO Audit", "On-Page Review", "Title & Meta CTR", "Internal Linking Plan", "Image SEO", "XML Sitemap Check", "Cannibalization Check", "Site Migration Check"],
          to: "/check?utm_source=home_matrix",
          cta: "Run 15s Live Audit →",
        },
        {
          id: "06",
          count: "9 Growth Skills",
          title: "Strategy, Launch & Continuous Monitoring",
          desc: "90-day growth roadmaps, site content inventories, backlink audits, and multi-prompt Share-of-Voice tracking.",
          tags: ["SEO Start Here", "90-Day Strategy Plan", "Opportunity Research", "Site Content Inventory", "Programmatic SEO Plan", "Backlink Profile Review", "Performance & Change Monitor", "Impact Attribution"],
          to: "/build?utm_source=home_matrix",
          cta: "Request Store Roadmap →",
        },
      ];

  const mergedFaqs = zh
    ? [
        {
          q: "我还没建独立站，或者刚起步，应该从哪一步开始？",
          a: "直接从第 1 步开始：先看 /build 里的外贸 B2B 或 Shopify DTC 起步方案，也可以先用我们的免费退货/税务/JSON-LD 生成器把欧美合规政策准备好，再预约免费评估。",
        },
        {
          q: "我已经有 Shopify / 独立站了，怎么检查退货税务和 AI 搜索（GEO）有没有问题？",
          a: "无需登录，先用 /tools/shopify-tax-threshold-checker 自测美/欧/英税款门槛，再用 /check 输入域名跑一次 15 秒免费体检，直接看到 ChatGPT/Perplexity 排名、错价和 JSON-LD 缺口。",
        },
        {
          q: "退货和税务政策为什么要和 GEO（JSON-LD）放在一起做？",
          a: "2026 年的 ChatGPT Shopping、Perplexity 和 Google Merchant Center 会直接读取商品页和组织级的 hasMerchantReturnPolicy 与 shippingDetails 字段。政策文本、结账税费与 JSON-LD 三者一致，既能降拒付，又能提高 AI 推荐率。",
        },
        {
          q: "必须先安装 Shopify App 才能用这些功能吗？",
          a: "不需要。所有合规生成器、税款门槛自测、建站咨询以及 15 秒实时 AI 体检都免登录免费使用；如果你需要全店批量修复 JSON-LD 和每周自动错价监控，再安装 Shopify App 即可。",
        },
      ]
    : [
        {
          q: "I don't have a store yet—where should I start?",
          a: "Start at Stage 01 on /build to compare our B2B Export and Shopify DTC setup packs, or generate your English return/shipping/tax policies for free first using our Compliance Generator.",
        },
        {
          q: "I already have a Shopify store. How do I audit my tax setup and AI visibility?",
          a: "No login required: check US/EU/UK tax thresholds with our Tax Checker, then run a 15-second audit on /check to see live ChatGPT/Perplexity rankings, price mismatches, and JSON-LD conflicts.",
        },
        {
          q: "Why combine return/tax compliance with AI Search (GEO)?",
          a: "Modern AI shopping assistants and Google Merchant Center parse hasMerchantReturnPolicy, shippingDetails, and tax-inclusive DDP policies directly. Keeping policies, checkout taxes, and JSON-LD aligned cuts chargebacks and boosts AI recommendations.",
        },
        {
          q: "Do I need to install the Shopify app first?",
          a: "No. The policy & tax generator, threshold checker, turnkey setup consultation, and 15-second live AI check all run in your browser with zero login.",
        },
      ];

  return (
    <div className="lp">
      <PublicView event="landing" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(origin)) }} />

      <div className="lp-wrap">
        <header className="lp-nav">
          <Link to="/" className="lp-brand">
            <span className="lp-mark" aria-hidden="true">R</span>RankPulse
          </Link>
          <nav className="lp-links" aria-label="Main">
            <a href="#pipeline">{zh ? "全流程" : "Workflow"}</a>
            <Link to="/build" reloadDocument>{zh ? "建站方案" : "Store Setup"}</Link>
            <Link to="/skills" reloadDocument>{zh ? "GEO 工具库" : "GEO Skills"}</Link>
            <a href="#free-tools">{t.navTools}</a>
            <Link to="/guide" reloadDocument>{t.navGuide}</Link>
            <Link to="/cases" reloadDocument>{t.navCases}</Link>
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => setLang(e.target.value as LandingLang)}
              style={{ padding: "5px 8px", borderRadius: 8, border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#0F172A", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              {(Object.keys(LANG_LABELS) as LandingLang[]).map((k) => (
                <option key={k} value={k}>{LANG_LABELS[k]}</option>
              ))}
            </select>
            <Link to="/check?utm_source=landing" className="launch-link">{t.navCheck}</Link>
          </nav>
        </header>

        {/* Full-Lifecycle Hero */}
        <section className="signal-hero">
          <svg className="signal-field" viewBox="0 0 1000 500" preserveAspectRatio="none" aria-hidden="true">
            {Array.from({ length: 38 }, (_, i) => (
              <path
                key={i}
                d={"M-30 " + (520 + i * 3) + " C445 " + (490 - i * 5) + ",520 " + (10 + i * 17) + ",1060 " + (50 + i * 5)}
              />
            ))}
          </svg>
          <div className="signal-intro">
            <div className="signal-kicker">
              {zh
                ? "跨境独立站全流程 · 建站 × 退货税务合规 × AI 搜索（GEO）"
                : "Independent Store Full Lifecycle · Build × Tax Compliance × AI Search (GEO)"}
            </div>
            <h1>
              {zh ? "独立站一次做对：" : "Build your store right: "}
              <em>{zh ? "建站、退货税务与 GEO 全打通" : "Setup, Tax Compliance & AI GEO"}</em>
            </h1>
            <p>
              {zh
                ? "覆盖 6 大增长模块 × 52 项 SEO / AEO / GEO 实战能力：从 0 到 1 搭建外贸 B2B / Shopify 独立站、配齐欧美退货与税务合规，到借壳大平台占位、内容 40 分质检与 ChatGPT / Perplexity / DeepSeek 实时监控——一套体系全打通。"
                : "Powered by 6 growth modules × 52 battle-tested SEO, AEO & GEO workflows: launch a clean B2B or Shopify store, align US/EU/UK tax & return compliance, run Parasite SEO & 40-point content QA, and track ChatGPT, Perplexity & DeepSeek visibility in one place."}
            </p>
            <div className="lp-cta-row">
              <Link to="/build?utm_source=landing&utm_medium=hero" className="lp-btn lp-btn-brand" style={{ background: "#10B981", color: "#052E16", fontWeight: 800 }}>
                {zh ? "0→1 独立站建站与合规方案 →" : "Turnkey Store Setup & Compliance →"}
              </Link>
              <Link to="/check?utm_source=landing&utm_medium=hero" className="lp-btn lp-btn-light">
                {zh ? "已有站点？15 秒免费 GEO 体检 →" : "Live 15s AI Check →"}
              </Link>
              <Link to="/tools/shopify-policy-tax-generator?utm_source=landing&utm_medium=hero" className="lp-btn lp-btn-ghost">
                {zh ? "免费退货/税务生成器" : "Free Policy & Tax Generator"}
              </Link>
            </div>
            <small>
              {zh
                ? "外贸 B2B & Shopify DTC 均适用 · 免费工具与 15 秒体检均免登录 · 保留 Shopify App 一键同步能力"
                : "Built for B2B Export & Shopify DTC · Free generators & 15s live check require no login · Optional Shopify App for automation"}
            </small>
          </div>

          {/* Interactive 3-Stage Blueprint Card */}
          <div className="proof-shell">
            <div className="proof-card">
              <div className="proof-line">
                <b>{zh ? "独立站 3 步全流程交付" : "3-Stage Store Blueprint"}</b>
                <span>{zh ? "点击切换阶段" : "Interactive preview"}</span>
              </div>
              <div className="proof-switch" role="group" aria-label="Lifecycle stage" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
                <button type="button" aria-pressed={stageTab === 0} onClick={() => setStageTab(0)}>
                  {zh ? "01 建站" : "01 Build"}
                </button>
                <button type="button" aria-pressed={stageTab === 1} onClick={() => setStageTab(1)}>
                  {zh ? "02 退货税务" : "02 Tax"}
                </button>
                <button type="button" aria-pressed={stageTab === 2} onClick={() => setStageTab(2)}>
                  {zh ? "03 GEO 监控" : "03 GEO"}
                </button>
              </div>

              {stageTab === 0 && (
                <div style={{ display: "grid", gap: 12, paddingTop: 14 }}>
                  <div style={{ padding: "12px 14px", borderRadius: 12, background: "#F5F7FC", border: "1px solid #E2E6F3" }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "#065F46" }}>
                      {zh ? "✓ 外贸 B2B 询盘站 / Shopify DTC 精装" : "✓ Export B2B & Shopify DTC Storefronts"}
                    </div>
                    <div style={{ fontSize: 12.5, color: "#334155", marginTop: 6, lineHeight: 1.55 }}>
                      {zh
                        ? "纯文本 HTML 参数表 + 服务端价格直出 + 0 KB 主题污染，上线即被 Google 与 AI 读懂。"
                        : "Plain-HTML specs, server-rendered prices & zero theme bloat—readable by buyers and AI crawlers."}
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 12.5 }}>
                    <div style={{ padding: "10px 12px", borderRadius: 10, background: "#ECFDF5", border: "1px solid #A7F3D0", color: "#065F46" }}>
                      <strong style={{ display: "block", fontSize: 13, color: "#064E3B", marginBottom: 2 }}>robots.txt</strong>
                      <span>{zh ? "AI 爬虫放行" : "AI bots allowed"}</span>
                    </div>
                    <div style={{ padding: "10px 12px", borderRadius: 10, background: "#EEF2FF", border: "1px solid #C7D2FE", color: "#3730A3" }}>
                      <strong style={{ display: "block", fontSize: 13, color: "#312E81", marginBottom: 2 }}>/llms.txt</strong>
                      <span>{zh ? "官方目录直达" : "Official index"}</span>
                    </div>
                  </div>
                  <Link
                    to="/build?utm_source=hero_card"
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#5142B6", fontSize: 13, fontWeight: 700, textDecoration: "none", marginTop: 4 }}
                  >
                    <span>{zh ? "查看建站起步包与免费评估" : "Compare B2B & Shopify setup packs"}</span>
                    <span>↗</span>
                  </Link>
                </div>
              )}

              {stageTab === 1 && (
                <div style={{ display: "grid", gap: 12, paddingTop: 14 }}>
                  <div style={{ padding: "12px 14px", borderRadius: 12, background: "#F5F7FC", border: "1px solid #E2E6F3" }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "#92400E" }}>
                      {zh ? "✓ 欧美税务 + 退货运费 + 防拒付全套" : "✓ US/EU/UK Tax + Return Policy + JSON-LD"}
                    </div>
                    <div style={{ fontSize: 12.5, color: "#334155", marginTop: 6, lineHeight: 1.55 }}>
                      {zh
                        ? "覆盖美国州税 Nexus、欧盟 IOSS €150、英国 VAT £135 与 DDP 包税，同步生成英文政策页和 JSON-LD。"
                        : "Covers US Economic Nexus, EU IOSS (€150), UK VAT (£135), DDP copy, and MerchantReturnPolicy JSON-LD."}
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 12.5 }}>
                    <div style={{ padding: "10px 12px", borderRadius: 10, background: "#FFFBEB", border: "1px solid #FDE68A", color: "#92400E" }}>
                      <strong style={{ display: "block", fontSize: 13, color: "#78350F", marginBottom: 2 }}>DDP / IOSS</strong>
                      <span>{zh ? "结账无惊吓税费" : "Zero surprise fees"}</span>
                    </div>
                    <div style={{ padding: "10px 12px", borderRadius: 10, background: "#EEF2FF", border: "1px solid #C7D2FE", color: "#3730A3" }}>
                      <strong style={{ display: "block", fontSize: 13, color: "#312E81", marginBottom: 2 }}>JSON-LD</strong>
                      <span>{zh ? "退货+运费同步" : "Return + Shipping"}</span>
                    </div>
                  </div>
                  <Link
                    to="/tools/shopify-policy-tax-generator?utm_source=hero_card"
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#5142B6", fontSize: 13, fontWeight: 700, textDecoration: "none", marginTop: 4 }}
                  >
                    <span>{zh ? "立即免费生成英文政策与 JSON-LD" : "Open free Policy & Tax Generator"}</span>
                    <span>↗</span>
                  </Link>
                </div>
              )}

              {stageTab === 2 && (
                <div>
                  <div className="proof-switch" role="group" aria-label="Example observation" style={{ marginTop: 10 }}>
                    <button type="button" aria-pressed={!rechecked} onClick={() => setRechecked(false)}>{t.proofInit}</button>
                    <button type="button" aria-pressed={rechecked} onClick={() => setRechecked(true)}>{t.proofAfter}</button>
                  </div>
                  <div className="proof-values" data-match={rechecked} style={{ marginTop: 10 }}>
                    <div>{t.proofShopPrice}<strong>$129</strong></div>
                    <div>{t.proofAiQuote}<strong>{rechecked ? "$129" : "$159"}</strong></div>
                  </div>
                  <div className="proof-warning" data-match={rechecked} aria-live="polite">
                    <b>{rechecked ? t.proofMatch : t.proofMismatch}</b>
                    <span>{rechecked ? t.proofVerified : t.proofMismatchTag}</span>
                  </div>
                  <Link
                    to="/check?utm_source=hero_card"
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#5142B6", fontSize: 13, fontWeight: 700, textDecoration: "none", marginTop: 14 }}
                  >
                    <span>{zh ? "立即 15 秒免费体检我的独立站" : "Run a live 15s AI check"}</span>
                    <span>↗</span>
                  </Link>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Core 3-Stage Pipeline Section */}
        <section className="lp-section" id="pipeline">
          <div className="lp-heading">{zh ? "核心架构 · 三步闭环" : "END-TO-END WORKFLOW"}</div>
          <h2 className="lp-h2">
            {zh
              ? "一个独立站从 0 到稳定出单，这三步必须一次打通"
              : "Three connected stages from store launch to AI-driven orders"}
          </h2>
          <div className="lp-grid3">
            {pipeline.map((stage, idx) => (
              <article
                key={stage.n}
                className="lp-card"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  border: idx === 0 ? "1.5px solid #5040BC" : undefined,
                }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                    <span className="lp-step-n" style={{ margin: 0 }}>{stage.n}</span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 800,
                        padding: "3px 9px",
                        borderRadius: 999,
                        background: idx === 0 ? "#EEF2FF" : idx === 1 ? "#FEF3C7" : "#ECFDF5",
                        color: idx === 0 ? "#4338CA" : idx === 1 ? "#92400E" : "#065F46",
                      }}
                    >
                      {stage.tag}
                    </span>
                  </div>
                  <h3 style={{ margin: "0 0 8px" }}>{stage.title}</h3>
                  <p style={{ margin: "0 0 12px" }}>{stage.desc}</p>
                  <ul style={{ margin: "0 0 16px", paddingLeft: 16, display: "grid", gap: 6, fontSize: 12.5, color: "#334155", lineHeight: 1.5 }}>
                    {stage.bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </div>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", paddingTop: 6 }}>
                  <Link
                    to={stage.primaryTo}
                    style={{
                      padding: "8px 14px",
                      borderRadius: 8,
                      background: idx === 0 ? "#5040BC" : "#0F172A",
                      color: "#FFFFFF",
                      fontSize: 12.5,
                      fontWeight: 700,
                      textDecoration: "none",
                    }}
                  >
                    {stage.primaryLabel}
                  </Link>
                  <Link
                    to={stage.secondaryTo}
                    style={{ fontSize: 12.5, fontWeight: 700, color: "#4338CA", textDecoration: "none" }}
                  >
                    {stage.secondaryLabel} ↗
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* 6 Modules x 52 Skills Capability Matrix */}
        <section className="lp-section" id="capability-matrix">
          <div className="lp-heading">{zh ? "完整能力体系 · 6 大模块 × 52 项实战技能" : "COMPLETE CAPABILITY MATRIX · 6 MODULES × 52 SKILLS"}</div>
          <h2 className="lp-h2">
            {zh
              ? "不止测排名：覆盖独立站建站、AEO/GEO、站外占位、内容质检与技术监测全链路"
              : "Beyond rank checking: 52 structured workflows across AI Search, Parasite SEO, Compliance, Content & Tech"}
          </h2>
          <div className="lp-grid3">
            {sixModules.map((mod) => (
              <article
                key={mod.id}
                className="lp-card"
                style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 14 }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                    <span className="lp-step-n" style={{ margin: 0 }}>{mod.id}</span>
                    <span style={{ fontSize: 11, fontWeight: 800, padding: "3px 9px", borderRadius: 999, background: "#EEF2FF", color: "#4338CA" }}>
                      {mod.count}
                    </span>
                  </div>
                  <h3 style={{ margin: "0 0 8px" }}>{mod.title}</h3>
                  <p style={{ margin: "0 0 12px" }}>{mod.desc}</p>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {mod.tags.map((tag) => (
                      <span
                        key={tag}
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          padding: "3px 8px",
                          borderRadius: 6,
                          background: "#F1F5F9",
                          color: "#334155",
                          border: "1px solid #E2E8F0",
                        }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
                <div style={{ paddingTop: 6 }}>
                  <Link
                    to={mod.to}
                    reloadDocument
                    style={{ fontSize: 12.5, fontWeight: 800, color: "#4F46E5", textDecoration: "none" }}
                  >
                    {mod.cta}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Free Self-Serve Tools Matrix */}
        <section className="lp-section" id="free-tools">
          <div className="lp-heading">{zh ? "免费自助工具箱（合规 + 税务 + GEO）" : t.navTools}</div>
          <h2 className="lp-h2">
            {zh
              ? "全部免登录免费用：先自己测清楚、生成好，再决定要不要深度合作"
              : "Free self-serve tools for tax compliance, policies, and live AI visibility"}
          </h2>
          <div className="lp-grid3">
            {freeTools.map((tool, idx) => {
              const labels: Record<LandingLang, Array<[string, string]>> = {
                en: [],
                zh: [
                  ["AI 价格错价检测", "对比店铺公开美元售价与 AI 实时报价，核对币种与引用来源。"],
                  ["ChatGPT 商品可见度检测", "输入买家问题，查看 ChatGPT 推荐了哪些商品及是否出现你的域名。"],
                  ["Shopify AI 搜索体检", "同步检查爬虫可读性与实时购物回答，定位缺失商品信息。"],
                  ["AI 品牌提及统计", "统计 AI 回答中品牌被提及的次数（仅提及不代表推荐排名）。"],
                  ["Shopify 知识库核验", "对比政策页退货天数与 Agentic 知识库已发布事实是否一致。"],
                  ["Shopify 税款与 VAT 门槛自测", "开启 Shopify 收税前自查美国州税、英国 VAT 与欧盟 IOSS 门槛，避免结账突然多出税费导致弃单。"],
                  ["退货 / 运费 / 税务合规生成器", "一键生成标准英文退货与运费税务政策、欧美税务与防拒付自查清单，以及 Shopify hasMerchantReturnPolicy JSON-LD。"],
                ],
                ja: [
                  ["AI価格チェック", "公開USD価格とAIのリアルタイム提示価格を比較します。"],
                  ["ChatGPT可視性チェック", "購入者の質問で自社ドメインが表示されるか確認します。"],
                  ["Shopify AI検索監査", "クローラー対応状況とAIの回答を同時に監査します。"],
                  ["AIブランド言及チェック", "保存されたAI回答内のブランド言及回数をカウントします。"],
                  ["Shopify知識ベース確認", "ポリシーページと公開済みナレッジの整合性を比較します。"],
                  ["Shopify 税金・VAT 基準チェック", "Shopifyの税徴収を有効にする前に米国州税・英国VAT・EU IOSS基準を確認します。"],
                  ["返品・配送・税務ポリシー＆JSON-LD生成", "Shopify用英語ポリシー、欧米税務チェックリスト、JSON-LDを一括生成。"],
                ],
                de: [
                  ["KI-Preis-Checker", "Vergleicht Ihren USD-Shoppreis mit einer Live-KI-Angabe."],
                  ["ChatGPT-Sichtbarkeit", "Prüft, ob Ihre Domain bei Käuferfragen erscheint."],
                  ["Shopify KI-Audit", "Prüft Crawler-Lesbarkeit und Live-Shopping-Antworten."],
                  ["KI-Markenerwähnungen", "Zählt exakte Markenerwähnungen in einer KI-Antwort."],
                  ["Shopify Knowledge-Check", "Vergleicht Rückgaberichtlinien mit veröffentlichten Fakten."],
                  ["Shopify Steuer- & VAT-Schwellenwert", "Prüft US-Nexus-, UK-VAT- und EU-IOSS-Grenzen vor Aktivierung."],
                  ["Rückgabe-, Versand- & Steuer-Generator", "Erstellt englische Richtlinien, Steuer-Checklisten und JSON-LD."],
                ],
                fr: [
                  ["Vérificateur de prix IA", "Compare votre prix USD public avec une citation IA en direct."],
                  ["Visibilité ChatGPT", "Vérifie si votre domaine apparaît dans les réponses."],
                  ["Audit Recherche IA", "Analyse la lisibilité par les robots et les réponses d'achat."],
                  ["Mentions de marque IA", "Compte les mentions exactes de votre marque par l'IA."],
                  ["Vérificateur Knowledge Base", "Compare vos politiques de retour aux faits publiés."],
                  ["Seuil Taxe & TVA Shopify", "Vérifie les seuils US Nexus, TVA UK et IOSS UE avant d'activer."],
                  ["Générateur Retours, Livraison & Taxes", "Génère vos politiques anglaises, check-lists fiscales et JSON-LD."],
                ],
                es: [
                  ["Verificador de precios IA", "Compara tu precio público en USD con una cita IA en vivo."],
                  ["Visibilidad en ChatGPT", "Comprueba si tu dominio aparece ante preguntas de compra."],
                  ["Auditoría IA de Shopify", "Revisa la legibilidad de rastreo junto con respuestas en vivo."],
                  ["Menciones de marca IA", "Cuenta menciones exactas de tu marca en respuestas IA."],
                  ["Verificador Knowledge Base", "Compara tus políticas de devolución con los hechos publicados."],
                  ["Umbral de Impuestos y VAT Shopify", "Verifica umbrales de US Nexus, VAT UK e IOSS UE antes de activar."],
                  ["Generador de Políticas y JSON-LD Fiscal", "Genera políticas en inglés, listas fiscales y JSON-LD para Shopify."],
                ],
              };
              const tr = labels[lang]?.[idx];
              const isBrowser = tool.mode === "policy" || tool.mode === "mention" || tool.mode === "tax" || tool.mode === "compliance";
              const badge = isBrowser
                ? (zh ? "浏览器本地 · 免费" : "IN YOUR BROWSER")
                : (zh ? "15 秒实时体检" : "LIVE CHECK");
              return (
                <Link className="lp-card" key={tool.slug} to={"/tools/" + tool.slug + "?utm_source=landing"}>
                  <small>{badge}</small>
                  <h3>{tr ? tr[0] : tool.title} ↗</h3>
                  <p>{tr ? tr[1] : tool.detail}</p>
                </Link>
              );
            })}
            <Link className="lp-card lp-example" to="/sample-report">
              <small>{zh ? "示例报告" : "WALKTHROUGH"}</small>
              <h3>{t.proofExplore} ↗</h3>
              <p>
                {zh
                  ? "查看如何解读 AI 回答、核对引用来源并决定独立站整改优先级。"
                  : "See how to read an AI answer, check its sources and decide what to fix before running your own check."}
              </p>
            </Link>
          </div>
        </section>

        {/* Stage 3 Product Demo Video */}
        <section style={{ margin: "28px 0", padding: "28px", borderRadius: 20, background: "linear-gradient(135deg, #0F172A 0%, #1E293B 100%)", color: "#FFFFFF", boxShadow: "0 20px 44px rgba(15,23,42,0.12)" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 24, alignItems: "center" }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#34D399", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>
                {zh ? "▶ 第 3 步实操演示 · GEO 与错价监控" : t.videoKicker}
              </div>
              <h2 style={{ margin: "0 0 12px", fontSize: 25, fontWeight: 900, lineHeight: 1.22, color: "#FFFFFF" }}>
                {t.videoTitle}
              </h2>
              <p style={{ margin: "0 0 18px", fontSize: 14, lineHeight: 1.6, color: "#CBD5E1" }}>
                {t.videoDesc}
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <Link to="/check?mode=price&utm_source=landing_video" style={{ padding: "10px 18px", borderRadius: 10, background: "#10B981", color: "#064E3B", fontWeight: 800, fontSize: 13, textDecoration: "none" }}>
                  {t.videoBtn1}
                </Link>
                {listing && (
                  <StoreLink
                    url={listing}
                    label={zh ? "前往 Shopify 应用商店 ↗" : "View on Shopify App Store ↗"}
                  />
                )}
              </div>
            </div>
            <div style={{ position: "relative", borderRadius: 14, overflow: "hidden", border: "1px solid rgba(255,255,255,0.14)", background: "#020617" }}>
              <video controls playsInline preload="metadata" style={{ width: "100%", height: "auto", display: "block" }}>
                <source src="/demo-v3.mp4" type="video/mp4" />
              </video>
            </div>
          </div>
        </section>

        {/* Case Studies */}
        <section id="case-studies" style={{ margin: "28px 0 36px" }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#5040BC", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>
            {t.casesKicker}
          </div>
          <h2 style={{ margin: "0 0 18px", fontSize: 24, fontWeight: 900, color: "#0F172A" }}>
            {t.casesTitle}
          </h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 18 }}>
            {t.cases.map((cs, idx) => (
              <div key={cs.title} style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 16, padding: 24, boxShadow: "0 8px 24px rgba(15,23,42,0.04)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <strong style={{ fontSize: 16, color: "#0F172A" }}>{cs.title}</strong>
                  <span style={{ fontSize: 11, fontWeight: 800, padding: "4px 10px", borderRadius: 999, background: idx === 0 ? "#ECFDF5" : "#EEF2FF", color: idx === 0 ? "#047857" : "#4338CA" }}>
                    {cs.tag}
                  </span>
                </div>
                <div style={{ display: "grid", gap: 8, fontSize: 13, lineHeight: 1.6, color: "#475569" }}>
                  <div>{cs.before}</div>
                  <div>{cs.fix}</div>
                  <div style={{ color: "#059669", fontWeight: 600 }}>{cs.after}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section className="lp-section">
          <div className="lp-heading">FAQ</div>
          <h2 className="lp-h2">{t.faqTitle}</h2>
          <div className="lp-faq">
            {mergedFaqs.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Dual Bottom CTA */}
        <section
          style={{
            marginTop: 40,
            marginBottom: 24,
            background: "#191D21",
            color: "#F8FAFC",
            borderRadius: 20,
            padding: "34px 30px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 24,
            border: "1px solid #2D333B",
          }}
        >
          <div style={{ maxWidth: 580 }}>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#34D399", marginBottom: 8 }}>
              {zh ? "两种起步方式 · 按你的当前阶段选" : "TWO WAYS TO START"}
            </div>
            <h2 style={{ fontSize: 25, fontWeight: 800, margin: "0 0 10px", lineHeight: 1.25, color: "#FFFFFF" }}>
              {zh
                ? "准备从 0 建独立站，还是先给老站做一次 15 秒免费体检？"
                : "Launching a new store, or auditing an existing storefront?"}
            </h2>
            <p style={{ fontSize: 14, color: "#94A3B8", margin: 0, lineHeight: 1.6 }}>
              {zh
                ? "新站可以直接预约建站 + 退货税务合规 + GEO 落地评估；已有独立站可以直接跑 /check，15 秒看到真实 AI 排名与源码缺口。"
                : "Start with our turnkey store setup & tax compliance roadmap, or run a free 15-second live AI check on your existing domain."}
            </p>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Link
              to="/build?utm_source=landing&utm_medium=bottom_cta"
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: "13px 22px",
                borderRadius: 10,
                background: "#10B981",
                color: "#052E16",
                fontWeight: 800,
                fontSize: 14,
                textDecoration: "none",
              }}
            >
              {zh ? "预约建站与合规评估 →" : "Request Store Setup Plan →"}
            </Link>
            <Link
              to="/check?utm_source=landing&utm_medium=bottom_cta"
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: "13px 20px",
                borderRadius: 10,
                background: "#BA5B2D",
                color: "#FFFFFF",
                fontWeight: 800,
                fontSize: 14,
                textDecoration: "none",
              }}
            >
              {zh ? "15 秒免费 AI 体检 →" : t.ctaPrice}
            </Link>
          </div>
        </section>

        <footer className="lp-footer">
          <span>© {new Date().getFullYear()} RankPulse · Independent Store Build, Tax Compliance &amp; GEO</span>
          <span>
            <Link to="/build">Store Setup</Link>
            <Link to="/skills">GEO Skills</Link>
            <Link to="/compare">Compare</Link>
            <Link to="/tools/shopify-policy-tax-generator">Policy &amp; Tax Generator</Link>
            <Link to="/check?utm_source=landing">Free AI checker</Link>
            <Link to="/sample-report">Sample report</Link>
            <Link to="/ai-price-error-index">Price error index</Link>
            <Link to="/privacy">Privacy</Link>
          </span>
        </footer>
      </div>
    </div>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  return boundary.error(error);
}

export const headers: HeadersFunction = () => publicPageHeaders({ "Cache-Control": "public, max-age=300" });
