import { useState } from "react";
import { Link } from "@remix-run/react";
import { LANG_LABELS, type LandingLang } from "../utils/landing-i18n";

export default function GuidePage() {
  const [lang, setLang] = useState<LandingLang>("en");
  const zh = lang === "zh";

  const checklist = [
    {
      num: "01",
      title: zh ? "首屏纯文本定位（Above-the-Fold Facts）" : "01. Exact Product Positioning (Above the Fold)",
      why: zh
        ? "AI 爬虫前 50 个 token 决定是否把你的商品归入候选池。空洞的 'High Quality' 口号会被直接忽略。"
        : "AI crawlers weight the first 50 tokens heavily. Generic 'best quality' slogans are ignored.",
      how: zh
        ? "在商品描述首段用纯文本写清：核心品类、适用人群、核心材质与唯一卖点（例如：100% Merino wool running shoes for wide feet）。"
        : "State product type, target buyer, material, and primary use case in plain text in the first paragraph.",
    },
    {
      num: "02",
      title: zh ? "服务端渲染实时价格与币种（No-JS Price）" : "02. Server-Rendered Live Price & Currency (No-JS)",
      why: zh
        ? "ChatGPT、Perplexity 和 Claude 爬虫默认不执行前端 JS。若价格靠 JS 动态渲染，AI 只能去旧测评文章里猜价格，极易报出去年黑五低价。"
        : "ChatGPT, Perplexity, and Claude skip client-side JS. If price loads via JS, AI falls back to outdated third-party blogs.",
      how: zh
        ? "确保售价、货币符号（USD/EUR）和有货状态直接输出在首屏原始 HTML 中，不依赖异步接口。"
        : "Render live price, currency code, and stock status directly in server-rendered HTML.",
    },
    {
      num: "03",
      title: zh ? "单一干净的 Product & Offer JSON-LD" : "03. Single, Conflict-Free Product & Offer JSON-LD",
      why: zh
        ? "主题自带一套 Schema、评论插件注入一套、SEO 插件再注入一套，互相打架会导致 Google Merchant Center 警告和 AI 报价错乱。"
        : "Themes, review apps, and SEO plugins injecting competing schemas confuse AI engines on price and availability.",
      how: zh
        ? "保留唯一一套同步 Shopify Admin 变体的 Product JSON-LD，包含 price、priceCurrency、availability、sku、brand 与 material。"
        : "Maintain one authoritative Product JSON-LD synced 1:1 with Shopify Admin variants, SKU, brand, and material.",
    },
    {
      num: "04",
      title: zh ? "结构化规格表（尺寸 / 材质 / 兼容性）" : "04. Structured Spec Table (Size, Material, Fitment)",
      why: zh
        ? "把尺码表做成图片或折叠在 JS 选项卡里，AI 根本读不到，导致 AI 推荐错尺码/错配件，退货运费全由商家承担。"
        : "Specs trapped in images or JS tabs are invisible to AI, causing wrong-size recommendations and costly returns.",
      how: zh
        ? "使用原生 HTML <table> 输出厘米/英寸尺码、材质成分与适配型号，让 AI 能够直接精确引用。"
        : "Publish dimensions, materials, and compatibility in plain HTML tables.",
    },
    {
      num: "05",
      title: zh ? "机器可读的退换货与运费政策端点" : "05. Clean /policies/refund-policy & shipping-policy",
      why: zh
        ? "AI 找不到你的退换货规则时，会自行编造“30天免费退货”或“全球包邮”，买家下单后直接引发客诉与拒付。"
        : "When AI cannot find your return rules, it hallucinates free returns or wrong delivery windows.",
      how: zh
        ? "确保 /policies/refund-policy 与 /policies/shipping-policy 可公开访问，并在正文写清退货天数、运费承担方与例外条款。"
        : "Keep standard Shopify policy URLs crawlable with explicit return windows and restocking fee terms.",
    },
    {
      num: "06",
      title: zh ? "多市场与爬虫 IP 防误导策略" : "06. Multi-Currency & Crawler IP Protection",
      why: zh
        ? "开启基于 IP 的强制自动跳转币种，会导致美国 IP 的 AI 爬虫抓到的页面币种与 JSON-LD 里的 priceCurrency 冲突。"
        : "Forcing geo-IP currency redirects on crawler IPs causes currency mismatches against your Product schema.",
      how: zh
        ? "对已知爬虫 IP（OAI-SearchBot、PerplexityBot）禁用强制重定向，改用非阻塞式弹窗提示买家切换。"
        : "Never force-redirect crawler IPs; use non-blocking country selector popups for shoppers.",
    },
    {
      num: "07",
      title: zh ? "站外引用源共识与 /llms.txt 目录" : "07. Off-Page Citation Consensus & /llms.txt",
      why: zh
        ? "AI 推荐商品时高度依赖第三方榜单、测评博客和社区讨论。如果外部旧文章报错了你的价格，AI 会优先信外部文章。"
        : "AI relies heavily on third-party lists and reviews. Stale external articles will override your own site if left uncorrected.",
      how: zh
        ? "用 RankPulse 免费检测查出 AI 引用的外部链接，联系更新过期报价，并在官网根目录提供 /llms.txt。"
        : "Audit cited external URLs with RankPulse, send price-correction outreach, and publish /llms.txt.",
    },
  ];

  return (
    <div style={{ fontFamily: "Inter, system-ui, sans-serif", background: "#F8FAFC", minHeight: "100vh", color: "#0F172A", padding: "32px 20px 72px" }}>
      <div style={{ maxWidth: 980, margin: "0 auto" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 32 }}>
          <Link to="/" style={{ fontWeight: 900, fontSize: 18, color: "#0F172A", textDecoration: "none" }}>← RankPulse</Link>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <select aria-label="Language" value={lang} onChange={(e) => setLang(e.target.value as LandingLang)} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #CBD5E1", background: "#FFFFFF", fontWeight: 700, fontSize: 12 }}>
              {(Object.keys(LANG_LABELS) as LandingLang[]).map((k) => (
                <option key={k} value={k}>{LANG_LABELS[k]}</option>
              ))}
            </select>
            <Link to="/cases" style={{ fontSize: 13, fontWeight: 700, color: "#334155", textDecoration: "none" }}>{zh ? "查看案例" : "Cases"}</Link>
            <Link to="/check?mode=price" style={{ padding: "8px 16px", borderRadius: 8, background: "#5040BC", color: "#FFFFFF", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
              {zh ? "免费检测 →" : "Free Check →"}
            </Link>
          </div>
        </header>

        <div style={{ background: "linear-gradient(135deg, #0F172A 0%, #1E293B 100%)", color: "#FFFFFF", borderRadius: 20, padding: "34px 30px", marginBottom: 28 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#34D399", textTransform: "uppercase", marginBottom: 8 }}>
            {zh ? "RankPulse AI 搜索实战学院 · 7 项必备字段清单" : "RankPulse AI Search Academy · 7-Point PDP Checklist"}
          </div>
          <h1 style={{ margin: "0 0 12px", fontSize: 30, fontWeight: 900, lineHeight: 1.2 }}>
            {zh ? "Shopify 独立站如何防止 AI 报错价并抢占推荐位" : "How Shopify Stores Stop AI Price Errors & Win Citations"}
          </h1>
          <p style={{ margin: 0, fontSize: 14, color: "#CBD5E1", lineHeight: 1.65 }}>
            {zh
              ? "2026 年的独立站详情页不仅是给人类买家看的画册，更是给 ChatGPT 和 Perplexity 读取的“结构化事实说明书”。以下是决定 AI 是否推荐你、以及是否报对价格的 7 项核心字段。"
              : "In 2026, a Shopify product page is a structured fact sheet for both shoppers and AI engines. Below are the 7 essential fields that determine whether AI recommends your store and quotes the right price."}
          </p>
        </div>

        <div style={{ display: "grid", gap: 16, marginBottom: 32 }}>
          {checklist.map((item) => (
            <div key={item.num} style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 16, padding: 24, boxShadow: "0 4px 16px rgba(15,23,42,0.03)" }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#5040BC", marginBottom: 6 }}>FIELD {item.num}</div>
              <h2 style={{ margin: "0 0 10px", fontSize: 18, fontWeight: 800, color: "#0F172A" }}>{item.title}</h2>
              <div style={{ display: "grid", gap: 8, fontSize: 14, lineHeight: 1.6 }}>
                <div style={{ color: "#991B1B", background: "#FEF2F2", padding: "8px 12px", borderRadius: 8 }}>
                  <strong>{zh ? "为什么重要：" : "Why it matters: "}</strong>{item.why}
                </div>
                <div style={{ color: "#065F46", background: "#ECFDF5", padding: "8px 12px", borderRadius: 8 }}>
                  <strong>{zh ? "实操改法：" : "How to fix: "}</strong>{item.how}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ textAlign: "center", background: "#0F172A", color: "#FFFFFF", borderRadius: 16, padding: 30 }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 900 }}>{zh ? "15 秒测出你的店铺缺了哪几项" : "Check which fields your store is missing in 15s"}</h3>
          <p style={{ margin: "0 0 16px", fontSize: 14, color: "#CBD5E1" }}>
            {zh ? "免费检测支持单次实时排查；安装 Shopify App 可一键同步修复并开启每周自动告警。" : "Free check runs a live 1-time audit. Install the Shopify App for 1-click fixes & weekly monitoring."}
          </p>
          <Link to="/check?mode=price" style={{ display: "inline-block", padding: "12px 24px", borderRadius: 10, background: "#10B981", color: "#064E3B", fontWeight: 800, textDecoration: "none" }}>
            {zh ? "开始免费检测 →" : "Run Free AI Audit →"}
          </Link>
        </div>
      </div>
    </div>
  );
}
