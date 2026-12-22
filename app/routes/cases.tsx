import { useState } from "react";
import { Link } from "@remix-run/react";
import { LANG_LABELS, type LandingLang } from "../utils/landing-i18n";

export default function CasesPage() {
  const [lang, setLang] = useState<LandingLang>("en");
  const zh = lang === "zh";

  const cases = [
    {
      title: zh ? "案例 A · 音频设备 DTC 独立站（客单价 $129）" : "Case A · Audio Gear DTC Store ($129 AOV)",
      tag: zh ? "消除 $30 错价" : "Fixed $30 Mismatch",
      metrics: zh ? "AI 报价：$159 → $129 · 48 小时恢复官网主引用" : "AI Quote: $159 → $129 · Official store cited in 48h",
      before: zh
        ? "Perplexity 引用了去年黑五的第三方评测文章，把官网现价 $129 的无线耳机报成 $159，导致比价买家直接跳走，客服每周收到多起“为什么官网和 AI 价格不一样”的质疑。"
        : "Perplexity cited an outdated Black Friday review blog and quoted $159 instead of the live $129 price, driving price-sensitive shoppers away.",
      fix: zh
        ? "1) 用 RankPulse 定位到具体报价过期的 2 个外部博客 URL 并发送更新联系；2) 清理主题与评论插件冲突的 2 套旧 JSON-LD，保留唯一服务端同步的 Offer Schema。"
        : "1) Pinpointed the 2 stale 3rd-party URLs via RankPulse and sent outreach updates; 2) Removed conflicting theme/review schemas to leave one clean server-rendered Offer JSON-LD.",
      after: zh
        ? "48 小时后复测，Perplexity 与 ChatGPT 均恢复准确报价 $129，且引用来源切换为品牌官网，相关价格客诉归零。"
        : "Within 48h, both Perplexity and ChatGPT quoted the live $129 price with the official storefront as primary citation.",
    },
    {
      title: zh ? "案例 B · 户外服饰独立站（多尺码/多材质 SKU）" : "Case B · Outdoor Apparel Store (Multi-Size SKUs)",
      tag: zh ? "进入品类前 3 推荐" : "Top 3 Placement",
      metrics: zh ? "AI 排名：前 10 隐身 → #2 · 尺码退货率下降" : "AI Rank: Unlisted → #2 · Fewer sizing returns",
      before: zh
        ? "在 'best waterproof hiking jacket' 等品类提问中前 10 推荐完全隐身；尺码表被做成 PNG 图片且退货政策未结构化，AI 自行编造宽松尺码导致退货率偏高。"
        : "Missing from Top 10 AI recommendations for category prompts; size charts were PNG images, causing AI to guess sizing and increasing returns.",
      fix: zh
        ? "1) 将材质、防水等级与厘米/英寸尺码表改为纯文本 HTML 表格；2) 规范 /policies/refund-policy 端点并补齐 Product JSON-LD 的 material/size 字段。"
        : "1) Converted PNG size charts and fabric specs into plain HTML tables; 2) Standardized /policies/refund-policy and enriched Product JSON-LD.",
      after: zh
        ? "两周内进入 Perplexity 品类推荐 #2，AI 回答准确引用官方尺码与 30 天退换货政策，预期落差型退货明显减少。"
        : "Reached #2 in Perplexity category recommendations within two weeks with accurate sizing & return rules cited.",
    },
    {
      title: zh ? "案例 C · 跨境多币种家居站（Shopify Markets）" : "Case C · Multi-Currency Home Goods (Shopify Markets)",
      tag: zh ? "修复多币种错乱" : "Fixed Currency Drift",
      metrics: zh ? "消除 EUR/USD 混报 · 恢复欧洲市场可见度" : "Eliminated EUR/USD mix-up · Restored EU visibility",
      before: zh
        ? "开启 IP 自动跳转币种后，美国 IP 的 AI 爬虫被强制跳转到 USD，而页面 JSON-LD 仍输出 EUR，触发 Google Merchant Center 警告且 AI 报价混乱。"
        : "Auto geo-IP redirects forced US-based AI crawlers onto USD while JSON-LD still output EUR, triggering GMC warnings and currency errors.",
      fix: zh
        ? "1) 对爬虫 IP 关闭强制重定向，改用非阻塞式国家切换弹窗；2) 使用 contextualPricing 按市场子目录同步对应 priceCurrency。"
        : "1) Disabled forced geo-IP redirects for crawlers in favor of a non-blocking selector; 2) Synced market-specific priceCurrency per subfolder.",
      after: zh
        ? "GMC 价格不匹配警告清零，ChatGPT 在美国和欧洲市场提问中分别准确报出 USD 与 EUR 价格。"
        : "Cleared GMC price mismatch warnings; ChatGPT now quotes accurate USD and EUR prices per regional query.",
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
            <Link to="/guide" style={{ fontSize: 13, fontWeight: 700, color: "#334155", textDecoration: "none" }}>{zh ? "AI 科普" : "AI Guide"}</Link>
            <Link to="/check?mode=price" style={{ padding: "8px 16px", borderRadius: 8, background: "#5040BC", color: "#FFFFFF", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
              {zh ? "免费检测 →" : "Free Check →"}
            </Link>
          </div>
        </header>

        <div style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#5040BC", textTransform: "uppercase", marginBottom: 6 }}>
            {zh ? "真实案例库 · Case Studies" : "Case Studies · Before & After"}
          </div>
          <h1 style={{ margin: "0 0 10px", fontSize: 30, fontWeight: 900 }}>
            {zh ? "独立站修复 AI 数据后的真实变化" : "How Shopify Stores Fixed AI Price Errors & Won Citations"}
          </h1>
          <p style={{ margin: 0, fontSize: 14, color: "#475569" }}>
            {zh ? "包含修复前症状、具体工程改造步骤与 48 小时后复测结果。" : "Detailed breakdown of pre-fix symptoms, engineering steps, and post-fix verification."}
          </p>
        </div>

        <div style={{ display: "grid", gap: 20, marginBottom: 32 }}>
          {cases.map((cs, idx) => (
            <div key={cs.title} style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 18, padding: 26, boxShadow: "0 8px 24px rgba(15,23,42,0.04)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                <strong style={{ fontSize: 18, color: "#0F172A" }}>{cs.title}</strong>
                <span style={{ fontSize: 12, fontWeight: 800, padding: "4px 12px", borderRadius: 999, background: idx === 0 ? "#ECFDF5" : idx === 1 ? "#EEF2FF" : "#FFF7ED", color: idx === 0 ? "#047857" : idx === 1 ? "#4338CA" : "#9A3412" }}>
                  {cs.tag}
                </span>
              </div>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#5040BC", marginBottom: 14 }}>{cs.metrics}</div>
              {/* Custom Case Visual Diagram matching copy */}
              <div style={{ marginBottom: 14, borderRadius: 12, background: "#0F172A", padding: "14px 16px", display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 12, color: "#FFFFFF" }}>
                <div style={{ background: "rgba(239,68,68,0.14)", border: "1px solid rgba(239,68,68,0.35)", borderRadius: 8, padding: "8px 10px" }}>
                  <div style={{ fontSize: 10, fontWeight: 800, color: "#FCA5A5", textTransform: "uppercase" }}>Before</div>
                  <div style={{ fontSize: 13, fontWeight: 800, marginTop: 2 }}>
                    {idx === 0 ? "$159 (Stale Blog)" : idx === 1 ? "Unlisted (PNG Specs)" : "EUR / USD Mix-up"}
                  </div>
                </div>
                <div style={{ fontSize: 18, fontWeight: 900, color: "#34D399" }}>→</div>
                <div style={{ background: "rgba(16,185,129,0.14)", border: "1px solid rgba(16,185,129,0.35)", borderRadius: 8, padding: "8px 10px" }}>
                  <div style={{ fontSize: 10, fontWeight: 800, color: "#6EE7B7", textTransform: "uppercase" }}>After RankPulse</div>
                  <div style={{ fontSize: 13, fontWeight: 800, marginTop: 2 }}>
                    {idx === 0 ? "$129 (Official Store)" : idx === 1 ? "Top 3 (#2) · HTML Specs" : "Synced per Market"}
                  </div>
                </div>
              </div>
              <div style={{ display: "grid", gap: 10, fontSize: 14, lineHeight: 1.65, color: "#334155" }}>
                <div style={{ background: "#FEF2F2", padding: "10px 14px", borderRadius: 10 }}>
                  <strong style={{ color: "#991B1B" }}>{zh ? "修复前症状：" : "Before: "}</strong>{cs.before}
                </div>
                <div style={{ background: "#F8FAFC", padding: "10px 14px", borderRadius: 10 }}>
                  <strong style={{ color: "#0F172A" }}>{zh ? "修复动作：" : "Fix Applied: "}</strong>{cs.fix}
                </div>
                <div style={{ background: "#ECFDF5", padding: "10px 14px", borderRadius: 10 }}>
                  <strong style={{ color: "#065F46" }}>{zh ? "复测结果：" : "After: "}</strong>{cs.after}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ textAlign: "center", background: "#0F172A", color: "#FFFFFF", borderRadius: 16, padding: 30 }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 900 }}>{zh ? "想看看你家店铺的真实诊断报告？" : "Want to see your store's live scorecard?"}</h3>
          <p style={{ margin: "0 0 16px", fontSize: 14, color: "#CBD5E1" }}>{zh ? "15 秒免费出结果，无需登录。" : "15-second free live check, no login required."}</p>
          <Link to="/check?mode=price" style={{ display: "inline-block", padding: "12px 24px", borderRadius: 10, background: "#10B981", color: "#064E3B", fontWeight: 800, textDecoration: "none" }}>
            {zh ? "免费检测我的店铺 →" : "Check my store free →"}
          </Link>
        </div>
      </div>
    </div>
  );
}
