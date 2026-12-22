import { useState } from "react";
import { Link } from "@remix-run/react";
import { LANG_LABELS, type LandingLang } from "../utils/landing-i18n";

export default function GuidePage() {
  const [lang, setLang] = useState<LandingLang>("en");
  const zh = lang === "zh";

  const sections = [
    {
      num: "01",
      title: zh ? "服务端纯文本价格与币种（No-JS）" : "Server-Rendered Live Price & Currency (No-JS)",
      desc: zh
        ? "ChatGPT、Perplexity 和 Claude 爬虫默认不执行前端 JS。把售价、货币符号与库存状态直接输出在首屏 HTML 中，能从源头避免 AI 去旧测评文章里猜价格。"
        : "ChatGPT, Perplexity, and Claude skip client-side JS by default. Rendering live price, currency, and stock in raw HTML stops AI from guessing stale promo prices.",
    },
    {
      num: "02",
      title: zh ? "清理冲突的 Product JSON-LD" : "Clean, Conflict-Free Product & Offer JSON-LD",
      desc: zh
        ? "Shopify 主题、评论插件和 SEO 插件同时注入多套 Product Schema 会互相打架。保持唯一干净的 Offer 价格、compareAtPrice 与 SKU 规格，AI 才能准确引用。"
        : "Themes, review apps, and SEO plugins injecting competing Product schemas cause price and stock confusion. Keep one clean Offer schema synced with Shopify Admin.",
    },
    {
      num: "03",
      title: zh ? "规范 /policies 退换货与运费端点" : "Machine-Readable Shipping & Return Policies",
      desc: zh
        ? "AI 找不到你的退换货规则时，会自行编造“30天免费退货”或“全球包邮”，直接引发客诉。保持 /policies/refund-policy 与 /policies/shipping-policy 清晰可读。"
        : "When AI cannot read your return or shipping rules, it hallucinates free returns or wrong delivery windows—leading directly to chargebacks and support tickets.",
    },
    {
      num: "04",
      title: zh ? "多市场与爬虫 IP 防误导策略" : "Shopify Markets & Crawler IP Handling",
      desc: zh
        ? "切勿对已知 AI 爬虫 IP（OAI-SearchBot、PerplexityBot）强制自动重定向币种，否则美国 IP 爬虫抓到的价格会与本地 priceCurrency 冲突。"
        : "Never force-redirect crawler IPs (OAI-SearchBot, PerplexityBot) by geo-IP. Use non-blocking country selectors so crawlers read consistent currency markup.",
    },
  ];

  return (
    <div style={{ fontFamily: "Inter, system-ui, sans-serif", background: "#F8FAFC", minHeight: "100vh", color: "#0F172A", padding: "32px 20px 72px" }}>
      <div style={{ maxWidth: 960, margin: "0 auto" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 32 }}>
          <Link to="/" style={{ fontWeight: 900, fontSize: 18, color: "#0F172A", textDecoration: "none" }}>← RankPulse</Link>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <select aria-label="Language" value={lang} onChange={(e) => setLang(e.target.value as LandingLang)} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #CBD5E1", background: "#FFFFFF", fontWeight: 700, fontSize: 12 }}>
              {(Object.keys(LANG_LABELS) as LandingLang[]).map((k) => (
                <option key={k} value={k}>{LANG_LABELS[k]}</option>
              ))}
            </select>
            <Link to="/check?mode=price" style={{ padding: "8px 16px", borderRadius: 8, background: "#5040BC", color: "#FFFFFF", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
              {zh ? "免费检测 →" : "Free Check →"}
            </Link>
          </div>
        </header>

        <div style={{ background: "linear-gradient(135deg, #0F172A 0%, #1E293B 100%)", color: "#FFFFFF", borderRadius: 20, padding: "32px 28px", marginBottom: 28 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#34D399", textTransform: "uppercase", marginBottom: 8 }}>
            {zh ? "RankPulse AI 搜索学院" : "RankPulse AI Search Academy"}
          </div>
          <h1 style={{ margin: "0 0 10px", fontSize: 30, fontWeight: 900 }}>
            {zh ? "Shopify 独立站如何防止 AI 报错价并抢占推荐位" : "How Shopify Stores Stop AI Price Errors & Win Citations"}
          </h1>
          <p style={{ margin: 0, fontSize: 14, color: "#CBD5E1", lineHeight: 1.6 }}>
            {zh
              ? "免费检测支持单次实时排查；安装 RankPulse Shopify App 可解锁全店批量修复、每周自动巡检与错价邮件告警。"
              : "Free checks give you an instant 1-time audit. Install the RankPulse Shopify App for catalog-wide fixes, weekly monitoring, and email alerts."}
          </p>
        </div>

        <div style={{ display: "grid", gap: 16, marginBottom: 32 }}>
          {sections.map((s) => (
            <div key={s.num} style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 16, padding: 24 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#5040BC", marginBottom: 6 }}>STEP {s.num}</div>
              <h2 style={{ margin: "0 0 8px", fontSize: 18, fontWeight: 800 }}>{s.title}</h2>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.65, color: "#475569" }}>{s.desc}</p>
            </div>
          ))}
        </div>

        <div style={{ textAlign: "center", background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 16, padding: 28 }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 900 }}>{zh ? "立即测一次你的店铺" : "Test your store in 15 seconds"}</h3>
          <p style={{ margin: "0 0 16px", fontSize: 14, color: "#475569" }}>{zh ? "免登录，直接查看 ChatGPT 与 Perplexity 的真实回答。" : "No login required. See live ChatGPT & Perplexity answers."}</p>
          <Link to="/check?mode=price" style={{ display: "inline-block", padding: "12px 24px", borderRadius: 10, background: "#0F172A", color: "#FFFFFF", fontWeight: 800, textDecoration: "none" }}>
            {zh ? "开始免费检测 →" : "Run Free AI Audit →"}
          </Link>
        </div>
      </div>
    </div>
  );
}
