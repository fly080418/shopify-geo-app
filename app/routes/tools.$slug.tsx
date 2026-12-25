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
    <main
      style={{
        minHeight: "100vh",
        background: "#EDF1F3",
        color: "#0F172A",
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        padding: "28px 20px 64px",
      }}
    >
      <div style={{ maxWidth: 880, margin: "0 auto" }}>
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 24,
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <Link to="/" style={{ fontWeight: 800, fontSize: 18, color: "#0F172A", textDecoration: "none" }}>
            ← RankPulse
          </Link>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <Link
              to="/check?mode=rank"
              style={{
                padding: "8px 14px",
                borderRadius: 8,
                background: "#0F172A",
                color: "#FFFFFF",
                fontSize: 13,
                fontWeight: 700,
                textDecoration: "none",
              }}
            >
              Live AI check →
            </Link>
            <StoreLink url={listing} />
          </div>
        </header>

        <section
          style={{
            background: "#0F172A",
            color: "#F8FAFC",
            borderRadius: 18,
            padding: "28px 26px",
            marginBottom: 20,
            border: "1px solid #1E293B",
          }}
        >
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
            Free · Runs in this browser
          </div>
          <h1 style={{ fontSize: 30, fontWeight: 850, margin: "0 0 10px", lineHeight: 1.2, color: "#FFFFFF" }}>
            {title}
          </h1>
          <p style={{ fontSize: 15, color: "#CBD5E1", margin: 0, lineHeight: 1.6 }}>{detail}</p>

          <div
            style={{
              marginTop: 16,
              padding: "14px 16px",
              background: "rgba(255,255,255,0.06)",
              borderLeft: "3px solid #BA5B2D",
              borderRadius: 8,
              fontSize: 13,
              color: "#E2E8F0",
              lineHeight: 1.55,
            }}
          >
            <div>
              <strong>Quick Answer:</strong>{" "}
              {policy
                ? "Paste your store's return policy text and your published Agentic Knowledge Base fact to verify whether AI shopping assistants quote the exact same return window."
                : "Paste a saved ChatGPT or Perplexity answer and your brand name to count exact mentions—then run a live RankPulse check to verify your actual rank and quoted USD price."}
            </div>
            <div style={{ marginTop: 10 }}>
              <Link
                to="/check?mode=rank&utm_source=tools_quick_answer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "8px 14px",
                  borderRadius: 8,
                  background: "#BA5B2D",
                  color: "#FFFFFF",
                  fontWeight: 700,
                  fontSize: 12,
                  textDecoration: "none",
                }}
              >
                Run Live RankPulse Check →
              </Link>
            </div>
          </div>
        </section>

        <section
          style={{
            background: "#FFFFFF",
            border: "1px solid #D4DCE1",
            borderRadius: 16,
            padding: "24px",
          }}
        >
          <form
            style={{ display: "flex", flexDirection: "column", gap: 16 }}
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
            <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 700, color: "#0F172A" }}>
              {policy ? "Return policy excerpt" : "Brand name"}
              <input
                required
                id="first"
                maxLength={policy ? 2000 : 100}
                placeholder={policy ? "Returns within 30 days" : "Example Brand"}
                style={{
                  padding: "11px 14px",
                  borderRadius: 10,
                  border: "1px solid #CBD5E1",
                  font: "inherit",
                  fontWeight: 400,
                  background: "#F9FAFB",
                }}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 700, color: "#0F172A" }}>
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
                  padding: 14,
                  borderRadius: 10,
                  border: "1px solid #CBD5E1",
                  font: "inherit",
                  fontWeight: 400,
                  background: "#F9FAFB",
                  boxSizing: "border-box",
                }}
              />
            </label>
            <div>
              <button
                type="submit"
                style={{
                  padding: "11px 20px",
                  borderRadius: 10,
                  border: "none",
                  background: "#0F172A",
                  color: "#FFFFFF",
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: "pointer",
                }}
              >
                {policy ? "Compare return windows" : "Count brand mentions"}
              </button>
            </div>
            {result && (
              <div
                role="status"
                style={{
                  padding: "12px 14px",
                  borderRadius: 10,
                  background: "#F1F5F9",
                  border: "1px solid #CBD5E1",
                  fontWeight: 700,
                  fontSize: 14,
                  color: "#0F172A",
                  overflowWrap: "anywhere",
                }}
              >
                {result}
              </div>
            )}
            <p style={{ margin: 0, fontSize: 12, color: "#64748B" }}>
              {policy
                ? "This tool compares pasted English day counts only. It cannot access your Shopify admin."
                : "Counts case-insensitive, whole phrases in pasted text. Run a live check to review recommendations."}
            </p>
          </form>
        </section>
      </div>
    </main>
  );
}
