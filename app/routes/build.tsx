import { useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "@remix-run/react";
import prisma from "../db.server";
import { DEFAULT_SITE_URL, publicSiteUrl } from "../services/site-url";
import { listingUrl } from "../services/acquisition";
import { publicPageHeaders } from "../services/security-headers.server";
import { getTrustedClientIp } from "../services/check.server";
import { sendLeadNotificationEmail } from "../services/mailer.server";
import { logWarn } from "../services/logger.server";
import { LANG_LABELS, usePersistedLang, type LandingLang } from "../utils/landing-i18n";
import discoveryStyles from "../styles/discovery.css?url";

export const links = () => [{ rel: "stylesheet", href: discoveryStyles }];

export const loader = async () => {
  return {
    origin: publicSiteUrl(),
    listing: listingUrl(process.env.SHOPIFY_APP_STORE_URL),
  };
};

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  const SITE_URL = data?.origin ?? DEFAULT_SITE_URL;
  const title = "Turnkey Independent Store Setup: Shopify / B2B + Tax Compliance + GEO | RankPulse";
  const desc =
    "Launch an export B2B or Shopify DTC independent store built right from day one—return & shipping/tax compliance (US Nexus, EU IOSS, UK VAT), clean Product JSON-LD, and AI Search (GEO) readiness.";
  return [
    { title },
    { name: "description", content: desc },
    { tagName: "link", rel: "canonical", href: `${SITE_URL}/build` },
    { property: "og:title", content: title },
    { property: "og:description", content: desc },
    { property: "og:type", content: "website" },
    { property: "og:url", content: `${SITE_URL}/build` },
  ];
};

const ipBuildHits = new Map<string, number[]>();

function allowBuildSubmit(ip: string): boolean {
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  if (ipBuildHits.size > 2000) ipBuildHits.clear();
  const list = (ipBuildHits.get(ip) || []).filter((t) => now - t < windowMs);
  if (list.length >= 5) return false;
  list.push(now);
  ipBuildHits.set(ip, list);
  return true;
}

function cleanText(raw: string, maxLen: number): string {
  return raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af.,\-_/@:+() ]/g, "")
    .trim()
    .slice(0, maxLen);
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== url.host) {
        return json({ ok: false as const, error: "Cross-origin requests are not allowed." }, { status: 403 });
      }
    } catch {
      return json({ ok: false as const, error: "Invalid request origin." }, { status: 403 });
    }
  }

  const ip = getTrustedClientIp(request);
  if (!allowBuildSubmit(ip)) {
    return json({ ok: false as const, error: "Too many submissions. Please try again later." }, { status: 429 });
  }

  const fd = await request.formData();
  const email = cleanText(String(fd.get("email") || ""), 120).toLowerCase();
  const contact = cleanText(String(fd.get("contact") || ""), 60);
  const pkg = cleanText(String(fd.get("package") || "Shopify DTC"), 40);
  const market = cleanText(String(fd.get("market") || "US/EU"), 40);
  const domainRaw = cleanText(String(fd.get("domain") || ""), 100).toLowerCase();
  const notes = cleanText(String(fd.get("notes") || ""), 180);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ ok: false as const, error: "Please enter a valid email address." }, { status: 400 });
  }

  const storeDomain = (domainRaw || "new-store-inquiry")
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .slice(0, 100);
  const keyword = `[BUILD:${pkg}] ${market}${contact ? ` | ${contact}` : ""}${notes ? ` | ${notes}` : ""}`.slice(0, 180);

  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([email, storeDomain])}, 0))`;
      const updated = await tx.waitlistLead.updateMany({
        where: { email, storeDomain },
        data: { keyword, lastRank: null },
      });
      if (!updated.count) {
        await tx.waitlistLead.createMany({
          data: [{ email, storeDomain, keyword, lastRank: null }],
          skipDuplicates: true,
        });
      }
    });
  } catch (err) {
    logWarn("[/build] waitlistLead persist skipped", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  sendLeadNotificationEmail({
    email,
    storeDomain,
    keyword,
    engineLabel: "Turnkey Store Setup Inquiry",
    lastRank: null,
    createdAt: new Date().toISOString(),
  }).catch(() => {});

  return json({ ok: true as const, submittedPkg: pkg, submittedEmail: email });
};

export default function BuildPage() {
  const { origin } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const [lang, setLang] = usePersistedLang();
  const [selectedPkg, setSelectedPkg] = useState("Shopify DTC 起步包");
  const zh = lang === "zh";
  const submitting = navigation.state === "submitting";

  const packages = [
    {
      id: "b2b",
      badge: zh ? "工厂 / 外贸 / 定制品类" : "Manufacturers & Exporters",
      name: zh ? "外贸 B2B 询盘独立站起步包" : "Export B2B Inquiry Storefront Pack",
      tagline: zh
        ? "专为工厂、贸易商与机械/定制行业打造，拒绝纯图片画册站，让 Google 和 ChatGPT 都能读懂你的产品参数并带来精准询盘。"
        : "Built for factories & exporters—structured HTML spec tables (never PNG-only), anti-spam inquiry capture, and AI search discoverability from day one.",
      highlights: zh
        ? [
            "多语言响应式独立站搭建（品牌首页 + 产品目录 + 参数详情页 + 询盘表单）",
            "产品规格表全部采用纯文本 HTML 结构（AI 爬虫可直接提取型号、材质、MOQ 与交期）",
            "全套英文合规政策页（Privacy、Terms、Sample/Warranty & Shipping 说明）",
            "底层技术 SEO & GEO 一次配齐：robots.txt 放行 AI 爬虫 + Organization/Product JSON-LD + /llms.txt",
            "交付前全站 15 项技术体检 + ChatGPT / Perplexity 实测复盘报告",
          ]
        : [
            "Responsive multi-language B2B website (Home, Catalog, Spec PDPs & Quote Forms)",
            "Plain-HTML spec tables so Google & AI crawlers parse SKUs, materials, MOQ & lead times",
            "Complete English legal & trust pages (Privacy, Terms, Warranty & Shipping)",
            "Technical SEO + GEO foundation: AI-friendly robots.txt, clean JSON-LD & /llms.txt",
            "Pre-launch 15-point technical audit + live ChatGPT & Perplexity visibility check",
          ],
      cta: zh ? "咨询 B2B 建站方案" : "Inquire about B2B Pack",
      pkgValue: zh ? "外贸 B2B 询盘站起步包" : "Export B2B Storefront Pack",
    },
    {
      id: "dtc",
      badge: zh ? "跨境品牌 / 亚马逊转型 / 热门" : "Cross-Border DTC · Most Popular",
      name: zh ? "Shopify DTC 独立站 + 税务合规 + GEO 全包" : "Shopify DTC + Tax Compliance + GEO Pack",
      tagline: zh
        ? "跳过新手 90% 会踩的建站、收款风控与税务坑：建站、退货/运费/欧美税务合规、底层 JSON-LD 与 AI 搜索推荐一次跑通。"
        : "Skip the rookie traps that cause checkout drop-offs and payment holds—store build, return/shipping/tax compliance, and AI shopping readiness in one turnkey setup.",
      highlights: zh
        ? [
            "高转化 Shopify 独立站精装（无冗余慢插件，0 KB 主题污染，移动端首屏极速加载）",
            "欧美税务与收款合规配置：美国州税 Economic Nexus 避坑、欧盟 IOSS / 英国 UK VAT & DDP 包税设置",
            "全套英文合规政策页（Return & Refund、Shipping & Tax、Privacy、Terms）+ PayPal/Stripe 防拒付检查",
            "商品页无 JS 价格直出 + 唯一 ProductGroup + hasMerchantReturnPolicy + shippingDetails JSON-LD",
            "赠送 /llms.txt 配置 + 30 天内一次 AI 搜索排名与错价复测跟踪",
          ]
        : [
            "High-converting Shopify setup with clean theme code and fast mobile rendering",
            "US Sales Tax Nexus, EU IOSS (€150), UK VAT (£135) & DDP tax-inclusive configuration",
            "Full English Return, Shipping/Tax & Privacy policies + PayPal/Stripe chargeback checklist",
            "No-JS price rendering + unified ProductGroup, hasMerchantReturnPolicy & shippingDetails JSON-LD",
            "Includes /llms.txt setup + 30-day follow-up AI visibility & price-accuracy recheck",
          ],
      cta: zh ? "咨询 Shopify DTC 全包方案" : "Inquire about Shopify DTC Pack",
      pkgValue: zh ? "Shopify DTC 起步包" : "Shopify DTC Full Pack",
      featured: true,
    },
  ];

  const steps = zh
    ? [
        { n: "01", t: "需求与品类诊断", d: "确认目标市场（美/欧/英/全球）、B2B 还是 DTC、核心产品卖点与收款/物流现状。" },
        { n: "02", t: "建站与税务合规搭建", d: "完成主题装修、商品结构化上架、退货/运费/隐私英文政策页及欧美税务规则配置。" },
        { n: "03", t: "技术 SEO + GEO 校验", d: "核验 robots.txt、无 JS 价格可读性、JSON-LD 无冲突与 /llms.txt 目录。" },
        { n: "04", t: "上线交接与复测", d: "完整账号权限归你所有，附赠操作清单，并在上线后复测 AI 搜索引用效果。" },
      ]
    : [
        { n: "01", t: "Discovery & Market Audit", d: "Align on target markets (US/EU/UK), B2B vs. DTC model, payment gateways, and shipping structure." },
        { n: "02", t: "Store Build & Compliance", d: "Launch clean theme layout, structured PDPs, English return/shipping/tax policies, and tax guardrails." },
        { n: "03", t: "Technical SEO & GEO QA", d: "Verify AI crawler access, no-JS price markup, conflict-free JSON-LD, and /llms.txt." },
        { n: "04", t: "Handover & Recheck", d: "100% ownership stays with you, plus a live post-launch AI search visibility verification." },
      ];

  const serviceJsonLd = {
    "@context": "https://schema.org",
    "@type": "Service",
    name: "RankPulse Turnkey Independent Store Setup, Tax Compliance & GEO",
    provider: { "@type": "Organization", name: "RankPulse", url: origin },
    areaServed: ["US", "EU", "GB", "CN"],
    description:
      "End-to-end B2B export and Shopify DTC independent store setup including return/shipping/tax compliance policies, JSON-LD structured data, and AI search optimization.",
    url: `${origin}/build`,
  };

  return (
    <div className="lp">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(serviceJsonLd) }} />
      <div className="lp-wrap">
        <header className="lp-nav">
          <Link to="/" className="lp-brand">
            <span className="lp-mark" aria-hidden="true">R</span>RankPulse
          </Link>
          <nav className="lp-links" aria-label="Main">
            <Link to="/tools/shopify-policy-tax-generator">{zh ? "免费退货税务生成器" : "Policy & Tax Generator"}</Link>
            <Link to="/guide">{zh ? "GEO 指南" : "AI Guide"}</Link>
            <Link to="/cases">{zh ? "实战案例" : "Cases"}</Link>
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
            <Link to="/check?utm_source=build_nav" className="launch-link">{zh ? "免费 AI 体检 →" : "Free check →"}</Link>
          </nav>
        </header>

        {/* Hero */}
        <section
          style={{
            marginTop: 18,
            padding: "42px 32px",
            borderRadius: 22,
            background: "linear-gradient(135deg, #0F172A 0%, #1E1B4B 55%, #0F172A 100%)",
            color: "#F8FAFC",
            border: "1px solid rgba(148,163,184,0.22)",
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 800, color: "#34D399", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 10 }}>
            {zh ? "独立站建站 · 退货税务合规 · GEO 一次落地" : "Turnkey Store Launch · Tax & Policy Compliance · GEO Ready"}
          </div>
          <h1 style={{ margin: "0 0 14px", fontSize: "clamp(28px, 4vw, 42px)", fontWeight: 900, lineHeight: 1.18, maxWidth: 820 }}>
            {zh
              ? "把独立站从 0 到 1 一次建对：建站、退货税务合规与 AI 搜索（GEO）全打通"
              : "Launch your independent store right from day one: Build, Return & Tax Compliance, and AI Search (GEO)"}
          </h1>
          <p style={{ margin: "0 0 24px", fontSize: 15, color: "#CBD5E1", lineHeight: 1.68, maxWidth: 740 }}>
            {zh
              ? "很多卖家花钱找外包套模板建完站，上线才发现：美国/欧盟税费没配对导致结账弃单或拒付、退货政策不合规被支付风控、页面靠 JS 渲染导致 ChatGPT 和 Google 根本读不到。我们由一线独立开发者直接交付，把底层技术、欧美合规政策和 GEO 一次做扎实。"
              : "Most template-built stores launch with hidden blockers: broken tax settings causing checkout drop-offs, missing return policies triggering payment holds, and JS-hidden prices invisible to ChatGPT & Perplexity. We build clean, compliant, AI-readable storefronts from day one."}
          </p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <a
              href="#inquiry"
              style={{ padding: "12px 22px", borderRadius: 10, background: "#10B981", color: "#052E16", fontWeight: 800, fontSize: 14, textDecoration: "none" }}
            >
              {zh ? "预约免费建站评估 →" : "Request Free Setup Plan →"}
            </a>
            <Link
              to="/tools/shopify-policy-tax-generator?utm_source=build_hero"
              style={{ padding: "12px 20px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.25)", color: "#FFFFFF", fontWeight: 700, fontSize: 14, textDecoration: "none" }}
            >
              {zh ? "先免费试用：退货/税务/JSON-LD 生成器 ↗" : "Try Free Policy & Tax Generator ↗"}
            </Link>
          </div>
        </section>

        {/* Two Packages */}
        <section style={{ margin: "36px 0" }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#5040BC", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>
            {zh ? "两大标准化落地起步包" : "Two Focused Launch Packages"}
          </div>
          <h2 style={{ margin: "0 0 20px", fontSize: 26, fontWeight: 900, color: "#0F172A" }}>
            {zh ? "按你的业务类型选择，不花冤枉钱" : "Choose the setup that matches your business model"}
          </h2>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 22 }}>
            {packages.map((p) => (
              <div
                key={p.id}
                style={{
                  background: "#FFFFFF",
                  border: p.featured ? "2px solid #5040BC" : "1px solid #E2E8F0",
                  borderRadius: 18,
                  padding: 26,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  boxShadow: p.featured ? "0 14px 36px rgba(80,64,188,0.12)" : "0 6px 20px rgba(15,23,42,0.04)",
                }}
              >
                <div>
                  <span
                    style={{
                      display: "inline-block",
                      fontSize: 11,
                      fontWeight: 800,
                      padding: "4px 10px",
                      borderRadius: 999,
                      background: p.featured ? "#EEF2FF" : "#F1F5F9",
                      color: p.featured ? "#4338CA" : "#334155",
                      marginBottom: 12,
                    }}
                  >
                    {p.badge}
                  </span>
                  <h3 style={{ margin: "0 0 10px", fontSize: 21, fontWeight: 900, color: "#0F172A" }}>{p.name}</h3>
                  <p style={{ margin: "0 0 18px", fontSize: 13.5, color: "#475569", lineHeight: 1.6 }}>{p.tagline}</p>
                  <ul style={{ margin: "0 0 22px", paddingLeft: 18, display: "grid", gap: 9, fontSize: 13, color: "#1E293B", lineHeight: 1.55 }}>
                    {p.highlights.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                </div>
                <a
                  href="#inquiry"
                  onClick={() => setSelectedPkg(p.pkgValue)}
                  style={{
                    display: "block",
                    textAlign: "center",
                    padding: "12px 18px",
                    borderRadius: 10,
                    background: p.featured ? "#5040BC" : "#0F172A",
                    color: "#FFFFFF",
                    fontWeight: 800,
                    fontSize: 14,
                    textDecoration: "none",
                  }}
                >
                  {p.cta} →
                </a>
              </div>
            ))}
          </div>
        </section>

        {/* Free Compliance Tools Strip */}
        <section
          style={{
            margin: "28px 0",
            padding: "22px 24px",
            borderRadius: 16,
            background: "#F8FAFC",
            border: "1px solid #E2E8F0",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
          }}
        >
          <div style={{ maxWidth: 640 }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "#059669", marginBottom: 4 }}>
              {zh ? "先用免费工具自查 · 无需登录" : "Try our free self-serve tools first · No login"}
            </div>
            <div style={{ fontSize: 16, fontWeight: 800, color: "#0F172A", marginBottom: 4 }}>
              {zh ? "想自己动手配退货政策、算欧美税费门槛？直接免费用" : "Want to DIY your policies or check US/EU/UK tax thresholds first?"}
            </div>
            <div style={{ fontSize: 13, color: "#475569" }}>
              {zh
                ? "我们把独立站最容易踩坑的退货/运费/税务英文政策、JSON-LD 代码和美国州税/EU IOSS 门槛测算全部免费开放。"
                : "Use our free generators for English Return & Shipping/Tax policies, hasMerchantReturnPolicy JSON-LD, and US/UK/EU tax thresholds."}
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link
              to="/tools/shopify-policy-tax-generator"
              style={{ padding: "10px 16px", borderRadius: 10, background: "#0F172A", color: "#FFFFFF", fontWeight: 700, fontSize: 13, textDecoration: "none" }}
            >
              {zh ? "退货/税务/JSON-LD 生成器 ↗" : "Policy & JSON-LD Generator ↗"}
            </Link>
            <Link
              to="/tools/shopify-tax-threshold-checker"
              style={{ padding: "10px 16px", borderRadius: 10, border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#0F172A", fontWeight: 700, fontSize: 13, textDecoration: "none" }}
            >
              {zh ? "欧美税款门槛自测 ↗" : "Tax Threshold Checker ↗"}
            </Link>
          </div>
        </section>

        {/* 4-Step Delivery */}
        <section style={{ margin: "36px 0" }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#5040BC", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>
            {zh ? "交付流程" : "How delivery works"}
          </div>
          <h2 style={{ margin: "0 0 18px", fontSize: 24, fontWeight: 900, color: "#0F172A" }}>
            {zh ? "4 步跑通，全程透明无黑盒" : "4 transparent steps from brief to verified launch"}
          </h2>
          <div className="lp-grid3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            {steps.map((s) => (
              <article className="lp-card" key={s.n}>
                <span className="lp-step-n">{s.n}</span>
                <h3>{s.t}</h3>
                <p>{s.d}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Inquiry Form */}
        <section
          id="inquiry"
          style={{
            margin: "36px 0 28px",
            padding: "30px 28px",
            borderRadius: 20,
            background: "#FFFFFF",
            border: "1px solid #CBD5E1",
            boxShadow: "0 12px 32px rgba(15,23,42,0.06)",
          }}
        >
          <div style={{ maxWidth: 680, margin: "0 auto" }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "#5040BC", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>
              {zh ? "免费获取建站与合规排期方案" : "Get a Free Store Setup & Compliance Plan"}
            </div>
            <h2 style={{ margin: "0 0 8px", fontSize: 24, fontWeight: 900, color: "#0F172A" }}>
              {zh ? "留下你的产品与目标市场，24 小时内给到落地清单与报价" : "Tell us your product & target market—get a tailored roadmap within 24h"}
            </h2>
            <p style={{ margin: "0 0 20px", fontSize: 13.5, color: "#475569", lineHeight: 1.6 }}>
              {zh
                ? "无论你还没买域名，还是已经有旧站想整改退货税务合规与 GEO，都可以直接提交；也可以先测一下现有域名。"
                : "Whether you are starting from scratch or upgrading an existing storefront for tax compliance and AI search, send your details below."}
            </p>

            {actionData?.ok ? (
              <div style={{ padding: "18px 20px", borderRadius: 12, background: "#ECFDF5", border: "1px solid #A7F3D0", color: "#065F46" }}>
                <strong style={{ display: "block", fontSize: 15, marginBottom: 6 }}>
                  {zh ? "✅ 已收到你的独立站需求！" : "✅ Inquiry received!"}
                </strong>
                <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                  {zh
                    ? `我们已记录你的方案意向（${actionData.submittedPkg}），会在 24 小时内通过 ${actionData.submittedEmail} 与你联系并附上针对性排查建议。`
                    : `We've logged your request (${actionData.submittedPkg}) and will reply to ${actionData.submittedEmail} within 24 hours with a concrete setup checklist.`}
                </div>
              </div>
            ) : (
              <Form method="post" style={{ display: "grid", gap: 14 }}>
                {actionData && !actionData.ok && "error" in actionData && (
                  <div style={{ padding: "10px 14px", borderRadius: 10, background: "#FEF2F2", border: "1px solid #FECACA", color: "#991B1B", fontSize: 13, fontWeight: 600 }}>
                    {actionData.error}
                  </div>
                )}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
                  <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700, color: "#1E293B" }}>
                    {zh ? "意向方案 *" : "Package *"}
                    <select
                      name="package"
                      value={selectedPkg}
                      onChange={(e) => setSelectedPkg(e.target.value)}
                      style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #CBD5E1", fontSize: 13, background: "#FFFFFF" }}
                    >
                      <option value={zh ? "Shopify DTC 起步包" : "Shopify DTC Full Pack"}>
                        {zh ? "Shopify DTC 独立站 + 税务合规 + GEO 全包" : "Shopify DTC + Tax Compliance + GEO Pack"}
                      </option>
                      <option value={zh ? "外贸 B2B 询盘站起步包" : "Export B2B Storefront Pack"}>
                        {zh ? "外贸 B2B 询盘独立站起步包" : "Export B2B Inquiry Storefront Pack"}
                      </option>
                      <option value={zh ? "老站合规与 GEO 改造" : "Existing Store Compliance & GEO Upgrade"}>
                        {zh ? "已有独立站：退货/税务合规 + GEO 改造" : "Existing Store: Tax Compliance & GEO Upgrade"}
                      </option>
                    </select>
                  </label>
                  <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700, color: "#1E293B" }}>
                    {zh ? "目标市场 *" : "Target market *"}
                    <select
                      name="market"
                      defaultValue="US/EU"
                      style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #CBD5E1", fontSize: 13, background: "#FFFFFF" }}
                    >
                      <option value="US">{zh ? "美国市场 (US)" : "United States (US)"}</option>
                      <option value="EU/UK">{zh ? "欧洲 / 英国 (EU & UK)" : "Europe & UK"}</option>
                      <option value="US/EU">{zh ? "欧美英多市场" : "US + EU + UK"}</option>
                      <option value="GLOBAL">{zh ? "全球外贸" : "Global Export"}</option>
                    </select>
                  </label>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
                  <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700, color: "#1E293B" }}>
                    {zh ? "联系邮箱 *" : "Work email *"}
                    <input
                      type="email"
                      name="email"
                      required
                      placeholder="founder@yourstore.com"
                      style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #CBD5E1", fontSize: 13 }}
                    />
                  </label>
                  <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700, color: "#1E293B" }}>
                    {zh ? "微信 / WhatsApp（选填，方便快速沟通）" : "WeChat / WhatsApp (Optional)"}
                    <input
                      type="text"
                      name="contact"
                      placeholder={zh ? "微信号或 WhatsApp" : "Handle or number"}
                      style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #CBD5E1", fontSize: 13 }}
                    />
                  </label>
                </div>

                <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700, color: "#1E293B" }}>
                  {zh ? "现有域名（还没有可留空）" : "Existing domain (leave blank if new)"}
                  <input
                    type="text"
                    name="domain"
                    placeholder="yourstore.com"
                    style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #CBD5E1", fontSize: 13 }}
                  />
                </label>

                <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700, color: "#1E293B" }}>
                  {zh ? "简单说说你的产品品类与最关心的问题" : "Brief note on your products & priorities"}
                  <textarea
                    name="notes"
                    rows={3}
                    placeholder={zh ? "例如：做户外露营用品，准备卖美国和德国，担心 Shopify 收税和退货政策怎么写，也想顺便把 GEO 做好…" : "e.g., Launching outdoor gear to US & EU, need Shopify setup + DDP tax/return policies + GEO."}
                    style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #CBD5E1", fontSize: 13, resize: "vertical" }}
                  />
                </label>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
                  <button
                    type="submit"
                    disabled={submitting}
                    style={{
                      padding: "12px 24px",
                      borderRadius: 10,
                      border: "none",
                      background: "#5040BC",
                      color: "#FFFFFF",
                      fontWeight: 800,
                      fontSize: 14,
                      cursor: submitting ? "wait" : "pointer",
                    }}
                  >
                    {submitting ? (zh ? "提交中…" : "Submitting…") : (zh ? "提交需求，获取免费评估 →" : "Submit & Get Free Roadmap →")}
                  </button>
                  <span style={{ fontSize: 12, color: "#64748B" }}>
                    {zh ? "仅用于项目沟通，绝不向第三方共享。" : "Used solely to reply to your inquiry. Never shared."}
                  </span>
                </div>
              </Form>
            )}
          </div>
        </section>

        <footer className="lp-footer">
          <span>© {new Date().getFullYear()} RankPulse · Independent Store Setup, Compliance &amp; GEO</span>
          <span>
            <Link to="/">Home</Link>
            <Link to="/tools/shopify-policy-tax-generator">Policy &amp; Tax Generator</Link>
            <Link to="/check">Free AI checker</Link>
            <Link to="/privacy">Privacy</Link>
          </span>
        </footer>
      </div>
    </div>
  );
}

export const headers: HeadersFunction = () => publicPageHeaders({ "Cache-Control": "public, max-age=300" });
