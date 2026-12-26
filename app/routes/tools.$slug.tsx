import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { Link, useLoaderData } from "@remix-run/react";
import { useState } from "react";
import { LiveChecker } from "./check";
import { compareWindows, evaluateTaxThreshold, freeTools, mentionCount, TAX_REGION_LABELS } from "../services/free-tools";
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
