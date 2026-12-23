import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Link, useLoaderData } from "@remix-run/react";
import prisma from "../db.server";
import { publicPageHeaders } from "../services/security-headers.server";
import { publicSiteUrl } from "../services/site-url";
import { PublicView } from "../components/PublicMetrics";
import { priceDifference } from "../services/visibility";
import { useState } from "react";

export async function loader({ params }: LoaderFunctionArgs) {
  const row = await prisma.publicReport.findUnique({
    where: { id: params.id }, select: { storeDomain: true, createdAt: true, priceJson: true },
  });
  if (!row?.priceJson) throw new Response("Price report unavailable", { status: 404 });
  const price = JSON.parse(row.priceJson) as {
    product: string; engine: string; input: string; quote: string; status: string; answer: string; sources: string[];
  };
  const result = price.status === "PASS" ? "Matches submitted price" :
    price.status === "PRICE_MISMATCH" ? "Price mismatch" :
    price.status === "CURRENCY_MISMATCH" ? "Currency mismatch" : "Comparison inconclusive";
  return json({ price, result, domain: row.storeDomain, date: row.createdAt, url: publicSiteUrl() + "/price-report/" + params.id },
    { headers: publicPageHeaders() });
}

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  { title: data ? data.result + " · " + data.domain + " | RankPulse" : "Price report unavailable" },
  { name: "robots", content: "noindex, nofollow" },
];

export default function PriceReport() {
  const { price, result, domain, date, url } = useLoaderData<typeof loader>();
  const [state, setState] = useState("Copy report link");
  const delta = priceDifference(price.input, price.quote || "");
  return <main style={{ maxWidth: 730, margin: "2vh auto", padding: 14, font: "16px/1.6 system-ui", color: "#182345", overflowWrap: "anywhere" }}>
    <PublicView event="report" />
    <section style={{ padding: "clamp(18px,5vw,40px)", borderRadius: 24, background: "linear-gradient(125deg,#161934,#4739a2)", color: "white" }}>
      <strong style={{ color: "#a5ffe2", letterSpacing: 1, fontSize: 13 }}>RANKPULSE　/　PRICE CHECK</strong>
      <h1 style={{ margin: "16px 0 0", lineHeight: 1.15 }}>{result}</h1><p>{domain} · {price.product}</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 32 }}>
        <div>Submitted price<br/><strong style={{ fontSize: 26 }}>{price.input}</strong></div>
        <div>AI quote<br/><strong style={{ fontSize: 26 }}>{price.quote || "Unavailable"}</strong></div>
      </div>
      {delta && <p style={{ color: "#a5ffe2" }}>Difference · {delta}</p>}
      <p style={{ fontSize: 13, marginBottom: 0 }}>{price.engine} · {date.slice(0,16).replace("T"," ")} UTC</p>
    </section>
    <p>This observation compares one answer with a user-provided price. Check the live variant, market, currency and sale dates before editing your store.</p>
    <h2>Answer and sources</h2><blockquote style={{ margin: 0, background: "#f2f4ff", padding: 18, borderLeft: "4px solid #6554cb", whiteSpace: "pre-wrap" }}>{price.answer || "No text returned"}</blockquote>
    {price.sources.filter(link => /^https?:\/\//i.test(link)).map((link,i) =>
      <p key={i}><a href={link} target="_blank" rel="noreferrer">{link}</a></p>)}
    <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center" }}><button style={{ border: 0, borderRadius: 12, padding: "12px 18px", cursor: "pointer", background: "#4937ae", color: "white", font: "inherit" }} onClick={async () => {
      try { await navigator.clipboard.writeText(url); setState("Copied"); } catch { setState("Select the link below"); }
    }}>{state}</button><Link style={{ color: "#4937ae", fontWeight: 600 }} to="/check?mode=price&utm_source=scorecard">Check another price →</Link></div>
    {state === "Select the link below" && <input readOnly aria-label="Price report URL" value={url} onFocus={e => e.target.select()} style={{ width: "100%" }} />}
  </main>;
}

export const headers = () => publicPageHeaders({ "Cache-Control": "no-store" });
