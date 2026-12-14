import { useState } from "react";
import type { ActionFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, useActionData, useNavigation } from "@remix-run/react";
import prisma from "../db.server";
import {
  checkLiveAiRank,
  type LiveAiRankResult,
} from "../services/llm-optimizer.server";

export const meta: MetaFunction = () => [
  { title: "Free AI Search Visibility Checker for Shopify — RankPulse" },
  {
    name: "description",
    content:
      "Check whether ChatGPT and Perplexity recommend your Shopify store, see who ranks in the Top 5, and uncover exact gaps.",
  },
];

// 简易内存限流：每个 IP 每小时最多 5 次免费体检，防刷爆 OpenRouter 额度
const ipHits = new Map<string, { count: number; resetAt: number }>();

function checkIpRateLimit(request: Request): boolean {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  const entry = ipHits.get(ip);
  if (!entry || now > entry.resetAt) {
    ipHits.set(ip, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 5) return false;
  entry.count += 1;
  return true;
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const fd = await request.formData();
  const intent = String(fd.get("intent") || "check");

  if (intent === "join_waitlist") {
    const email = String(fd.get("email") || "").trim().toLowerCase();
    const storeDomain = String(fd.get("storeDomain") || "").trim();
    const keyword = String(fd.get("keyword") || "").trim();
    const rawRank = fd.get("lastRank");
    const lastRank = rawRank && rawRank !== "" ? Number(rawRank) : null;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ ok: false, error: "Please enter a valid email address." }, { status: 400 });
    }

    await prisma.waitlistLead.create({
      data: {
        email,
        storeDomain: storeDomain || "unknown",
        keyword,
        lastRank: Number.isFinite(lastRank) ? lastRank : null,
      },
    });

    return json({
      ok: true,
      waitlistJoined: true,
      email,
    });
  }

  const storeDomain = String(fd.get("storeDomain") || "").trim();
  const keyword = String(fd.get("keyword") || "").trim();

  if (!storeDomain || !keyword) {
    return json(
      { ok: false, error: "Please enter both your store domain/brand and a buyer search query." },
      { status: 400 }
    );
  }

  if (!checkIpRateLimit(request)) {
    return json(
      { ok: false, error: "Hourly free check limit reached (5/hr). Join the waitlist below for unlimited access." },
      { status: 429 }
    );
  }

  try {
    const result = await checkLiveAiRank({
      query: keyword,
      brandOrDomain: storeDomain,
      engine: "perplexity",
    });
    return json({ ok: true, result, storeDomain, keyword });
  } catch (err) {
    return json(
      {
        ok: false,
        error:
          err instanceof Error
            ? `Live AI check unavailable: ${err.message}`
            : "Live AI check unavailable right now.",
      },
      { status: 500 }
    );
  }
};

export default function FreeAiCheckLandingPage() {
  const actionData = useActionData<typeof action>() as
    | {
        ok?: boolean;
        error?: string;
        result?: LiveAiRankResult;
        storeDomain?: string;
        keyword?: string;
        waitlistJoined?: boolean;
        email?: string;
      }
    | undefined;
  const navigation = useNavigation();
  const isBusy = navigation.state !== "idle";
  const activeIntent = navigation.formData?.get("intent");

  const [storeDomain, setStoreDomain] = useState(actionData?.storeDomain || "");
  const [keyword, setKeyword] = useState(
    actionData?.keyword || "best waterproof trail running shoes"
  );
  const [cachedResult, setCachedResult] = useState<LiveAiRankResult | null>(null);
  const [unlocked, setUnlocked] = useState(false);

  const result = actionData?.result || cachedResult;
  if (actionData?.result && actionData.result !== cachedResult) {
    setCachedResult(actionData.result);
  }
  if (actionData?.waitlistJoined && !unlocked) {
    setUnlocked(true);
  }

  return (
    <div
      style={{
        fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
        minHeight: "100vh",
        background: "linear-gradient(180deg, #0b1120 0%, #0f172a 45%, #f8fafc 45%, #f8fafc 100%)",
        color: "#0f172a",
        padding: "40px 20px 80px",
      }}
    >
      <div style={{ maxWidth: 820, margin: "0 auto" }}>
        {/* 顶部品牌栏 */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 42 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: "linear-gradient(135deg, #10b981 0%, #059669 100%)",
                color: "#fff",
                fontWeight: 900,
                fontSize: 18,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              R
            </div>
            <span style={{ color: "#fff", fontWeight: 800, fontSize: 18 }}>RankPulse</span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: "#6ee7b7",
                background: "rgba(16,185,129,0.18)",
                padding: "3px 9px",
                borderRadius: 999,
                border: "1px solid rgba(52,211,153,0.4)",
              }}
            >
              FREE AI VISIBILITY CHECK
            </span>
          </div>
        </div>

        {/* Hero 标题 */}
        <div style={{ textAlign: "center", color: "#fff", marginBottom: 32 }}>
          <h1 style={{ fontSize: 38, fontWeight: 900, lineHeight: 1.15, margin: "0 0 14px", letterSpacing: "-0.03em" }}>
            Can Shoppers Find Your Store in{" "}
            <span style={{ color: "#34d399" }}>ChatGPT &amp; Perplexity</span>?
          </h1>
          <p style={{ fontSize: 16, color: "#94a3b8", maxWidth: 620, margin: "0 auto", lineHeight: 1.6 }}>
            Run a live, unbiased AI web search right now. See whether AI recommends your Shopify store,
            who holds the Top 5 spots, and what product data gaps are costing you sales.
          </p>
        </div>

        {/* 核心免费体检表单卡片 */}
        <div
          style={{
            background: "#ffffff",
            borderRadius: 18,
            padding: 28,
            boxShadow: "0 20px 50px rgba(15, 23, 42, 0.16)",
            border: "1px solid #e2e8f0",
          }}
        >
          <Form method="post" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <input type="hidden" name="intent" value="check" />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#334155", marginBottom: 6 }}>
                  Your Store Domain or Brand Name
                </label>
                <input
                  type="text"
                  name="storeDomain"
                  value={storeDomain}
                  onChange={(e) => setStoreDomain(e.target.value)}
                  placeholder="e.g., allbirds.com or MyBrand"
                  required
                  style={{
                    width: "100%",
                    padding: "12px 14px",
                    borderRadius: 10,
                    border: "1px solid #cbd5e1",
                    fontSize: 14,
                    boxSizing: "border-box",
                  }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#334155", marginBottom: 6 }}>
                  What Would Your Buyers Ask AI?
                </label>
                <input
                  type="text"
                  name="keyword"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="e.g., best running shoes for flat feet"
                  required
                  style={{
                    width: "100%",
                    padding: "12px 14px",
                    borderRadius: 10,
                    border: "1px solid #cbd5e1",
                    fontSize: 14,
                    boxSizing: "border-box",
                  }}
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={isBusy}
              style={{
                padding: "14px 20px",
                borderRadius: 12,
                border: "none",
                background: "linear-gradient(135deg, #10b981 0%, #059669 100%)",
                color: "#ffffff",
                fontSize: 15,
                fontWeight: 800,
                cursor: isBusy ? "wait" : "pointer",
              }}
            >
              {isBusy && activeIntent === "check"
                ? "🔍 Searching Live AI Web Results (~8s)..."
                : "🔍 Run Free Live AI Visibility Check"}
            </button>
          </Form>

          {actionData?.error && (
            <div style={{ marginTop: 14, padding: "10px 14px", borderRadius: 10, background: "#fef2f2", color: "#991b1b", fontSize: 13 }}>
              {actionData.error}
            </div>
          )}

          {/* 检查结果 + 留邮箱解锁完整报告 */}
          {result && (
            <div style={{ marginTop: 24, paddingTop: 24, borderTop: "1px solid #e2e8f0", display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 800 }}>
                    Live Result for &ldquo;{result.query}&rdquo;
                  </div>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                    Engine: {result.engineLabel} · Tracking: <strong>{result.brandOrDomain}</strong>
                  </div>
                </div>
                <span
                  style={{
                    padding: "6px 14px",
                    borderRadius: 999,
                    fontSize: 13,
                    fontWeight: 800,
                    background: result.yourRank ? "#d1fae5" : "#fef3c7",
                    color: result.yourRank ? "#065f46" : "#92400e",
                  }}
                >
                  {result.yourRank
                    ? `✓ Ranked #${result.yourRank} in Top 5`
                    : "⚠ Not Ranked in Top 5 Yet"}
                </span>
              </div>

              {/* 免费展示前 3 名，解锁后展示完整 5 名 + 全部优化建议 */}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {result.topResults
                  .slice(0, unlocked ? 5 : 3)
                  .map((item) => (
                    <div
                      key={item.rank}
                      style={{
                        padding: "10px 14px",
                        borderRadius: 10,
                        background: result.yourRank === item.rank ? "#ecfdf5" : "#f8fafc",
                        border: result.yourRank === item.rank ? "2px solid #10b981" : "1px solid #e2e8f0",
                        display: "flex",
                        gap: 12,
                        alignItems: "flex-start",
                      }}
                    >
                      <span style={{ fontWeight: 800, color: "#0f172a" }}>#{item.rank}</span>
                      <div style={{ fontSize: 13 }}>
                        <strong>{item.brand}</strong>
                        {item.product ? ` — ${item.product}` : ""}{" "}
                        {item.domain && <span style={{ color: "#64748b", fontSize: 11 }}>({item.domain})</span>}
                        <div style={{ color: "#475569", fontSize: 12, marginTop: 2 }}>{item.reason}</div>
                      </div>
                    </div>
                  ))}
              </div>

              {!unlocked ? (
                <div
                  style={{
                    padding: 20,
                    borderRadius: 14,
                    background: "linear-gradient(135deg, #0f172a 0%, #064e3b 100%)",
                    color: "#fff",
                  }}
                >
                  <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>
                    🔓 Unlock Full Top 5 Report + Exact Fix Checklist
                  </div>
                  <div style={{ fontSize: 13, color: "#cbd5e1", marginBottom: 14 }}>
                    Enter your email to view the full gap analysis &amp; get notified the moment RankPulse launches on the Shopify App Store (first 10 merchants get 1 month Pro free).
                  </div>
                  <Form method="post" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <input type="hidden" name="intent" value="join_waitlist" />
                    <input type="hidden" name="storeDomain" value={result.brandOrDomain} />
                    <input type="hidden" name="keyword" value={result.query} />
                    <input type="hidden" name="lastRank" value={result.yourRank ?? ""} />
                    <input
                      type="email"
                      name="email"
                      required
                      placeholder="founder@yourstore.com"
                      style={{
                        flex: 1,
                        minWidth: 220,
                        padding: "11px 14px",
                        borderRadius: 10,
                        border: "none",
                        fontSize: 14,
                      }}
                    />
                    <button
                      type="submit"
                      disabled={isBusy}
                      style={{
                        padding: "11px 18px",
                        borderRadius: 10,
                        border: "none",
                        background: "#10b981",
                        color: "#fff",
                        fontWeight: 800,
                        fontSize: 14,
                        cursor: "pointer",
                      }}
                    >
                      {isBusy && activeIntent === "join_waitlist"
                        ? "Unlocking..."
                        : "Unlock Report & Join Waitlist →"}
                    </button>
                  </Form>
                </div>
              ) : (
                <div style={{ padding: 16, borderRadius: 12, background: "#ecfdf5", border: "1px solid #a7f3d0" }}>
                  <div style={{ fontWeight: 800, color: "#065f46", marginBottom: 8 }}>
                    ✓ You&apos;re on the Early Access Waitlist! Full Gap Analysis Unlocked:
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "#334155" }}>
                    {result.competitorGaps.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                    {result.optimizationSteps.map((s, i) => (
                      <li key={`s-${i}`}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
