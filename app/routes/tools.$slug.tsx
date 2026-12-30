import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { Link, useLoaderData } from "@remix-run/react";
import { useState } from "react";
import { LiveChecker } from "./check";
import {
  compareWindows,
  evaluateTaxThreshold,
  freeTools,
  generateCompliancePack,
  mentionCount,
  TAX_REGION_LABELS,
  type ComplianceInput,
} from "../services/free-tools";
import { checkerPage } from "../services/checker-page.server";
import { StoreLink } from "../components/PublicMetrics";
import { LANG_LABELS, usePersistedLang, type LandingLang } from "../utils/landing-i18n";
import { CHECK_COPY } from "../utils/check-i18n";
export { action, links, headers } from "./check";

export function loader({ params }: LoaderFunctionArgs) {
  const tool = freeTools.find(t => t.slug === params.slug);
  if (!tool) throw new Response("Tool not found", { status: 404 });
  return { ...checkerPage(), tool };
}

export const meta: MetaFunction<typeof loader> = ({ data }) => data ? [
  { title: data.tool.title + " | RankPulse" }, { name: "description", content: data.tool.detail },
  { tagName: "link", rel: "canonical", href: data.origin + "/tools/" + data.tool.slug },
] : [{ title: "Tool not found" }];

export default function FreeTool() {
  const { tool, ...page } = useLoaderData<typeof loader>();
  if (tool.mode === "compliance") return <ComplianceGenerator listing={page.listing} key={tool.slug} />;
  if (tool.mode === "tax") return <TaxCheck listing={page.listing} key={tool.slug} title={tool.title} detail={tool.detail} />;
  if (tool.mode !== "policy" && tool.mode !== "mention") return <LiveChecker {...page} key={tool.slug} tool={tool} />;
  return <TextCheck listing={page.listing} key={tool.slug} policy={tool.mode === "policy"} title={tool.title} detail={tool.detail} />;
}

function TextCheck({ listing, policy }: { listing: string | null; policy: boolean; title: string; detail: string }) {
  const [lang, setLang] = usePersistedLang();
  const c = CHECK_COPY[lang];
  const [result, setResult] = useState("");
  return (
    <main className="audit-page">
      <div className="audit-wrap">
        <header className="audit-nav">
          <Link to="/">RankPulse</Link>
          <Link to="/check?mode=rank">{c.liveCheck}</Link>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => setLang(e.target.value as LandingLang)}
              style={{ fontSize: 12, padding: "5px 8px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(15,23,42,0.85)", color: "#e2e8f0", cursor: "pointer" }}
            >
              {(Object.keys(LANG_LABELS) as LandingLang[]).map((l) => (
                <option key={l} value={l}>{LANG_LABELS[l]}</option>
              ))}
            </select>
            <StoreLink url={listing} />
          </div>
        </header>
        <div className="audit-intro">
          <div className="signal-kicker">{c.browserKicker}</div>
          <h1>{policy ? c.policyTitle : c.mentionTitle}</h1>
          <p>{policy ? c.policyDesc : c.mentionDesc}</p>
          <div style={{ marginTop: 12, fontSize: 13, color: "#CBD5E1", lineHeight: 1.55 }}>
            <strong style={{ color: "#FFFFFF" }}>{c.quickAnswerLabel}</strong>{" "}
            {policy ? c.policyQuick : c.mentionQuick}
          </div>
        </div>
        <div className="audit-panel">
          <div className="audit-modes" role="group" aria-label="Choose a check">
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/check?mode=rank")}>{c.tabRank}</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/check?mode=price")}>{c.tabPrice}</button>
            <button type="button" aria-pressed={!policy} onClick={() => window.location.assign("/tools/ai-brand-mention-checker")}>{c.tabMention}</button>
            <button type="button" aria-pressed={policy} onClick={() => window.location.assign("/tools/shopify-knowledge-base-checker")}>{c.tabPolicy}</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/tools/shopify-tax-threshold-checker")}>{c.tabTax}</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/tools/shopify-policy-tax-generator")}>{c.tabCompliance}</button>
          </div>
          <form
            className="audit-form"
            onChange={() => setResult("")}
            onSubmit={(event) => {
              event.preventDefault();
              const fields = event.currentTarget.querySelectorAll("input, textarea");
              const first = (fields[0] as HTMLInputElement).value.trim();
              const second = (fields[1] as HTMLTextAreaElement).value.trim();
              setResult(
                !first || !second
                  ? "Fill in both fields."
                  : policy
                    ? compareWindows(first, second)
                    : "Exact mentions of “" + first + "” in this answer: " + mentionCount(first, second)
              );
            }}
          >
            <label>
              {policy ? c.policyLabel : c.brandLabel}
              <input
                type="text"
                required
                id="first"
                maxLength={policy ? 2000 : 100}
                placeholder={policy ? "Returns within 30 days" : "Example Brand"}
              />
            </label>
            <label>
              {policy ? c.factLabel : c.answerLabel}
              <textarea
                required
                id="second"
                rows={5}
                maxLength={20000}
                placeholder={policy ? c.factPlaceholder : c.answerPlaceholder}
                style={{ resize: "vertical" }}
              />
            </label>
            <button className="audit-go">{policy ? c.policyBtn : c.mentionBtn}</button>
            {result && (
              <div className="audit-unavailable" style={{ marginBottom: 0 }}>
                <strong role="status" style={{ overflowWrap: "anywhere" }}>
                  {result}
                </strong>
              </div>
            )}
            <p>{policy ? c.policyNote : c.mentionNote}</p>
          </form>
        </div>
      </div>
    </main>
  );
}

function TaxCheck({ listing }: { listing: string | null; title: string; detail: string }) {
  const [lang, setLang] = usePersistedLang();
  const c = CHECK_COPY[lang];
  const [region, setRegion] = useState("us-standard");
  const [sales, setSales] = useState("25000");
  const [orders, setOrders] = useState("350");
  const [res, setRes] = useState<ReturnType<typeof evaluateTaxThreshold> | null>(null);
  const [copied, setCopied] = useState(false);
  const ddpSnippet = "Taxes & Duties Included (DDP): All eligible orders ship Delivered Duty Paid—no surprise import fees or taxes at checkout.";

  return (
    <main className="audit-page">
      <div className="audit-wrap">
        <header className="audit-nav">
          <Link to="/">RankPulse</Link>
          <Link to="/check?mode=rank">{c.liveCheck}</Link>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => setLang(e.target.value as LandingLang)}
              style={{ fontSize: 12, padding: "5px 8px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(15,23,42,0.85)", color: "#e2e8f0", cursor: "pointer" }}
            >
              {(Object.keys(LANG_LABELS) as LandingLang[]).map((l) => (
                <option key={l} value={l}>{LANG_LABELS[l]}</option>
              ))}
            </select>
            <StoreLink url={listing} />
          </div>
        </header>
        <div className="audit-intro">
          <div className="signal-kicker">{c.browserKicker}</div>
          <h1>{c.taxTitle}</h1>
          <p>{c.taxDesc}</p>
        </div>
        <div className="audit-panel">
          <div className="audit-modes" role="group" aria-label="Choose a check">
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/check?mode=rank")}>{c.tabRank}</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/check?mode=price")}>{c.tabPrice}</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/tools/ai-brand-mention-checker")}>{c.tabMention}</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/tools/shopify-knowledge-base-checker")}>{c.tabPolicy}</button>
            <button type="button" aria-pressed={true} onClick={() => window.location.assign("/tools/shopify-tax-threshold-checker")}>{c.tabTax}</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/tools/shopify-policy-tax-generator")}>{c.tabCompliance}</button>
          </div>
          <form
            className="audit-form"
            onSubmit={(e) => {
              e.preventDefault();
              setRes(evaluateTaxThreshold(region, Number(sales) || 0, Number(orders) || 0, lang));
            }}
          >
            <label>
              {c.regionLabel}
              <select value={region} onChange={(e) => { setRegion(e.target.value); setRes(null); }}>
                {Object.entries(TAX_REGION_LABELS[lang]).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>
            <label>
              {c.salesLabel}
              <input type="number" min={0} required value={sales} onChange={(e) => { setSales(e.target.value); setRes(null); }} />
            </label>
            <label>
              {c.ordersLabel}
              <input type="number" min={0} required value={orders} onChange={(e) => { setOrders(e.target.value); setRes(null); }} />
            </label>
            <button className="audit-go">{c.taxBtn}</button>
            {res && (
              <div className="audit-unavailable" style={{ marginBottom: 0 }}>
                <strong role="status" style={{ display: "block", marginBottom: 6, color: res.reached ? "#FDE68A" : "#6EE7B7" }}>
                  {res.headline}
                </strong>
                <div style={{ fontSize: 13, lineHeight: 1.55, color: "#E2E8F0" }}>
                  <div>• {res.action}</div>
                  <div style={{ marginTop: 4 }}>• {res.ddpTip}</div>
                </div>
                <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 10, background: "rgba(2,6,23,0.55)", border: "1px solid rgba(148,163,184,0.22)" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#A5B4FC", marginBottom: 4 }}>
                    {lang === "zh" ? "可直接复制到 /policies/shipping-policy 的 DDP 包税声明：" : "Copy-ready DDP snippet for /policies/shipping-policy:"}
                  </div>
                  <div style={{ fontSize: 12, color: "#E2E8F0", lineHeight: 1.5 }}>{ddpSnippet}</div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(ddpSnippet).then(() => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      }).catch(() => {});
                    }}
                    style={{ marginTop: 6, fontSize: 11, fontWeight: 700, padding: "4px 10px", borderRadius: 6, border: "1px solid rgba(148,163,184,0.3)", background: "rgba(124,58,237,0.28)", color: "#fff", cursor: "pointer" }}
                  >
                    {copied ? (lang === "zh" ? "已复制 ✓" : "Copied ✓") : (lang === "zh" ? "复制声明" : "Copy snippet")}
                  </button>
                </div>
                <div style={{ marginTop: 10 }}>
                  <Link to="/check?mode=price" style={{ color: "#A5B4FC", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
                    {c.taxCta}
                  </Link>
                </div>
              </div>
            )}
            <p>{c.taxNote}</p>
          </form>
        </div>
      </div>
    </main>
  );
}

function ComplianceGenerator({ listing }: { listing: string | null }) {
  const [lang, setLang] = usePersistedLang();
  const c = CHECK_COPY[lang];
  const zh = lang === "zh";

  const [storeName, setStoreName] = useState("Acme Outdoor Co.");
  const [domain, setDomain] = useState("acmeoutdoor.com");
  const [supportEmail, setSupportEmail] = useState("support@acmeoutdoor.com");
  const [market, setMarket] = useState<ComplianceInput["market"]>("US");
  const [returnDays, setReturnDays] = useState("30");
  const [returnFees, setReturnFees] = useState<ComplianceInput["returnFees"]>("defective_only");
  const [handlingDays, setHandlingDays] = useState("2");
  const [transitMinDays, setTransitMinDays] = useState("5");
  const [transitMaxDays, setTransitMaxDays] = useState("10");
  const [freeShippingMin, setFreeShippingMin] = useState("59");
  const [shippingRate, setShippingRate] = useState("6.99");
  const [currency, setCurrency] = useState<ComplianceInput["currency"]>("USD");
  const [taxMode, setTaxMode] = useState<ComplianceInput["taxMode"]>("ddp");
  const [activeTab, setActiveTab] = useState<"return" | "shipping" | "checklist" | "jsonld">("return");
  const [copiedKey, setCopiedKey] = useState<string>("");

  const pack = generateCompliancePack({
    storeName,
    domain,
    supportEmail,
    market,
    returnDays: Number(returnDays) || 30,
    returnFees,
    handlingDays: Number(handlingDays) || 2,
    transitMinDays: Number(transitMinDays) || 5,
    transitMaxDays: Number(transitMaxDays) || 10,
    freeShippingMin: Number(freeShippingMin) || 0,
    shippingRate: Number(shippingRate) || 0,
    currency,
    taxMode,
    lang,
  });

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(""), 1800);
    }).catch(() => {});
  };

  const downloadText = (filename: string, text: string) => {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="audit-page">
      <div className="audit-wrap" style={{ maxWidth: 1020 }}>
        <header className="audit-nav">
          <Link to="/">RankPulse</Link>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <Link to="/build">{zh ? "独立站建站服务 →" : "Store Setup Service →"}</Link>
            <Link to="/check?mode=rank">{c.liveCheck}</Link>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => setLang(e.target.value as LandingLang)}
              style={{ fontSize: 12, padding: "5px 8px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.28)", background: "rgba(15,23,42,0.85)", color: "#e2e8f0", cursor: "pointer" }}
            >
              {(Object.keys(LANG_LABELS) as LandingLang[]).map((l) => (
                <option key={l} value={l}>{LANG_LABELS[l]}</option>
              ))}
            </select>
            <StoreLink url={listing} />
          </div>
        </header>

        <div className="audit-intro">
          <div className="signal-kicker">{zh ? "免费 · 浏览器本地生成 · 无需登录" : "Free · Runs in browser · No login"}</div>
          <h1>{zh ? "独立站退货、运费与税务合规生成器" : "Shopify Return, Shipping & Tax Policy + JSON-LD Generator"}</h1>
          <p>
            {zh
              ? "输入店铺信息，一键生成可直接贴进 Shopify 后台的英文退货/运费/税务政策页、欧美税务与防拒付自查清单，以及 AI 搜索（ChatGPT/Perplexity）必备的 hasMerchantReturnPolicy + shippingDetails JSON-LD 代码。"
              : "Generate copy-ready English Return & Shipping/Tax policies for Shopify, US/EU/UK tax & chargeback checklists, plus ready-to-paste hasMerchantReturnPolicy & shippingDetails JSON-LD for AI shopping engines."}
          </p>
        </div>

        <div className="audit-panel">
          <div className="audit-modes" role="group" aria-label="Choose a check">
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/check?mode=rank")}>{c.tabRank}</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/check?mode=price")}>{c.tabPrice}</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/tools/ai-brand-mention-checker")}>{c.tabMention}</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/tools/shopify-knowledge-base-checker")}>{c.tabPolicy}</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/tools/shopify-tax-threshold-checker")}>{c.tabTax}</button>
            <button type="button" aria-pressed={true} onClick={() => window.location.assign("/tools/shopify-policy-tax-generator")}>{c.tabCompliance}</button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20, marginTop: 14 }}>
            <div className="audit-form" style={{ margin: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#A5B4FC", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                {zh ? "1. 填写店铺与合规参数" : "1. Store & Policy Inputs"}
              </div>
              <label>
                {zh ? "店铺 / 品牌名称" : "Store / Brand name"}
                <input type="text" value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="Acme Outdoor Co." />
              </label>
              <label>
                {zh ? "独立站域名" : "Store domain"}
                <input type="text" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="acmeoutdoor.com" />
              </label>
              <label>
                {zh ? "客服联系邮箱" : "Support email"}
                <input type="email" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} placeholder="support@acmeoutdoor.com" />
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label>
                  {zh ? "主力目标市场" : "Target market"}
                  <select value={market} onChange={(e) => setMarket(e.target.value as ComplianceInput["market"])}>
                    <option value="US">{zh ? "美国 (US)" : "United States (US)"}</option>
                    <option value="EU">{zh ? "欧盟 (EU)" : "European Union (EU)"}</option>
                    <option value="UK">{zh ? "英国 (UK)" : "United Kingdom (UK)"}</option>
                    <option value="GLOBAL">{zh ? "欧美英全球" : "Global (US/EU/UK)"}</option>
                  </select>
                </label>
                <label>
                  {zh ? "结算币种" : "Currency"}
                  <select value={currency} onChange={(e) => setCurrency(e.target.value as ComplianceInput["currency"])}>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label>
                  {zh ? "退货期限（天）" : "Return window (days)"}
                  <select value={returnDays} onChange={(e) => setReturnDays(e.target.value)}>
                    <option value="14">14 {zh ? "天" : "days"}</option>
                    <option value="30">30 {zh ? "天（推荐）" : "days (Recommended)"}</option>
                    <option value="60">60 {zh ? "天" : "days"}</option>
                  </select>
                </label>
                <label>
                  {zh ? "退货运费承担" : "Return shipping fee"}
                  <select value={returnFees} onChange={(e) => setReturnFees(e.target.value as ComplianceInput["returnFees"])}>
                    <option value="defective_only">{zh ? "质量问题卖家出" : "Free for defective only"}</option>
                    <option value="free">{zh ? "全额免费退货" : "Free return label"}</option>
                    <option value="customer">{zh ? "买家自理运费" : "Customer pays"}</option>
                  </select>
                </label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                <label>
                  {zh ? "处理天数" : "Handling (d)"}
                  <input type="number" min={1} max={14} value={handlingDays} onChange={(e) => setHandlingDays(e.target.value)} />
                </label>
                <label>
                  {zh ? "运输最短" : "Transit min"}
                  <input type="number" min={1} max={30} value={transitMinDays} onChange={(e) => setTransitMinDays(e.target.value)} />
                </label>
                <label>
                  {zh ? "运输最长" : "Transit max"}
                  <input type="number" min={1} max={45} value={transitMaxDays} onChange={(e) => setTransitMaxDays(e.target.value)} />
                </label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label>
                  {zh ? "标准运费" : "Flat shipping"}
                  <input type="number" min={0} step="0.01" value={shippingRate} onChange={(e) => setShippingRate(e.target.value)} />
                </label>
                <label>
                  {zh ? "满额免邮门槛" : "Free shipping over"}
                  <input type="number" min={0} step="1" value={freeShippingMin} onChange={(e) => setFreeShippingMin(e.target.value)} />
                </label>
              </div>
              <label>
                {zh ? "关税与税费模式" : "Tax & duties mode"}
                <select value={taxMode} onChange={(e) => setTaxMode(e.target.value as ComplianceInput["taxMode"])}>
                  <option value="ddp">{zh ? "DDP 包税（推荐，结账无惊吓）" : "DDP — Taxes & Duties Included"}</option>
                  <option value="ioss">{zh ? "欧盟 IOSS / 英国 VAT 结账预缴" : "EU IOSS / UK VAT Pre-collected"}</option>
                  <option value="ddu">{zh ? "DDU — 买家收货时自理关税" : "DDU — Buyer pays local duties"}</option>
                </select>
              </label>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#6EE7B7", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                {zh ? "2. 实时生成结果（一键复制）" : "2. Live Generated Output"}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {[
                  { id: "return" as const, label: zh ? "退货政策 (EN)" : "Return Policy" },
                  { id: "shipping" as const, label: zh ? "运费与税务 (EN)" : "Shipping & Tax" },
                  { id: "checklist" as const, label: zh ? "欧美税务/防拒付清单" : "Tax & Risk Checklist" },
                  { id: "jsonld" as const, label: "Shopify JSON-LD" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    style={{
                      padding: "6px 11px",
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                      border: activeTab === tab.id ? "1px solid #818CF8" : "1px solid rgba(148,163,184,0.28)",
                      background: activeTab === tab.id ? "rgba(99,102,241,0.28)" : "rgba(15,23,42,0.6)",
                      color: "#F8FAFC",
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {activeTab === "checklist" ? (
                <div style={{ display: "grid", gap: 10, padding: 14, borderRadius: 12, background: "rgba(2,6,23,0.65)", border: "1px solid rgba(148,163,184,0.24)" }}>
                  {pack.checklist.map((item) => (
                    <div key={item.title} style={{ padding: "10px 12px", borderRadius: 10, background: "rgba(15,23,42,0.85)", border: item.priority === "high" ? "1px solid rgba(251,191,36,0.35)" : "1px solid rgba(148,163,184,0.2)" }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: item.priority === "high" ? "#FDE68A" : "#93C5FD", marginBottom: 4 }}>
                        {item.priority === "high" ? "⚠️ " : "✅ "}{item.title}
                      </div>
                      <div style={{ fontSize: 12, color: "#CBD5E1", lineHeight: 1.55 }}>{item.detail}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <pre
                    style={{
                      margin: 0,
                      padding: 14,
                      borderRadius: 12,
                      background: "rgba(2,6,23,0.75)",
                      border: "1px solid rgba(148,163,184,0.24)",
                      color: "#E2E8F0",
                      fontSize: 12,
                      lineHeight: 1.6,
                      whiteSpace: "pre-wrap",
                      maxHeight: 390,
                      overflowY: "auto",
                      fontFamily: activeTab === "jsonld" ? "ui-monospace, SFMono-Regular, Menlo, monospace" : "inherit",
                    }}
                  >
                    {activeTab === "return"
                      ? pack.returnPolicyEn
                      : activeTab === "shipping"
                        ? pack.shippingTaxPolicyEn
                        : pack.jsonLdScript}
                  </pre>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          activeTab,
                          activeTab === "return"
                            ? pack.returnPolicyEn
                            : activeTab === "shipping"
                              ? pack.shippingTaxPolicyEn
                              : pack.jsonLdScript
                        )
                      }
                      style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: "#6366F1", color: "#fff", fontWeight: 700, fontSize: 12, cursor: "pointer" }}
                    >
                      {copiedKey === activeTab ? (zh ? "已复制 ✓" : "Copied ✓") : (zh ? "一键复制当前内容" : "Copy current block")}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadText(
                          activeTab === "return"
                            ? "return-refund-policy.txt"
                            : activeTab === "shipping"
                              ? "shipping-tax-policy.txt"
                              : "shopify-policy-jsonld.html",
                          activeTab === "return"
                            ? pack.returnPolicyEn
                            : activeTab === "shipping"
                              ? pack.shippingTaxPolicyEn
                              : pack.jsonLdScript
                        )
                      }
                      style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.35)", background: "rgba(15,23,42,0.7)", color: "#E2E8F0", fontWeight: 700, fontSize: 12, cursor: "pointer" }}
                    >
                      {zh ? "下载文件 ↓" : "Download file ↓"}
                    </button>
                  </div>
                </div>
              )}

              <div style={{ padding: "12px 14px", borderRadius: 12, background: "linear-gradient(135deg, rgba(80,64,188,0.25), rgba(16,185,129,0.16))", border: "1px solid rgba(129,140,248,0.35)" }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: "#FFFFFF", marginBottom: 4 }}>
                  {zh ? "还没建好独立站，或者想一次性配齐建站 + 税务合规 + GEO？" : "Need help launching your store with full tax compliance & GEO?"}
                </div>
                <div style={{ fontSize: 12, color: "#CBD5E1", lineHeight: 1.5, marginBottom: 8 }}>
                  {zh
                    ? "我们提供外贸 B2B 询盘站 / Shopify DTC 独立站一站式落地：建站、退货与税务合规、底层 JSON-LD 与 AI 搜索可见度一次跑通。"
                    : "Explore our turnkey B2B export & Shopify DTC setup packages—storefront build, return/tax policies, and AI search readiness included."}
                </div>
                <Link to="/build?utm_source=policy_generator" style={{ color: "#6EE7B7", fontWeight: 800, fontSize: 12, textDecoration: "none" }}>
                  {zh ? "查看独立站建站 + 税务合规 + GEO 方案 →" : "View Turnkey Store Setup & GEO Packages →"}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
