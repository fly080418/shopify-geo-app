import { Link } from "@remix-run/react";
import { LANG_LABELS, usePersistedLang, type LandingLang } from "../utils/landing-i18n";

export default function CasesPage() {
  const [lang, setLang] = usePersistedLang();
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
    {
      title: zh ? "案例 D · 厨卫五金品牌 VIGO Industries（Shopify 高客单强规格）" : "Case D · VIGO Industries (Kitchen & Bath Fixtures on Shopify)",
      tag: zh ? "AI 营收暴涨 +238%" : "+238% AI Revenue",
      metrics: zh ? "AI 月会话 +214%（达基线 5.3x）· AI 月营收 +238%" : "Monthly AI Sessions +214% (5.3x baseline) · AI Revenue +238%",
      before: zh
        ? "面对 ChatGPT 与 Perplexity 按材质、台盆尺寸、安装规格筛选的采购提问时，结构化数据碎片化且缺少 /llms.txt 索引，AI 难以核实 SKU 参数，导流贡献极低。"
        : "In spec-heavy ChatGPT and Perplexity queries (finish, dimensions, compatibility), fragmented JSON-LD and missing /llms.txt kept AI referrals minimal.",
      fix: zh
        ? "1) 对全站 Shopify 商品页部署自动化 JSON-LD 修复（补齐 Product/Offer 规格与库存）；2) 上线 /llms.txt 目录并映射目录上下文。"
        : "1) Deployed automated Product/Offer JSON-LD remediation across the Shopify catalog; 2) Added a structured /llms.txt directory for LLM crawlers.",
      after: zh
        ? "前两周 AI 流量跃升 +91.3%；8 个月周期内月度 AI 会话增长 +214%（达基线 5.3 倍），AI 归因营收增长 +238%。"
        : "AI sessions jumped +91.3% in two weeks; over 8 months, monthly AI sessions grew +214% (5.3x baseline) and AI revenue grew +238%.",
    },
    {
      title: zh ? "案例 E · 北美 8 位数户外离网装备站（9 个月 GEO 重构）" : "Case E · 8-Figure Outdoor & Off-Grid Gear Store",
      tag: zh ? "AI 营收 +349%" : "+349% AI Revenue",
      metrics: zh ? "AI 归因营收 +349% · 隐形对话/Direct 流量 +82% · 自然营收 +66%" : "AI Revenue +349% · Dark AI Direct +82% · Organic +66%",
      before: zh
        ? "商品页沿用通用描述，缺少机器可读的对比规格与使用场景属性；大量经过 AI 调研后复制链接成交的订单掉进 Direct，团队长期低估 AI 产出。"
        : "Generic vendor descriptions lacked machine-readable specs, while AI-primed shoppers copying URLs fell into unattributed Direct traffic.",
      fix: zh
        ? "1) 将核心商品拆解为机器可读的规格参数表与对比指南；2) 补全全站 Schema 并打通未打标对话流量监测基线。"
        : "1) Replaced thin descriptions with machine-readable spec tables and comparison guides; 2) Deployed full Schema and tracked dark-social AI lift.",
      after: zh
        ? "自然搜索营收增长 +66%（突破 $1M+），AI 归因营收暴增 +349%，未打标对话引荐流量增长 +82%。"
        : "Organic revenue rose +66% (+$1M+), AI-attributed revenue surged +349%, and untagged conversational referral traffic climbed +82%.",
    },
    {
      title: zh ? "案例 F · 营养补充剂 DTC 品牌（消除 Schema 缺失与成分约束隐身）" : "Case F · DTC Supplement Brand (Ingredient & Schema Fix)",
      tag: zh ? "AI 推荐放大 4.2x" : "4.2x AI Mentions",
      metrics: zh ? "AI 购物可见度 +217% · AI 助手直接推荐次数 4.2x" : "AI Visibility +217% · Direct AI Recommendations 4.2x",
      before: zh
        ? "品牌在 Google 排名稳固，但买家在 ChatGPT/Perplexity 进行无品牌品类提问（如助眠镁剂）时完全隐身，商品页缺少结构化成分、剂量与 FAQ Schema。"
        : "Strong Google rankings, yet completely omitted in category-neutral ChatGPT/Perplexity prompts due to missing ingredient, dosage, and FAQ schemas.",
      fix: zh
        ? "1) 重构信息密度高的成分/剂量对比块与忌口说明；2) 统一补齐 Product、AggregateRating 与 FAQ JSON-LD。"
        : "1) Rebuilt PDPs with structured ingredient/dosage tables; 2) Unified Product, AggregateRating, and FAQ JSON-LD across the catalog.",
      after: zh
        ? "AI 购物可见度提升 +217%，AI 助手直接指名推荐品牌产品的频次放大至修复前的 4.2 倍。"
        : "Achieved +217% AI shopping visibility and a 4.2x surge in direct product recommendations from AI assistants.",
    },
    {
      title: zh ? "案例 G · Omnilux（美妆光疗护肤设备 · Shopify Plus）" : "Case G · Omnilux (LED Skincare · Shopify Plus)",
      tag: zh ? "AI 归因营收 3x" : "3x AI Revenue",
      metrics: zh ? "AI 归因营收 3x · 占全站总营收约 3%" : "3x AI-Attributed Revenue · ~3% of Total Revenue",
      before: zh
        ? "面对“最佳 LED 光疗面罩”等高频提问，Shopify 站点无法直接追踪页面级 AI 爬虫访问与引用缺口，AI 营收长期处于黑盒盲区。"
        : "For prompts like 'best LED therapy mask', native Shopify restrictions kept AI crawler visits and page-level citation gaps invisible.",
      fix: zh
        ? "1) 通过边缘代理层解锁服务端日志；2) 逐页追踪 AI 爬虫抓取、提示词出现频次与外部引用缺口并定向补齐。"
        : "1) Unlocked server-level crawler logs via edge proxy; 2) Tracked page-level citations and closed prompt gaps across AI engines.",
      after: zh
        ? "将隐形 AI 黑盒流量转化为可量化增长渠道，AI 归因营收实现 3 倍增长，稳定贡献全站约 3% 总营收。"
        : "Turned dark AI traffic into a measurable channel, tripling AI-attributed revenue (3x) to ~3% of total store revenue.",
    },
    {
      title: zh ? "案例 H · HOTO Tools 小猴科技（3C 智能工具 · Shopify）" : "Case H · HOTO Tools (Consumer Smart Hardware · Shopify)",
      tag: zh ? "AI 日流量 +659%" : "+659% AI Daily Traffic",
      metrics: zh ? "AI 日引荐流量 +659% · 13 天获 8,569 次 AI 爬虫访问" : "+659% AI Daily Traffic · 8,569 Crawler Visits in 13 Days",
      before: zh
        ? "产品核心规格、使用场景与政策被锁定在前端 JS 组件与动态标签页中，GPTBot、PerplexityBot 难以解析完整目录。"
        : "Core specs and policies were locked inside JS components and dynamic tabs, blocking GPTBot and PerplexityBot from parsing the catalog.",
      fix: zh
        ? "1) 部署机器可读的结构化数据层；2) 完善全站 Product JSON-LD 与 /llms.txt 索引。"
        : "1) Deployed a machine-readable catalog layer; 2) Enriched Product JSON-LD and published /llms.txt for LLM crawlers.",
      after: zh
        ? "AI 日均引荐流量飙升 +659%，13 天触发 320 次 ChatGPT 实时检索，56 款主力产品中 49 款（87.5%）被成功解析。"
        : "AI daily traffic jumped +659%, triggering 320 real-time ChatGPT retrievals with 87.5% (49/56) of core products parsed.",
    },
    {
      title: zh ? "案例 I · 7 位数文创服饰与配饰站（Shopify）" : "Case I · 7-Figure Book Lover Apparel Store (Shopify)",
      tag: zh ? "AI 营收放大 13x" : "13x AI Revenue",
      metrics: zh ? "AI Overviews 引用 0 → 152 条 · AI 营收 13x · 总自然+AI 营收 +161%" : "AI Overviews 0 → 152 · AI Rev 13x · Total +161% YoY",
      before: zh
        ? "虽已达 7 位数营收，但 Google AI Overviews 引用数为 0，集合页文案薄弱且技术债堆积，难以承接垂类送礼搜索。"
        : "Despite 7-figure scale, the brand had 0 Google AI Overview citations and thin collection pages missing gift-intent queries.",
      fix: zh
        ? "1) 完成全站技术架构清理；2) 重写所有商品集合页语义；3) 全年建设 55 条高质量外部权威引用链接。"
        : "1) Completed technical site cleanup; 2) Rewrote collection pages with rich topical intent; 3) Built 55 authoritative external citations.",
      after: zh
        ? "AI Overviews 引用从 0 跃升至 152 条（覆盖 52 页），ChatGPT/Perplexity 访问增至 4.7 倍，AI 渠道营收放大 13 倍。"
        : "Scaled AI Overviews from 0 to 152 citations (52 pages), grew AI visits 4.7x, and multiplied AI-tracked revenue 13x.",
    },
    {
      title: zh ? "案例 J · 英国纯线上家具零售商（Shopify）" : "Case J · UK Online-Only Furniture Retailer (Shopify)",
      tag: zh ? "交易连续 10 月正增长" : "10-Mo Order Growth",
      metrics: zh ? "泛词展示 -43% 下自然订单连续 10 个月正增长 · ChatGPT 成新增营收渠道" : "10 Straight Months YoY Order Growth Despite -43% Impressions",
      before: zh
        ? "Google AI Overviews 分流泛词搜索导致 10 个月内自然展示量下滑 43%，传统宽泛信息词引流策略失效。"
        : "Google AI Overviews absorbed broad queries, dropping search impressions -43% over 10 months.",
      fix: zh
        ? "1) 转向高购买意图商业页与大件规格/材质/库存结构化 Schema；2) 对齐目录可读性与 ChatGPT 推荐监测。"
        : "1) Pivoted to commercial intent pages and clean Schema (dimensions, materials, stock); 2) Aligned catalog for ChatGPT discovery.",
      after: zh
        ? "点击率逆势提升，自然交易笔数连续 10 个月同比正增长，ChatGPT 从零成长为可稳定追踪转化的新增营收来源。"
        : "Delivered 10 consecutive months of YoY organic order growth while ChatGPT emerged as a measurable revenue channel.",
    },
  ];

  return (
    <div style={{ fontFamily: "Inter, system-ui, -apple-system, sans-serif", background: "linear-gradient(180deg, #F8FAFC 0%, #FFFFFF 380px)", minHeight: "100vh", color: "#0F172A", padding: "28px 20px 80px" }}>
      <style>{`
        .rp-case-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 22px; margin-bottom: 36px; }
        .rp-case-card { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 18px; padding: 26px; box-shadow: 0 8px 24px rgba(15,23,42,0.04); transition: transform .15s ease, box-shadow .15s ease; }
        .rp-case-card:hover { transform: translateY(-2px); box-shadow: 0 14px 32px rgba(15,23,42,0.08); }
        @media (max-width: 520px) { .rp-case-grid { grid-template-columns: 1fr; } }
      `}</style>
      <div style={{ maxWidth: 1120, margin: "0 auto" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 28, paddingBottom: 18, borderBottom: "1px solid #E2E8F0" }}>
          <Link to="/" style={{ fontWeight: 900, fontSize: 18, color: "#0F172A", textDecoration: "none", display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 28, height: 28, borderRadius: 8, background: "#5040BC", color: "#FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 14 }}>R</span>
            RankPulse
          </Link>
          <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
            <Link to="/" style={{ fontSize: 13, fontWeight: 600, color: "#475569", textDecoration: "none" }}>{zh ? "首页" : "Home"}</Link>
            <Link to="/guide" style={{ fontSize: 13, fontWeight: 600, color: "#475569", textDecoration: "none" }}>{zh ? "AI 科普" : "AI Academy"}</Link>
            <Link to="/sample-report" style={{ fontSize: 13, fontWeight: 600, color: "#475569", textDecoration: "none" }}>{zh ? "示例报告" : "Sample Report"}</Link>
            <select aria-label="Language" value={lang} onChange={(e) => setLang(e.target.value as LandingLang)} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #CBD5E1", background: "#FFFFFF", fontWeight: 700, fontSize: 12 }}>
              {(Object.keys(LANG_LABELS) as LandingLang[]).map((k) => (
                <option key={k} value={k}>{LANG_LABELS[k]}</option>
              ))}
            </select>
            <Link to="/check?mode=price" style={{ padding: "8px 16px", borderRadius: 9, background: "#5040BC", color: "#FFFFFF", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
              {zh ? "免费检测 →" : "Free Check →"}
            </Link>
          </div>
        </header>

        <div style={{ background: "linear-gradient(135deg, #0F172A 0%, #1E293B 100%)", color: "#FFFFFF", borderRadius: 20, padding: "32px 28px", marginBottom: 28 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#34D399", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>
            {zh ? "真实案例库 · Case Studies" : "Case Studies · Before & After"}
          </div>
          <h1 style={{ margin: "0 0 10px", fontSize: 30, fontWeight: 900 }}>
            {zh ? "独立站修复 AI 数据后的真实变化" : "How Shopify Stores Fixed AI Price Errors & Won Citations"}
          </h1>
          <p style={{ margin: "0 0 22px", fontSize: 14, color: "#CBD5E1" }}>
            {zh ? "包含修复前症状、具体工程改造步骤与 48 小时后复测结果。" : "Detailed breakdown of pre-fix symptoms, engineering steps, and post-fix verification."}
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
            <div style={{ background: "rgba(255,255,255,0.08)", borderRadius: 12, padding: "12px 16px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, color: "#34D399" }}>+238%</div>
              <div style={{ fontSize: 12, color: "#CBD5E1", marginTop: 2 }}>{zh ? "VIGO 五金 AI 营收增长" : "VIGO AI Revenue Lift"}</div>
            </div>
            <div style={{ background: "rgba(255,255,255,0.08)", borderRadius: 12, padding: "12px 16px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, color: "#34D399" }}>+349%</div>
              <div style={{ fontSize: 12, color: "#CBD5E1", marginTop: 2 }}>{zh ? "8 位数户外站 AI 归因增长" : "8-Figure Outdoor AI Lift"}</div>
            </div>
            <div style={{ background: "rgba(255,255,255,0.08)", borderRadius: 12, padding: "12px 16px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, color: "#34D399" }}>4.2x</div>
              <div style={{ fontSize: 12, color: "#CBD5E1", marginTop: 2 }}>{zh ? "营养补充剂 AI 直接推荐" : "Supplement AI Mentions"}</div>
            </div>
          </div>
        </div>

        <div className="rp-case-grid">
          {cases.map((cs, idx) => (
            <div key={cs.title} className="rp-case-card">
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
                    {idx === 0 ? "$159 (Stale Blog)" : idx === 1 ? "Unlisted (PNG Specs)" : idx === 2 ? "EUR / USD Mix-up" : idx === 3 ? "Fragmented JSON-LD" : idx === 4 ? "Dark AI / Direct" : idx === 5 ? "Missing Ingredient Schema" : idx === 6 ? "Blind Crawler Logs" : idx === 7 ? "JS-Locked Specs" : idx === 8 ? "0 AI Overview Citations" : "-43% Broad Impressions"}
                  </div>
                </div>
                <div style={{ fontSize: 18, fontWeight: 900, color: "#34D399" }}>→</div>
                <div style={{ background: "rgba(16,185,129,0.14)", border: "1px solid rgba(16,185,129,0.35)", borderRadius: 8, padding: "8px 10px" }}>
                  <div style={{ fontSize: 10, fontWeight: 800, color: "#6EE7B7", textTransform: "uppercase" }}>After RankPulse</div>
                  <div style={{ fontSize: 13, fontWeight: 800, marginTop: 2 }}>
                    {idx === 0 ? "$129 (Official Store)" : idx === 1 ? "Top 3 (#2) · HTML Specs" : idx === 2 ? "Synced per Market" : idx === 3 ? "+238% AI Revenue" : idx === 4 ? "+349% AI Attribution" : idx === 5 ? "4.2x AI Mentions" : idx === 6 ? "3x AI Revenue (~3%)" : idx === 7 ? "+659% AI Daily Traffic" : idx === 8 ? "152 Citations · 13x Rev" : "10-Mo YoY Order Growth"}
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
