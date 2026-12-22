import { DEFAULT_SITE_URL, siteUrl } from "../services/site-url";
import type { MetaFunction } from "@remix-run/node";
import { Link } from "@remix-run/react";
import { LANG_LABELS, usePersistedLang, type LandingLang } from "../utils/landing-i18n";
import { publicPageHeaders } from "../services/security-headers.server";


export const loader = () => ({ origin: siteUrl() });

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  const SITE_URL = data?.origin ?? DEFAULT_SITE_URL;
  const title = "Sample AI Visibility Scorecard for a Shopify Store | RankPulse";
  const desc =
    "See what a RankPulse AI visibility scorecard looks like: live position, top competing brands, cited sources and the product data gap to fix. Then run the same free check for your store.";
  const image = `${SITE_URL}/og-image`;
  return [
    { title },
    { name: "description", content: desc },
    { tagName: "link", rel: "canonical", href: `${SITE_URL}/sample-report` },
    { property: "og:title", content: title },
    { property: "og:description", content: desc },
    { property: "og:type", content: "article" },
    { property: "og:url", content: `${SITE_URL}/sample-report` },
    { property: "og:image", content: image },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: desc },
    { name: "twitter:image", content: image },
  ];
};

const competitors = [
  { rank: 1, brand: "Alpine Ride Co.", reason: "Product page with explicit price, size guide and FAQ; cited in the answer's sources." },
  { rank: 2, brand: "SnowLine Outfitters", reason: "Comparison article mentions price range and shipping time in plain HTML." },
  { rank: 3, brand: "Nordic Board Shop", reason: "Structured Product + Offer markup and visible buyer FAQ." },
  { rank: 4, brand: "Summit Gear Hub", reason: "Reddit thread and review page referenced by the engine." },
  { rank: 5, brand: "Budget Boards", reason: "Category page lists price bands and stock status." },
];

export default function SampleReport() {
  const [lang, setLang] = usePersistedLang();
  const zh = lang === "zh";
  const srCopy: Record<LandingLang, { back: string; note: string; cta: string }> = {
    en: { back: "Back to Home", note: "Illustrative example (demo-trail-shop.myshopify.com). Live reports reflect real-time Perplexity/ChatGPT results.", cta: "Check my own store free →" },
    zh: { back: "返回首页", note: "以下为示例店铺报告（demo-trail-shop.myshopify.com）。真实检测将实时拉取 Perplexity/ChatGPT 最新结果。", cta: "免费检测我的店铺 →" },
    ja: { back: "ホームに戻る", note: "これはサンプルレポートです（demo-trail-shop.myshopify.com）。実際の診断では最新のAI検索結果を取得します。", cta: "自社ストアを無料診断 →" },
    de: { back: "Zurück zur Startseite", note: "Beispielbericht (demo-trail-shop.myshopify.com). Live-Checks zeigen echte Perplexity/ChatGPT-Ergebnisse.", cta: "Meinen Shop gratis prüfen →" },
    fr: { back: "Retour à l'accueil", note: "Rapport d'exemple (demo-trail-shop.myshopify.com). Les tests en direct affichent les résultats réels.", cta: "Tester ma boutique →" },
    es: { back: "Volver al inicio", note: "Informe de ejemplo (demo-trail-shop.myshopify.com). Las pruebas en vivo muestran resultados reales.", cta: "Probar mi tienda gratis →" },
  };
  const sc = srCopy[lang];
  return (
    <div className="sr">
      <style>{`
        .sr { min-height: 100vh; background: #fafafa; color: #0f172a; padding: 32px 20px 72px;
          font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        .sr * { box-sizing: border-box; }
        .sr-wrap { max-width: 840px; margin: 0 auto; }
        .sr-top { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;
          margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid #e2e8f0; }
        .sr-brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: #0f172a; font-weight: 800; letter-spacing: -.02em; }
        .sr-mark { width: 32px; height: 32px; border-radius: 9px; background: #5142c5; color: #fff; display: inline-flex; align-items: center; justify-content: center; font-weight: 800; }
        .sr-tag { font-size: 12px; font-weight: 700; color: #5142c5; }
        .sr-note { background: #fff7ed; border: 1px solid #fed7aa; color: #9a3412; border-radius: 10px; padding: 10px 14px; font-size: 12.5px; line-height: 1.5; margin-bottom: 20px; }
        .sr-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px;
          box-shadow: 0 12px 32px rgba(15,23,42,.06); margin-bottom: 24px; }
        .sr-head { display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 14px;
          margin-bottom: 22px; padding-bottom: 18px; border-bottom: 1px solid #f1f5f9; }
        .sr-meta { font-size: 12px; color: #64748b; font-weight: 500; }
        .sr-dom { margin: 6px 0 4px; font-size: 28px; font-weight: 800; letter-spacing: -.03em; }
        .sr-query { font-size: 14px; color: #475569; }
        .sr-pill { padding: 9px 18px; border-radius: 999px; font-weight: 800; font-size: 14px; }
        .sr-pill.ranked { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
        .sr-pill.missed { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
        .sr-sec-title { font-size: 13px; font-weight: 800; margin-bottom: 10px; }
        .sr-rows { display: grid; gap: 8px; }
        .sr-row { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 14px; display: flex; gap: 12px; }
        .sr-rank { background: #0f172a; color: #fff; font-weight: 800; font-size: 12px; padding: 3px 8px; border-radius: 6px; height: fit-content; }
        .sr-gap { padding: 12px 14px; border-radius: 10px; background: #fffbeb; border: 1px solid #fde68a; }
        .sr-gap b { display: block; font-size: 12px; color: #b45309; margin-bottom: 4px; }
        .sr-gap span { font-size: 13px; color: #92400e; line-height: 1.55; }
        .sr-cta { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 26px; text-align: center;
          box-shadow: 0 8px 24px rgba(15,23,42,.04); }
        .sr-cta h2 { margin: 0 0 8px; font-size: 20px; font-weight: 800; }
        .sr-cta p { margin: 0 0 18px; font-size: 14px; color: #475569; line-height: 1.55; }
        .sr-btns { display: flex; justify-content: center; gap: 12px; flex-wrap: wrap; }
        .sr-btn { padding: 11px 22px; border-radius: 10px; background: #5142c5; color: #fff; font-weight: 700; font-size: 14px; text-decoration: none; }
        .sr-btn:hover { background: #4031aa; }
        .sr-btn-ghost { padding: 11px 18px; border-radius: 10px; border: 1px solid #cbd5e1; background: #f8fafc; color: #334155; font-weight: 600; font-size: 13px; text-decoration: none; }
        @media (max-width: 560px) { .sr-card { padding: 20px; } .sr-dom { font-size: 22px; } }
      `}</style>
      <div className="sr-wrap">
        <div className="sr-top">
          <Link to="/" className="sr-brand">
            <span className="sr-mark">R</span>
            RankPulse <span className="sr-tag">AI Visibility Scorecard</span>
          </Link>
          <Link to="/check?utm_source=sample_report&utm_medium=nav" style={{ fontSize: 13, fontWeight: 700, color: "#5142c5", textDecoration: "none" }}>
            Run your free check →
          </Link>
        </div>

        <div className="sr-note">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 8 }}>
            <Link to="/" style={{ fontWeight: 800, color: "#0F172A", textDecoration: "none" }}>
              ← {sc.back}
            </Link>
            <select aria-label="Language" value={lang} onChange={(e) => setLang(e.target.value as LandingLang)} style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #CBD5E1", background: "#FFFFFF", fontWeight: 700, fontSize: 12 }}>
              {(Object.keys(LANG_LABELS) as LandingLang[]).map((k) => (
                <option key={k} value={k}>{LANG_LABELS[k]}</option>
              ))}
            </select>
          </div>
          <div style={{ fontSize: 12, color: "#9A3412" }}>{sc.note}</div>
          <strong>Sample report (illustrative data).</strong> This is an example of the scorecard shared after a free
          RankPulse check. Real reports contain the live engine answer, the exact date and the sources cited.
        </div>

        <div className="sr-card">
          <div className="sr-head">
            <div>
              <div className="sr-meta">Live Observation · Perplexity Sonar · Sample data</div>
              <h1 className="sr-dom">example-store.myshopify.com</h1>
              <div className="sr-query">
                Buyer Query: <strong>&ldquo;best affordable snowboard for beginners&rdquo;</strong>
              </div>
            </div>
            <span className="sr-pill missed">
              {lang === "zh" ? "✕ 未进入前 5 推荐" : lang === "ja" ? "✕ トップ圏外" : lang === "de" ? "✕ Nicht in Top 5" : lang === "fr" ? "✕ Absent du Top 5" : lang === "es" ? "✕ Fuera del Top 5" : "✕ Not Mentioned in Top Results"}
            </span>
          </div>

          <div style={{ marginBottom: 22 }}>
            <div className="sr-sec-title">
              {lang === "zh" ? "当前 AI 推荐的前 5 个品牌" : lang === "ja" ? "現在AIが推薦するトップ5ブランド" : lang === "de" ? "Top 5 empfohlene Marken" : lang === "fr" ? "Top 5 des marques recommandées" : lang === "es" ? "Top 5 marcas recomendadas" : "Top 5 Brands Currently Recommended"}
            </div>
            <div className="sr-rows">
              {competitors.map((b, idx) => {
                const zhReasons = [
                  "商品页清晰标注价格、尺码指南与 FAQ，被 AI 回答直接引用。",
                  "对比测评文章在纯 HTML 中写明了价格区间与配送时效。",
                  "具备结构化 Product + Offer 标记与可见的买家 FAQ。",
                  "AI 引擎引用了 Reddit 讨论帖与第三方评测页面。",
                  "分类页直接列出了价格区间与库存状态。",
                ];
                return (
                  <div className="sr-row" key={b.rank}>
                    <span className="sr-rank">#{b.rank}</span>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{b.brand}</div>
                      <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>{lang === "zh" ? zhReasons[idx] : b.reason}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div style={{ marginBottom: 22 }}>
            <div className="sr-sec-title">
              {lang === "zh" ? "Price Guard：检测 → 修复 → 复测（示例）" : lang === "ja" ? "Price Guard：検知 → 修正 → 再検証" : lang === "de" ? "Price Guard: Prüfen → Beheben → Verifizieren" : lang === "fr" ? "Price Guard : Détecter → Corriger → Revérifier" : lang === "es" ? "Price Guard: Detectar → Corregir → Reverificar" : "Price Guard: Detect → Fix → Re-audit (Sample)"}
            </div>
            <div className="sr-rows">
              <div className="sr-row">
                <span className="sr-rank" style={{ background: "#fee2e2", color: "#b91c1c" }}>1</span>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {lang === "zh" ? "检测：AI 报价 $89.00 USD（Shopify 实价 $79.00 USD）" : lang === "ja" ? "検知：AI提示 $89.00 USD（Shopify実価格 $79.00 USD）" : lang === "de" ? "Erkannt: KI nennt $89.00 USD (Shop: $79.00 USD)" : lang === "fr" ? "Détecté : l'IA cite $89.00 USD (Boutique : $79.00 USD)" : lang === "es" ? "Detectado: la IA cita $89.00 USD (Tienda: $79.00 USD)" : "Detect: AI quoted $89.00 USD (Shopify catalog: $79.00 USD)"}
                  </div>
                  <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                    {lang === "zh" ? "盲测抓出 AI 引用过期第三方指南导致的 $10 错价。" : lang === "ja" ? "古い外部記事由来の$10価格ズレを検知。" : lang === "de" ? "$10 Abweichung durch veralteten Drittanbieter-Blog erkannt." : lang === "fr" ? "Écart de $10 détecté depuis un ancien guide externe." : lang === "es" ? "Diferencia de $10 detectada desde una guía antigua." : "Blind Perplexity check caught a stale $10 price mismatch from an outdated third-party guide."}
                  </div>
                </div>
              </div>
              <div className="sr-row">
                <span className="sr-rank" style={{ background: "#e0e7ff", color: "#3730a3" }}>2</span>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {lang === "zh" ? "修复：同步已校验的 Product + Offer JSON-LD (`$app:geo`)" : lang === "ja" ? "修正：検証済み Product + Offer JSON-LD を同期" : lang === "de" ? "Behebung: Product + Offer JSON-LD synchronisiert" : lang === "fr" ? "Correction : Product + Offer JSON-LD synchronisé" : lang === "es" ? "Solución: Product + Offer JSON-LD sincronizado" : "Fix: Synced verified Product + Offer JSON-LD (`$app:geo`)"}
                  </div>
                  <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                    {lang === "zh" ? "更新店面结构化数据，写入精确变体价格、ISO 币种与有货状态。" : lang === "ja" ? "正確なバリアント価格、通貨、在庫状況を更新。" : lang === "de" ? "Storefront-Daten mit exaktem Variantenpreis und Währung aktualisiert." : lang === "fr" ? "Données structurées mises à jour avec prix et devise exacts." : lang === "es" ? "Datos estructurados actualizados con precio y moneda exactos." : "Updated storefront structured data with exact variant price, ISO currency, and InStock availability."}
                  </div>
                </div>
              </div>
              <div className="sr-row">
                <span className="sr-rank" style={{ background: "#dcfce7", color: "#15803d" }}>3</span>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {lang === "zh" ? "复测：PASS — 已验证恢复 $79.00 USD" : lang === "ja" ? "再検証：PASS — $79.00 USD を確認" : lang === "de" ? "Re-Audit: PASS — $79.00 USD verifiziert" : lang === "fr" ? "Re-audit : PASS — $79.00 USD vérifié" : lang === "es" ? "Revisión: PASS — $79.00 USD verificado" : "Re-audit: PASS — $79.00 USD verified"}
                  </div>
                  <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                    {lang === "zh" ? "同引擎复测确认 AI 报价已与 Shopify 一致，告警关闭。" : lang === "ja" ? "同一エンジンでの再検証で一致を確認しアラートを終了。" : lang === "de" ? "Erneute Prüfung bestätigt Live-Übereinstimmung mit Shopify." : lang === "fr" ? "La revérification confirme l'alignement avec Shopify." : lang === "es" ? "La revisión confirma la coincidencia con Shopify." : "Same-engine re-audit confirmed the live AI quote matches Shopify, closing the alert."}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="sr-gap">
            <b>
              {lang === "zh" ? "待修复的关键信号缺失" : lang === "ja" ? "修正すべき重要シグナル" : lang === "de" ? "Wichtige Signal-Lücke" : lang === "fr" ? "Lacune clé à corriger" : lang === "es" ? "Brecha clave a corregir" : "Key Signal Gap to Fix"}
            </b>
            <span>
              {lang === "zh"
                ? "商品页仅在执行 JavaScript 后才渲染价格和库存，且缺少 Product / Offer JSON-LD 与买家 FAQ。AI 回答优先引用了在纯 HTML 中公开价格、配送时效与评价数据的商家。"
                : lang === "ja"
                  ? "商品ページがJS実行後にしか価格・在庫を表示せず、Product/Offer JSON-LDやFAQが不足しています。"
                  : lang === "de"
                    ? "Produktseiten rendern Preise erst nach JavaScript und es fehlen Product / Offer JSON-LD sowie FAQs."
                    : lang === "fr"
                      ? "Les fiches produits affichent prix et stock après JS et manquent de JSON-LD Product / Offer et FAQ."
                      : lang === "es"
                        ? "Las páginas muestran precio y stock tras JS y carecen de JSON-LD Product / Offer y FAQs."
                        : "Product pages render price and availability only after JavaScript, and lack Product / Offer JSON-LD and buyer FAQs. The AI answer cites retailers that expose price, shipping time and review data in plain HTML."}
            </span>
          </div>
        </div>

        <div className="sr-cta">
          <h2>
            {lang === "zh" ? "AI 推荐的是你的 Shopify 店铺，还是你的竞品？" : lang === "ja" ? "AIが推薦しているのは自社ストアですか？競合ですか？" : lang === "de" ? "Empfiehlt KI Ihren Shopify-Shop — oder die Konkurrenz?" : lang === "fr" ? "L'IA recommande-t-elle votre boutique ou vos concurrents ?" : lang === "es" ? "¿La IA recomienda tu tienda Shopify o a tu competencia?" : "Does AI recommend your Shopify store — or your competitors?"}
          </h2>
          <p>
            {lang === "zh"
              ? "15 秒免费检测你的店铺：robots.txt、No-JS 价格标记、JSON-LD、实时排名与抢占位置的竞品。无需登录。"
              : lang === "ja"
                ? "15秒で無料診断：robots.txt、No-JS価格、JSON-LD、AI順位と競合状況を確認。ログイン不要。"
                : lang === "de"
                  ? "15-Sekunden-Gratis-Audit: robots.txt, No-JS-Preise, JSON-LD und Live-Ranking. Ohne Login."
                  : lang === "fr"
                    ? "Audit gratuit en 15 secondes : robots.txt, prix sans JS, JSON-LD et classement en direct. Sans connexion."
                    : lang === "es"
                      ? "Auditoría gratuita en 15s: robots.txt, precios sin JS, JSON-LD y ranking en vivo. Sin registro."
                      : "Run the same free 15-second live audit for your store: robots.txt, no-JS price markup, JSON-LD, your live position and the brands recommended instead. No login required."}
          </p>
          <div className="sr-btns">
            <Link to="/check?utm_source=sample_report&utm_medium=cta&utm_campaign=free_audit" className="sr-btn">
              {sc.cta}
            </Link>
            <Link to="/" className="sr-btn-ghost">{sc.back}</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export const headers = () => publicPageHeaders({ "Cache-Control": "public, max-age=3600" });
