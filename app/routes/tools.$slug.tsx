import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { Link, useLoaderData } from "@remix-run/react";
import { useState } from "react";
import { LiveChecker } from "./check";
import { compareWindows, freeTools, mentionCount } from "../services/free-tools";
import { checkerPage } from "../services/checker-page.server";
import { StoreLink } from "../components/PublicMetrics";
export { action, links, headers } from "./check";

export function loader({ params }: LoaderFunctionArgs) {
  const tool = freeTools.find(t => t.slug === params.slug);
  if (!tool) throw new Response("Tool not found", { status: 404 });
  return { ...checkerPage(), tool };
}

export const meta: MetaFunction<typeof loader> = ({ data }) => data ? [
  { title: data.tool.title + " | RankPulse" }, { name: "description", content: data.tool.detail },
  { tagName: "link", rel: "canonical", href: data.origin + "/tools/" + data.tool.slug },
] : [{ title: "Tool not found" }];

export default function FreeTool() {
  const { tool, ...page } = useLoaderData<typeof loader>();
  if (tool.mode !== "policy" && tool.mode !== "mention") return <LiveChecker {...page} key={tool.slug} tool={tool} />;
  return <TextCheck listing={page.listing} key={tool.slug} policy={tool.mode === "policy"} title={tool.title} detail={tool.detail} />;
}

function TextCheck({ listing, policy, title, detail }: { listing: string | null; policy: boolean; title: string; detail: string }) {
  const [result, setResult] = useState("");
  return (
    <main className="audit-page">
      <div className="audit-wrap">
        <header className="audit-nav">
          <Link to="/">RankPulse</Link>
          <Link to="/check?mode=rank">Live AI check →</Link>
          <StoreLink url={listing} />
        </header>
        <div className="audit-intro">
          <div className="signal-kicker">Free · Runs in this browser</div>
          <h1>{title}</h1>
          <p>{detail}</p>
          <div style={{ marginTop: 12, fontSize: 13, color: "#CBD5E1", lineHeight: 1.55 }}>
            <strong style={{ color: "#FFFFFF" }}>Quick Answer:</strong>{" "}
            {policy
              ? "Paste your store's return policy text and your published Agentic Knowledge Base fact to verify whether AI shopping assistants quote the exact same return window."
              : "Paste a saved ChatGPT or Perplexity answer and your brand name to count exact mentions—then run a live RankPulse check to verify your actual rank and quoted USD price."}
          </div>
        </div>
        <div className="audit-panel">
          <div className="audit-modes" role="group" aria-label="Choose a check">
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/check?mode=rank")}>AI ranking</button>
            <button type="button" aria-pressed={false} onClick={() => window.location.assign("/check?mode=price")}>Price check</button>
            <button type="button" aria-pressed={!policy} onClick={() => window.location.assign("/tools/ai-brand-mention-checker")}>Brand mentions</button>
            <button type="button" aria-pressed={policy} onClick={() => window.location.assign("/tools/shopify-knowledge-base-checker")}>Return policy</button>
          </div>
          <form
            className="audit-form"
            onChange={() => setResult("")}
            onSubmit={(event) => {
              event.preventDefault();
              const fields = event.currentTarget.querySelectorAll("input, textarea");
              const first = (fields[0] as HTMLInputElement).value.trim();
              const second = (fields[1] as HTMLTextAreaElement).value.trim();
              setResult(
                !first || !second
                  ? "Fill in both fields."
                  : policy
                    ? compareWindows(first, second)
                    : "Exact mentions of “" + first + "” in this answer: " + mentionCount(first, second)
              );
            }}
          >
            <label>
              {policy ? "Return policy excerpt" : "Brand name"}
              <input
                required
                id="first"
                maxLength={policy ? 2000 : 100}
                placeholder={policy ? "Returns within 30 days" : "Example Brand"}
              />
            </label>
            <label>
              {policy ? "Published fact" : "AI answer"}
              <textarea
                required
                id="second"
                rows={5}
                maxLength={20000}
                placeholder={policy ? "Paste your published Agentic Knowledge Base fact..." : "Paste the saved ChatGPT or Perplexity answer here..."}
                style={{
                  display: "block",
                  width: "100%",
                  padding: 12,
                  borderRadius: 10,
                  border: "1px solid #bac4dc",
                  font: "inherit",
                  boxSizing: "border-box",
                }}
              />
            </label>
            <button className="audit-go">{policy ? "Compare return windows" : "Count brand mentions"}</button>
            {result && (
              <strong role="status" style={{ overflowWrap: "anywhere" }}>
                {result}
              </strong>
            )}
            <p>
              {policy
                ? "This tool compares pasted English day counts only. It cannot access your Shopify admin."
                : "Counts case-insensitive, whole phrases in pasted text. Run a live check to review recommendations."}
            </p>
          </form>
        </div>
      </div>
    </main>
  );
}
