import { useState } from "react";
import { LANG_LABELS, usePersistedLang, type LandingLang } from "../utils/landing-i18n";
import { DEFAULT_SITE_URL, publicSiteUrl } from "../services/site-url";
import type { HeadersFunction, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { redirect } from "@remix-run/node";
import { Link, useLoaderData, useNavigate, useRouteError } from "@remix-run/react";
import { boundary } from "@shopify/shopify-app-remix/server";
import { publicPageHeaders } from "../services/security-headers.server";

import discoveryStyles from "../styles/discovery.css?url";

export const links = () => [{ rel: "stylesheet", href: discoveryStyles }];

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  const SITE_URL = data?.origin ?? DEFAULT_SITE_URL;
  const title = "RankPulse — Free 15-Second AI Search (GEO) Check";
  const desc =
    "Check in 15 seconds whether ChatGPT and Perplexity can read your website, pricing, robots.txt, /llms.txt, and structured data. Free, no login required.";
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
  return { origin: publicSiteUrl() };
};

export const headers: HeadersFunction = () => publicPageHeaders();

export default function LandingPage() {
  const [lang, setLang] = usePersistedLang();
  const [domainInput, setDomainInput] = useState("");
  const navigate = useNavigate();
  const { origin } = useLoaderData<typeof loader>();
  const zh = lang === "zh";

  const handleQuickCheck = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = domainInput.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
    if (!cleaned) {
      navigate("/check");
      return;
    }
    navigate(`/check?url=${encodeURIComponent(cleaned)}`);
  };

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", color: "#0f172a", fontFamily: "system-ui, -apple-system, sans-serif" }}>
      <header style={{ borderBottom: "1px solid #e2e8f0", background: "#fff" }}>
        <div style={{ maxWidth: 960, margin: "0 auto", padding: "14px 20px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Link to="/" style={{ fontWeight: 800, fontSize: 18, color: "#0f172a", textDecoration: "none" }}>
            RankPulse
          </Link>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <Link to="/check" style={{ fontSize: 14, color: "#334155", textDecoration: "none", fontWeight: 500 }}>
              {zh ? "免费检测" : "Free Check"}
            </Link>
            <Link to="/sample-report" style={{ fontSize: 14, color: "#334155", textDecoration: "none", fontWeight: 500 }}>
              {zh ? "示例报告" : "Sample Report"}
            </Link>
            <Link to="/pricing" style={{ fontSize: 14, color: "#334155", textDecoration: "none", fontWeight: 500 }}>
              {zh ? "价格" : "Pricing"}
            </Link>
            <div style={{ display: "flex", gap: 4 }}>
              {(["en", "zh"] as LandingLang[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  style={{
                    padding: "4px 8px",
                    fontSize: 12,
                    borderRadius: 6,
                    border: "1px solid #cbd5e1",
                    background: lang === code ? "#0f172a" : "#fff",
                    color: lang === code ? "#fff" : "#334155",
                    cursor: "pointer",
                  }}
                >
                  {LANG_LABELS[code]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main style={{ maxWidth: 780, margin: "0 auto", padding: "72px 20px 80px", textAlign: "center" }}>
        <div style={{ display: "inline-block", fontSize: 12.5, fontWeight: 600, color: "#2563eb", background: "#eff6ff", padding: "5px 12px", borderRadius: 99, marginBottom: 18 }}>
          {zh ? "免登录 · 15 秒实时抓包检测" : "Free · No Login · 15-Second Live Check"}
        </div>

        <h1 style={{ fontSize: "clamp(28px, 5vw, 44px)", lineHeight: 1.2, fontWeight: 800, margin: "0 0 16px", letterSpacing: "-0.02em" }}>
          {zh ? "测一下你的网站，AI 搜索引擎能读懂吗？" : "Can ChatGPT & Perplexity Actually Read Your Site?"}
        </h1>

        <p style={{ fontSize: 16.5, color: "#475569", lineHeight: 1.65, maxWidth: 600, margin: "0 auto 32px" }}>
          {zh
            ? "输入域名，15 秒检测 robots.txt AI 爬虫放行、/llms.txt 目录、JSON-LD 结构化数据与价格可读性。"
            : "Enter your domain for an instant technical check of AI crawler access, /llms.txt, JSON-LD schema, and pricing visibility."}
        </p>

        <form
          onSubmit={handleQuickCheck}
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            maxWidth: 580,
            margin: "0 auto 18px",
            background: "#fff",
            padding: 8,
            borderRadius: 12,
            border: "1px solid #cbd5e1",
            boxShadow: "0 10px 25px rgba(15, 23, 42, 0.06)",
          }}
        >
          <input
            type="text"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            placeholder={zh ? "输入你的域名，例如 yourstore.com" : "Enter your domain, e.g. yourstore.com"}
            aria-label="Domain"
            style={{
              flex: "1 1 260px",
              border: "none",
              outline: "none",
              padding: "12px 14px",
              fontSize: 15,
              color: "#0f172a",
              background: "transparent",
            }}
          />
          <button
            type="submit"
            style={{
              flex: "0 0 auto",
              padding: "12px 22px",
              borderRadius: 9,
              border: "none",
              background: "#2563eb",
              color: "#fff",
              fontWeight: 700,
              fontSize: 15,
              cursor: "pointer",
            }}
          >
            {zh ? "立即免费体检 →" : "Run Free Check →"}
          </button>
        </form>

        <div style={{ display: "flex", justifyContent: "center", gap: 18, flexWrap: "wrap", fontSize: 13, color: "#64748b", marginBottom: 48 }}>
          <span>✓ {zh ? "AI 爬虫放行检测" : "GPTBot & PerplexityBot Check"}</span>
          <span>✓ {zh ? "/llms.txt 与 JSON-LD 校验" : "/llms.txt & JSON-LD Validation"}</span>
          <span>✓ {zh ? "0–100 分可视化报告" : "Instant 0–100 Score"}</span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, textAlign: "left" }}>
          <div style={{ background: "#fff", padding: 18, borderRadius: 10, border: "1px solid #e2e8f0" }}>
            <strong style={{ display: "block", fontSize: 15, marginBottom: 6 }}>{zh ? "1. 爬虫通道" : "1. Crawler Access"}</strong>
            <span style={{ fontSize: 13.5, color: "#475569", lineHeight: 1.5 }}>
              {zh ? "检查 robots.txt 是否误拦主流 AI 搜索爬虫。" : "Verify robots.txt does not block OAI-SearchBot or PerplexityBot."}
            </span>
          </div>
          <div style={{ background: "#fff", padding: 18, borderRadius: 10, border: "1px solid #e2e8f0" }}>
            <strong style={{ display: "block", fontSize: 15, marginBottom: 6 }}>{zh ? "2. 结构化数据" : "2. Structured Data"}</strong>
            <span style={{ fontSize: 13.5, color: "#475569", lineHeight: 1.5 }}>
              {zh ? "识别商品、价格、退货与运费 JSON-LD 缺口。" : "Detect missing Product, Offer, Return & Shipping JSON-LD."}
            </span>
          </div>
          <div style={{ background: "#fff", padding: 18, borderRadius: 10, border: "1px solid #e2e8f0" }}>
            <strong style={{ display: "block", fontSize: 15, marginBottom: 6 }}>{zh ? "3. /llms.txt 目录" : "3. /llms.txt Index"}</strong>
            <span style={{ fontSize: 13.5, color: "#475569", lineHeight: 1.5 }}>
              {zh ? "验证站点是否提供清晰的 AI 官方目录入口。" : "Check whether your site exposes a clean /llms.txt guide."}
            </span>
          </div>
        </div>
      </main>

      <footer style={{ borderTop: "1px solid #e2e8f0", background: "#fff", padding: "20px", textAlign: "center", fontSize: 13, color: "#64748b" }}>
        <span>© {new Date().getFullYear()} RankPulse ({origin})</span>
        {" · "}
        <Link to="/privacy" style={{ color: "#64748b", textDecoration: "none" }}>
          {zh ? "隐私政策" : "Privacy"}
        </Link>
      </footer>
    </div>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}
