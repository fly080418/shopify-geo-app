import { useState } from "react";
import { freeTools } from "../services/free-tools";
import { DEFAULT_SITE_URL, siteUrl } from "../services/site-url";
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
  return { origin: siteUrl(), listing: listingUrl(process.env.SHOPIFY_APP_STORE_URL) };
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
  const { listing, origin } = useLoaderData<typeof loader>();
  const steps = [
    {
      n: "01",
      title: "Run a free check",
      body: "See what Perplexity or ChatGPT Search says about your store for a real buyer question, who gets recommended instead of you, and whether AI crawlers can read your product pages.",
    },
    {
      n: "02",
      title: "Find the gaps AI can't read",
      body: "Check robots.txt, no-JS price markup, JSON-LD, FAQ coverage and missing product fields. Every gap comes with a concrete fix, not just a score.",
    },
    {
      n: "03",
      title: "Fix once, verify again",
      body: "Inside Shopify, publish verified Product + Offer + FAQPage JSON-LD in one click, then re-run the same check to confirm the AI answer changed.",
    },
  ];

  const features = [
    { name: "Check a price", path: "/check?mode=price&utm_source=landing", detail: "Compare an AI quote with your product’s USD price.",
      icon: "M3 4h10l8 8-9 9-9-9Z M8 8h.01" },
    { name: "Check your ranking", path: "/check?mode=rank&utm_source=landing", detail: "See which brands appear for a buyer’s question.",
      icon: "M4 20v-6h4v6m2 0V4h4v16m2 0V9h4v11M2 20h20" },
    { name: "Explore the evidence", path: "/sample-report", detail: "Open a sample report with citations and fixes.",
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
            <a href="#free-tools">Free tools</a>
            <Link to="/sample-report">Sample report</Link>
            <Link to="/ai-price-error-index">Price index</Link>
            <Link to="/check?utm_source=landing" className="launch-link">Free check →</Link>
          </nav>
        </header>
        <section className="signal-hero">
          <svg className="signal-field" viewBox="0 0 1000 500" preserveAspectRatio="none" aria-hidden="true">
            {Array.from({ length: 38 }, (_, i) => <path key={i}
              d={"M-30 " + (520 + i * 3) + " C445 " + (490 - i * 5) + ",520 " + (10 + i * 17) + ",1060 " + (50 + i * 5)} />)}
          </svg>
          <div className="signal-intro">
            <div className="signal-kicker">AI shopping monitor for Shopify</div>
            <h1>Catch the prices <em>AI gets wrong.</em></h1>
            <p>See what ChatGPT and Perplexity tell shoppers. Check prices, see who gets recommended and trace answers back to their sources.</p>
            <div className="lp-cta-row">
              <StoreLink url={listing} />
              <Link to="/check?mode=price&utm_source=landing&utm_medium=hero&utm_campaign=free_audit" className="lp-btn lp-btn-light">Check a price free →</Link>
              <Link to="/check?mode=rank&utm_source=landing&utm_medium=hero" className="lp-btn lp-btn-ghost">Check AI ranking</Link>
            </div>
            <small>Free checks work without installing. Install to monitor your catalog.</small>
          </div>
          <div className="proof-shell">
            <div className="proof-card">
              <div className="proof-line"><b>Price Guard</b><span>Interactive example</span></div>
              <div className="proof-switch" role="group" aria-label="Example observation">
                <button type="button" aria-pressed={!rechecked} onClick={() => setRechecked(false)}>Initial check</button>
                <button type="button" aria-pressed={rechecked} onClick={() => setRechecked(true)}>After recheck</button>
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
                <div>Shopify price<strong>$129</strong></div>
                <div>AI quote<strong>{rechecked ? "$129" : "$159"}</strong></div>
              </div>
              <div className="proof-warning" data-match={rechecked} aria-live="polite">
                <b>{rechecked ? "✓ Matches store price" : "↑ $30 above store price"}</b><span>{rechecked ? "Verified" : "Mismatch"}</span>
              </div>
              <Link to="/sample-report?utm_source=landing&utm_medium=hero">Explore a sample report <span>↗</span></Link>
            </div>
          </div>
        </section>

        {/* Product Demo Video Section */}
        <section style={{ margin: "28px 0", padding: "28px", borderRadius: 20, background: "linear-gradient(135deg, #0F172A 0%, #1E293B 100%)", color: "#FFFFFF", boxShadow: "0 20px 44px rgba(15,23,42,0.12)" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 24, alignItems: "center" }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#34D399", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>
                ▶ 60-Second Walkthrough
              </div>
              <h2 style={{ margin: "0 0 12px", fontSize: 26, fontWeight: 900, lineHeight: 1.2, color: "#FFFFFF" }}>
                See how RankPulse catches AI price errors &amp; wins citations
              </h2>
              <p style={{ margin: "0 0 18px", fontSize: 14, lineHeight: 1.6, color: "#CBD5E1" }}>
                Watch how merchants audit ChatGPT &amp; Perplexity answers, spot risky 3rd-party blogs quoting stale prices, and sync clean Product JSON-LD in one click.
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <Link to="/check?mode=price&utm_source=landing_video" style={{ padding: "10px 18px", borderRadius: 10, background: "#10B981", color: "#064E3B", fontWeight: 800, fontSize: 13, textDecoration: "none" }}>
                  Try Free Price Check →
                </Link>
                <Link to="/sample-report?utm_source=landing_video" style={{ padding: "10px 16px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.22)", color: "#FFFFFF", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
                  View Sample Report ↗
                </Link>
              </div>
            </div>
            <div style={{ position: "relative", paddingBottom: "56.25%", height: 0, borderRadius: 14, overflow: "hidden", border: "1px solid rgba(255,255,255,0.14)", background: "#020617" }}>
              <iframe
                title="RankPulse AI SEO & Price Guard Walkthrough"
                src="https://www.youtube.com/embed?listType=user_uploads&list=UCJI7tnN-8NK6gK42nObW3Rg"
                style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", border: 0 }}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          </div>
        </section>

        <section id="tools" className="signal-tools" aria-label="Free tools">
          {features.map(f => <Link to={f.path} key={f.name}>
            <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={f.icon}/></svg>
            <div><h2>{f.name} <span>↗</span></h2><p>{f.detail}</p></div>
          </Link>)}
        </section>

        <section className="lp-section">
          <div className="lp-heading">How it works</div>
          <h2 className="lp-h2">Check, fix and recheck</h2>
          <div className="lp-grid3">
            {steps.map((s) => (
              <article className="lp-card" key={s.n}>
                <span className="lp-step-n">{s.n}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </article>
            ))}
          </div>
        </section>

        <div className="lp-strip">
          <p>
            In the Shopify app, audit your catalog, publish structured product data and FAQs, and schedule price checks.
          </p>
          {listing ? <StoreLink url={listing} /> : <Link to="/check?utm_source=landing&utm_medium=strip" className="lp-btn lp-btn-brand">
            Start with a free audit →
          </Link>}
        </div>

        <section className="lp-section">
          <div className="lp-heading">FAQ</div>
          <h2 className="lp-h2">Common questions</h2>
          <div className="lp-faq">
            {faqs.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="lp-section" id="free-tools">
          <div className="lp-heading">Free tools</div>
          <h2 className="lp-h2">Check one question at a time</h2>
          <div className="lp-grid3">{freeTools.map(tool => <Link className="lp-card" key={tool.slug} to={"/tools/" + tool.slug + "?utm_source=landing"}>
            <small>{tool.mode === "policy" || tool.mode === "mention" ? "IN YOUR BROWSER" : "LIVE CHECK"}</small>
            <h3>{tool.title} ↗</h3><p>{tool.detail}</p>
          </Link>)}
            <Link className="lp-card lp-example" to="/sample-report"><small>WALKTHROUGH</small>
              <h3>Explore a sample report ↗</h3><p>See how to read an AI answer, check its sources and decide what to fix before running your own check.</p>
            </Link>
          </div>
        </section>
        <footer className="lp-footer">
          <span>© {new Date().getFullYear()} RankPulse · AI SEO &amp; GEO for Shopify</span>
          <span>
            <Link to="/check?utm_source=landing">Free checker</Link>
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
