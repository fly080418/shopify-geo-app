import { useEffect, useState } from "react";
import type { ActionFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, useActionData, useNavigation } from "@remix-run/react";
import prisma from "../db.server";
import {
  crawlStoreAiReadiness,
  getTrustedClientIp,
  hashIpForDay,
  type StoreCrawlReadiness,
} from "../services/check.server";
import { checkLiveAiRank } from "../services/llm-optimizer.server";

export const meta: MetaFunction = () => [
  { title: "Free AI Search Visibility Checker for Shopify Stores | RankPulse" },
  {
    name: "description",
    content:
      "Check if Perplexity AI recommends your Shopify store in live web answers. See your rank, top competing brands, and what to fix.",
  },
];

// Waitlist 轻量内存限流（主限流与日预算均通过按日加盐哈希持久化在 Postgres PublicCheckDay，多实例共享）
const ipWaitlistHits = new Map<string, number[]>();
const MAX_TRACKED_IPS = 5000;

function checkMemoryRateLimit(
  store: Map<string, number[]>,
  ip: string,
  maxPerWindow: number,
  windowMs: number
): boolean {
  const now = Date.now();
  if (store.size > MAX_TRACKED_IPS) {
    for (const [key, list] of store.entries()) {
      const fresh = list.filter((t) => now - t < windowMs);
      if (fresh.length === 0) store.delete(key);
      else store.set(key, fresh);
    }
    if (store.size > MAX_TRACKED_IPS) store.clear();
  }
  const recent = (store.get(ip) || []).filter((t) => now - t < windowMs);
  if (recent.length >= maxPerWindow) return false;
  recent.push(now);
  store.set(ip, recent);
  return true;
}

function isSameOriginPost(request: Request): boolean {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).host === url.host;
    } catch {
      return false;
    }
  }
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).host === url.host;
    } catch {
      return false;
    }
  }
  return true;
}

function sanitizeInput(raw: string, maxLen: number): string {
  return raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af.,\-_/ ]/g, "")
    .trim()
    .slice(0, maxLen);
}

export const action = async ({ request }: ActionFunctionArgs) => {
  if (!isSameOriginPost(request)) {
    return json(
      { ok: false, step: "error" as const, error: "Cross-origin requests are not allowed." },
      { status: 403 }
    );
  }

  const fd = await request.formData();
  const intent = String(fd.get("intent") || "");
  const ip = getTrustedClientIp(request);

  if (intent === "join_waitlist") {
    const email = sanitizeInput(String(fd.get("email") || ""), 120).toLowerCase();
    const storeDomain = sanitizeInput(String(fd.get("storeDomain") || ""), 100).toLowerCase();
    const keyword = sanitizeInput(String(fd.get("keyword") || ""), 80);
    const consent = String(fd.get("consent") || "") === "on";
    const lastRankRaw = String(fd.get("lastRank") || "").trim();
    const parsedRank = lastRankRaw ? Number(lastRankRaw) : NaN;
    const lastRank =
      Number.isInteger(parsedRank) && parsedRank >= 1 && parsedRank <= 50
        ? parsedRank
        : null;

    if (!consent) {
      return json(
        {
          ok: false,
          step: "waitlist_error" as const,
          error: "Please agree to the Privacy Policy before joining the waitlist.",
        },
        { status: 400 }
      );
    }

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json(
        { ok: false, step: "waitlist_error" as const, error: "Please enter a valid email address." },
        { status: 400 }
      );
    }
    if (!storeDomain) {
      return json(
        { ok: false, step: "waitlist_error" as const, error: "Missing store domain." },
        { status: 400 }
      );
    }

    if (!checkMemoryRateLimit(ipWaitlistHits, ip, 5, 60 * 60 * 1000)) {
      return json(
        {
          ok: false,
          step: "waitlist_error" as const,
          error: "Too many submissions from this IP. Please try again later.",
        },
        { status: 429 }
      );
    }

    // 利用 @@unique([email, storeDomain]) 原子 upsert，如旧库约束尚未就绪则降级 updateMany/create
    try {
      await prisma.waitlistLead.upsert({
        where: { email_storeDomain: { email, storeDomain } },
        update: { keyword, lastRank },
        create: { email, storeDomain, keyword, lastRank },
      });
    } catch {
      const updated = await prisma.waitlistLead.updateMany({
        where: { email, storeDomain },
        data: { keyword, lastRank },
      });
      if (updated.count === 0) {
        await prisma.waitlistLead.create({
          data: { email, storeDomain, keyword, lastRank },
        });
      }
    }

    // 5% 抽样清理超过 12 个月（365 天）的历史 Waitlist 线索，兑现隐私政策保留期承诺
    if (Math.random() < 0.05) {
      const cutoff365d = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
      prisma.waitlistLead
        .deleteMany({ where: { createdAt: { lt: cutoff365d } } })
        .catch(() => {});
    }

    const topBrandsRaw = sanitizeInput(String(fd.get("topBrands") || ""), 200);
    const topBrandsList = topBrandsRaw
      ? topBrandsRaw.split("|").map((s) => s.trim()).filter(Boolean).slice(0, 3)
      : [];
    const citationsCount = Math.min(8, Math.max(0, Number(fd.get("citationsCount") || 0) || 0));
    const observedLeader = topBrandsList[0] || "the top recommended brands";
    const observedCompetitors = topBrandsList.length > 0 ? topBrandsList.join(", ") : "current category leaders";

    const tailoredChecklist = [
      lastRank
        ? `For "${keyword}", ${storeDomain} appeared at position #${lastRank} in this Perplexity observation (alongside ${observedCompetitors}). Strengthen Product JSON-LD Offer price, currency, and stock signals to defend and lift your position.`
        : `For "${keyword}", ${storeDomain} was not mentioned while Perplexity surfaced ${observedCompetitors}. Publish grounded Product + Offer JSON-LD on your flagship SKU matching "${keyword}".`,
      `Study why ${observedLeader} was cited in this observation: add concise, factual buyer Q&A (FAQPage schema) directly answering "${keyword}" on your product page.`,
      citationsCount > 0
        ? `This live answer drew from ${citationsCount} web citation(s). Ensure your canonical product URL on ${storeDomain} exposes clean structured metadata and descriptive ImageObject alt-text so AI crawlers cite your store directly.`
        : `Ensure your canonical product URLs on ${storeDomain} are publicly crawlable with verified pricing and descriptive ImageObject alt-text.`,
      `After updating your Shopify storefront, run a live blind re-audit on "${keyword}" to verify whether external AI engines reflect your updated product facts.`,
    ];

    return json({
      ok: true,
      step: "waitlist_joined" as const,
      email,
      storeDomain,
      actionChecklist: tailoredChecklist,
    });
  }

  if (intent === "check_rank") {
    if (process.env.PUBLIC_CHECK_DISABLED === "true") {
      return json(
        {
          ok: false,
          step: "error" as const,
          error: "The free live checker is temporarily paused for maintenance. Please try again later.",
        },
        { status: 503 }
      );
    }

    const rawDomain = sanitizeInput(String(fd.get("storeDomain") || ""), 100);
    const keyword = sanitizeInput(String(fd.get("keyword") || ""), 80);

    const storeDomain = rawDomain
      .replace(/^https?:\/\//i, "")
      .replace(/\/.*$/, "")
      .toLowerCase();

    if (!storeDomain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(storeDomain)) {
      return json(
        { ok: false, step: "error" as const, error: "Please enter a valid store domain (e.g. yourbrand.com)." },
        { status: 400 }
      );
    }
    if (keyword && keyword.length < 3) {
      return json(
        { ok: false, step: "error" as const, error: "Buyer search query must be 3-80 characters (or leave blank to auto-detect)." },
        { status: 400 }
      );
    }

    // 原子化单 IP 小时限流 + 全局日预算（均走 PublicCheckDay 的 createMany(skipDuplicates) + 条件 updateMany，彻底防并发击穿与 P2002）
    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    const hourBucket = nowIso.slice(0, 13); // YYYY-MM-DDTHH
    const dailyKey = `daily:${today}`;
    let ipHash = "";
    try {
      ipHash = hashIpForDay(ip, today);
    } catch (saltErr) {
      console.error("[/check] IP hashing configuration error:", saltErr);
      return json(
        {
          ok: false,
          step: "error" as const,
          error: "Service temporarily unavailable. Please try again later.",
        },
        { status: 503 }
      );
    }
    const ipHourKey = `ip:${ipHash}:${hourBucket}`;
    const parsedDaily = Number(process.env.PUBLIC_CHECK_DAILY_LIMIT);
    const maxDaily =
      Number.isFinite(parsedDaily) && parsedDaily > 0 ? Math.floor(parsedDaily) : 100;

    await prisma.publicCheckDay.createMany({
      data: [
        { day: ipHourKey, count: 0 },
        { day: dailyKey, count: 0 },
      ],
      skipDuplicates: true,
    });

    const ipClaimed = await prisma.publicCheckDay.updateMany({
      where: { day: ipHourKey, count: { lt: 5 } },
      data: { count: { increment: 1 } },
    });
    if (ipClaimed.count === 0) {
      return json(
        {
          ok: false,
          step: "error" as const,
          error: "Rate limit reached (5 free checks per hour per IP). Join the waitlist below for unlimited store tracking.",
        },
        { status: 429 }
      );
    }

    let budgetClaimed: { count: number };
    try {
      budgetClaimed = await prisma.publicCheckDay.updateMany({
        where: { day: dailyKey, count: { lt: maxDaily } },
        data: { count: { increment: 1 } },
      });
    } catch (dbErr) {
      await prisma.publicCheckDay
        .updateMany({ where: { day: ipHourKey, count: { gt: 0 } }, data: { count: { decrement: 1 } } })
        .catch(() => {});
      console.error("[/check] daily budget DB error:", dbErr);
      return json(
        {
          ok: false,
          step: "error" as const,
          error: "Service temporarily unavailable. Please try again in a moment.",
        },
        { status: 503 }
      );
    }
    if (budgetClaimed.count === 0) {
      // 退还刚扣的单 IP 计数
      await prisma.publicCheckDay
        .updateMany({ where: { day: ipHourKey, count: { gt: 0 } }, data: { count: { decrement: 1 } } })
        .catch(() => {});
      return json(
        {
          ok: false,
          step: "error" as const,
          error: "Today's free live check quota is full. Join the waitlist below to get notified when your slot opens.",
        },
        { status: 429 }
      );
    }

    try {
      const crawl = await crawlStoreAiReadiness(storeDomain);
      const effectiveKeyword = keyword || crawl.suggestedKeyword;
      const keywordAutoDetected = !keyword;

      const result = await checkLiveAiRank({
        query: effectiveKeyword,
        brandOrDomain: storeDomain,
        engine: "perplexity",
      });

      const top3 = result.topResults.slice(0, 5).map((b) => ({
        rank: b.rank,
        brand: b.brand,
        reason: b.reason,
      }));
      const gapPreview =
        result.competitorGaps[0] ||
        "Model-inferred gap: ensure Product JSON-LD and verified Offer price signals are clearly exposed.";

      // 持久化为可分享公开评分卡 (/report/:id)，支持用户主动分享裂变获客
      let reportId = "";
      try {
        const saved = await prisma.publicReport.create({
          data: {
            storeDomain,
            keyword: effectiveKeyword,
            rank: result.yourRank,
            engineLabel: result.engineLabel,
            summary: result.summary,
            rawAnswer: result.rawAnswer,
            top3Json: JSON.stringify(top3),
            citationsJson: JSON.stringify(result.citations || []),
            gapPreview,
          },
          select: { id: true },
        });
        reportId = saved.id;
        // 2% 抽样清理 90 天前的旧公开评分卡（命中 createdAt 索引）
        if (Math.random() < 0.02) {
          const cutoff90d = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
          prisma.publicReport.deleteMany({ where: { createdAt: { lt: cutoff90d } } }).catch(() => {});
        }
      } catch (saveErr) {
        console.error("[/check] PublicReport save skipped:", saveErr);
      }

      return json({
        ok: true,
        step: "checked" as const,
        storeDomain,
        keyword: effectiveKeyword,
        keywordAutoDetected,
        checkedAt: new Date().toISOString(),
        reportId,
        crawl,
        report: {
          rank: result.yourRank,
          totalListed: result.topResults.length,
          summary: result.summary,
          rawAnswer: result.rawAnswer,
          citations: result.citations,
          top3,
          gapPreview,
          engineLabel: result.engineLabel,
        },
      });
    } catch (err) {
      // 上游失败时原子退还单 IP 计数与全局日预算
      await Promise.all([
        prisma.publicCheckDay
          .updateMany({ where: { day: ipHourKey, count: { gt: 0 } }, data: { count: { decrement: 1 } } })
          .catch(() => {}),
        prisma.publicCheckDay
          .updateMany({ where: { day: dailyKey, count: { gt: 0 } }, data: { count: { decrement: 1 } } })
          .catch(() => {}),
      ]);
      console.error("[/check] live AI check failed:", err);
      return json(
        {
          ok: false,
          step: "error" as const,
          error: "Live AI search is temporarily unavailable. Please try again in a few minutes.",
        },
        { status: 503 }
      );
    }
  }

  return json({ ok: false, step: "error" as const, error: "Unknown action" }, { status: 400 });
};

export default function PublicAiVisibilityCheck() {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";
  const submittingIntent = navigation.formData?.get("intent");

  const [domainInput, setDomainInput] = useState("");
  const [keywordInput, setKeywordInput] = useState("");
  const [badgeCopied, setBadgeCopied] = useState(false);

  const [lastChecked, setLastChecked] = useState<{
    storeDomain: string;
    keyword: string;
    keywordAutoDetected?: boolean;
    checkedAt: string;
    reportId?: string;
    crawl?: StoreCrawlReadiness;
    report: {
      rank: number | null;
      totalListed: number;
      summary: string;
      rawAnswer: string;
      citations: string[];
      top3: Array<{ rank: number; brand: string; reason: string }>;
      gapPreview: string;
      engineLabel: string;
    };
  } | null>(null);

  const [unlockedChecklist, setUnlockedChecklist] = useState<string[] | null>(null);
  const [joinedEmail, setJoinedEmail] = useState("");

  useEffect(() => {
    if (!actionData) return;
    if (actionData.ok && actionData.step === "checked") {
      setLastChecked({
        storeDomain: actionData.storeDomain,
        keyword: actionData.keyword,
        keywordAutoDetected: actionData.keywordAutoDetected,
        checkedAt: actionData.checkedAt,
        reportId: actionData.reportId,
        crawl: actionData.crawl,
        report: actionData.report,
      });
      setDomainInput(actionData.storeDomain);
      setKeywordInput(actionData.keyword);
      setUnlockedChecklist(null);
      setBadgeCopied(false);
    } else if (actionData.ok && actionData.step === "waitlist_joined") {
      setUnlockedChecklist(actionData.actionChecklist);
      setJoinedEmail(actionData.email);
    }
  }, [actionData]);

  return (
    <div
      style={{
        fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        background: "linear-gradient(180deg, #0f172a 0%, #1e1b4b 45%, #0f172a 100%)",
        minHeight: "100vh",
        color: "#f8fafc",
        padding: "40px 20px 80px",
      }}
    >
      <div style={{ maxWidth: 820, margin: "0 auto" }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 40 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                display: "inline-flex",
                width: 32,
                height: 32,
                borderRadius: 8,
                background: "linear-gradient(135deg, #6366f1, #22d3ee)",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 900,
                fontSize: 16,
              }}
            >
              R
            </span>
            <span style={{ fontWeight: 800, fontSize: 18, letterSpacing: "-0.02em" }}>
              RankPulse <span style={{ color: "#38bdf8", fontWeight: 600, fontSize: 13 }}>AI Visibility</span>
            </span>
          </div>
          <span
            style={{
              fontSize: 12,
              background: "rgba(56, 189, 248, 0.15)",
              border: "1px solid rgba(56, 189, 248, 0.35)",
              color: "#7dd3fc",
              padding: "5px 12px",
              borderRadius: 999,
              fontWeight: 600,
            }}
          >
            Free Live Perplexity Check · No Login Required
          </span>
        </div>

        {/* Hero */}
        <div style={{ textAlign: "center", marginBottom: 36 }}>
          <h1
            style={{
              fontSize: "clamp(28px, 5vw, 44px)",
              fontWeight: 900,
              lineHeight: 1.15,
              margin: "0 0 14px",
              letterSpacing: "-0.03em",
            }}
          >
            Can Perplexity AI actually find your Shopify store?
          </h1>
          <p style={{ fontSize: 16, color: "#cbd5e1", maxWidth: 620, margin: "0 auto", lineHeight: 1.6 }}>
            Enter your store domain and a real buyer question. We run a live Perplexity web search to see if your
            brand appears, who is taking the top 3 spots, and what structured signals you are missing.
          </p>
        </div>

        {/* Input Card */}
        <div
          style={{
            background: "rgba(30, 41, 59, 0.85)",
            border: "1px solid rgba(148, 163, 184, 0.25)",
            borderRadius: 16,
            padding: 24,
            boxShadow: "0 20px 50px rgba(0, 0, 0, 0.35)",
            marginBottom: 28,
          }}
        >
          <Form method="post" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
            <input type="hidden" name="intent" value="check_rank" />
            <div>
              <label style={{ display: "block", fontSize: 12, color: "#94a3b8", marginBottom: 6, fontWeight: 600 }}>
                Your Store Domain
              </label>
              <input
                type="text"
                name="storeDomain"
                required
                maxLength={100}
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="e.g. allbirds.com or yourstore.myshopify.com"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "12px 14px",
                  borderRadius: 10,
                  border: "1px solid #475569",
                  background: "#0f172a",
                  color: "#f8fafc",
                  fontSize: 14,
                }}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12, color: "#94a3b8", marginBottom: 6, fontWeight: 600 }}>
                What Buyers Ask AI <span style={{ color: "#64748b", fontWeight: 400 }}>(Optional — auto-detected if blank)</span>
              </label>
              <input
                type="text"
                name="keyword"
                maxLength={80}
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder="Leave blank to auto-detect, or type a buyer prompt"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "12px 14px",
                  borderRadius: 10,
                  border: "1px solid #475569",
                  background: "#0f172a",
                  color: "#f8fafc",
                  fontSize: 14,
                }}
              />
            </div>
            <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginTop: 4 }}>
              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <span style={{ fontSize: 12, color: "#94a3b8" }}>Quick examples:</span>
                <button
                  type="button"
                  onClick={() => {
                    setDomainInput("allbirds.com");
                    setKeywordInput("best merino wool running shoes");
                  }}
                  style={{
                    fontSize: 11,
                    padding: "4px 10px",
                    borderRadius: 999,
                    border: "1px solid rgba(56, 189, 248, 0.35)",
                    background: "rgba(56, 189, 248, 0.1)",
                    color: "#7dd3fc",
                    cursor: "pointer",
                  }}
                >
                  Try allbirds.com
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDomainInput("gymshark.com");
                    setKeywordInput("");
                  }}
                  style={{
                    fontSize: 11,
                    padding: "4px 10px",
                    borderRadius: 999,
                    border: "1px solid rgba(56, 189, 248, 0.35)",
                    background: "rgba(56, 189, 248, 0.1)",
                    color: "#7dd3fc",
                    cursor: "pointer",
                  }}
                >
                  Try gymshark.com (auto-prompt)
                </button>
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                style={{
                  padding: "12px 24px",
                  borderRadius: 10,
                  border: "none",
                  background: isSubmitting ? "#475569" : "linear-gradient(135deg, #6366f1, #0ea5e9)",
                  color: "#fff",
                  fontWeight: 700,
                  fontSize: 15,
                  cursor: isSubmitting ? "wait" : "pointer",
                }}
              >
                {isSubmitting && submittingIntent === "check_rank"
                  ? "Scanning Live AI Answers..."
                  : "Check My AI Visibility Free →"}
              </button>
            </div>
          </Form>

          {actionData && !actionData.ok && actionData.step === "error" && (
            <div
              style={{
                marginTop: 14,
                padding: "10px 14px",
                borderRadius: 10,
                background: "rgba(239, 68, 68, 0.15)",
                border: "1px solid rgba(239, 68, 68, 0.4)",
                color: "#fca5a5",
                fontSize: 13,
              }}
            >
              ⚠ {actionData.error}
            </div>
          )}
        </div>

        {/* Live Result Preview */}
        {lastChecked && (
          <div
            style={{
              background: "rgba(15, 23, 42, 0.9)",
              border: "1px solid rgba(99, 102, 241, 0.4)",
              borderRadius: 16,
              padding: 24,
              marginBottom: 28,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 18 }}>
              <div>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>
                  Live Observation · {lastChecked.report.engineLabel} · {lastChecked.checkedAt.slice(0, 16).replace("T", " ")} UTC
                </div>
                <h2 style={{ margin: "4px 0 0", fontSize: 20 }}>
                  {lastChecked.storeDomain} for &ldquo;{lastChecked.keyword}&rdquo;
                </h2>
                {lastChecked.reportId && (
                  <div style={{ marginTop: 8 }}>
                    <a
                      href={`/report/${lastChecked.reportId}`}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: "inline-block",
                        fontSize: 12,
                        fontWeight: 700,
                        color: "#7dd3fc",
                        background: "rgba(14, 165, 233, 0.15)",
                        border: "1px solid rgba(14, 165, 233, 0.4)",
                        padding: "4px 10px",
                        borderRadius: 8,
                        textDecoration: "none",
                      }}
                    >
                      🔗 Open Shareable Scorecard (/report/{lastChecked.reportId.slice(0, 8)}…) ↗
                    </a>
                  </div>
                )}
              </div>
              <div
                style={{
                  padding: "8px 16px",
                  borderRadius: 999,
                  fontWeight: 800,
                  fontSize: 15,
                  background: lastChecked.report.rank ? "rgba(16, 185, 129, 0.2)" : "rgba(239, 68, 68, 0.2)",
                  color: lastChecked.report.rank ? "#6ee7b7" : "#fca5a5",
                  border: lastChecked.report.rank ? "1px solid rgba(16, 185, 129, 0.4)" : "1px solid rgba(239, 68, 68, 0.4)",
                }}
              >
                {lastChecked.report.rank
                  ? `Position #${lastChecked.report.rank} in This Live Observation`
                  : "Not Mentioned in This Live Observation"}
              </div>
            </div>

            {/* Live Technical Storefront Crawl Report */}
            {lastChecked.crawl && (
              <div
                style={{
                  marginBottom: 20,
                  padding: 16,
                  borderRadius: 12,
                  background: "rgba(30, 41, 59, 0.78)",
                  border: "1px solid rgba(56, 189, 248, 0.3)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "#e2e8f0", display: "flex", alignItems: "center", gap: 8 }}>
                      <span>Direct Storefront Technical Crawl</span>
                      {lastChecked.crawl.isShopify && (
                        <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 999, background: "rgba(16, 185, 129, 0.2)", color: "#6ee7b7", border: "1px solid rgba(16, 185, 129, 0.4)" }}>
                          Shopify Store Detected
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
                      Real HTTP check of robots.txt, raw no-JS HTML, JSON-LD &amp; /llms.txt
                      {lastChecked.keywordAutoDetected ? ` · Auto-generated buyer query: "${lastChecked.keyword}"` : ""}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12 }}>
                    <span style={{ fontWeight: 800, fontSize: 15, color: lastChecked.crawl.technicalScore >= 70 ? "#6ee7b7" : "#fcd34d" }}>
                      {lastChecked.crawl.technicalScore}/100 You
                    </span>
                    <span style={{ color: "#94a3b8" }}>· {lastChecked.crawl.baselineScore} Baseline</span>
                    <span style={{ color: "#7dd3fc" }}>· {lastChecked.crawl.topStoresScore} Top Stores</span>
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10 }}>
                  {lastChecked.crawl.findings.map((f, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: "10px 12px",
                        borderRadius: 9,
                        background: "rgba(15, 23, 42, 0.75)",
                        border:
                          f.status === "pass"
                            ? "1px solid rgba(16, 185, 129, 0.35)"
                            : f.status === "fail"
                              ? "1px solid rgba(239, 68, 68, 0.35)"
                              : "1px solid rgba(245, 158, 11, 0.35)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                        <span style={{ fontSize: 12, fontWeight: 700, color: f.status === "pass" ? "#6ee7b7" : f.status === "fail" ? "#fca5a5" : "#fcd34d" }}>
                          {f.status === "pass" ? "✓" : f.status === "fail" ? "✕" : "⚠"} {f.label}
                        </span>
                        {f.effort !== "ok" && (
                          <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 6, background: "rgba(148, 163, 184, 0.15)", color: "#cbd5e1" }}>
                            {f.effort}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: "#cbd5e1", lineHeight: 1.5 }}>{f.detail}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* AI-Ready Badge (Unlocked when technicalScore >= 70 or mentioned in AI answer) */}
            {lastChecked.crawl && (lastChecked.crawl.technicalScore >= 70 || lastChecked.report.rank !== null) && (
              <div
                style={{
                  marginBottom: 20,
                  padding: "12px 14px",
                  borderRadius: 10,
                  background: "rgba(16, 185, 129, 0.1)",
                  border: "1px solid rgba(16, 185, 129, 0.35)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: "#6ee7b7" }}>
                    🏅 You Earned the RankPulse AI-Ready Store Badge ({lastChecked.crawl.technicalScore}/100)
                  </div>
                  <div style={{ fontSize: 11, color: "#cbd5e1", marginTop: 2 }}>
                    Embed this verified badge in your Shopify footer to signal structured AI readiness to shoppers.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const snippet = `<a href="https://rankpulse-geo-staging-585472031705.europe-west1.run.app/check" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;background:#0f172a;color:#6ee7b7;font:600 12px system-ui,sans-serif;text-decoration:none;border:1px solid #10b981;">✓ Verified AI-Ready Store (${lastChecked.crawl?.technicalScore}/100) · RankPulse</a>`;
                    if (typeof navigator !== "undefined" && navigator.clipboard) {
                      navigator.clipboard.writeText(snippet).then(() => setBadgeCopied(true)).catch(() => {});
                    }
                  }}
                  style={{
                    padding: "7px 14px",
                    borderRadius: 8,
                    border: "1px solid rgba(16, 185, 129, 0.5)",
                    background: badgeCopied ? "#10b981" : "rgba(16, 185, 129, 0.2)",
                    color: badgeCopied ? "#052e16" : "#6ee7b7",
                    fontWeight: 700,
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  {badgeCopied ? "✓ HTML Badge Copied" : "Copy Embed HTML"}
                </button>
              </div>
            )}

            {/* Top 3 Competitors */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#cbd5e1", marginBottom: 10 }}>
                Top 5 Brands Currently Winning This AI Prompt:
              </div>
              <div style={{ display: "grid", gap: 10 }}>
                {lastChecked.report.top3.map((b) => (
                  <div
                    key={b.rank}
                    style={{
                      background: "rgba(30, 41, 59, 0.7)",
                      border: "1px solid rgba(148, 163, 184, 0.15)",
                      borderRadius: 10,
                      padding: "10px 14px",
                      display: "flex",
                      gap: 12,
                      alignItems: "flex-start",
                    }}
                  >
                    <span
                      style={{
                        background: "#312e81",
                        color: "#c7d2fe",
                        fontWeight: 800,
                        fontSize: 12,
                        padding: "3px 8px",
                        borderRadius: 6,
                      }}
                    >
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

            {/* Live Answer Evidence & Citations */}
            {(lastChecked.report.summary || lastChecked.report.citations.length > 0) && (
              <div style={{ marginBottom: 20, padding: "12px 14px", borderRadius: 10, background: "rgba(30, 41, 59, 0.7)", border: "1px solid rgba(148, 163, 184, 0.2)" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#93c5fd", marginBottom: 6 }}>
                  Live Observation Summary &amp; Cited Sources:
                </div>
                {lastChecked.report.summary && (
                  <div style={{ fontSize: 13, color: "#e2e8f0", lineHeight: 1.6, marginBottom: lastChecked.report.citations.length > 0 ? 10 : 0 }}>
                    {lastChecked.report.summary}
                  </div>
                )}
                {lastChecked.report.citations.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: lastChecked.report.rawAnswer ? 10 : 0 }}>
                    {lastChecked.report.citations.map((url, idx) => {
                      let hostLabel = `Source #${idx + 1}`;
                      try {
                        hostLabel = new URL(url).hostname.replace(/^www\./, "");
                      } catch {
                        // keep fallback
                      }
                      return (
                        <a
                          key={idx}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            fontSize: 11,
                            color: "#7dd3fc",
                            background: "rgba(14, 165, 233, 0.12)",
                            border: "1px solid rgba(14, 165, 233, 0.3)",
                            borderRadius: 6,
                            padding: "3px 8px",
                            textDecoration: "none",
                          }}
                        >
                          {hostLabel} ↗
                        </a>
                      );
                    })}
                  </div>
                )}
                {lastChecked.report.rawAnswer && (
                  <details style={{ marginTop: 6 }}>
                    <summary style={{ fontSize: 12, color: "#94a3b8", cursor: "pointer", fontWeight: 600 }}>
                      View Raw Perplexity Response Payload
                    </summary>
                    <pre
                      style={{
                        marginTop: 8,
                        padding: 10,
                        borderRadius: 8,
                        background: "#0f172a",
                        color: "#cbd5e1",
                        fontSize: 11,
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                        maxHeight: 220,
                        overflowY: "auto",
                      }}
                    >
                      {lastChecked.report.rawAnswer}
                    </pre>
                  </details>
                )}
              </div>
            )}

            {/* Teaser Gap */}
            <div style={{ marginBottom: 20, padding: "12px 14px", borderRadius: 10, background: "rgba(245, 158, 11, 0.1)", border: "1px solid rgba(245, 158, 11, 0.3)" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#fcd34d", marginBottom: 4 }}>
                Model-Inferred Signal Gap (based on live answer, not a direct crawl of your store):
              </div>
              <div style={{ fontSize: 13, color: "#fde68a" }}>{lastChecked.report.gapPreview}</div>
            </div>

            {/* Email Gate for Action Checklist & Waitlist */}
            {!unlockedChecklist ? (
              <div
                style={{
                  background: "linear-gradient(135deg, rgba(99, 102, 241, 0.18), rgba(14, 165, 233, 0.15))",
                  border: "1px solid rgba(99, 102, 241, 0.45)",
                  borderRadius: 12,
                  padding: 20,
                }}
              >
                <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 6 }}>
                  Unlock Your Shopify Fix Checklist + Early Access Notification
                </div>
                <p style={{ fontSize: 13, color: "#cbd5e1", margin: "0 0 14px", lineHeight: 1.5 }}>
                  Leave your email to unlock the step-by-step Shopify GEO fix checklist and get notified as soon as
                  RankPulse launches on the Shopify App Store.
                </p>
                <Form method="post" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <input type="hidden" name="intent" value="join_waitlist" />
                  <input type="hidden" name="storeDomain" value={lastChecked.storeDomain} />
                  <input type="hidden" name="keyword" value={lastChecked.keyword} />
                  <input type="hidden" name="lastRank" value={lastChecked.report.rank ?? ""} />
                  <input type="hidden" name="topBrands" value={lastChecked.report.top3.map((b) => b.brand).join("|")} />
                  <input type="hidden" name="citationsCount" value={String(lastChecked.report.citations.length)} />
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <input
                      type="email"
                      name="email"
                      required
                      maxLength={120}
                      placeholder="you@yourstore.com"
                      style={{
                        flex: "1 1 240px",
                        padding: "11px 14px",
                        borderRadius: 10,
                        border: "1px solid #6366f1",
                        background: "#0f172a",
                        color: "#f8fafc",
                        fontSize: 14,
                      }}
                    />
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      style={{
                        padding: "11px 20px",
                        borderRadius: 10,
                        border: "none",
                        background: "#22c55e",
                        color: "#052e16",
                        fontWeight: 800,
                        fontSize: 14,
                        cursor: "pointer",
                      }}
                    >
                      {isSubmitting && submittingIntent === "join_waitlist"
                        ? "Unlocking..."
                        : "Unlock Checklist & Join Waitlist"}
                    </button>
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#cbd5e1", cursor: "pointer" }}>
                    <input type="checkbox" name="consent" required />
                    <span>
                      I agree to receive launch updates from RankPulse and accept the{" "}
                      <a href="/privacy" target="_blank" rel="noreferrer" style={{ color: "#7dd3fc" }}>
                        Privacy Policy
                      </a>{" "}
                      (unsubscribe anytime).
                    </span>
                  </label>
                </Form>
                {actionData && !actionData.ok && actionData.step === "waitlist_error" && (
                  <div style={{ color: "#fca5a5", fontSize: 12, marginTop: 8 }}>⚠ {actionData.error}</div>
                )}
              </div>
            ) : (
              <div
                style={{
                  background: "rgba(16, 185, 129, 0.1)",
                  border: "1px solid rgba(16, 185, 129, 0.35)",
                  borderRadius: 12,
                  padding: 20,
                }}
              >
                <div style={{ fontWeight: 800, fontSize: 15, color: "#6ee7b7", marginBottom: 10 }}>
                  ✓ You&apos;re on the Waitlist ({joinedEmail}) — Fix Checklist Unlocked
                </div>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#e2e8f0", marginBottom: 6 }}>
                  Recommended Shopify GEO Actions:
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, color: "#cbd5e1", fontSize: 13, lineHeight: 1.7 }}>
                  {unlockedChecklist.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div style={{ textAlign: "center", fontSize: 12, color: "#64748b", marginTop: 32 }}>
          RankPulse Labs · Built for Shopify Merchants ·{" "}
          <a href="/privacy" style={{ color: "#94a3b8", textDecoration: "underline" }}>
            Privacy Policy
          </a>
        </div>
      </div>
    </div>
  );
}
