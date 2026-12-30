import { useState } from "react";
import type { HeadersFunction, MetaFunction } from "@remix-run/node";
import { Link } from "@remix-run/react";
import { LANG_LABELS, usePersistedLang, type LandingLang } from "../utils/landing-i18n";
import { publicPageHeaders } from "../services/security-headers.server";
import {
  buildBestOfOutreach,
  buildChatgptBusinessProfile,
  buildComparisonAndCitablePage,
  generateBuyerPrompts,
  runContentQaScore,
  vetSponsoredPlacement,
  type PlacementVettingInput,
} from "../services/geo-toolkit";
import discoveryStyles from "../styles/discovery.css?url";

export const links = () => [{ rel: "stylesheet", href: discoveryStyles }];

export const meta: MetaFunction = () => [
  { title: "Free GEO Skills & 6-in-1 AI Search Toolkit | RankPulse" },
  {
    name: "description",
    content:
      "6 interactive GEO tools + open-source AI Agent skills: ChatGPT Business Profile, Sponsored Placement Vetting, Best-Of Outreach, Comparison Page Writer, Buyer Prompt Research & 40-Point Content QA.",
  },
];

type ToolId = "prompts" | "vetting" | "outreach" | "comparison" | "profile" | "qa";

export default function SkillsHubPage() {
  const [lang, setLang] = usePersistedLang();
  const zh = lang === "zh";
  const [scenario, setScenario] = useState<number>(0);
  const [activeTool, setActiveTool] = useState<ToolId>("prompts");
  const [copiedKey, setCopiedKey] = useState("");

  // Tool 1: Buyer Prompts
  const [prCat, setPrCat] = useState("CNC hydraulic manifold manufacturer");
  const [prMarket, setPrMarket] = useState("US and Europe");
  const [prPrice, setPrPrice] = useState("$20–$80/pcs");
  const [prUse, setPrUse] = useState("low MOQ fast delivery");
  const [prLang, setPrLang] = useState<"en" | "zh">("en");

  // Tool 2: Sponsored Placement Vetting
  const [vetMedia, setVetMedia] = useState("TechIndustryBlog.com");
  const [vetPrice, setVetPrice] = useState("450");
  const [vetMatch, setVetMatch] = useState<PlacementVettingInput["industryMatch"]>("high");
  const [vetTraffic, setVetTraffic] = useState<PlacementVettingInput["realTraffic"]>("verified");
  const [vetLink, setVetLink] = useState<PlacementVettingInput["linkType"]>("editorial");
  const [vetDisc, setVetDisc] = useState(true);

  // Tool 3: Best-Of Outreach
  const [outBrand, setOutBrand] = useState("Apex Industrial");
  const [outDomain, setOutDomain] = useState("apex-industrial-demo.com");
  const [outUrl, setOutUrl] = useState("https://example.com/best-cnc-suppliers-2026");
  const [outEditor, setOutEditor] = useState("Sarah");
  const [outMode, setOutMode] = useState<"inclusion" | "price_fix">("inclusion");
  const [outFact, setOutFact] = useState("ISO 9001 certified, ±0.005mm tolerance, 30-day warranty & DDP shipping");

  // Tool 4: Comparison & Citable Page
  const [cmpBrand, setCmpBrand] = useState("RankPulse");
  const [cmpComp, setCmpComp] = useState("Traditional GEO Agency");
  const [cmpCat, setCmpCat] = useState("Shopify GEO & Tax Compliance");
  const [cmpBp, setCmpBp] = useState("$390 one-time / $800/mo");
  const [cmpCp, setCmpCp] = useState("$2,500–$5,000/mo");
  const [cmpBest, setCmpBest] = useState("Export factories and Shopify brands needing fast technical GEO + compliance");
  const [cmpCon, setCmpCon] = useState("Focused on technical GEO and structured content rather than offline PR events");
  const [cmpCompBest, setCmpCompBest] = useState("Enterprise teams with $5,000+/mo full-service retainer budgets");

  // Tool 5: ChatGPT Business Profile
  const [bpBrand, setBpBrand] = useState("Apex Industrial");
  const [bpDomain, setBpDomain] = useState("apex-industrial-demo.com");
  const [bpCat, setBpCat] = useState("OEM CNC & Hydraulic Components");
  const [bpRegion, setBpRegion] = useState("United States, EU & UK");
  const [bpPrice, setBpPrice] = useState("$18–$95 USD");
  const [bpDays, setBpDays] = useState("30");
  const [bpDiff, setBpDiff] = useState("100% CMM inspection, 5-day sample lead time, and DDP door-to-door shipping");

  // Tool 6: 40-Point Content QA
  const [qaBrand, setQaBrand] = useState("RankPulse");
  const [qaKw, setQaKw] = useState("Shopify GEO");
  const [qaText, setQaText] = useState(
    "Shopify GEO determines whether ChatGPT and Perplexity quote your live price accurately. In our audit of 50 stores, 70% had duplicate JSON-LD conflicts or JS-only pricing.\n\n• Server-rendered HTML under 30 KB\n• 30-day MerchantReturnPolicy schema\n\nWhat is the honest limitation? Technical fixes alone won't replace third-party reviews, so combine clean schema with real buyer guides."
  );

  const copy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(""), 1800);
    }).catch(() => {});
  };

  const scenarios = zh
    ? [
        {
          title: "准备 0→1 建独立站",
          steps: ["1. 用 /build 或 /builder 搭纯文本参数表 + 25 KB 轻量化站", "2. 用退货/税务生成器配齐欧美政策与 JSON-LD", "3. 用下方「ChatGPT 商家档案」生成认领资料"],
          jumpTool: "profile" as ToolId,
        },
        {
          title: "AI 搜不到 / 竞品抢推荐位",
          steps: ["1. 用下方「买家 AI 提问词挖掘」生成 10 个核心决策词", "2. 用「竞品对比页生成器」补齐 Answer-First 对比页", "3. 用 /check 或 /builder 批量追踪 DeepSeek/GPT 提及率"],
          jumpTool: "prompts" as ToolId,
        },
        {
          title: "买 GEO 发稿/外链怕被割韭菜",
          steps: ["1. 付款前先跑下方「发稿/外链防割审核」拿 GO/NO-GO 结论", "2. 用「第三方榜单外联邮件」主动联系 AI 已引用的权威文章", "3. 发稿前过一遍「40 分制内容质检」去掉 AI 腔"],
          jumpTool: "vetting" as ToolId,
        },
        {
          title: "Shopify 结账弃单 / 退货税务坑",
          steps: ["1. 用税款门槛自测核查美国 Nexus / EU IOSS / UK VAT", "2. 生成标准英文退货/运费/DDP 政策与 JSON-LD", "3. 跑 /check 确认 AI 报价与结账价 100% 一致"],
          jumpTool: "qa" as ToolId,
        },
      ]
    : [
        {
          title: "Launching a New Store",
          steps: ["1. Build a lightweight plain-HTML storefront via /build or /builder", "2. Generate US/EU/UK return & tax policies + JSON-LD", "3. Prepare your ChatGPT Business Profile pack below"],
          jumpTool: "profile" as ToolId,
        },
        {
          title: "Invisible in ChatGPT / Perplexity",
          steps: ["1. Generate 10 buyer decision prompts below", "2. Publish an Answer-First X vs Y comparison page", "3. Track Share of Voice in /check or /builder"],
          jumpTool: "prompts" as ToolId,
        },
        {
          title: "Vetting Paid PR & Best-Of Lists",
          steps: ["1. Score any sponsored post with GO/NO-GO Vetting below", "2. Send data-backed outreach to AI-cited roundup editors", "3. Run 40-Point Content QA before publishing"],
          jumpTool: "vetting" as ToolId,
        },
        {
          title: "Fixing Checkout Tax & Return Drops",
          steps: ["1. Check US Nexus / EU IOSS / UK VAT thresholds", "2. Publish aligned return/shipping policies & schema", "3. Verify AI price accuracy via /check"],
          jumpTool: "qa" as ToolId,
        },
      ];

  const promptRows = generateBuyerPrompts({ category: prCat, market: prMarket, priceBand: prPrice, useCase: prUse, lang: prLang });
  const vetRes = vetSponsoredPlacement({
    mediaName: vetMedia,
    priceUsd: Number(vetPrice) || 0,
    industryMatch: vetMatch,
    realTraffic: vetTraffic,
    linkType: vetLink,
    hasDisclosure: vetDisc,
  });
  const outreachRes = buildBestOfOutreach({
    brandName: outBrand,
    domain: outDomain,
    targetUrl: outUrl,
    editorName: outEditor,
    mode: outMode,
    keyFact: outFact,
  });
  const compRes = buildComparisonAndCitablePage({
    brandName: cmpBrand,
    competitorName: cmpComp,
    category: cmpCat,
    brandPrice: cmpBp,
    compPrice: cmpCp,
    brandBestFor: cmpBest,
    brandDrawback: cmpCon,
    compBestFor: cmpCompBest,
  });
  const profileRes = buildChatgptBusinessProfile({
    brandName: bpBrand,
    domain: bpDomain,
    category: bpCat,
    targetRegion: bpRegion,
    priceRange: bpPrice,
    returnDays: Number(bpDays) || 30,
    differentiator: bpDiff,
  });
  const qaRes = runContentQaScore({ text: qaText, brandName: qaBrand, keyword: qaKw });

  const installCmd = "git clone --depth 1 https://github.com/fly080418/rankpulse-geo-skill.git";

  return (
    <div className="lp">
      <div className="lp-wrap">
        <header className="lp-nav">
          <Link to="/" className="lp-brand">
            <span className="lp-mark" aria-hidden="true">R</span>RankPulse
          </Link>
          <nav className="lp-links" aria-label="Main">
            <Link to="/build" reloadDocument>{zh ? "建站方案" : "Store Setup"}</Link>
            <Link to="/tools/shopify-policy-tax-generator" reloadDocument>{zh ? "退货税务生成" : "Policy & Tax"}</Link>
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
            <Link to="/check?utm_source=skills" className="launch-link">{zh ? "15 秒免费体检 →" : "Free 15s check →"}</Link>
          </nav>
        </header>

        {/* Hero */}
        <section style={{ marginTop: 14, padding: "36px 28px", borderRadius: 22, background: "linear-gradient(135deg, #0F172A 0%, #1E1B4B 100%)", color: "#F8FAFC" }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#34D399", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 8 }}>
            {zh ? "免费 6 合 1 GEO 实战工具库 + 开源 AGENT SKILLS" : "FREE 6-IN-1 GEO TOOLKIT + OPEN-SOURCE AGENT SKILLS"}
          </div>
          <h1 style={{ margin: "0 0 12px", fontSize: "clamp(26px, 3.6vw, 40px)", fontWeight: 900, lineHeight: 1.18 }}>
            {zh ? "独立站 GEO 全套实战武器库（免登录即用）" : "Complete Cross-Border GEO & Compliance Toolkit (Free, No Login)"}
          </h1>
          <p style={{ margin: "0 0 20px", fontSize: 14.5, color: "#CBD5E1", maxWidth: 760, lineHeight: 1.6 }}>
            {zh
              ? "补齐海外一线机构全套高阶能力：买家 AI 提问词挖掘、买发稿/外链防割审核、第三方榜单外联、竞品对比页生成、ChatGPT 商家档案认领，以及发布前 40 分制防 AI 腔质检。"
              : "Run the exact workflows used by top GEO teams: Buyer Prompt Research, Sponsored Placement Vetting, Best-Of List Outreach, X-vs-Y Comparison Writer, ChatGPT Business Profile, and 40-Point Content QA."}
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", padding: "10px 14px", borderRadius: 12, background: "rgba(2,6,23,0.65)", border: "1px solid rgba(148,163,184,0.28)", maxWidth: 720 }}>
            <code style={{ fontSize: 12, color: "#A7F3D0", flex: 1, overflowWrap: "anywhere" }}>{installCmd}</code>
            <button
              type="button"
              onClick={() => copy("install", installCmd)}
              style={{ padding: "6px 12px", borderRadius: 8, border: "none", background: "#10B981", color: "#052E16", fontWeight: 800, fontSize: 12, cursor: "pointer" }}
            >
              {copiedKey === "install" ? (zh ? "已复制 ✓" : "Copied ✓") : (zh ? "复制开源 Skill 安装命令" : "Copy Skill Install")}
            </button>
          </div>
        </section>

        {/* Where do you start? Scenario Selector */}
        <section style={{ margin: "28px 0", padding: "22px 24px", borderRadius: 18, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#4338CA", marginBottom: 8 }}>
            {zh ? "你现在处于哪个阶段？点一下直接拿执行顺序" : "WHERE DO YOU START? PICK YOUR SITUATION"}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
            {scenarios.map((s, i) => (
              <button
                key={s.title}
                type="button"
                onClick={() => {
                  setScenario(i);
                  setActiveTool(s.jumpTool);
                }}
                style={{
                  padding: "8px 14px",
                  borderRadius: 10,
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: "pointer",
                  border: scenario === i ? "1.5px solid #4F46E5" : "1px solid #CBD5E1",
                  background: scenario === i ? "#EEF2FF" : "#FFFFFF",
                  color: scenario === i ? "#312E81" : "#334155",
                }}
              >
                {s.title}
              </button>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
            {scenarios[scenario].steps.map((st) => (
              <div key={st} style={{ padding: "10px 12px", borderRadius: 10, background: "#FFFFFF", border: "1px solid #E2E8F0", fontSize: 13, color: "#1E293B", fontWeight: 600 }}>
                {st}
              </div>
            ))}
          </div>
        </section>

        {/* 6-in-1 Interactive Toolkit */}
        <section style={{ margin: "24px 0 40px" }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
            {(
              [
                ["prompts", zh ? "1. 买家 AI 提问词挖掘" : "1. Buyer Prompts"],
                ["vetting", zh ? "2. 发稿/外链防割审核" : "2. Placement Vetting"],
                ["outreach", zh ? "3. 第三方榜单外联" : "3. Best-Of Outreach"],
                ["comparison", zh ? "4. 竞品对比页生成" : "4. Comparison Writer"],
                ["profile", zh ? "5. ChatGPT 商家档案" : "5. ChatGPT Profile"],
                ["qa", zh ? "6. 40分制内容质检" : "6. 40-Pt Content QA"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTool(id)}
                style={{
                  padding: "9px 14px",
                  borderRadius: 10,
                  fontSize: 13,
                  fontWeight: 800,
                  cursor: "pointer",
                  border: activeTool === id ? "1.5px solid #0F172A" : "1px solid #CBD5E1",
                  background: activeTool === id ? "#0F172A" : "#FFFFFF",
                  color: activeTool === id ? "#FFFFFF" : "#334155",
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={{ background: "#FFFFFF", border: "1px solid #CBD5E1", borderRadius: 18, padding: 24, boxShadow: "0 8px 24px rgba(15,23,42,0.04)" }}>
            {activeTool === "prompts" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
                <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                  <h2 style={{ margin: 0, fontSize: 18 }}>1. 买家 AI 提问词自动挖掘（Query Fan-Out）</h2>
                  <label style={lbl}>品类 / 产品<input value={prCat} onChange={(e) => setPrCat(e.target.value)} style={inp} /></label>
                  <label style={lbl}>目标市场<input value={prMarket} onChange={(e) => setPrMarket(e.target.value)} style={inp} /></label>
                  <label style={lbl}>价格带<input value={prPrice} onChange={(e) => setPrPrice(e.target.value)} style={inp} /></label>
                  <label style={lbl}>核心卖点/场景<input value={prUse} onChange={(e) => setPrUse(e.target.value)} style={inp} /></label>
                  <label style={lbl}>生成语言
                    <select value={prLang} onChange={(e) => setPrLang(e.target.value as "en" | "zh")} style={inp}>
                      <option value="en">English (ChatGPT / Perplexity)</option>
                      <option value="zh">简体中文 (DeepSeek / 豆包)</option>
                    </select>
                  </label>
                </div>
                <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: 14 }}>已生成 10 个高意向决策提问（可直接贴进 /builder 批量监测）</strong>
                    <button type="button" onClick={() => copy("prompts", promptRows.map((p) => p.prompt).join("\n"))} style={btnPrimary}>
                      {copiedKey === "prompts" ? "已复制 ✓" : "一键复制全部"}
                    </button>
                  </div>
                  <div style={{ display: "grid", gap: 6 }}>
                    {promptRows.map((r) => (
                      <div key={r.prompt} style={{ padding: "8px 10px", borderRadius: 8, background: "#F8FAFC", border: "1px solid #E2E8F0", fontSize: 12.5 }}>
                        <span style={{ fontSize: 11, fontWeight: 800, color: "#4F46E5", marginRight: 8 }}>[{r.group}]</span>
                        {r.prompt}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeTool === "vetting" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
                <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                  <h2 style={{ margin: 0, fontSize: 18 }}>2. 付费发稿 / 买外链防割审核（GO / NO-GO）</h2>
                  <label style={lbl}>目标媒体 / 网站名<input value={vetMedia} onChange={(e) => setVetMedia(e.target.value)} style={inp} /></label>
                  <label style={lbl}>对方报价 (USD)<input type="number" value={vetPrice} onChange={(e) => setVetPrice(e.target.value)} style={inp} /></label>
                  <label style={lbl}>行业相关性
                    <select value={vetMatch} onChange={(e) => setVetMatch(e.target.value as PlacementVettingInput["industryMatch"])} style={inp}>
                      <option value="high">高度垂直相关</option>
                      <option value="medium">泛商业/泛科技</option>
                      <option value="low">基本不相关</option>
                    </select>
                  </label>
                  <label style={lbl}>真实自然搜索流量
                    <select value={vetTraffic} onChange={(e) => setVetTraffic(e.target.value as PlacementVettingInput["realTraffic"])} style={inp}>
                      <option value="verified">已核实有稳定自然流量</option>
                      <option value="unknown">未核实</option>
                      <option value="none">几乎无流量（纯发稿站）</option>
                    </select>
                  </label>
                  <label style={lbl}>合作形式
                    <select value={vetLink} onChange={(e) => setVetLink(e.target.value as PlacementVettingInput["linkType"])} style={inp}>
                      <option value="editorial">编辑独立测评 / 榜单收录</option>
                      <option value="nofollow_or_sponsored">合规标注 Sponsored / Nofollow</option>
                      <option value="sponsored_dofollow">付费隐蔽 Dofollow 外链</option>
                      <option value="press_release_wire">批量新闻通稿分发站</option>
                    </select>
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                    <input type="checkbox" checked={vetDisc} onChange={(e) => setVetDisc(e.target.checked)} />
                    合规披露赞助/广告属性（避免 Google 垃圾外链惩罚）
                  </label>
                </div>
                <div style={{ padding: 18, borderRadius: 14, background: vetRes.verdict === "GO" ? "#ECFDF5" : vetRes.verdict === "CAUTION" ? "#FFFBEB" : "#FEF2F2", border: "1px solid #CBD5E1" }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: "#475569" }}>防割审核结论（{vetMedia}）</div>
                  <div style={{ fontSize: 32, fontWeight: 900, margin: "6px 0 12px", color: vetRes.verdict === "GO" ? "#047857" : vetRes.verdict === "CAUTION" ? "#B45309" : "#DC2626" }}>
                    {vetRes.verdict} · {vetRes.score}/100
                  </div>
                  <div style={{ display: "grid", gap: 8, fontSize: 13, color: "#1E293B", lineHeight: 1.55 }}>
                    {vetRes.reasons.map((r) => <div key={r}>{r}</div>)}
                  </div>
                </div>
              </div>
            )}

            {activeTool === "outreach" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
                <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                  <h2 style={{ margin: 0, fontSize: 18 }}>3. 第三方“Best X”榜单外联与错价纠错邮件</h2>
                  <label style={lbl}>外联目标
                    <select value={outMode} onChange={(e) => setOutMode(e.target.value as "inclusion" | "price_fix")} style={inp}>
                      <option value="inclusion">申请加入 AI 引用的“Best X”推荐榜</option>
                      <option value="price_fix">要求对方更新过期错价/错误参数</option>
                    </select>
                  </label>
                  <label style={lbl}>你的品牌名<input value={outBrand} onChange={(e) => setOutBrand(e.target.value)} style={inp} /></label>
                  <label style={lbl}>官网域名<input value={outDomain} onChange={(e) => setOutDomain(e.target.value)} style={inp} /></label>
                  <label style={lbl}>对方文章 URL<input value={outUrl} onChange={(e) => setOutUrl(e.target.value)} style={inp} /></label>
                  <label style={lbl}>编辑称呼<input value={outEditor} onChange={(e) => setOutEditor(e.target.value)} style={inp} /></label>
                  <label style={lbl}>核心真实卖点 / 正确售价<input value={outFact} onChange={(e) => setOutFact(e.target.value)} style={inp} /></label>
                </div>
                <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                  <div style={{ fontSize: 13, fontWeight: 800 }}>Subject: {outreachRes.subject}</div>
                  <pre style={preBox}>{outreachRes.body}</pre>
                  <button type="button" onClick={() => copy("outreach", `Subject: ${outreachRes.subject}\n\n${outreachRes.body}`)} style={btnPrimary}>
                    {copiedKey === "outreach" ? "已复制首封外联邮件 ✓" : "复制首封英文外联邮件"}
                  </button>
                  <div style={{ fontSize: 12, fontWeight: 800, color: "#475569", marginTop: 6 }}>3 天后跟进邮件（Follow-up）：</div>
                  <pre style={preBox}>{outreachRes.followUp}</pre>
                </div>
              </div>
            )}

            {activeTool === "comparison" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
                <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                  <h2 style={{ margin: 0, fontSize: 18 }}>4. AI 可引用页面 &amp; X vs Y 竞品对比页生成</h2>
                  <label style={lbl}>自家品牌<input value={cmpBrand} onChange={(e) => setCmpBrand(e.target.value)} style={inp} /></label>
                  <label style={lbl}>对比竞品<input value={cmpComp} onChange={(e) => setCmpComp(e.target.value)} style={inp} /></label>
                  <label style={lbl}>所属品类<input value={cmpCat} onChange={(e) => setCmpCat(e.target.value)} style={inp} /></label>
                  <label style={lbl}>自家价格<input value={cmpBp} onChange={(e) => setCmpBp(e.target.value)} style={inp} /></label>
                  <label style={lbl}>竞品价格<input value={cmpCp} onChange={(e) => setCmpCp(e.target.value)} style={inp} /></label>
                  <label style={lbl}>自家最适合谁<input value={cmpBest} onChange={(e) => setCmpBest(e.target.value)} style={inp} /></label>
                  <label style={lbl}>诚实短板（提升 AI 信任度）<input value={cmpCon} onChange={(e) => setCmpCon(e.target.value)} style={inp} /></label>
                  <label style={lbl}>竞品适合谁<input value={cmpCompBest} onChange={(e) => setCmpCompBest(e.target.value)} style={inp} /></label>
                </div>
                <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                  <pre style={{ ...preBox, maxHeight: 420 }}>{compRes.markdown}</pre>
                  <button type="button" onClick={() => copy("comp", compRes.markdown)} style={btnPrimary}>
                    {copiedKey === "comp" ? "已复制 Markdown 对比页 ✓" : "一键复制 Markdown 对比页"}
                  </button>
                </div>
              </div>
            )}

            {activeTool === "profile" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
                <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                  <h2 style={{ margin: 0, fontSize: 18 }}>5. ChatGPT 官方商家档案（Business Hub）认领包</h2>
                  <label style={lbl}>品牌名称<input value={bpBrand} onChange={(e) => setBpBrand(e.target.value)} style={inp} /></label>
                  <label style={lbl}>官网域名<input value={bpDomain} onChange={(e) => setBpDomain(e.target.value)} style={inp} /></label>
                  <label style={lbl}>核心品类<input value={bpCat} onChange={(e) => setBpCat(e.target.value)} style={inp} /></label>
                  <label style={lbl}>服务区域<input value={bpRegion} onChange={(e) => setBpRegion(e.target.value)} style={inp} /></label>
                  <label style={lbl}>核心价格带<input value={bpPrice} onChange={(e) => setBpPrice(e.target.value)} style={inp} /></label>
                  <label style={lbl}>退换天数<input type="number" value={bpDays} onChange={(e) => setBpDays(e.target.value)} style={inp} /></label>
                  <label style={lbl}>核心差异化卖点<input value={bpDiff} onChange={(e) => setBpDiff(e.target.value)} style={inp} /></label>
                </div>
                <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
                  <div style={{ fontSize: 13, fontWeight: 800 }}>可直接粘贴到 OpenAI Business Hub 的官方简介：</div>
                  <pre style={preBox}>{profileRes.profileBio}</pre>
                  <button type="button" onClick={() => copy("bio", profileRes.profileBio)} style={btnPrimary}>
                    {copiedKey === "bio" ? "已复制商家简介 ✓" : "复制商家简介"}
                  </button>
                  <div style={{ fontSize: 13, fontWeight: 800 }}>认领前必查 4 项技术自检：</div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "#334155", lineHeight: 1.6 }}>
                    {profileRes.preflightChecks.map((c) => <li key={c}>{c}</li>)}
                  </ul>
                  <div style={{ fontSize: 13, fontWeight: 800 }}>Business Agent 5 个测试提问：</div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "#334155", lineHeight: 1.6 }}>
                    {profileRes.testPrompts.map((p) => <li key={p}>{p}</li>)}
                  </ul>
                </div>
              </div>
            )}

            {activeTool === "qa" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
                <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                  <h2 style={{ margin: 0, fontSize: 18 }}>6. 发布前 40 分制内容质检（防 AI 腔 / 事实 / 结构）</h2>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <label style={lbl}>品牌名<input value={qaBrand} onChange={(e) => setQaBrand(e.target.value)} style={inp} /></label>
                    <label style={lbl}>目标核心词<input value={qaKw} onChange={(e) => setQaKw(e.target.value)} style={inp} /></label>
                  </div>
                  <label style={lbl}>粘贴待发布文章或落地页正文
                    <textarea rows={9} value={qaText} onChange={(e) => setQaText(e.target.value)} style={inp} />
                  </label>
                </div>
                <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                  <div style={{ padding: 14, borderRadius: 12, background: qaRes.verdict === "PASS" ? "#ECFDF5" : qaRes.verdict === "NEEDS_POLISH" ? "#FFFBEB" : "#FEF2F2", border: "1px solid #CBD5E1" }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: "#475569" }}>40 分制质检结果</div>
                    <div style={{ fontSize: 28, fontWeight: 900, color: qaRes.verdict === "PASS" ? "#047857" : qaRes.verdict === "NEEDS_POLISH" ? "#B45309" : "#DC2626" }}>
                      {qaRes.total} / {qaRes.maxTotal} · {qaRes.verdict}
                    </div>
                  </div>
                  <div style={{ display: "grid", gap: 6 }}>
                    {qaRes.checks.map((c) => (
                      <div key={c.name} style={{ padding: "8px 10px", borderRadius: 8, background: "#F8FAFC", border: "1px solid #E2E8F0", fontSize: 12.5 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800 }}>
                          <span>{c.name}</span>
                          <span style={{ color: c.score >= 4 ? "#059669" : "#D97706" }}>{c.score}/{c.max}</span>
                        </div>
                        <div style={{ color: "#475569", marginTop: 2 }}>{c.tip}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <footer className="lp-footer">
          <span>© {new Date().getFullYear()} RankPulse · Free GEO Skills &amp; Store Compliance Toolkit</span>
          <span>
            <Link to="/">Home</Link>
            <Link to="/build">Store Setup</Link>
            <Link to="/check">Free 15s Check</Link>
            <Link to="/privacy">Privacy</Link>
          </span>
        </footer>
      </div>
    </div>
  );
}

const lbl: React.CSSProperties = { display: "grid", gap: 4, fontSize: 12.5, fontWeight: 700, color: "#1E293B" };
const inp: React.CSSProperties = { padding: "9px 11px", borderRadius: 9, border: "1px solid #CBD5E1", fontSize: 13, background: "#FFFFFF", width: "100%" };
const preBox: React.CSSProperties = { margin: 0, padding: 12, borderRadius: 10, background: "#F8FAFC", border: "1px solid #CBD5E1", fontSize: 12, lineHeight: 1.55, whiteSpace: "pre-wrap", overflow: "auto", maxHeight: 240 };
const btnPrimary: React.CSSProperties = { padding: "8px 14px", borderRadius: 8, border: "none", background: "#4F46E5", color: "#FFFFFF", fontWeight: 700, fontSize: 12, cursor: "pointer", width: "fit-content" };

export const headers: HeadersFunction = () => publicPageHeaders({ "Cache-Control": "public, max-age=300" });
