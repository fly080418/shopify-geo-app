import type { HeadersFunction, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { redirect } from "@remix-run/node";
import { Link, useRouteError } from "@remix-run/react";
import { boundary } from "@shopify/shopify-app-remix/server";
import { authenticate } from "../shopify.server";
import { publicPageHeaders } from "../services/security-headers.server";

const SITE_URL = (process.env.SHOPIFY_APP_URL || "https://rankpulsegeo.com").replace(/\/$/, "");

export const meta: MetaFunction = () => {
  const title = "RankPulse — AI Visibility & Price Error Guard for Shopify";
  const desc =
    "Check whether ChatGPT, Perplexity and Google AI recommend your Shopify store, catch wrong prices in AI answers, and fix product structured data in one click. Free 15-second audit, no login.";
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
  if (url.searchParams.get("shop")) {
    await authenticate.admin(request);
    throw redirect(`/app?${url.searchParams.toString()}`);
  }
  if (url.searchParams.get("host")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }
  return null;
};

const jsonLd = {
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
};

export default function LandingPage() {
  const steps = [
    {
      n: "01",
      title: "Run a free 15-second audit",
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
    {
      title: "AI Visibility Tracking",
      body: "Track whether your products appear in live AI answers, which competitors are named beside you, and how positions move over time across engines.",
    },
    {
      title: "Price Error Guard",
      body: "Catch AI answers that quote the wrong price or currency. Every alert keeps the raw answer, cited sources and your verified Shopify price as evidence.",
    },
    {
      title: "One-Click GEO Fixes",
      body: "Generate product JSON-LD, buyer FAQs and image alt text, publish through a theme app embed, and keep structured data in sync with price changes.",
    },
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
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <style>{`
        .lp { --ink:#1f2138; --muted:#5b6078; --line:#e6e7f0; --brand:#5142c5; --brand-strong:#4031aa; --soft:#f4f2ff;
          font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          color: var(--ink); background: #ffffff; -webkit-font-smoothing: antialiased; }
        .lp * { box-sizing: border-box; }
        .lp-wrap { max-width: 1080px; margin: 0 auto; padding: 0 22px; }
        .lp-nav { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 20px 0; }
        .lp-brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: var(--ink); font-weight: 700; letter-spacing: -.02em; }
        .lp-mark { width: 34px; height: 34px; border-radius: 10px; background: linear-gradient(135deg, #5142c5, #7c6cf0); display: inline-flex; align-items: center; justify-content: center; color: #fff; font-weight: 700; }
        .lp-links { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; font-size: 13px; }
        .lp-links a { color: var(--muted); text-decoration: none; font-weight: 500; }
        .lp-links a:hover { color: var(--brand); }
        .lp-hero { position: relative; overflow: hidden; border-radius: 24px; margin-top: 8px; padding: 56px 40px 48px;
          color: #fff; background: radial-gradient(ellipse at 85% 115%, #6757ce, transparent 62%), linear-gradient(115deg, #191834, #352b79); }
        .lp-kicker { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .13em; color: #c6c2fa; }
        .lp-hero h1 { margin: 14px 0 12px; font-size: clamp(30px, 4.4vw, 46px); line-height: 1.12; letter-spacing: -.03em; font-weight: 700; max-width: 760px; }
        .lp-hero p { margin: 0; max-width: 620px; font-size: 15px; line-height: 1.65; color: #e2e1f7; }
        .lp-cta-row { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 26px; }
        .lp-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 12px 22px; border-radius: 12px; font-weight: 700; font-size: 14px; text-decoration: none; transition: background .15s ease, transform .15s ease; }
        .lp-btn-light { background: #fff; color: #241f5c; }
        .lp-btn-light:hover { background: #ece9ff; transform: translateY(-1px); }
        .lp-btn-ghost { background: rgba(255,255,255,.12); color: #fff; border: 1px solid rgba(255,255,255,.28); }
        .lp-btn-ghost:hover { background: rgba(255,255,255,.2); }
        .lp-btn-brand { background: var(--brand); color: #fff; }
        .lp-btn-brand:hover { background: var(--brand-strong); transform: translateY(-1px); }
        .lp-facts { display: flex; flex-wrap: wrap; gap: 22px; margin-top: 28px; font-size: 12px; color: #cfcbf3; }
        .lp-facts span { display: inline-flex; align-items: center; gap: 7px; }
        .lp-facts b { color: #a3f3db; font-weight: 600; }
        .lp-section { padding: 56px 0 0; }
        .lp-heading { font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: .1em; color: var(--brand); }
        .lp-h2 { margin: 8px 0 20px; font-size: clamp(22px, 2.6vw, 30px); font-weight: 700; letter-spacing: -.025em; }
        .lp-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
        .lp-card { background: #fff; border: 1px solid var(--line); border-radius: 18px; padding: 24px; box-shadow: 0 4px 18px rgba(31,33,56,.04); }
        .lp-card h3 { margin: 0 0 8px; font-size: 17px; font-weight: 700; letter-spacing: -.01em; }
        .lp-card p { margin: 0; font-size: 13.5px; line-height: 1.65; color: var(--muted); }
        .lp-step-n { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 10px; background: var(--soft); color: var(--brand); font-weight: 700; font-size: 13px; margin-bottom: 14px; }
        .lp-strip { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; margin-top: 44px; padding: 24px 28px; border-radius: 18px; background: var(--soft); border: 1px solid #dedaf8; }
        .lp-strip p { margin: 0; font-size: 14px; color: #33305c; font-weight: 500; max-width: 560px; line-height: 1.55; }
        .lp-faq { display: grid; gap: 10px; margin-top: 18px; }
        .lp-faq details { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 16px 20px; }
        .lp-faq summary { cursor: pointer; font-weight: 600; font-size: 14px; }
        .lp-faq p { margin: 10px 0 0; font-size: 13.5px; line-height: 1.65; color: var(--muted); }
        .lp-footer { margin-top: 64px; border-top: 1px solid var(--line); padding: 26px 0 40px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 14px; font-size: 12px; color: var(--muted); }
        .lp-footer a { color: var(--muted); text-decoration: none; margin-right: 16px; }
        .lp-footer a:hover { color: var(--brand); }
        @media (max-width: 840px) { .lp-grid3 { grid-template-columns: minmax(0,1fr); } .lp-hero { padding: 40px 24px 34px; border-radius: 20px; } }
        @media (max-width: 520px) { .lp-links { gap: 10px; } .lp-cta-row .lp-btn { flex: 1 0 100%; } }
      `}</style>

      <div className="lp-wrap">
        <header className="lp-nav">
          <Link to="/" className="lp-brand">
            <span className="lp-mark" aria-hidden="true">R</span>
            RankPulse
          </Link>
          <nav className="lp-links" aria-label="Main">
            <Link to="/check">Free check</Link>
            <Link to="/sample-report">Sample report</Link>
            <Link to="/ai-price-error-index">AI price error index</Link>
            <Link to="/privacy">Privacy</Link>
          </nav>
        </header>

        <section className="lp-hero">
          <div className="lp-kicker">AI Search Visibility · Shopify</div>
          <h1>Is ChatGPT recommending your store — or your competitor with the wrong price?</h1>
          <p>
            RankPulse checks what live AI shopping answers say about your Shopify products, compares the quoted price
            and currency with your catalog, and shows exactly which product data to fix.
          </p>
          <div className="lp-cta-row">
            <Link to="/check?utm_source=landing&utm_medium=hero&utm_campaign=free_audit" className="lp-btn lp-btn-light">
              Run a free 15-second AI audit →
            </Link>
            <Link to="/sample-report?utm_source=landing&utm_medium=hero" className="lp-btn lp-btn-ghost">
              See a sample scorecard
            </Link>
          </div>
          <div className="lp-facts">
            <span><b>✓</b> No login required</span>
            <span><b>✓</b> robots.txt, no-JS price markup &amp; JSON-LD</span>
            <span><b>✓</b> Top 5 AI competitors + cited sources</span>
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-heading">Built for AI shopping</div>
          <h2 className="lp-h2">Three jobs that decide whether AI recommends you</h2>
          <div className="lp-grid3">
            {features.map((f) => (
              <article className="lp-card" key={f.title}>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-heading">How it works</div>
          <h2 className="lp-h2">From invisible to AI-cited in three steps</h2>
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
            Installed on Shopify? Run catalog-wide audits, publish verified JSON-LD &amp; FAQs, and get price-error
            alerts before a shopper sees the wrong number.
          </p>
          <Link to="/check?utm_source=landing&utm_medium=strip" className="lp-btn lp-btn-brand">
            Start with a free audit →
          </Link>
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

        <footer className="lp-footer">
          <span>© {new Date().getFullYear()} RankPulse · AI SEO &amp; GEO for Shopify</span>
          <span>
            <Link to="/check">Free checker</Link>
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
