import { useState } from "react";
import { EXTRA_COPY, LANDING_COPY, LANG_LABELS, usePersistedLang, type LandingLang } from "../utils/landing-i18n";
import { freeTools } from "../services/free-tools";
import { DEFAULT_SITE_URL, publicSiteUrl } from "../services/site-url";
import type { HeadersFunction, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { redirect } from "@remix-run/node";
import { Link, useLoaderData, useRouteError } from "@remix-run/react";
import { PublicView, StoreLink } from "../components/PublicMetrics";
import { listingUrl } from "../services/acquisition";
import { boundary } from "@shopify/shopify-app-remix/server";
import { publicPageHeaders } from "../services/security-headers.server";

import discoveryStyles from "../styles/discovery.css?url";

export const links = () => [{ rel: "stylesheet", href: discoveryStyles }];


export const meta: MetaFunction<typeof loader> = ({ data }) => {
  const SITE_URL = data?.origin ?? DEFAULT_SITE_URL;
  const title = "RankPulse — AI Visibility & Price Error Guard for Shopify";
  const desc =
    "Check whether ChatGPT, Perplexity and Google AI recommend your Shopify store, catch wrong prices in AI answers, and fix product structured data in one click. Free audit, no login.";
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
  // Let the embedded route own authentication and App Bridge response headers.
  if (url.searchParams.has("shop") || url.searchParams.has("host")) {
    throw redirect("/app" + url.search, { headers: { "Cache-Control": "private, no-store" } });
  }
  return { origin: publicSiteUrl(), listing: listingUrl(process.env.SHOPIFY_APP_STORE_URL) };
};

const jsonLd = (SITE_URL: string) => ({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      name: "RankPulse: AI SEO & GEO",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Shopify",
      url: SITE_URL,
      description:
        "Audit whether ChatGPT, Perplexity and Google AI mention your Shopify products, verify AI-quoted prices against your catalog, and publish product JSON-LD and FAQs.",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        description: "Free plan with catalog audit and limited live AI queries.",
      },
    },
    {
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "How do I check if ChatGPT recommends my Shopify store?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Enter your store domain and a buyer question in RankPulse's free checker. It runs a live web-grounded AI answer, shows your rank, the brands recommended instead of you, and the sources cited.",
          },
        },
        {
          "@type": "Question",
          name: "What is an AI price error?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "An AI price error happens when an AI shopping answer quotes a price or currency that differs from your live Shopify product and market price. RankPulse compares the AI quote with your catalog and records the evidence and sources.",
          },
        },
        {
          "@type": "Question",
          name: "Does RankPulse require installing the Shopify app?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "No. The free storefront readiness audit and live visibility check run in your browser without login. Installing the Shopify app unlocks catalog-wide audits, one-click structured data fixes, monitoring and alerts.",
          },
        },
      ],
    },
  ],
});

export default function LandingPage() {
  const [rechecked, setRechecked] = useState(false);
  const [lang, setLang] = usePersistedLang();
  const t = LANDING_COPY[lang];
  const ex = EXTRA_COPY[lang];
  const { listing, origin } = useLoaderData<typeof loader>();
  const steps = [
    {
      n: "01",
      title: lang === "zh" ? "运行免费检测" : "Run a free check",
      body: lang === "zh"
        ? "查看 Perplexity 或 ChatGPT 对真实买家问题的回答，了解谁抢了你的推荐位，以及 AI 爬虫能否读取你的商品页。"
        : "See what Perplexity or ChatGPT Search says about your store for a real buyer question, who gets recommended instead of you, and whether AI crawlers can read your product pages.",
    },
    {
      n: "02",
      title: lang === "zh" ? "定位 AI 读不到的盲区" : "Find the gaps AI can't read",
      body: lang === "zh"
        ? "检查 robots.txt、No-JS 价格标记、JSON-LD、FAQ 覆盖率及缺失的商品字段，每一项都给出具体改法。"
        : "Check robots.txt, no-JS price markup, JSON-LD, FAQ coverage and missing product fields. Every gap comes with a concrete fix, not just a score.",
    },
    {
      n: "03",
      title: lang === "zh" ? "一键修复并复测验证" : "Fix once, verify again",
      body: lang === "zh"
        ? "在 Shopify 应用内一键发布已校验的 Product + Offer + FAQPage JSON-LD，并复测确认 AI 回答已更新。"
        : "Inside Shopify, publish verified Product + Offer + FAQPage JSON-LD in one click, then re-run the same check to confirm the AI answer changed.",
    },
  ];

  const features = [
    { name: lang === "zh" ? "检测错价" : "Check a price", path: "/check?mode=price&utm_source=landing", detail: lang === "zh" ? "对比 AI 报价与你商品的真实美元售价。" : "Compare an AI quote with your product’s USD price.",
      icon: "M3 4h10l8 8-9 9-9-9Z M8 8h.01" },
    { name: lang === "zh" ? "检测 AI 排名" : "Check your ranking", path: "/check?mode=rank&utm_source=landing", detail: lang === "zh" ? "查看买家提问时 AI 推荐了哪些品牌。" : "See which brands appear for a buyer’s question.",
      icon: "M4 20v-6h4v6m2 0V4h4v16m2 0V9h4v11M2 20h20" },
    { name: lang === "zh" ? "查看实证样本" : "Explore the evidence", path: "/sample-report", detail: lang === "zh" ? "打开带引用来源与修复建议的示例报告。" : "Open a sample report with citations and fixes.",
      icon: "M14 3H5v18h14V8Zm0 0v5h5M9 12h6m-6 4h4" },
  ];

  const faqs = [
    {
      q: "How do I check if ChatGPT recommends my Shopify store?",
      a: "Enter your store domain and a buyer question in the free checker. It runs a live web-grounded AI answer, shows your position, the brands recommended instead of you, and the sources the engine cited.",
    },
    {
      q: "What is an AI price error?",
      a: "An AI price error is when a shopping answer quotes a price or currency that differs from your live Shopify catalog. RankPulse compares the AI quote against your product and market price and stores the evidence.",
    },
    {
      q: "Do I need to install the Shopify app first?",
      a: "No. The free audit runs without login. Installing RankPulse from the Shopify App Store adds catalog-wide audits, one-click fixes, scheduled monitoring and email alerts.",
    },
  ];

  return (
    <div className="lp">
      <PublicView event="landing" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(origin)) }} />


      <div className="lp-wrap">
        <header className="lp-nav">
          <Link to="/" className="lp-brand"><span className="lp-mark" aria-hidden="true">R</span>RankPulse</Link>
          <nav className="lp-links" aria-label="Main">
            <a href="#free-tools">{t.navTools}</a>
            <Link to="/build">{lang === "zh" ? "独立站建站" : "Store Setup"}</Link>
            <Link to="/guide">{t.navGuide}</Link>
            <Link to="/cases">{t.navCases}</Link>
            <Link to="/sample-report">{t.navSample}</Link>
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
            <Link to="/check?utm_source=landing" className="launch-link">{t.navCheck}</Link>
          </nav>
        </header>
        <section className="signal-hero">
          <svg className="signal-field" viewBox="0 0 1000 500" preserveAspectRatio="none" aria-hidden="true">
            {Array.from({ length: 38 }, (_, i) => <path key={i}
              d={"M-30 " + (520 + i * 3) + " C445 " + (490 - i * 5) + ",520 " + (10 + i * 17) + ",1060 " + (50 + i * 5)} />)}
          </svg>
          <div className="signal-intro">
            <div className="signal-kicker">{t.kicker}</div>
            <h1>{t.heroTitle1}<em>{t.heroTitle2}</em></h1>
            <p>{t.heroDesc}</p>
            <div className="lp-cta-row">
              <StoreLink
                url={listing}
                label={lang === "zh" ? "前往 Shopify 应用商店 ↗" : lang === "ja" ? "Shopifyアプリストアで見る ↗" : lang === "de" ? "Im Shopify App Store ansehen ↗" : lang === "fr" ? "Voir sur le Shopify App Store ↗" : lang === "es" ? "Ver en Shopify App Store ↗" : "View on Shopify App Store ↗"}
              />
              <Link to="/check?mode=price&utm_source=landing&utm_medium=hero&utm_campaign=free_audit" className="lp-btn lp-btn-light">{t.ctaPrice}</Link>
              <Link to="/check?mode=rank&utm_source=landing&utm_medium=hero" className="lp-btn lp-btn-ghost">{t.ctaRank}</Link>
            </div>
            <small>{t.heroNote}</small>
            <div style={{ marginTop: 14, padding: "12px 14px", background: "rgba(255,255,255,0.06)", borderLeft: "3px solid #BA5B2D", borderRadius: 8, fontSize: 13, color: "#E2E8F0", lineHeight: 1.55 }}>
              <div>
                <strong>{lang === "zh" ? "快速直答：" : lang === "ja" ? "クイック回答：" : lang === "de" ? "Kurzantwort:" : lang === "fr" ? "Réponse rapide :" : lang === "es" ? "Respuesta rápida:" : "Quick Answer:"}</strong>{" "}
                {lang === "zh"
                  ? "RankPulse 15 秒实测 ChatGPT 与 Perplexity 对你 Shopify 店铺的推荐排名、USD 报价准确性及 JSON-LD 缺口，无需安装或登录。"
                  : lang === "ja"
                  ? "RankPulseはインストール・ログイン不要で、ChatGPTとPerplexityのShopify推奨順位・価格誤差・JSON-LD不足を15秒で診断します。"
                  : lang === "de"
                  ? "RankPulse prüft in 15 Sekunden ohne Login, ob ChatGPT und Perplexity Ihren Shopify-Shop empfehlen, Preise korrekt angeben und JSON-LD fehlt."
                  : lang === "fr"
                  ? "RankPulse vérifie en 15 secondes sans connexion si ChatGPT et Perplexity recommandent votre boutique Shopify et affichent le bon prix."
                  : lang === "es"
                  ? "RankPulse verifica en 15 segundos sin iniciar sesión si ChatGPT y Perplexity recomiendan tu tienda Shopify y muestran el precio correcto."
                  : "RankPulse audits in 15 seconds (no login) whether ChatGPT & Perplexity recommend your Shopify store, quote the right USD price, and flag missing JSON-LD."}
              </div>
              <div style={{ marginTop: 8 }}>
                <Link to="/check?mode=rank&utm_source=landing_quick_answer" style={{ color: "#F59E0B", fontWeight: 700, fontSize: 12, textDecoration: "none" }}>
                  {lang === "zh" ? "立即免费实测我的店铺 →" : "Run Live 15s Check →"}
                </Link>
              </div>
            </div>
          </div>
          <div className="proof-shell">
            <div className="proof-card">
              <div className="proof-line"><b>{t.proofTitle}</b><span>{t.proofSub}</span></div>
              <div className="proof-switch" role="group" aria-label="Example observation">
                <button type="button" aria-pressed={!rechecked} onClick={() => setRechecked(false)}>{t.proofInit}</button>
                <button type="button" aria-pressed={rechecked} onClick={() => setRechecked(true)}>{t.proofAfter}</button>
              </div>
              <div className="proof-product">
                <svg viewBox="0 0 80 80" width="66" height="66" fill="none" aria-hidden="true">
                  <defs>
                    <linearGradient id="metal" x2="1" y2=".5"><stop stopColor="#7365cf"/><stop offset=".5" stopColor="#f2f1ff"/><stop offset="1" stopColor="#958ce2"/></linearGradient>
                  </defs>
                  <g transform="rotate(-19 40 40)">
                    <path d="M14 48V36a26 27 0 0 1 52 0v12" stroke="#302f65" strokeWidth="8"/>
                    <path d="M14 46V34a26 27 0 0 1 52 0v12" stroke="url(#metal)" strokeWidth="5"/>
                    {[0, 1].map(side => <g key={side} transform={side ? "translate(80 0) scale(-1 1)" : undefined}>
                      <rect x="8" y="38" width="20" height="30" rx="10" fill="url(#metal)"/>
                      <rect x="21" y="36" width="11" height="34" rx="5" fill="#343268" stroke="#8b84c2" strokeWidth="2"/>
                    </g>)}
                  </g>
                </svg>
                <div><strong>Studio headphones</strong><small>Midnight · US market</small></div>
              </div>
              <div className="proof-values" data-match={rechecked}>
                <div>{t.proofShopPrice}<strong>$129</strong></div>
                <div>{t.proofAiQuote}<strong>{rechecked ? "$129" : "$159"}</strong></div>
              </div>
              <div className="proof-warning" data-match={rechecked} aria-live="polite">
                <b>{rechecked ? t.proofMatch : t.proofMismatch}</b><span>{rechecked ? t.proofVerified : t.proofMismatchTag}</span>
              </div>
              <Link to="/sample-report?utm_source=landing&utm_medium=hero">{t.proofExplore} <span>↗</span></Link>
            </div>
          </div>
        </section>

        {/* Product Demo Video Section */}
        <section style={{ margin: "28px 0", padding: "28px", borderRadius: 20, background: "linear-gradient(135deg, #0F172A 0%, #1E293B 100%)", color: "#FFFFFF", boxShadow: "0 20px 44px rgba(15,23,42,0.12)" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 24, alignItems: "center" }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#34D399", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>
                {t.videoKicker}
              </div>
              <h2 style={{ margin: "0 0 12px", fontSize: 26, fontWeight: 900, lineHeight: 1.2, color: "#FFFFFF" }}>
                {t.videoTitle}
              </h2>
              <p style={{ margin: "0 0 18px", fontSize: 14, lineHeight: 1.6, color: "#CBD5E1" }}>
                {t.videoDesc}
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <Link to="/check?mode=price&utm_source=landing_video" style={{ padding: "10px 18px", borderRadius: 10, background: "#10B981", color: "#064E3B", fontWeight: 800, fontSize: 13, textDecoration: "none" }}>
                  {t.videoBtn1}
                </Link>
                <Link to="/sample-report?utm_source=landing_video" style={{ padding: "10px 16px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.22)", color: "#FFFFFF", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
                  {t.videoBtn2}
                </Link>
              </div>
            </div>
            <div style={{ position: "relative", borderRadius: 14, overflow: "hidden", border: "1px solid rgba(255,255,255,0.14)", background: "#020617" }}>
              <video
                controls
                playsInline
                preload="metadata"
                style={{ width: "100%", height: "auto", display: "block" }}
              >
                <source src="/demo-v3.mp4" type="video/mp4" />
              </video>
            </div>
          </div>
        </section>

        <section className="lp-section" id="free-tools">
          <div className="lp-heading">{t.navTools}</div>
          <h2 className="lp-h2">{ex.freeToolsSub}</h2>
          <div className="lp-grid3">{freeTools.map((tool, idx) => {
            const labels: Record<LandingLang, Array<[string, string]>> = {
              en: [],
              zh: [
                ["AI 价格错价检测", "对比店铺公开美元售价与 AI 实时报价，核对币种与引用来源。"],
                ["ChatGPT 商品可见度检测", "输入买家问题，查看 ChatGPT 推荐了哪些商品及是否出现你的域名。"],
                ["Shopify AI 搜索体检", "同步检查爬虫可读性与实时购物回答，定位缺失商品信息。"],
                ["AI 品牌提及统计", "统计 AI 回答中品牌被提及的次数（仅提及不代表推荐排名）。"],
                ["Shopify 知识库核验", "对比政策页退货天数与 Agentic 知识库已发布事实是否一致。"],
                ["Shopify 税款与 VAT 门槛自测", "开启 Shopify 收税前自查美国州税、英国 VAT 与欧盟 IOSS 门槛，避免结账突然多出税费导致弃单。"],
                ["退货 / 运费 / 税务合规生成器", "一键生成标准英文退货与运费税务政策、欧美税务与防拒付自查清单，以及 Shopify hasMerchantReturnPolicy JSON-LD。"],
              ],
              ja: [
                ["AI価格チェック", "公開USD価格とAIのリアルタイム提示価格を比較します。"],
                ["ChatGPT可視性チェック", "購入者の質問で自社ドメインが表示されるか確認します。"],
                ["Shopify AI検索監査", "クローラー対応状況とAIの回答を同時に監査します。"],
                ["AIブランド言及チェック", "保存されたAI回答内のブランド言及回数をカウントします。"],
                ["Shopify知識ベース確認", "ポリシーページと公開済みナレッジの整合性を比較します。"],
                ["Shopify 税金・VAT 基準チェック", "Shopifyの税徴収を有効にする前に米国州税・英国VAT・EU IOSS基準を確認し、決済離脱を防ぎます。"],
                ["返品・配送・税務ポリシー＆JSON-LD生成", "Shopify用英語ポリシー、欧米税務チェックリスト、hasMerchantReturnPolicy JSON-LDを一括生成。"],
              ],
              de: [
                ["KI-Preis-Checker", "Vergleicht Ihren USD-Shoppreis mit einer Live-KI-Angabe."],
                ["ChatGPT-Sichtbarkeit", "Prüft, ob Ihre Domain bei Käuferfragen erscheint."],
                ["Shopify KI-Audit", "Prüft Crawler-Lesbarkeit und Live-Shopping-Antworten."],
                ["KI-Markenerwähnungen", "Zählt exakte Markenerwähnungen in einer KI-Antwort."],
                ["Shopify Knowledge-Check", "Vergleicht Rückgaberichtlinien mit veröffentlichten Fakten."],
                ["Shopify Steuer- & VAT-Schwellenwert", "Prüft US-Nexus-, UK-VAT- und EU-IOSS-Grenzen vor Aktivierung der Steuererhebung im Checkout."],
                ["Rückgabe-, Versand- & Steuer-Generator", "Erstellt englische Richtlinien, US/EU/UK-Steuer-Checklisten und hasMerchantReturnPolicy JSON-LD."],
              ],
              fr: [
                ["Vérificateur de prix IA", "Compare votre prix USD public avec une citation IA en direct."],
                ["Visibilité ChatGPT", "Vérifie si votre domaine apparaît dans les réponses."],
                ["Audit Recherche IA", "Analyse la lisibilité par les robots et les réponses d'achat."],
                ["Mentions de marque IA", "Compte les mentions exactes de votre marque par l'IA."],
                ["Vérificateur Knowledge Base", "Compare vos politiques de retour aux faits publiés."],
                ["Seuil Taxe & TVA Shopify", "Vérifie les seuils US Nexus, TVA UK et IOSS UE avant d'activer la collecte des taxes au paiement."],
                ["Générateur Retours, Livraison & Taxes", "Génère vos politiques anglaises, check-lists fiscales US/UE/UK et le JSON-LD hasMerchantReturnPolicy."],
              ],
              es: [
                ["Verificador de precios IA", "Compara tu precio público en USD con una cita IA en vivo."],
                ["Visibilidad en ChatGPT", "Comprueba si tu dominio aparece ante preguntas de compra."],
                ["Auditoría IA de Shopify", "Revisa la legibilidad de rastreo junto con respuestas en vivo."],
                ["Menciones de marca IA", "Cuenta menciones exactas de tu marca en respuestas IA."],
                ["Verificador Knowledge Base", "Compara tus políticas de devolución con los hechos publicados."],
                ["Umbral de Impuestos y VAT Shopify", "Verifica umbrales de US Nexus, VAT UK e IOSS UE antes de activar impuestos y evitar abandonos."],
                ["Generador de Políticas y JSON-LD Fiscal", "Genera políticas en inglés, listas fiscales US/UE/UK y JSON-LD hasMerchantReturnPolicy para Shopify."],
              ],
            };
            const tr = labels[lang]?.[idx];
            const isBrowser = tool.mode === "policy" || tool.mode === "mention" || tool.mode === "tax" || tool.mode === "compliance";
            const badge = isBrowser
              ? (lang === "zh" ? "浏览器本地" : lang === "ja" ? "ブラウザ内" : lang === "de" ? "IM BROWSER" : lang === "fr" ? "DANS LE NAVIGATEUR" : lang === "es" ? "EN TU NAVEGADOR" : "IN YOUR BROWSER")
              : (lang === "zh" ? "实时检测" : lang === "ja" ? "ライブ診断" : lang === "de" ? "LIVE-CHECK" : lang === "fr" ? "TEST EN DIRECT" : lang === "es" ? "PRUEBA EN VIVO" : "LIVE CHECK");
            return (
              <Link className="lp-card" key={tool.slug} to={"/tools/" + tool.slug + "?utm_source=landing"}>
                <small>{badge}</small>
                <h3>{tr ? tr[0] : tool.title} ↗</h3><p>{tr ? tr[1] : tool.detail}</p>
              </Link>
            );
          })}
            <Link className="lp-card lp-example" to="/sample-report">
              <small>{lang === "zh" ? "示例演示" : lang === "ja" ? "ウォークスルー" : lang === "de" ? "BEISPIEL" : lang === "fr" ? "EXEMPLE" : lang === "es" ? "EJEMPLO" : "WALKTHROUGH"}</small>
              <h3>{t.proofExplore} ↗</h3>
              <p>{lang === "zh" ? "查看如何解读 AI 回答、核对引用来源并决定修复优先级。" : lang === "ja" ? "AI回答の読み方、引用元の確認、修正ポイントの判断方法を確認できます。" : lang === "de" ? "Erfahren Sie, wie Sie KI-Antworten und Quellen vor Ihrem eigenen Check prüfen." : lang === "fr" ? "Découvrez comment lire une réponse IA et vérifier ses sources." : lang === "es" ? "Aprende a leer una respuesta IA y verificar sus fuentes." : "See how to read an AI answer, check its sources and decide what to fix before running your own check."}</p>
            </Link>
          </div>
        </section>

        {/* Turnkey Store Setup + Tax Compliance + GEO Banner */}
        <section
          style={{
            margin: "28px 0",
            padding: "26px 28px",
            borderRadius: 20,
            background: "linear-gradient(135deg, #EEF2FF 0%, #ECFDF5 100%)",
            border: "1px solid #C7D2FE",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 20,
          }}
        >
          <div style={{ maxWidth: 640 }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "#4338CA", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>
              {lang === "zh" ? "独立站从 0 到 1 · 建站 + 税务合规 + GEO 一次配齐" : "Turnkey Launch · Store Build + Tax Compliance + GEO"}
            </div>
            <h2 style={{ margin: "0 0 8px", fontSize: 22, fontWeight: 900, color: "#0F172A" }}>
              {lang === "zh"
                ? "准备建外贸 B2B 询盘站或 Shopify 独立站？别等上线再踩退货与税务坑"
                : "Launching a new Shopify DTC or B2B export store? Build compliance & GEO in from day one"}
            </h2>
            <p style={{ margin: 0, fontSize: 13.5, color: "#334155", lineHeight: 1.6 }}>
              {lang === "zh"
                ? "包含欧美税务配置（美国州税/EU IOSS/UK VAT DDP）、标准英文退货与运费政策页、PayPal/Stripe 防拒付清单，以及无冲突 Product + ReturnPolicy JSON-LD。"
                : "Includes US/EU/UK tax guardrails, copy-ready English return & shipping policies, chargeback prevention, and conflict-free Product + ReturnPolicy JSON-LD."}
            </p>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link
              to="/build?utm_source=landing_banner"
              style={{ padding: "11px 18px", borderRadius: 10, background: "#5040BC", color: "#FFFFFF", fontWeight: 800, fontSize: 13, textDecoration: "none" }}
            >
              {lang === "zh" ? "查看建站与合规方案 →" : "View Store Setup Packs →"}
            </Link>
            <Link
              to="/tools/shopify-policy-tax-generator?utm_source=landing_banner"
              style={{ padding: "11px 16px", borderRadius: 10, background: "#FFFFFF", border: "1px solid #CBD5E1", color: "#0F172A", fontWeight: 700, fontSize: 13, textDecoration: "none" }}
            >
              {lang === "zh" ? "免费退货税务生成器 ↗" : "Free Policy & Tax Generator ↗"}
            </Link>
          </div>
        </section>

        {/* AI Guide / Education Section */}
        <section id="geo-guide" style={{ margin: "32px 0", padding: "28px", borderRadius: 20, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#5040BC", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                {t.guideKicker}
              </div>
              <h2 style={{ margin: "6px 0 0", fontSize: 24, fontWeight: 900, color: "#0F172A" }}>
                {t.guideTitle}
              </h2>
            </div>
            <span style={{ fontSize: 12, fontWeight: 700, color: "#475569", background: "#FFFFFF", border: "1px solid #CBD5E1", padding: "6px 12px", borderRadius: 999 }}>
              {t.guideBadge}
            </span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18 }}>
            {t.guideCards.map((c, idx) => (
              <div key={c.title} style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 16, padding: 22, boxShadow: "0 4px 16px rgba(15,23,42,0.03)" }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: idx === 0 ? "#DC2626" : idx === 1 ? "#D97706" : "#059669", marginBottom: 8 }}>
                  {c.title}
                </div>
                <p style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.65, color: "#334155" }}>{c.body}</p>
                <div style={{ fontSize: 12, color: idx === 2 ? "#065F46" : "#64748B", background: idx === 0 ? "#FEF2F2" : idx === 1 ? "#FFFBEB" : "#ECFDF5", padding: "8px 10px", borderRadius: 8 }}>
                  {c.note}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Case Studies Section */}
        <section id="case-studies" style={{ margin: "28px 0 36px" }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#5040BC", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>
            {t.casesKicker}
          </div>
          <h2 style={{ margin: "0 0 18px", fontSize: 24, fontWeight: 900, color: "#0F172A" }}>
            {t.casesTitle}
          </h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 18 }}>
            {t.cases.map((cs, idx) => (
              <div key={cs.title} style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 16, padding: 24, boxShadow: "0 8px 24px rgba(15,23,42,0.04)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <strong style={{ fontSize: 16, color: "#0F172A" }}>{cs.title}</strong>
                  <span style={{ fontSize: 11, fontWeight: 800, padding: "4px 10px", borderRadius: 999, background: idx === 0 ? "#ECFDF5" : "#EEF2FF", color: idx === 0 ? "#047857" : "#4338CA" }}>
                    {cs.tag}
                  </span>
                </div>
                <div style={{ display: "grid", gap: 8, fontSize: 13, lineHeight: 1.6, color: "#475569" }}>
                  <div>{cs.before}</div>
                  <div>{cs.fix}</div>
                  <div style={{ color: "#059669", fontWeight: 600 }}>{cs.after}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section id="tools" className="signal-tools" aria-label="Free tools">
          {features.map(f => <Link to={f.path} key={f.name}>
            <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={f.icon}/></svg>
            <div><h2>{f.name} <span>↗</span></h2><p>{f.detail}</p></div>
          </Link>)}
        </section>

        <section className="lp-section">
          <div className="lp-heading">{ex.howHeading}</div>
          <h2 className="lp-h2">{ex.howTitle}</h2>
          <div className="lp-grid3">
            {ex.steps.map((s) => (
              <article className="lp-card" key={s.n}>
                <span className="lp-step-n">{s.n}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </article>
            ))}
          </div>
        </section>

        <div className="lp-strip">
          <p>{ex.stripText}</p>
          {listing ? <StoreLink url={listing} label={lang === "zh" ? "前往 Shopify 应用商店 ↗" : lang === "ja" ? "Shopifyアプリストアで見る ↗" : lang === "de" ? "Im Shopify App Store ansehen ↗" : lang === "fr" ? "Voir sur le Shopify App Store ↗" : lang === "es" ? "Ver en Shopify App Store ↗" : "View on Shopify App Store ↗"} /> : <Link to="/check?utm_source=landing&utm_medium=strip" className="lp-btn lp-btn-brand">
            {t.ctaPrice}
          </Link>}
        </div>

        <section className="lp-section">
          <div className="lp-heading">FAQ</div>
          <h2 className="lp-h2">{t.faqTitle}</h2>
          <div className="lp-faq">
            {t.faqs.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section
          style={{
            marginTop: 48,
            marginBottom: 24,
            background: "#191D21",
            color: "#F8FAFC",
            borderRadius: 20,
            padding: "36px 32px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 24,
            border: "1px solid #2D333B",
          }}
        >
          <div style={{ maxWidth: 600 }}>
            <div
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#F59E0B",
                marginBottom: 8,
              }}
            >
              {lang === "zh" ? "04 / 先测再改 · 15 秒出结果" : lang === "ja" ? "04 / まず測定 · 15秒で診断" : lang === "de" ? "04 / ERST PRÜFEN · 15 SEK." : lang === "fr" ? "04 / TESTER D'ABORD · 15 SEC" : lang === "es" ? "04 / PRUEBA PRIMERO · 15 SEG" : "04 / TEST FIRST · 15-SECOND AUDIT"}
            </div>
            <h2 style={{ fontSize: 26, fontWeight: 800, margin: "0 0 10px", lineHeight: 1.25, color: "#FFFFFF" }}>
              {lang === "zh"
                ? "把你的 Shopify 店铺域名放进来，先看 AI 怎么说。"
                : lang === "ja"
                ? "まずはShopifyストアのドメインで、AIの回答を確認しましょう。"
                : lang === "de"
                ? "Prüfen Sie zuerst, was KI über Ihren Shopify-Shop sagt."
                : lang === "fr"
                ? "Testez d'abord ce que l'IA dit de votre boutique Shopify."
                : lang === "es"
                ? "Comprueba primero qué dice la IA sobre tu tienda Shopify."
                : "Put your Shopify domain in first—see what AI actually says."}
            </h2>
            <p style={{ fontSize: 14, color: "#94A3B8", margin: 0, lineHeight: 1.6 }}>
              {lang === "zh"
                ? "无需登录，先跑一次免费实测：看清 ChatGPT/Perplexity 有没有推荐你、报价准不准、缺了哪几项结构化数据。"
                : lang === "ja"
                ? "ログイン不要で無料診断：ChatGPT/Perplexityの推奨状況、価格の正確性、不足している構造化データを即座に確認。"
                : lang === "de"
                ? "Kein Login nötig: Prüfen Sie ChatGPT/Perplexity-Empfehlungen, Preisgenauigkeit und fehlende Schema-Daten."
                : lang === "fr"
                ? "Sans connexion : vérifiez les recommandations ChatGPT/Perplexity, l'exactitude des prix et les données Schema."
                : lang === "es"
                ? "Sin registro: revisa recomendaciones en ChatGPT/Perplexity, precisión de precios y datos Schema faltantes."
                : "No login required: check live ChatGPT & Perplexity recommendations, price accuracy, and missing Schema in 15 seconds."}
            </p>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Link
              to="/check?utm_source=landing&utm_medium=bottom_cta"
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: "13px 22px",
                borderRadius: 10,
                background: "#BA5B2D",
                color: "#FFFFFF",
                fontWeight: 800,
                fontSize: 14,
                textDecoration: "none",
              }}
            >
              {t.ctaPrice}
            </Link>
            {listing && (
              <a
                href={listing}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "13px 20px",
                  borderRadius: 10,
                  background: "rgba(255,255,255,0.08)",
                  color: "#F8FAFC",
                  fontWeight: 700,
                  fontSize: 14,
                  textDecoration: "none",
                  border: "1px solid rgba(255,255,255,0.16)",
                }}
              >
                {lang === "zh" ? "前往 Shopify 应用商店 ↗" : "Shopify App Store ↗"}
              </a>
            )}
          </div>
        </section>

        <footer className="lp-footer">
          <span>© {new Date().getFullYear()} RankPulse · AI SEO &amp; GEO for Shopify</span>
          <span>
            <Link to="/check?utm_source=landing">Free checker</Link>
            <Link to="/tools/shopify-policy-tax-generator">Policy &amp; Tax Generator</Link>
            <Link to="/build">Store Setup &amp; GEO</Link>
            <Link to="/sample-report">Sample report</Link>
            <Link to="/ai-price-error-index">Price error index</Link>
            <Link to="/privacy">Privacy</Link>
          </span>
        </footer>
      </div>
    </div>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  return boundary.error(error);
}

export const headers: HeadersFunction = () => publicPageHeaders({ "Cache-Control": "public, max-age=300" });
