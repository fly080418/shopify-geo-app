import { DEFAULT_SITE_URL, publicSiteUrl } from "../services/site-url";
import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Link, useLoaderData } from "@remix-run/react";
import prisma from "../db.server";
import { publicPageHeaders } from "../services/security-headers.server";
import { logError } from "../services/logger.server";
import { TtlCache } from "../services/ttl-cache.server";


export const meta: MetaFunction<typeof loader> = ({ data }) => {
  const SITE_URL = data?.origin ?? DEFAULT_SITE_URL;
  const title = "AI Price Error Index �?Shopify Price & Currency Errors in AI Answers | RankPulse";
  const desc =
    "Live anonymized statistics from RankPulse Price Error Guard: how often AI shopping answers quote a wrong price or currency versus the Shopify catalog, which engines, and how many alerts were fixed after re-audit.";
  const image = `${SITE_URL}/og-image`;
  return [
    { title },
    { name: "description", content: desc },
    { tagName: "link", rel: "canonical", href: `${SITE_URL}/ai-price-error-index` },
    { property: "og:title", content: title },
    { property: "og:description", content: desc },
    { property: "og:type", content: "article" },
    { property: "og:url", content: `${SITE_URL}/ai-price-error-index` },
    { property: "og:image", content: image },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: desc },
    { name: "twitter:image", content: image },
  ];
};

type IndexStats = {
  total: number;
  fixed: number;
  stores: number;
  engines: Array<{ name: string; count: number }>;
  errorTypes: Array<{ name: string; count: number }>;
  updatedAt: string;
};

const indexCache = new TtlCache<IndexStats>(1);
const INDEX_CACHE_TTL_MS = 5 * 60 * 1000;

export const loader = async (_args: LoaderFunctionArgs) => {
  const cached = indexCache.get("index");
  if (cached) return json({ origin: publicSiteUrl(), stats: cached });
  let stats: IndexStats = {
    total: 0,
    fixed: 0,
    stores: 0,
    engines: [],
    errorTypes: [],
    updatedAt: new Date().toISOString(),
  };
  let ok = false;
  try {
    const [total, fixed, shopGroups, engineGroups, typeGroups] = await Promise.all([
      prisma.hallucinationAlert.count(),
      prisma.hallucinationAlert.count({ where: { fixed: true } }),
      prisma.hallucinationAlert.groupBy({ by: ["shop"], _count: { id: true } }),
      prisma.hallucinationAlert.groupBy({ by: ["engine"], _count: { id: true } }),
      prisma.hallucinationAlert.groupBy({ by: ["errorType"], _count: { id: true } }),
    ]);
    const toRows = <T extends { _count: { id: number } }>(rows: T[], key: keyof T) =>
      rows
        .map((r) => ({ name: String(r[key] || "unknown"), count: r._count.id }))
        .sort((a, b) => b.count - a.count);
    stats = {
      total,
      fixed,
      stores: shopGroups.length,
      engines: toRows(engineGroups, "engine").slice(0, 8),
      errorTypes: toRows(typeGroups, "errorType").slice(0, 8),
      updatedAt: new Date().toISOString(),
    };
    ok = true;
  } catch (err) {
    // Keep the page indexable with an empty baseline if the table is not reachable.
    logError("price_index.load", err);
  }
  if (ok) indexCache.set("index", stats, INDEX_CACHE_TTL_MS);
  return json({ origin: publicSiteUrl(), stats });
};

export const headers = () => publicPageHeaders({ "Cache-Control": "public, max-age=300, stale-while-revalidate=600" });

export default function AiPriceErrorIndex() {
  const { stats } = useLoaderData<typeof loader>();
  const open = Math.max(0, stats.total - stats.fixed);
  const fixedPct = stats.total > 0 ? Math.round((stats.fixed / stats.total) * 100) : 0;
  const engineLabel = (e: string) => e.charAt(0).toUpperCase() + e.slice(1);
  const typeLabel = (t: string) => t.replace(/_/g, " ");

  return (
    <div className="ix">
      <style>{`
        .ix { min-height: 100vh; background: #fafafa; color: #1f2138; padding: 32px 20px 72px;
          font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        .ix * { box-sizing: border-box; }
        .ix-wrap { max-width: 920px; margin: 0 auto; }
        .ix-top { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;
          margin-bottom: 20px; padding-bottom: 16px; border-bottom: 1px solid #e2e8f0; }
        .ix-brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: #1f2138; font-weight: 800; letter-spacing: -.02em; }
        .ix-mark { width: 32px; height: 32px; border-radius: 9px; background: #5142c5; color: #fff; display: inline-flex; align-items: center; justify-content: center; font-weight: 800; }
        .ix-link { font-size: 13px; font-weight: 700; color: #5142c5; text-decoration: none; }
        .ix-hero { background: radial-gradient(ellipse at 90% 120%, #6757ce, transparent 60%), linear-gradient(115deg, #191834, #352b79);
          color: #fff; border-radius: 20px; padding: 40px 36px; margin-bottom: 20px; }
        .ix-kicker { font-size: 11px; font-weight: 600; letter-spacing: .13em; text-transform: uppercase; color: #c6c2fa; }
        .ix-hero h1 { margin: 12px 0 10px; font-size: clamp(26px, 3.6vw, 38px); line-height: 1.15; letter-spacing: -.03em; font-weight: 700; }
        .ix-hero p { margin: 0; max-width: 640px; font-size: 14px; line-height: 1.65; color: #e2e1f7; }
        .ix-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 20px; }
        .ix-kpi { background: #fff; border: 1px solid #e6e7f0; border-radius: 16px; padding: 20px; }
        .ix-kpi small { display: block; font-size: 11px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: #64748b; margin-bottom: 6px; }
        .ix-kpi strong { font-size: 32px; font-weight: 700; letter-spacing: -.03em; color: #1f2138; }
        .ix-kpi span { display: block; font-size: 12px; color: #64748b; margin-top: 4px; }
        .ix-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-bottom: 20px; }
        .ix-card { background: #fff; border: 1px solid #e6e7f0; border-radius: 16px; padding: 22px; }
        .ix-card h2 { margin: 0 0 14px; font-size: 16px; font-weight: 700; }
        .ix-bar-row { display: flex; align-items: center; gap: 10px; font-size: 13px; padding: 8px 0; border-top: 1px solid #f1f2f8; }
        .ix-bar-row:first-of-type { border-top: 0; }
        .ix-bar-row .name { flex: 1 1 auto; color: #3a3f58; }
        .ix-bar-row .bar { flex: 2 1 120px; height: 8px; background: #f0eff7; border-radius: 999px; overflow: hidden; }
        .ix-bar-row .bar i { display: block; height: 100%; background: #5142c5; border-radius: 999px; }
        .ix-bar-row b { min-width: 34px; text-align: right; font-weight: 600; }
        .ix-method { background: #fff; border: 1px solid #e6e7f0; border-radius: 16px; padding: 22px; font-size: 13px; color: #4a5068; line-height: 1.7; margin-bottom: 20px; }
        .ix-method h2 { margin: 0 0 8px; font-size: 16px; color: #1f2138; }
        .ix-method code { background: #f4f2ff; border-radius: 5px; padding: 1px 5px; font-size: 12px; color: #4031aa; }
        .ix-cta { background: #f4f2ff; border: 1px solid #dedaf8; border-radius: 18px; padding: 24px 28px;
          display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 16px; }
        .ix-cta p { margin: 0; font-size: 14px; font-weight: 500; color: #33305c; max-width: 520px; line-height: 1.55; }
        .ix-btn { display: inline-flex; padding: 11px 20px; border-radius: 10px; background: #5142c5; color: #fff; font-weight: 700; font-size: 13px; text-decoration: none; }
        .ix-btn:hover { background: #4031aa; }
        .ix-foot { margin-top: 36px; font-size: 12px; color: #64748b; }
        @media (max-width: 760px) { .ix-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } .ix-grid { grid-template-columns: minmax(0, 1fr); } .ix-hero { padding: 30px 22px; } }
      `}</style>

      <div className="ix-wrap">
        <div className="ix-top">
          <Link to="/" className="ix-brand">
            <span className="ix-mark">R</span>
            RankPulse
          </Link>
          <Link to="/check?utm_source=price_error_index&utm_medium=nav" className="ix-link">
            Run a free AI audit �?
          </Link>
        </div>

        <header className="ix-hero">
          <div className="ix-kicker">Price Error Guard · Anonymized aggregate</div>
          <h1>AI Price Error Index</h1>
          <p>
            AI shopping answers sometimes quote a price or currency that does not match the live Shopify catalog. This
            page aggregates anonymized price and currency discrepancies logged by RankPulse checks, plus how many were
            closed after a verified re-audit.
          </p>
        </header>

        <div className="ix-kpis">
          <div className="ix-kpi">
            <small>Logged alerts</small>
            <strong>{stats.total.toLocaleString("en-US")}</strong>
            <span>price or currency discrepancies</span>
          </div>
          <div className="ix-kpi">
            <small>Stores covered</small>
            <strong>{stats.stores.toLocaleString("en-US")}</strong>
            <span>anonymous Shopify shops</span>
          </div>
          <div className="ix-kpi">
            <small>Open alerts</small>
            <strong>{open.toLocaleString("en-US")}</strong>
            <span>awaiting re-audit</span>
          </div>
          <div className="ix-kpi">
            <small>Closed after re-audit</small>
            <strong>{stats.fixed.toLocaleString("en-US")}</strong>
            <span>{stats.total > 0 ? `${fixedPct}% of logged alerts` : "no alerts yet"}</span>
          </div>
        </div>

        <div className="ix-grid">
          <section className="ix-card">
            <h2>Alerts by AI engine</h2>
            {stats.engines.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>No alerts logged yet �?the baseline is still collecting.</p>
            ) : (
              stats.engines.map((e) => (
                <div className="ix-bar-row" key={e.name}>
                  <span className="name">{engineLabel(e.name)}</span>
                  <span className="bar"><i style={{ width: `${Math.max(4, Math.round((e.count / Math.max(1, stats.engines[0].count)) * 100))}%` }} /></span>
                  <b>{e.count}</b>
                </div>
              ))
            )}
          </section>
          <section className="ix-card">
            <h2>Alerts by discrepancy type</h2>
            {stats.errorTypes.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>No alerts logged yet.</p>
            ) : (
              stats.errorTypes.map((t) => (
                <div className="ix-bar-row" key={t.name}>
                  <span className="name">{typeLabel(t.name)}</span>
                  <span className="bar"><i style={{ width: `${Math.max(4, Math.round((t.count / Math.max(1, stats.errorTypes[0].count)) * 100))}%` }} /></span>
                  <b>{t.count}</b>
                </div>
              ))
            )}
          </section>
        </div>

        <section className="ix-method">
          <h2>Methodology &amp; limits</h2>
          <p>
            Every alert is created when a blind live AI answer quotes a numeric price or currency that differs from the
            verified Shopify price for the chosen product and market. Alerts are stored as <code>HallucinationAlert</code>{" "}
            records with the raw answer and cited sources. Figures on this page are a live count of anonymized,
            aggregated events inside RankPulse �?<strong>not</strong> a statistically representative sample of all
            Shopify stores or all AI answers. Counts include duplicate checks of the same product over time, and result
            volumes vary by engine availability and merchant opt-in.
          </p>
          <p style={{ margin: "8px 0 0" }}>
            Updated {stats.updatedAt.slice(0, 16).replace("T", " ")} UTC.
          </p>
        </section>

        <div className="ix-cta">
          <p>
            Want to know whether AI answers quote your prices correctly? Run a free storefront audit on one product
            question, then install RankPulse to monitor the catalog.
          </p>
          <Link to="/check?utm_source=price_error_index&utm_medium=cta&utm_campaign=free_audit" className="ix-btn">
            Run a free AI audit �?
          </Link>
        </div>

        <div className="ix-foot">
          <Link to="/">RankPulse home</Link> · <Link to="/sample-report">Sample scorecard</Link> ·{" "}
          <Link to="/privacy">Privacy policy</Link>
        </div>
      </div>
    </div>
  );
}
