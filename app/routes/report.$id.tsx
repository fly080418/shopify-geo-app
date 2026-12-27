import { rankLabel } from "../services/rank-insights";
import { publicSiteUrl } from "../services/site-url";
import { useState } from "react";
import { LANG_LABELS, usePersistedLang, type LandingLang } from "../utils/landing-i18n";
import { PublicView, StoreLink } from "../components/PublicMetrics";
import { listingUrl } from "../services/acquisition";
import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Link, useLoaderData } from "@remix-run/react";
import prisma from "../db.server";
import { publicPageHeaders } from "../services/security-headers.server";

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  if (!data || !data.found) {
    return [{ title: "AI Visibility Scorecard Not Found | RankPulse" }];
  }
  const { report } = data;
  const posText = report.position;
  const title = `${report.storeDomain} AI Visibility Scorecard (${posText}) | RankPulse`;
  const desc = `${report.engineLabel} observation for "${report.keyword}": ${report.storeDomain} — ${posText}. Check your Shopify store free.`;
  const origin = new URL(data.shareUrl).origin;
  const ogImage = `${origin}/og-image`;
  return [
    { title },
    { name: "robots", content: "noindex, nofollow" },
    { name: "description", content: desc },
    { property: "og:title", content: title },
    { property: "og:description", content: desc },
    { property: "og:type", content: "website" },
    { property: "og:image", content: ogImage },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: desc },
    { name: "twitter:image", content: ogImage },
  ];
};

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const id = String(params.id || "").trim();
  if (!id || id.length > 64) {
    return json({ found: false as const }, { status: 404 });
  }

  const row = await prisma.publicReport.findUnique({ where: { id } }).catch(() => null);
  if (!row) {
    return json({ found: false as const }, { status: 404 });
  }

  let top3: Array<{ rank: number; brand: string; reason: string }> = [];
  try {
    const parsed = JSON.parse(row.top3Json || "[]");
    if (Array.isArray(parsed)) {
      top3 = parsed.slice(0, 5).map((b: Record<string, unknown>, idx: number) => ({
        rank: Number(b?.rank || idx + 1),
        brand: String(b?.brand || "Unknown"),
        reason: String(b?.reason || ""),
      }));
    }
  } catch {
    top3 = [];
  }

  let citations: string[] = [];
  try {
    const parsed = JSON.parse(row.citationsJson || "[]");
    if (Array.isArray(parsed)) {
      citations = parsed.filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u)).slice(0, 8);
    }
  } catch {
    citations = [];
  }

  let priceAudit: {
    product: string;
    engine: string;
    input: string;
    quote: string | null;
    status: string;
    answer: string;
    sources: string[];
  } | null = null;
  try {
    if (row.priceJson) {
      const parsed = JSON.parse(row.priceJson);
      if (parsed && typeof parsed === "object") {
        priceAudit = {
          product: String(parsed.product || ""),
          engine: String(parsed.engine || row.engineLabel),
          input: String(parsed.input || ""),
          quote: parsed.quote ? String(parsed.quote) : null,
          status: String(parsed.status || ""),
          answer: String(parsed.answer || "").slice(0, 500),
          sources: Array.isArray(parsed.sources) ? parsed.sources.filter((u: unknown): u is string => typeof u === "string").slice(0, 4) : [],
        };
      }
    }
  } catch {
    priceAudit = null;
  }

  return json({
    found: true as const,
    shareUrl: new URL("/report/" + row.id, publicSiteUrl()).href,
    listing: listingUrl(process.env.SHOPIFY_APP_STORE_URL),
    report: {
      id: row.id,
      storeDomain: row.storeDomain,
      keyword: row.keyword,
      rank: row.rank,
      position: rankLabel(row.rank, row.listedCount, row.rawAnswer, row.storeDomain),
      engineLabel: row.engineLabel,
      summary: row.summary,
      rawAnswer: (row.rawAnswer || "").slice(0, 650),
      top3,
      citations,
      priceAudit,
      gapPreview: row.gapPreview,
      createdAt: row.createdAt.toISOString(),
    },
  });
};

const REPORT_I18N: Record<
  LandingLang,
  {
    aiRank: string;
    topCompetitor: string;
    citedSources: string;
    notInTop10: string;
    noneDetected: string;
    sourceWord: string;
    sourcesWord: string;
    funnelTitle: string;
    classA: string;
    classB: string;
    healthy: string;
    stage1Title: string;
    stage1Pass: string;
    stage1Fail: string;
    stage2Title: string;
    stage2Pass: string;
    stage2FailPrefix: string;
    stage2FailSuffix: string;
  }
> = {
  en: {
    aiRank: "AI Rank",
    topCompetitor: "Top Competitor",
    citedSources: "Cited Sources",
    notInTop10: "Not in Top 10",
    noneDetected: "None detected",
    sourceWord: "source",
    sourcesWord: "sources",
    funnelTitle: "2-Stage AI Funnel Diagnosis",
    classA: "Class A: Retrieval Gap",
    classB: "Class B: Citation / Price Gap",
    healthy: "Funnel Healthy",
    stage1Title: "Stage 1 · Retrieval Pool",
    stage1Pass: "Store appears in AI results or cited sources. Retrieval pool access looks active.",
    stage1Fail: "Class A issue: Not retrieved into Top 10. Don't buy PR or rewrite copy yet—check robots.txt / WAF blocks on OAI-SearchBot & PerplexityBot and raw No-JS HTML first.",
    stage2Title: "Stage 2 · Model Citation",
    stage2Pass: "Verify clean Product + Offer JSON-LD, clear variant pricing, and concise return/shipping/DDP policy facts to improve recommendation share.",
    stage2FailPrefix: "Class B issue: Price check returned ",
    stage2FailSuffix: ". Merge duplicate Product JSON-LD, clarify ProductGroup + hasVariant, and lock return/shipping/DDP terms.",
  },
  zh: {
    aiRank: "AI 排名",
    topCompetitor: "头部竞品",
    citedSources: "引用来源",
    notInTop10: "未进前 10",
    noneDetected: "暂未检出",
    sourceWord: "个来源",
    sourcesWord: "个来源",
    funnelTitle: "两段式 AI 漏斗诊断",
    classA: "A 类问题：未进候选池",
    classB: "B 类问题：引用 / 报价异常",
    healthy: "漏斗健康",
    stage1Title: "阶段 1 · 检索入池（能不能被抓到）",
    stage1Pass: "店铺已出现在 AI 结果或引用来源中，检索入池通道正常。",
    stage1Fail: "判定为 A 类问题：先别改文案/发软文，优先排查 robots.txt / Cloudflare WAF 是否拦截 OAI-SearchBot & PerplexityBot，以及无 JS 初始 HTML 里有没有商品正文和价格。",
    stage2Title: "阶段 2 · 模型引用（抓到了愿不愿意推你）",
    stage2Pass: "建议保持 Product + Offer 结构化数据干净唯一，写清退货/运费/DDP 政策与多变体价格，提升模型推荐权重。",
    stage2FailPrefix: "判定为 B 类问题：AI 价格校验状态为 ",
    stage2FailSuffix: "。说明页面已被抓到，但结构化数据打架或信息模糊，请合并重复 Schema、补齐 ProductGroup + hasVariant 并写清价格与政策。",
  },
  ja: {
    aiRank: "AI 順位",
    topCompetitor: "主要競合",
    citedSources: "引用元",
    notInTop10: "Top 10 圏外",
    noneDetected: "検出なし",
    sourceWord: "件",
    sourcesWord: "件",
    funnelTitle: "2段階 AI ファネル診断",
    classA: "分類 A：取得漏れ",
    classB: "分類 B：引用 / 価格不一致",
    healthy: "ファネル正常",
    stage1Title: "ステージ 1 · 検索プール取得",
    stage1Pass: "AI の回答または引用元に表示されており、取得状態は良好です。",
    stage1Fail: "分類 A：PR や文章修正より先に、robots.txt / WAF による OAI-SearchBot・PerplexityBot の遮断や、JS 無効 HTML に価格・本文があるか確認してください。",
    stage2Title: "ステージ 2 · モデル引用",
    stage2Pass: "重複しない Product + Offer JSON-LD、明確な返品・配送・DDP ポリシーを維持して推奨率を高めましょう。",
    stage2FailPrefix: "分類 B：価格チェック結果は ",
    stage2FailSuffix: " です。重複 Schema を統合し、ProductGroup + hasVariant と価格・ポリシーを明確化してください。",
  },
  de: {
    aiRank: "AI-Rang",
    topCompetitor: "Top-Wettbewerber",
    citedSources: "Zitierte Quellen",
    notInTop10: "Nicht in Top 10",
    noneDetected: "Keine erkannt",
    sourceWord: "Quelle",
    sourcesWord: "Quellen",
    funnelTitle: "2-Stufen-AI-Funnel-Diagnose",
    classA: "Klasse A: Abruf-Lücke",
    classB: "Klasse B: Zitat- / Preislücke",
    healthy: "Funnel gesund",
    stage1Title: "Stufe 1 · Retrieval-Pool",
    stage1Pass: "Der Shop erscheint in AI-Antworten oder zitierten Quellen.",
    stage1Fail: "Klasse A: Erst robots.txt / WAF-Blockaden für OAI-SearchBot & PerplexityBot sowie Raw-HTML ohne JS prüfen.",
    stage2Title: "Stufe 2 · Modell-Zitierung",
    stage2Pass: "Sauberes Product + Offer JSON-LD sowie klare Rückgabe-/Versand-/DDP-Richtlinien beibehalten.",
    stage2FailPrefix: "Klasse B: Preisprüfung ergab ",
    stage2FailSuffix: ". Doppeltes Product JSON-LD zusammenführen und ProductGroup + hasVariant sowie Richtlinien klären.",
  },
  fr: {
    aiRank: "Rang IA",
    topCompetitor: "Concurrent principal",
    citedSources: "Sources citées",
    notInTop10: "Hors Top 10",
    noneDetected: "Aucune détectée",
    sourceWord: "source",
    sourcesWord: "sources",
    funnelTitle: "Diagnostic d'entonnoir IA en 2 étapes",
    classA: "Classe A : Échec d'indexation",
    classB: "Classe B : Citation / Prix",
    healthy: "Entonnoir sain",
    stage1Title: "Étape 1 · Pool de recherche",
    stage1Pass: "La boutique apparaît dans les réponses ou les sources citées.",
    stage1Fail: "Classe A : Vérifiez d'abord robots.txt / WAF (OAI-SearchBot, PerplexityBot) et le HTML brut sans JS.",
    stage2Title: "Étape 2 · Citation du modèle",
    stage2Pass: "Maintenez un JSON-LD Product + Offer propre et des politiques retour/livraison/DDP claires.",
    stage2FailPrefix: "Classe B : Vérification prix ",
    stage2FailSuffix: ". Fusionnez les schémas en double et clarifiez ProductGroup + hasVariant ainsi que les politiques.",
  },
  es: {
    aiRank: "Ranking IA",
    topCompetitor: "Competidor principal",
    citedSources: "Fuentes citadas",
    notInTop10: "Fuera del Top 10",
    noneDetected: "Ninguno detectado",
    sourceWord: "fuente",
    sourcesWord: "fuentes",
    funnelTitle: "Diagnóstico de embudo IA en 2 etapas",
    classA: "Clase A: Brecha de rastreo",
    classB: "Clase B: Cita / Precio",
    healthy: "Embudo saludable",
    stage1Title: "Etapa 1 · Pool de recuperación",
    stage1Pass: "La tienda aparece en las respuestas IA o en las fuentes citadas.",
    stage1Fail: "Clase A: Revisa primero bloqueos robots.txt / WAF (OAI-SearchBot, PerplexityBot) y el HTML sin JS.",
    stage2Title: "Etapa 2 · Citación del modelo",
    stage2Pass: "Mantén un JSON-LD Product + Offer limpio y políticas claras de envío/devolución/DDP.",
    stage2FailPrefix: "Clase B: Verificación de precio ",
    stage2FailSuffix: ". Fusiona los schemas duplicados y aclara ProductGroup + hasVariant y las políticas.",
  },
};

export default function PublicShareableReport() {
  const data = useLoaderData<typeof loader>();
  const [copied, setCopied] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const [lang, setLang] = usePersistedLang();
  const r = REPORT_I18N[lang];

  if (!data.found) {
    return (
      <div style={{ fontFamily: "Inter, system-ui, sans-serif", minHeight: "100vh", background: "#FAFAFA", color: "#0F172A", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <div style={{ textAlign: "center", maxWidth: 460, background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 16, padding: 32 }}>
          <h1 style={{ fontSize: 24, fontWeight: 900, marginBottom: 10 }}>Scorecard Not Found</h1>
          <p style={{ color: "#64748B", fontSize: 14, marginBottom: 20 }}>
            This AI visibility report link may have expired or does not exist.
          </p>
          <Link
            to="/check?utm_source=scorecard&utm_medium=report"
            style={{ display: "inline-block", padding: "11px 22px", borderRadius: 10, background: "#0F172A", color: "#FFFFFF", textDecoration: "none", fontWeight: 700, fontSize: 14 }}
          >
            Run a Free Live Audit →
          </Link>
        </div>
      </div>
    );
  }

  const { report, shareUrl } = data;
  const tweetText = encodeURIComponent(
    `AI visibility check via ${report.engineLabel} for ${report.storeDomain} on "${report.keyword}" — ${
      report.position
    }. Check your Shopify store free:`
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setManualCopy(false);
      setTimeout(() => setCopied(false), 2000);
    } catch { setManualCopy(true); }
  };

  return (
    <div
      style={{
        fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif",
        background: "linear-gradient(180deg, #EEF2FF 0%, #F8FAFC 320px, #FFFFFF 100%)",
        minHeight: "100vh",
        color: "#0F172A",
        padding: "32px 20px 72px",
      }}
    >
      <div style={{ maxWidth: 1080, margin: "0 auto" }}>
        <style>{`
          .rp-grid { display: grid; grid-template-columns: 1.45fr 1fr; gap: 22px; align-items: start; }
          .rp-card { transition: transform 0.15s ease, box-shadow 0.15s ease; }
          .rp-card:hover { transform: translateY(-1px); box-shadow: 0 10px 24px rgba(15,23,42,0.06); }
          @media (max-width: 820px) { .rp-grid { grid-template-columns: 1fr; } }
        `}</style>
        <PublicView event="report" />
        {manualCopy && <input aria-label="Copy report URL" readOnly value={shareUrl} onFocus={e => e.target.select()}
          style={{ display: "block", width: "100%", maxWidth: 840, margin: "0 auto", padding: 10 }} />}
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 28, paddingBottom: 16, borderBottom: "1px solid #E2E8F0" }}>
          <Link to="/check" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", color: "#0F172A" }}>
            <span style={{ display: "inline-flex", width: 32, height: 32, borderRadius: 9, background: "#0F172A", color: "#FFFFFF", alignItems: "center", justifyContent: "center", fontWeight: 900 }}>
              R
            </span>
            <span style={{ fontWeight: 800, fontSize: 17, letterSpacing: "-0.02em" }}>
              RankPulse <span style={{ color: "#10B981", fontSize: 12, fontWeight: 700 }}>AI Visibility Scorecard</span>
            </span>
          </Link>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={handleCopy}
              style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#0F172A", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              {copied ? "✓ Copied!" : "🔗 Copy Link"}
            </button>
            <a
              href={`https://twitter.com/intent/tweet?text=${tweetText}&url=${encodeURIComponent(shareUrl)}`}
              target="_blank"
              rel="noreferrer"
              style={{ padding: "7px 12px", borderRadius: 8, background: "#0F172A", color: "#FFFFFF", fontSize: 12, fontWeight: 800, textDecoration: "none" }}
            >
              𝕏 X
            </a>
            <a
              href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`}
              target="_blank"
              rel="noreferrer"
              style={{ padding: "7px 12px", borderRadius: 8, background: "#0A66C2", color: "#FFFFFF", fontSize: 12, fontWeight: 800, textDecoration: "none" }}
            >
              in LinkedIn
            </a>
            <a
              href={`https://www.reddit.com/submit?url=${encodeURIComponent(shareUrl)}&title=${tweetText}`}
              target="_blank"
              rel="noreferrer"
              style={{ padding: "7px 12px", borderRadius: 8, background: "#FF4500", color: "#FFFFFF", fontSize: 12, fontWeight: 800, textDecoration: "none" }}
            >
              r/ Reddit
            </a>
          </div>
        </div>

        {/* Main Scorecard */}
        <div style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 20, overflow: "hidden", boxShadow: "0 20px 44px rgba(15,23,42,0.08)", marginBottom: 24 }}>
          <div style={{ background: "linear-gradient(135deg, #0F172A 0%, #1E293B 100%)", padding: "26px 28px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 14 }}>
            <div>
              <div style={{ fontSize: 12, color: "#94A3B8", fontWeight: 600 }}>
                Live Observation · {report.engineLabel} · {report.createdAt.slice(0, 16).replace("T", " ")} UTC
              </div>
              <h1 style={{ margin: "6px 0 6px", fontSize: 30, fontWeight: 900, letterSpacing: "-0.03em", color: "#FFFFFF" }}>{report.storeDomain}</h1>
              <div style={{ fontSize: 14, color: "#CBD5E1" }}>
                Buyer Query: <strong style={{ color: "#FFFFFF" }}>&ldquo;{report.keyword}&rdquo;</strong>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              {/* SVG Circular Gauge */}
              <div style={{ position: "relative", width: 84, height: 84, flexShrink: 0 }}>
                <svg viewBox="0 0 84 84" style={{ width: 84, height: 84, transform: "rotate(-90deg)" }}>
                  <defs>
                    <linearGradient id="rpGauge" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor={report.rank ? "#34D399" : "#F87171"} />
                      <stop offset="100%" stopColor={report.rank ? "#6366F1" : "#FB923C"} />
                    </linearGradient>
                  </defs>
                  <circle cx="42" cy="42" r="35" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="7" />
                  <circle
                    cx="42"
                    cy="42"
                    r="35"
                    fill="none"
                    stroke="url(#rpGauge)"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray="220"
                    strokeDashoffset={report.rank ? (report.rank <= 3 ? 30 : 88) : 158}
                  />
                </svg>
                <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ fontSize: 18, fontWeight: 900, color: "#FFFFFF", lineHeight: 1 }}>
                    {report.rank ? (report.rank <= 3 ? 86 : 60) : 28}
                  </span>
                  <span style={{ fontSize: 9, color: "#94A3B8", fontWeight: 700, marginTop: 2 }}>/ 100</span>
                </div>
              </div>
              <div
                style={{
                  padding: "9px 18px",
                  borderRadius: 999,
                  fontWeight: 800,
                  fontSize: 13,
                  background: report.rank ? "rgba(16,185,129,0.18)" : "rgba(239,68,68,0.18)",
                  color: report.rank ? "#6EE7B7" : "#FCA5A5",
                  border: report.rank ? "1px solid rgba(16,185,129,0.4)" : "1px solid rgba(239,68,68,0.4)",
                }}
              >
                {report.position}
              </div>
            </div>
          </div>
          <div style={{ padding: 28 }}>

          {/* KPI Strip */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12, marginBottom: 20 }}>
            <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 12, padding: "12px 14px" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.04em" }}>{r.aiRank}</div>
              <div style={{ fontSize: 20, fontWeight: 900, color: report.rank ? "#047857" : "#DC2626", marginTop: 4 }}>
                {report.rank ? `#${report.rank} / Top 10` : r.notInTop10}
              </div>
            </div>
            <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 12, padding: "12px 14px" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.04em" }}>{r.topCompetitor}</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: "#0F172A", marginTop: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {report.top3[0]?.brand || r.noneDetected}
              </div>
            </div>
            <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 12, padding: "12px 14px" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.04em" }}>{r.citedSources}</div>
              <div style={{ fontSize: 20, fontWeight: 900, color: "#0F172A", marginTop: 4 }}>
                {report.citations.length} {report.citations.length === 1 ? r.sourceWord : r.sourcesWord}
              </div>
            </div>
          </div>

          {/* 2-Stage Funnel Diagnosis Card */}
          {(() => {
            const isStageAPass = Boolean(report.rank) || report.citations.length > 0;
            const hasPriceIssue = Boolean(report.priceAudit && report.priceAudit.status && report.priceAudit.status !== "PASS");
            return (
              <div
                style={{
                  background: "#F8FAFC",
                  border: "1px solid #CBD5E1",
                  borderRadius: 14,
                  padding: "16px 18px",
                  marginBottom: 20,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: "#0F172A" }}>{r.funnelTitle}</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <select
                      value={lang}
                      onChange={(e) => setLang(e.target.value as LandingLang)}
                      aria-label="Language"
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: "3px 8px",
                        borderRadius: 8,
                        border: "1px solid #CBD5E1",
                        background: "#FFFFFF",
                        color: "#334155",
                        cursor: "pointer",
                      }}
                    >
                      {(Object.keys(LANG_LABELS) as LandingLang[]).map((k) => (
                        <option key={k} value={k}>
                          {LANG_LABELS[k]}
                        </option>
                      ))}
                    </select>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 800,
                        padding: "3px 10px",
                        borderRadius: 999,
                        background: !isStageAPass ? "#FEE2E2" : hasPriceIssue ? "#FEF3C7" : "#DCFCE7",
                        color: !isStageAPass ? "#991B1B" : hasPriceIssue ? "#92400E" : "#166534",
                      }}
                    >
                      {!isStageAPass ? r.classA : hasPriceIssue ? r.classB : r.healthy}
                    </span>
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
                  <div style={{ background: "#FFFFFF", border: `1px solid ${isStageAPass ? "#A7F3D0" : "#FECACA"}`, borderRadius: 10, padding: "12px 14px" }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: isStageAPass ? "#047857" : "#B91C1C" }}>
                      {r.stage1Title}
                    </div>
                    <div style={{ fontSize: 12, color: "#475569", marginTop: 6, lineHeight: 1.55 }}>
                      {isStageAPass ? r.stage1Pass : r.stage1Fail}
                    </div>
                  </div>
                  <div style={{ background: "#FFFFFF", border: `1px solid ${!hasPriceIssue && report.rank && report.rank <= 3 ? "#A7F3D0" : "#FDE68A"}`, borderRadius: 10, padding: "12px 14px" }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: !hasPriceIssue && report.rank && report.rank <= 3 ? "#047857" : "#B45309" }}>
                      {r.stage2Title}
                    </div>
                    <div style={{ fontSize: 12, color: "#475569", marginTop: 6, lineHeight: 1.55 }}>
                      {hasPriceIssue
                        ? `${r.stage2FailPrefix}${report.priceAudit?.status}${r.stage2FailSuffix}`
                        : r.stage2Pass}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="rp-grid">
            <div>
          {/* Executive Diagnosis */}
          <div
            style={{
              marginBottom: 22,
              padding: "16px 18px",
              borderRadius: 12,
              background: !report.rank ? "#FEF2F2" : report.rank > 3 ? "#FFFBEB" : "#ECFDF5",
              border: !report.rank ? "1px solid #FECACA" : report.rank > 3 ? "1px solid #FDE68A" : "1px solid #A7F3D0",
            }}
          >
            <div
              style={{
                fontSize: 14,
                fontWeight: 800,
                color: !report.rank ? "#991B1B" : report.rank > 3 ? "#92400E" : "#065F46",
                marginBottom: 6,
              }}
            >
              {!report.rank
                ? "🚨 Key Finding: Invisible in Top 10 AI Recommendations"
                : report.rank > 3
                  ? `⚠️ Key Finding: Ranked #${report.rank} — Losing Top-3 AI Buyer Clicks`
                  : `✓ Key Finding: Strong Placement (#${report.rank}) — Guard Price & Policy Accuracy`}
            </div>
            <div
              style={{
                fontSize: 13,
                lineHeight: 1.55,
                color: !report.rank ? "#7F1D1D" : report.rank > 3 ? "#78350F" : "#064E3B",
              }}
            >
              {!report.rank
                ? `When shoppers ask ${report.engineLabel} "${report.keyword}", ${report.storeDomain} does not appear in the top 10. High-intent buyers are being routed directly to ${report.top3[0]?.brand || "competitors"} instead—often because AI crawlers miss JS-rendered prices, lack clean Product JSON-LD, or rely on outdated third-party reviews.`
                : report.rank > 3
                  ? `Most AI shoppers click only the top 3 answers. Right now ${report.top3[0]?.brand || "competitors"} sit above ${report.storeDomain} for "${report.keyword}", capturing high-intent traffic before buyers ever reach your store.`
                  : `${report.storeDomain} is visible in the top 3 for "${report.keyword}". The main risk now is price or policy drift—if AI crawlers read stale third-party blogs instead of your live Shopify Product JSON-LD, shoppers may see wrong prices or return rules.`}
            </div>
          </div>

          {/* AI Price Guard Evidence */}
          {report.priceAudit && (
            <div
              style={{
                marginBottom: 22,
                padding: "16px 18px",
                borderRadius: 12,
                background: report.priceAudit.status === "PRICE_MISMATCH" ? "#FEF2F2" : "#F8FAFC",
                border: report.priceAudit.status === "PRICE_MISMATCH" ? "1px solid #FCA5A5" : "1px solid #CBD5E1",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: "#0F172A" }}>
                  🛡️ AI Price Accuracy Evidence · {report.priceAudit.product}
                </div>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    padding: "3px 10px",
                    borderRadius: 999,
                    background: report.priceAudit.status === "PRICE_MISMATCH" ? "#DC2626" : "#059669",
                    color: "#FFFFFF",
                  }}
                >
                  {report.priceAudit.status === "PRICE_MISMATCH" ? "PRICE MISMATCH DETECTED" : "PRICE VERIFIED"}
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginBottom: 10 }}>
                <div style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 8, padding: "10px 12px" }}>
                  <div style={{ fontSize: 11, color: "#64748B", fontWeight: 600 }}>Your Live Store Price</div>
                  <div style={{ fontSize: 18, fontWeight: 900, color: "#0F172A", marginTop: 2 }}>{report.priceAudit.input}</div>
                </div>
                <div style={{ background: "#FFFFFF", border: report.priceAudit.status === "PRICE_MISMATCH" ? "1px solid #FCA5A5" : "1px solid #E2E8F0", borderRadius: 8, padding: "10px 12px" }}>
                  <div style={{ fontSize: 11, color: "#64748B", fontWeight: 600 }}>What {report.priceAudit.engine} Quoted</div>
                  <div style={{ fontSize: 18, fontWeight: 900, color: report.priceAudit.status === "PRICE_MISMATCH" ? "#DC2626" : "#059669", marginTop: 2 }}>
                    {report.priceAudit.quote || "Not clearly stated"}
                  </div>
                </div>
              </div>
              {report.priceAudit.answer && (
                <div style={{ fontSize: 12, color: "#334155", background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 8, padding: "8px 12px", lineHeight: 1.5, marginBottom: 8 }}>
                  <strong>AI Answer Excerpt:</strong> &ldquo;{report.priceAudit.answer}&rdquo;
                </div>
              )}
              <div style={{ fontSize: 11, color: "#64748B" }}>
                ℹ️ Checked against default store currency. If you use Shopify Markets (multi-currency), verify regional market pricing too.
              </div>
            </div>
          )}

          {/* Top 5 Competitors */}
          <div style={{ marginBottom: 22 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: "#0F172A", marginBottom: 10 }}>
              Top 5 Brands Currently Recommended
            </div>
            <div style={{ display: "grid", gap: 8 }}>
              {report.top3.map((b) => (
                <div key={b.rank} style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 10, padding: "10px 14px", display: "flex", gap: 12 }}>
                  <span style={{ background: "#0F172A", color: "#FFFFFF", fontWeight: 800, fontSize: 12, padding: "3px 8px", borderRadius: 6, height: "fit-content" }}>
                    #{b.rank}
                  </span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: "#0F172A" }}>{b.brand}</div>
                    <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>{b.reason}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* What AI Actually Told Buyers */}
          {report.rawAnswer && (
            <div style={{ marginBottom: 22, padding: "14px 16px", borderRadius: 12, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#0F172A", marginBottom: 6 }}>
                💬 What {report.engineLabel} Actually Told Buyers
              </div>
              <div style={{ fontSize: 12, color: "#334155", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                {report.rawAnswer}{report.rawAnswer.length >= 650 ? "…" : ""}
              </div>
            </div>
          )}

            </div>
            <div>
          {/* 3-Step Fix Plan */}
          <div style={{ marginBottom: 22, padding: "16px 18px", borderRadius: 12, background: "#0F172A", color: "#F8FAFC" }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: "#34D399", marginBottom: 10 }}>
              ⚡ 3-Step Fix Plan for {report.storeDomain}
            </div>
            <div style={{ display: "grid", gap: 8, fontSize: 12, lineHeight: 1.5, color: "#CBD5E1" }}>
              <div><strong style={{ color: "#FFFFFF" }}>1. Expose Live No-JS Price:</strong> Ensure product price and currency render in raw HTML so AI crawlers never fall back to outdated third-party blogs.</div>
              <div><strong style={{ color: "#FFFFFF" }}>2. Sync Product &amp; Offer JSON-LD:</strong> Match schema.org price, availability, and material/size specs 1:1 with your live storefront.</div>
              <div><strong style={{ color: "#FFFFFF" }}>3. Publish Clean Policy Endpoints:</strong> Keep <code>/policies/refund-policy</code> and <code>/policies/shipping-policy</code> readable to prevent AI return-policy hallucinations.</div>
            </div>
          </div>

          {/* Evidence & Citations */}
          <section style={{ padding: 18, marginBottom: 22, background: "#f2f0ff", borderRadius: 14 }}>
            <strong>What to check next</strong>
            <p>{report.rank ? "Review the wording and product facts in this answer before making changes." :
              "Review the recommended brands and compare their documented features with your catalog."}</p>
            <p>{report.citations.length} cited sources · This snapshot covers one question and engine. It does not verify an individual product’s price.</p>
            <Link to="/check?mode=price&utm_source=scorecard">Compare a product price →</Link>
          </section>
          {(report.summary || report.citations.length > 0) && (
            <div style={{ marginBottom: 20, padding: "14px 16px", borderRadius: 12, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#0F172A", marginBottom: 6 }}>
                Verifiable Live Observation &amp; Cited Sources
              </div>
              {report.summary && (
                <div style={{ fontSize: 13, color: "#334155", lineHeight: 1.65, marginBottom: report.citations.length > 0 ? 10 : 0 }}>
                  {report.summary}
                </div>
              )}
              {report.citations.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {report.citations.map((url, idx) => {
                    let host = `Source #${idx + 1}`;
                    try {
                      host = new URL(url).hostname.replace(/^www\./, "");
                    } catch {
                      // ignore
                    }
                    const cleanStore = report.storeDomain.toLowerCase().replace(/^www\./, "");
                    const isOfficial = host.toLowerCase().includes(cleanStore) || cleanStore.includes(host.toLowerCase());
                    return (
                      <a
                        key={idx}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: isOfficial ? "#065F46" : "#9A3412",
                          background: isOfficial ? "#ECFDF5" : "#FFF7ED",
                          border: isOfficial ? "1px solid #A7F3D0" : "1px solid #FED7AA",
                          borderRadius: 6,
                          padding: "4px 9px",
                          textDecoration: "none",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                        }}
                      >
                        <span>{isOfficial ? "✓ Official" : "⚠ 3rd-Party"}</span>
                        <span>{host} ↗</span>
                      </a>
                    );
                  })}
                </div>
              )}
              {report.citations.some((url) => {
                try {
                  const h = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
                  const s = report.storeDomain.toLowerCase().replace(/^www\./, "");
                  return !h.includes(s) && !s.includes(h);
                } catch {
                  return true;
                }
              }) && (
                <div style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, background: "#FFFFFF", border: "1px dashed #CBD5E1" }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#0F172A", marginBottom: 4 }}>
                    ✉️ Off-Page Citation Outreach Template (Pitch / Fix Stale Price)
                  </div>
                  <div style={{ fontSize: 11, color: "#475569", lineHeight: 1.5 }}>
                    &ldquo;Hi team — we noticed AI search engines cite your guide for &lsquo;{report.keyword}&rsquo;. Could we share updated specs &amp; live pricing for {report.storeDomain} so readers get accurate info?&rdquo;
                  </div>
                </div>
              )}
            </div>
          )}

          {report.gapPreview && (
            <div style={{ padding: "12px 14px", borderRadius: 10, background: "#FFFBEB", border: "1px solid #FDE68A" }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#B45309", marginBottom: 4 }}>
                Key Signal Gap to Fix
              </div>
              <div style={{ fontSize: 13, color: "#92400E" }}>{report.gapPreview}</div>
            </div>
          )}
            </div>
          </div>
        </div>

        </div>

        {/* Conversion CTA */}
        <div style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 16, padding: 26, textAlign: "center", boxShadow: "0 8px 24px rgba(15,23,42,0.04)" }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 900, color: "#0F172A" }}>
            Want an alert if ChatGPT quotes your price wrong?
          </h2>
          <p style={{ margin: "0 0 8px", fontSize: 14, color: "#475569" }}>
            Enter your email for weekly AI price-error alerts on {report.storeDomain}, or run a live check.
          </p>
          <p style={{ margin: "0 0 16px", fontSize: 12, color: "#64748B" }}>
            Free evidence first—upgrade only when you want automated Price Error Guard &amp; weekly AI rank tracking. Built as a native Shopify App Embed: 0 KB storefront JS bloat and zero theme code left behind on uninstall.
          </p>
          <form
            method="post"
            action="/check"
            style={{ display: "flex", justifyContent: "center", gap: 8, flexWrap: "wrap", maxWidth: 480, margin: "0 auto 16px" }}
          >
            <input type="hidden" name="intent" value="waitlist" />
            <input type="hidden" name="storeDomain" value={report.storeDomain} />
            <input
              type="email"
              name="email"
              required
              placeholder="founder@yourstore.com"
              style={{ flex: "1 1 220px", padding: "10px 14px", borderRadius: 10, border: "1px solid #CBD5E1", fontSize: 13 }}
            />
            <button
              type="submit"
              style={{ padding: "10px 18px", borderRadius: 10, border: "none", background: "#5040BC", color: "#FFFFFF", fontWeight: 700, fontSize: 13, cursor: "pointer" }}
            >
              Send Price Alerts →
            </button>
          </form>
          <div style={{ display: "flex", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
            <Link
              to="/check?utm_source=scorecard&utm_medium=report"
              style={{ padding: "11px 22px", borderRadius: 10, background: "#0F172A", color: "#FFFFFF", fontWeight: 700, fontSize: 14, textDecoration: "none" }}
            >
              Check my store →
            </Link>
            <StoreLink url={data.listing} />
            <Link
              to="/privacy"
              style={{ padding: "11px 18px", borderRadius: 10, border: "1px solid #CBD5E1", background: "#F8FAFC", color: "#334155", fontWeight: 600, fontSize: 13, textDecoration: "none" }}
            >
              Privacy Policy
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export const headers = () => publicPageHeaders({ "Cache-Control": "no-store, max-age=0" });
