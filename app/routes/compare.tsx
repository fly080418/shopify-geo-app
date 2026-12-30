import type { HeadersFunction, MetaFunction } from "@remix-run/node";
import { Link } from "@remix-run/react";
import { LANG_LABELS, usePersistedLang, type LandingLang } from "../utils/landing-i18n";
import { publicPageHeaders } from "../services/security-headers.server";
import discoveryStyles from "../styles/discovery.css?url";

export const links = () => [{ rel: "stylesheet", href: discoveryStyles }];

export const meta: MetaFunction = () => [
  { title: "RankPulse vs. Traditional GEO Agencies & Open-Source Trackers (2026) | RankPulse" },
  {
    name: "description",
    content:
      "Honest side-by-side comparison of RankPulse, enterprise GEO agencies ($2,500–$5,000/mo), and open-source AI visibility trackers for Shopify and B2B export stores.",
  },
];

export default function ComparePage() {
  const [lang, setLang] = usePersistedLang();
  const zh = lang === "zh";

  const rows = zh
    ? [
        ["起步价格", "免费 15 秒体检｜单次整改 ¥2,800（$390）｜月托管 ¥5,800（$800）", "$2,500 – $5,000 / 月（约 1.8 万–3.6 万/月）", "开源免费（需自备服务器、API 与工程维护）"],
        ["核心定位", "跨境独立站全流程：建站 + 欧美退货税务合规 + GEO", "中大型企业全案公关、发稿与内容代运营", "通用多模型品牌提及率（SOV）监控看板"],
        ["Shopify 错价监控 (Price Guard)", "✓ 原生支持，实时比对 AI 报价与店铺美元售价", "✕ 多数仅人工抽查，无自动化错价告警", "✕ 无电商商品价格与变体校验"],
        ["欧美退货/运费/税务合规", "✓ 内置 US Nexus / EU IOSS / UK VAT 与 JSON-LD 生成", "✕ 不含独立站税务与收款防拒付配置", "✕ 不支持"],
        ["国内 DeepSeek + 海外 GPT/Perplexity", "✓ 双端支持，可批量多词并发实测导出月报", "△ 多数海外机构不支持国内 DeepSeek/豆包", "✓ 需自行配置各模型 API"],
        ["上线交付速度", "15 秒自助出报告｜1–5 天完成建站或底层整改", "通常 4–8 周排期启动", "需自行部署调试"],
        ["诚实适用边界（短板）", "聚焦技术底座、合规与高性价比结构化交付，不做大型线下公关活动", "预算门槛高，小微外贸/新站 ROI 难回本", "只管监控不管建站、不管合规也不管整改落地"],
      ]
    : [
        ["Starting Cost", "Free 15s audit · $390 one-time fix · $800/mo retainer", "$2,500 – $5,000/month retainer", "Free OSS (requires self-hosting & API keys)"],
        ["Primary Focus", "End-to-end Store Build + US/EU/UK Tax Compliance + GEO", "Enterprise PR, link acquisition & full-service content", "Generic multi-LLM Share-of-Voice monitoring"],
        ["AI Price Error Guard", "✓ Live comparison of AI quotes vs. Shopify USD prices", "✕ Manual spot-checks only", "✕ No ecommerce SKU/price verification"],
        ["Return & Tax Compliance", "✓ Built-in US Nexus, EU IOSS, UK VAT & ReturnPolicy JSON-LD", "✕ Not included", "✕ Not included"],
        ["ChatGPT + Perplexity + DeepSeek", "✓ Multi-engine live tracking & Markdown client reports", "△ Usually US/EU engines only", "✓ DIY configuration"],
        ["Time to Value", "15s live check · 1–5 days for build or technical fixes", "4–8 weeks onboarding", "Requires developer setup"],
        ["Honest Trade-off", "Built for fast technical GEO, compliance & lean teams—not offline enterprise PR", "High monthly retainer for small/mid stores", "Monitoring only—no store build or schema fixes"],
      ];

  const faqs = zh
    ? [
        {
          q: "什么时候选 RankPulse，什么时候选传统海外大机构？",
          a: "如果你是外贸工厂、跨境 Shopify 品牌或成长型团队，希望先用低成本把独立站源码、欧美退货税务合规、JSON-LD 和 AI 搜索可见度一次跑通，选 RankPulse 性价比最高；如果你年营收过亿、每月有 $5,000+ 预算做大型海外媒体公关，传统全案机构更合适。",
        },
        {
          q: "RankPulse 和 GitHub 开源追踪器（如 Elmo / Gego）有什么区别？",
          a: "开源追踪器主要解决“定时查品牌提没提到”，但不会帮你建独立站、不会算美国州税/欧盟 IOSS、也不会检查 Shopify 错价和重复 JSON-LD 冲突。RankPulse 把“诊断 + 合规 + 整改 + 建站 + 多词追踪”打通成一个闭环。",
        },
      ]
    : [
        {
          q: "When should I choose RankPulse over a traditional GEO agency?",
          a: "Choose RankPulse if you run a Shopify store or B2B export business and want fast, verifiable technical GEO, AI price-error protection, and return/tax compliance at 1/5 of agency retainers. Choose an enterprise agency if you have $5,000+/month for large-scale offline PR.",
        },
        {
          q: "How does RankPulse differ from open-source trackers like Elmo or Gego?",
          a: "Open-source trackers focus purely on monitoring brand mentions. RankPulse combines multi-engine tracking (ChatGPT, Perplexity, DeepSeek) with ecommerce-specific AI Price Guard, US/EU/UK tax & return policy JSON-LD, and turnkey B2B/Shopify storefront builds.",
        },
      ];

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  return (
    <div className="lp">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      <div className="lp-wrap">
        <header className="lp-nav">
          <Link to="/" className="lp-brand">
            <span className="lp-mark" aria-hidden="true">R</span>RankPulse
          </Link>
          <nav className="lp-links" aria-label="Main">
            <Link to="/build" reloadDocument>{zh ? "建站方案" : "Store Setup"}</Link>
            <Link to="/skills" reloadDocument>{zh ? "GEO 工具库" : "GEO Skills"}</Link>
            <Link to="/guide" reloadDocument>{zh ? "GEO 指南" : "Guide"}</Link>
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
            <Link to="/check?utm_source=compare" className="launch-link">{zh ? "15 秒免费体检 →" : "Free 15s check →"}</Link>
          </nav>
        </header>

        <section style={{ marginTop: 14, padding: "36px 28px", borderRadius: 22, background: "#0F172A", color: "#F8FAFC" }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#34D399", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>
            {zh ? "2026 客观选型对比 · 结论前置" : "2026 HONEST COMPARISON · ANSWER-FIRST"}
          </div>
          <h1 style={{ margin: "0 0 12px", fontSize: "clamp(26px, 3.6vw, 40px)", fontWeight: 900, lineHeight: 1.18 }}>
            {zh
              ? "RankPulse vs. 传统海外 GEO 机构 vs. 开源追踪器：怎么选不花冤枉钱？"
              : "RankPulse vs. Traditional GEO Agencies vs. Open-Source Trackers (2026)"}
          </h1>
          <p style={{ margin: 0, fontSize: 14.5, color: "#CBD5E1", lineHeight: 1.65, maxWidth: 780 }}>
            {zh
              ? "一句话结论：如果你做跨境 Shopify 或外贸 B2B 独立站，想用 1/5 的成本一次解决建站、欧美退货税务合规、AI 错价监控与 GEO 底层整改，选 RankPulse；如果你每月有 $5,000+ 预算做大型海外公关，选传统全案机构；如果你只需要自己搭服务器监控品牌词，选开源工具。"
              : "Quick Verdict: Choose RankPulse for turnkey B2B/Shopify builds, US/EU/UK tax & return compliance, AI Price Guard, and fast technical GEO ($390–$800/mo). Choose an enterprise agency for $5,000+/mo PR retainers, or open-source trackers for DIY monitoring only."}
          </p>
        </section>

        <section style={{ margin: "28px 0" }}>
          <div style={{ overflowX: "auto", background: "#FFFFFF", border: "1px solid #CBD5E1", borderRadius: 18 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: 13.5 }}>
              <thead>
                <tr style={{ background: "#F8FAFC", borderBottom: "1px solid #CBD5E1" }}>
                  <th style={{ padding: "14px 16px", fontWeight: 800, color: "#0F172A" }}>{zh ? "对比维度" : "Criteria"}</th>
                  <th style={{ padding: "14px 16px", fontWeight: 900, color: "#4338CA", background: "#EEF2FF" }}>RankPulse</th>
                  <th style={{ padding: "14px 16px", fontWeight: 800, color: "#334155" }}>{zh ? "传统海外 GEO 机构" : "Traditional GEO Agency"}</th>
                  <th style={{ padding: "14px 16px", fontWeight: 800, color: "#334155" }}>{zh ? "开源追踪器 (Elmo/Gego)" : "Open-Source Trackers"}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r[0]} style={{ borderBottom: "1px solid #E2E8F0" }}>
                    <td style={{ padding: "13px 16px", fontWeight: 700, color: "#0F172A" }}>{r[0]}</td>
                    <td style={{ padding: "13px 16px", fontWeight: 600, color: "#1E1B4B", background: "#F5F7FF" }}>{r[1]}</td>
                    <td style={{ padding: "13px 16px", color: "#475569" }}>{r[2]}</td>
                    <td style={{ padding: "13px 16px", color: "#475569" }}>{r[3]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-heading">FAQ</div>
          <h2 className="lp-h2">{zh ? "常见选型疑问" : "Comparison FAQ"}</h2>
          <div className="lp-faq">
            {faqs.map((f) => (
              <details key={f.q} open>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section style={{ margin: "32px 0", padding: "24px 26px", borderRadius: 18, background: "#ECFDF5", border: "1px solid #A7F3D0", display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
          <div>
            <strong style={{ fontSize: 17, color: "#065F46", display: "block", marginBottom: 4 }}>
              {zh ? "先用免费工具实测，再决定怎么选" : "Verify with our free tools before you spend a dollar"}
            </strong>
            <span style={{ fontSize: 13.5, color: "#064E3B" }}>
              {zh ? "15 秒免登录看清自家域名在 AI 搜索中的真实排名、错价与缺口。" : "Run a 15-second no-login audit or try our 6-in-1 GEO toolkit."}
            </span>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link to="/check?utm_source=compare_cta" style={{ padding: "10px 18px", borderRadius: 10, background: "#059669", color: "#FFFFFF", fontWeight: 800, fontSize: 13, textDecoration: "none" }}>
              {zh ? "15 秒免费体检 →" : "Run Free 15s Check →"}
            </Link>
            <Link to="/build?utm_source=compare_cta" style={{ padding: "10px 18px", borderRadius: 10, background: "#0F172A", color: "#FFFFFF", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
              {zh ? "查看建站与合规方案" : "View Setup Packs"}
            </Link>
          </div>
        </section>

        <footer className="lp-footer">
          <span>© {new Date().getFullYear()} RankPulse · Honest GEO &amp; Store Setup Comparison</span>
          <span>
            <Link to="/">Home</Link>
            <Link to="/skills">GEO Skills</Link>
            <Link to="/build">Store Setup</Link>
            <Link to="/check">Free Check</Link>
            <Link to="/privacy">Privacy</Link>
          </span>
        </footer>
      </div>
    </div>
  );
}

export const headers: HeadersFunction = () => publicPageHeaders({ "Cache-Control": "public, max-age=300" });
