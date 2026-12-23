import type { HeadersFunction, MetaFunction } from "@remix-run/node";
import { Link } from "@remix-run/react";
import { DEFAULT_SITE_URL } from "../services/site-url";
import { publicPageHeaders } from "../services/security-headers.server";

const APP_STORE_URL = "https://apps.shopify.com/ai-search-optimizer-geo?utm_source=pricing&utm_medium=cta";

export const meta: MetaFunction = () => {
  const canonical = `${DEFAULT_SITE_URL}/pricing`;
  const title = "Pricing — RankPulse AI SEO & Price Guard for Shopify";
  const desc =
    "Transparent pricing for RankPulse: Free plan ($0/mo), Starter ($19/mo), Growth ($49/mo), and Scale ($99/mo). Start with a free 15-second AI check without installing.";
  return [
    { title },
    { name: "description", content: desc },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:title", content: title },
    { property: "og:description", content: desc },
    { property: "og:type", content: "website" },
    { property: "og:url", content: canonical },
    { property: "og:image", content: `${DEFAULT_SITE_URL}/og-image` },
  ];
};

const PLANS = [
  {
    name: "Free",
    price: "$0",
    period: "/month",
    badge: "Start free",
    desc: "Run initial AI visibility & price checks and publish baseline storefront schema.",
    features: [
      "Free 15-second live AI price & rank checks",
      "robots.txt & No-JS price readability audit",
      "Baseline Product + Offer JSON-LD check",
      "No credit card required",
    ],
    cta: "Run Free Check →",
    to: "/check?utm_source=pricing&utm_medium=free",
    highlight: false,
  },
  {
    name: "Starter",
    price: "$19",
    period: "/month",
    badge: "Solo stores",
    desc: "For growing Shopify stores fixing variant-level JSON-LD and AI price drift.",
    features: [
      "1-click verified Product + Offer + FAQPage JSON-LD",
      "Weekly ChatGPT & Perplexity price monitoring",
      "Variant-level price & stock sync",
      "Storefront /llms.txt & policy fact alignment",
    ],
    cta: "Install on Shopify App Store ↗",
    href: APP_STORE_URL,
    highlight: false,
  },
  {
    name: "Growth",
    price: "$49",
    period: "/month",
    badge: "Most popular",
    desc: "For active brands tracking competitor citations and multi-SKU price accuracy.",
    features: [
      "Everything in Starter",
      "Daily AI price drift alerts & re-check verification",
      "Competitor citation & buyer-query tracking",
      "Priority schema & FAQ coverage recommendations",
    ],
    cta: "Install on Shopify App Store ↗",
    href: APP_STORE_URL,
    highlight: true,
  },
  {
    name: "Scale",
    price: "$99",
    period: "/month",
    badge: "High-SKU & Agencies",
    desc: "For large catalogs and Shopify Plus / agency teams managing multiple priorities.",
    features: [
      "Everything in Growth",
      "High-volume SKU catalog monitoring",
      "Multi-engine citation & source tracing",
      "Dedicated onboarding & schema review",
    ],
    cta: "Install on Shopify App Store ↗",
    href: APP_STORE_URL,
    highlight: false,
  },
];

export default function PricingPage() {
  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#EDF1F3",
        color: "#0F172A",
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        padding: "32px 20px 64px",
      }}
    >
      <div style={{ maxWidth: 1120, margin: "0 auto" }}>
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 40,
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <Link to="/" style={{ fontWeight: 800, fontSize: 18, color: "#0F172A", textDecoration: "none" }}>
            ← RankPulse
          </Link>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <Link to="/sample-report" style={{ fontSize: 14, color: "#475569", textDecoration: "none", fontWeight: 600 }}>
              Sample report
            </Link>
            <Link
              to="/check?utm_source=pricing"
              style={{
                padding: "9px 16px",
                borderRadius: 8,
                background: "#0F172A",
                color: "#FFFFFF",
                fontSize: 13,
                fontWeight: 700,
                textDecoration: "none",
              }}
            >
              Free 15s check →
            </Link>
          </div>
        </header>

        <div style={{ maxWidth: 680, marginBottom: 36 }}>
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#BA5B2D",
              marginBottom: 8,
            }}
          >
            PRICING · SHOPIFY APP STORE
          </div>
          <h1 style={{ fontSize: 36, fontWeight: 850, margin: "0 0 12px", lineHeight: 1.15 }}>
            Simple pricing. Test free before you install.
          </h1>
          <p style={{ fontSize: 16, color: "#475569", margin: 0, lineHeight: 1.6 }}>
            Run a free 15-second live AI check on your store first. Install on the Shopify App Store when you are ready
            to automate JSON-LD and monitor AI price drift.
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: 18,
            alignItems: "stretch",
          }}
        >
          {PLANS.map((plan) => (
            <div
              key={plan.name}
              style={{
                background: plan.highlight ? "#FFF8F3" : "#F9FAFB",
                border: plan.highlight ? "1.5px solid #BA5B2D" : "1px solid #D4DCE1",
                borderRadius: 16,
                padding: 24,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
              }}
            >
              <div>
                <div
                  style={{
                    display: "inline-block",
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "4px 10px",
                    borderRadius: 999,
                    background: plan.highlight ? "#F4E5DB" : "#E2E8F0",
                    color: plan.highlight ? "#9C431D" : "#334155",
                    marginBottom: 12,
                  }}
                >
                  {plan.badge}
                </div>
                <h2 style={{ fontSize: 20, fontWeight: 800, margin: "0 0 6px" }}>{plan.name}</h2>
                <div style={{ display: "flex", alignItems: "baseline", gap: 4, marginBottom: 10 }}>
                  <span style={{ fontSize: 32, fontWeight: 850 }}>{plan.price}</span>
                  <span style={{ fontSize: 13, color: "#64748B" }}>{plan.period}</span>
                </div>
                <p style={{ fontSize: 13, color: "#475569", margin: "0 0 16px", lineHeight: 1.5 }}>{plan.desc}</p>
                <ul style={{ margin: "0 0 20px", paddingLeft: 18, fontSize: 13, color: "#334155", lineHeight: 1.7 }}>
                  {plan.features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
              {plan.to ? (
                <Link
                  to={plan.to}
                  style={{
                    display: "block",
                    textAlign: "center",
                    padding: "11px 16px",
                    borderRadius: 10,
                    background: "#0F172A",
                    color: "#FFFFFF",
                    fontWeight: 700,
                    fontSize: 13,
                    textDecoration: "none",
                  }}
                >
                  {plan.cta}
                </Link>
              ) : (
                <a
                  href={plan.href}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: "block",
                    textAlign: "center",
                    padding: "11px 16px",
                    borderRadius: 10,
                    background: plan.highlight ? "#BA5B2D" : "#0F172A",
                    color: "#FFFFFF",
                    fontWeight: 700,
                    fontSize: 13,
                    textDecoration: "none",
                  }}
                >
                  {plan.cta}
                </a>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export const headers: HeadersFunction = () => publicPageHeaders({ "Cache-Control": "public, max-age=300" });
