import { useState } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Link, useLoaderData } from "@remix-run/react";
import prisma from "../db.server";

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  if (!data || !data.found) {
    return [{ title: "AI Visibility Scorecard Not Found | RankPulse" }];
  }
  const { report } = data;
  const posText = report.rank ? `Position #${report.rank}` : "Not Mentioned";
  const title = `${report.storeDomain} AI Visibility Scorecard (${posText}) | RankPulse`;
  const desc = `Live Perplexity observation for "${report.keyword}": ${report.storeDomain} — ${posText}. Check your Shopify store free.`;
  let origin = "https://rankpulse-geo-585472031705.europe-west1.run.app";
  try {
    origin = new URL(data.shareUrl).origin;
  } catch {
    // keep default
  }
  const ogImage = `${origin}/og-image?domain=${encodeURIComponent(report.storeDomain)}&rank=${report.rank ?? ""}`;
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

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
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

  return json({
    found: true as const,
    shareUrl: request.url,
    report: {
      id: row.id,
      storeDomain: row.storeDomain,
      keyword: row.keyword,
      rank: row.rank,
      engineLabel: row.engineLabel,
      summary: row.summary,
      top3,
      citations,
      gapPreview: row.gapPreview,
      createdAt: row.createdAt.toISOString(),
    },
  });
};

export default function PublicShareableReport() {
  const data = useLoaderData<typeof loader>();
  const [copied, setCopied] = useState(false);

  if (!data.found) {
    return (
      <div style={{ fontFamily: "system-ui, sans-serif", minHeight: "100vh", background: "#0f172a", color: "#f8fafc", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <div style={{ textAlign: "center", maxWidth: 460 }}>
          <h1 style={{ fontSize: 28, marginBottom: 10 }}>Scorecard Not Found</h1>
          <p style={{ color: "#94a3b8", fontSize: 14, marginBottom: 20 }}>
            This AI visibility report link may have expired or does not exist.
          </p>
          <Link
            to="/check"
            style={{ padding: "10px 20px", borderRadius: 10, background: "linear-gradient(135deg, #6366f1, #0ea5e9)", color: "#fff", textDecoration: "none", fontWeight: 700 }}
          >
            Run a Free Live Check →
          </Link>
        </div>
      </div>
    );
  }

  const { report, shareUrl } = data;
  const tweetText = encodeURIComponent(
    `Just ran a live Perplexity AI visibility check for ${report.storeDomain} on "${report.keyword}" — ${
      report.rank ? `Position #${report.rank}` : "not mentioned in Top AI results"
    }. Check your Shopify store free:`
  );

  const handleCopy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard && shareUrl) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    }
  };

  return (
    <div
      style={{
        fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
        background: "linear-gradient(180deg, #0f172a 0%, #1e1b4b 50%, #0f172a 100%)",
        minHeight: "100vh",
        color: "#f8fafc",
        padding: "36px 20px 72px",
      }}
    >
      <div style={{ maxWidth: 820, margin: "0 auto" }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 28 }}>
          <Link to="/check" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", color: "#f8fafc" }}>
            <span style={{ display: "inline-flex", width: 32, height: 32, borderRadius: 8, background: "linear-gradient(135deg, #6366f1, #22d3ee)", alignItems: "center", justifyContent: "center", fontWeight: 900 }}>
              R
            </span>
            <span style={{ fontWeight: 800, fontSize: 17 }}>
              RankPulse <span style={{ color: "#38bdf8", fontSize: 12, fontWeight: 600 }}>AI Visibility Scorecard</span>
            </span>
          </Link>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={handleCopy}
              style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.35)", background: "rgba(30,41,59,0.8)", color: "#e2e8f0", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              {copied ? "✓ Copied!" : "🔗 Copy Link"}
            </button>
            <a
              href={`https://twitter.com/intent/tweet?text=${tweetText}&url=${encodeURIComponent(shareUrl)}`}
              target="_blank"
              rel="noreferrer"
              style={{ padding: "7px 12px", borderRadius: 8, background: "#0ea5e9", color: "#0f172a", fontSize: 12, fontWeight: 800, textDecoration: "none" }}
            >
              𝕏 X
            </a>
            <a
              href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`}
              target="_blank"
              rel="noreferrer"
              style={{ padding: "7px 12px", borderRadius: 8, background: "#0a66c2", color: "#fff", fontSize: 12, fontWeight: 800, textDecoration: "none" }}
            >
              in LinkedIn
            </a>
            <a
              href={`https://www.reddit.com/submit?url=${encodeURIComponent(shareUrl)}&title=${tweetText}`}
              target="_blank"
              rel="noreferrer"
              style={{ padding: "7px 12px", borderRadius: 8, background: "#ff4500", color: "#fff", fontSize: 12, fontWeight: 800, textDecoration: "none" }}
            >
              r/ Reddit
            </a>
          </div>
        </div>

        {/* Main Scorecard */}
        <div style={{ background: "rgba(15, 23, 42, 0.92)", border: "1px solid rgba(99, 102, 241, 0.45)", borderRadius: 18, padding: 28, boxShadow: "0 20px 50px rgba(0,0,0,0.4)", marginBottom: 24 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 14, marginBottom: 22 }}>
            <div>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>
                Live Observation · {report.engineLabel} · {report.createdAt.slice(0, 16).replace("T", " ")} UTC
              </div>
              <h1 style={{ margin: "6px 0 4px", fontSize: 26, fontWeight: 900 }}>{report.storeDomain}</h1>
              <div style={{ fontSize: 14, color: "#cbd5e1" }}>
                Buyer Query: <strong>&ldquo;{report.keyword}&rdquo;</strong>
              </div>
            </div>
            <div
              style={{
                padding: "10px 18px",
                borderRadius: 12,
                fontWeight: 900,
                fontSize: 16,
                background: report.rank ? "rgba(16, 185, 129, 0.18)" : "rgba(239, 68, 68, 0.18)",
                color: report.rank ? "#6ee7b7" : "#fca5a5",
                border: report.rank ? "1px solid rgba(16, 185, 129, 0.45)" : "1px solid rgba(239, 68, 68, 0.45)",
              }}
            >
              {report.rank ? `Position #${report.rank} in Live Answer` : "Not Mentioned in Top Results"}
            </div>
          </div>

          {/* Top 3 Competitors */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#cbd5e1", marginBottom: 10 }}>
              Top 5 Brands Currently Recommended:
            </div>
            <div style={{ display: "grid", gap: 10 }}>
              {report.top3.map((b) => (
                <div key={b.rank} style={{ background: "rgba(30, 41, 59, 0.75)", border: "1px solid rgba(148, 163, 184, 0.18)", borderRadius: 10, padding: "10px 14px", display: "flex", gap: 12 }}>
                  <span style={{ background: "#312e81", color: "#c7d2fe", fontWeight: 800, fontSize: 12, padding: "3px 8px", borderRadius: 6, height: "fit-content" }}>
                    #{b.rank}
                  </span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{b.brand}</div>
                    <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>{b.reason}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Evidence & Citations */}
          {(report.summary || report.citations.length > 0) && (
            <div style={{ marginBottom: 20, padding: "14px 16px", borderRadius: 10, background: "rgba(30, 41, 59, 0.65)", border: "1px solid rgba(148, 163, 184, 0.2)" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#93c5fd", marginBottom: 6 }}>
                Verifiable Live Observation &amp; Cited Sources:
              </div>
              {report.summary && (
                <div style={{ fontSize: 13, color: "#e2e8f0", lineHeight: 1.6, marginBottom: report.citations.length > 0 ? 10 : 0 }}>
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
                    return (
                      <a key={idx} href={url} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: "#7dd3fc", background: "rgba(14,165,233,0.14)", border: "1px solid rgba(14,165,233,0.3)", borderRadius: 6, padding: "3px 8px", textDecoration: "none" }}>
                        {host} ↗
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {report.gapPreview && (
            <div style={{ padding: "12px 14px", borderRadius: 10, background: "rgba(245, 158, 11, 0.1)", border: "1px solid rgba(245, 158, 11, 0.3)" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#fcd34d", marginBottom: 4 }}>
                Model-Inferred Signal Gap (based on live answer, not a direct store crawl):
              </div>
              <div style={{ fontSize: 13, color: "#fde68a" }}>{report.gapPreview}</div>
            </div>
          )}
        </div>

        {/* Conversion CTA */}
        <div style={{ background: "linear-gradient(135deg, rgba(99, 102, 241, 0.22), rgba(14, 165, 233, 0.18))", border: "1px solid rgba(99, 102, 241, 0.5)", borderRadius: 16, padding: 24, textAlign: "center" }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 800 }}>
            Want to check your own Shopify store in 10 seconds?
          </h2>
          <p style={{ margin: "0 0 18px", fontSize: 14, color: "#cbd5e1" }}>
            Run a free live Perplexity check or install RankPulse to continuously guard your Shopify prices &amp; JSON-LD.
          </p>
          <div style={{ display: "flex", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
            <Link
              to="/check"
              style={{ padding: "11px 22px", borderRadius: 10, background: "linear-gradient(135deg, #6366f1, #0ea5e9)", color: "#fff", fontWeight: 800, fontSize: 14, textDecoration: "none" }}
            >
              Check My Store Free →
            </Link>
            <Link
              to="/privacy"
              style={{ padding: "11px 18px", borderRadius: 10, border: "1px solid rgba(148,163,184,0.35)", color: "#e2e8f0", fontWeight: 600, fontSize: 13, textDecoration: "none" }}
            >
              Privacy Policy
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
