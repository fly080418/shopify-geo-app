import { samplePrice } from "../services/price-evidence";
import { createHash, timingSafeEqual } from "node:crypto";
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
import { auditAiHallucination, checkLiveAiRank, type CitationEngine } from "../services/llm-optimizer.server";
import { sendCheckChecklistEmail, sendLeadNotificationEmail } from "../services/mailer.server";

const CHECK_SITE_URL = (process.env.SHOPIFY_APP_URL || "https://rankpulsegeo.com").replace(/\/$/, "");

export const meta: MetaFunction = () => {
  const title = "Free AI Search Visibility Checker for Shopify Stores | RankPulse";
  const desc =
    "Check if Perplexity or ChatGPT recommends your Shopify store in live web answers. See your rank, top competing brands, the sources cited and what to fix. Free, no login.";
  const image = `${CHECK_SITE_URL}/og-image`;
  return [
    { title },
    { name: "description", content: desc },
    { tagName: "link", rel: "canonical", href: `${CHECK_SITE_URL}/check` },
    { property: "og:title", content: title },
    { property: "og:description", content: desc },
    { property: "og:type", content: "website" },
    { property: "og:url", content: `${CHECK_SITE_URL}/check` },
    { property: "og:image", content: image },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: desc },
    { name: "twitter:image", content: image },
  ];
};

const checkJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "RankPulse Free AI Visibility Checker",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  url: `${CHECK_SITE_URL}/check`,
  description:
    "Free live audit that checks whether AI shopping answers mention a Shopify store, which competitors are recommended, and whether the storefront is readable by AI crawlers.",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
};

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

function isAdminCheckBypass(request: Request): boolean {
  const secret = (process.env.ADMIN_SECRET || "").trim();
  if (secret.length < 8) return false;
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)rp_check_bypass=([^;]+)/);
  const token = match ? decodeURIComponent(match[1]) : "";
  if (!token) return false;
  const expected = createHash("sha256").update(`rp-check-bypass:${secret}`).digest("hex");
  if (token.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(token), Buffer.from(expected));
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

    // 异步发送真实修复清单邮件（需配置 RESEND_API_KEY；未配置时安全跳过）
    sendCheckChecklistEmail({
      to: email,
      storeDomain,
      keyword: keyword || storeDomain,
      checklist: tailoredChecklist,
    }).catch(() => {});

    // 同步给站长/运营发一封新线索通知（LEAD_NOTIFY_EMAIL，默认取 MAIL_FROM 地址）
    sendLeadNotificationEmail({
      email,
      storeDomain,
      keyword,
      lastRank,
      createdAt: new Date().toISOString(),
    }).catch(() => {});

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

    const bypassLimit = isAdminCheckBypass(request);

    if (!bypassLimit) {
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
    }

    let budgetClaimed: { count: number };
    try {
      budgetClaimed = await prisma.publicCheckDay.updateMany({
        where: { day: dailyKey, count: { lt: maxDaily } },
        data: { count: { increment: 1 } },
      });
    } catch (dbErr) {
      if (!bypassLimit) {
        await prisma.publicCheckDay
          .updateMany({ where: { day: ipHourKey, count: { gt: 0 } }, data: { count: { decrement: 1 } } })
          .catch(() => {});
      }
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
      if (!bypassLimit) {
        await prisma.publicCheckDay
          .updateMany({ where: { day: ipHourKey, count: { gt: 0 } }, data: { count: { decrement: 1 } } })
          .catch(() => {});
      }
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
      const selectedEngineRaw = String(fd.get("engine") || "perplexity").toLowerCase();
      const selectedEngine: CitationEngine = selectedEngineRaw === "chatgpt" ? "chatgpt" : "perplexity";
      const sampleProductRaw = sanitizeInput(String(fd.get("sampleProduct") || ""), 100);

      const crawl = await crawlStoreAiReadiness(storeDomain);
      const effectiveKeyword = keyword || crawl.suggestedKeyword;
      const keywordAutoDetected = !keyword;

      const sample = samplePrice(sampleProductRaw);
      const parsedSampleTitle = sample?.title ?? "";
      const parsedSamplePrice = sample?.price ?? "";

      const [result, priceAudit] = await Promise.all([
        checkLiveAiRank({
          query: effectiveKeyword,
          brandOrDomain: storeDomain,
          engine: selectedEngine,
        }).catch(async (primaryErr) => {
          if (selectedEngine === "chatgpt") {
            console.warn("[/check] chatgpt engine failed, falling back to perplexity:", primaryErr);
            return checkLiveAiRank({
              query: effectiveKeyword,
              brandOrDomain: storeDomain,
              engine: "perplexity",
            });
          }
          throw primaryErr;
        }),
        parsedSampleTitle && parsedSamplePrice
          ? auditAiHallucination({
              shopDomain: storeDomain,
              engine: selectedEngine,
              product: {
                title: parsedSampleTitle,
                price: parsedSamplePrice,
                currencyCode: "USD",
                vendor: storeDomain.replace(/^www\./i, "").split(".")[0] || storeDomain,
                productType: "",
                description: "",
                hasGeoMetafield: crawl.hasJsonLd,
              },
            }).catch(() => null)
          : Promise.resolve(null),
      ]);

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
        priceAudit,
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
      const refunds: Promise<unknown>[] = [
        prisma.publicCheckDay
          .updateMany({ where: { day: dailyKey, count: { gt: 0 } }, data: { count: { decrement: 1 } } })
          .catch(() => {}),
      ];
      if (!bypassLimit) {
        refunds.push(
          prisma.publicCheckDay
            .updateMany({ where: { day: ipHourKey, count: { gt: 0 } }, data: { count: { decrement: 1 } } })
            .catch(() => {})
        );
      }
      await Promise.all(refunds);
      console.error("[/check] live AI check failed:", err);
      const rawMsg = err instanceof Error ? err.message : String(err);
      const codeHint = rawMsg.match(/HTTP \d{3}/i)?.[0] || (rawMsg.includes("Timeout") || rawMsg.includes("abort") ? "Upstream Timeout" : rawMsg.includes("JSON") ? "Parse Error" : "");
      return json(
        {
          ok: false,
          step: "error" as const,
          error: `Live AI search is temporarily unavailable${codeHint ? ` (${codeHint})` : ""}. Please try again in a few minutes.`,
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
  const [contentTab, setContentTab] = useState<"blog" | "medium" | "youtube">("blog");
  const [contentCopied, setContentCopied] = useState(false);
  const [scanElapsed, setScanElapsed] = useState(0);
  const [demoAfter, setDemoAfter] = useState(false);
  const [demoPaused, setDemoPaused] = useState(false);
  const [engineInput, setEngineInput] = useState<"perplexity" | "chatgpt">("perplexity");
  const [sampleProductInput, setSampleProductInput] = useState("");

  useEffect(() => {
    if (demoPaused) return;
    const t = setInterval(() => setDemoAfter((prev) => !prev), 3600);
    return () => clearInterval(t);
  }, [demoPaused]);

  const isScanning = isSubmitting && submittingIntent === "check_rank";

  useEffect(() => {
    if (!isScanning) {
      setScanElapsed(0);
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      setScanElapsed(Math.min(30, (Date.now() - start) / 1000));
    }, 100);
    return () => clearInterval(timer);
  }, [isScanning]);

  const [lastChecked, setLastChecked] = useState<{
    storeDomain: string;
    keyword: string;
    keywordAutoDetected?: boolean;
    checkedAt: string;
    reportId?: string;
    crawl?: StoreCrawlReadiness;
    priceAudit?: {
      productTitle: string;
      actualPrice: string;
      aiClaimedPrice: string;
      status: string;
      engineLabel: string;
      discrepancies: string[];
    } | null;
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
        priceAudit: (actionData as { priceAudit?: typeof lastChecked extends null ? never : NonNullable<typeof lastChecked>["priceAudit"] }).priceAudit ?? null,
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
      className="rp-check-bg"
      style={{
        fontFamily: "Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        minHeight: "100vh",
        color: "#0F172A",
        padding: "32px 20px 84px",
        position: "relative",
        overflowX: "hidden",
      }}
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(checkJsonLd) }} />
      <style>{`
        @keyframes rpAurora1 {
          0%, 100% { transform: translate(0, 0) scale(1); }
          50% { transform: translate(40px, 24px) scale(1.08); }
        }
        @keyframes rpAurora2 {
          0%, 100% { transform: translate(0, 0) scale(1); }
          50% { transform: translate(-36px, -20px) scale(1.06); }
        }
        @keyframes rpFadeUp {
          from { opacity: 0; transform: translateY(18px) scale(0.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes rpPulse {
          0%, 100% { transform: scale(1); opacity: 1; box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.55); }
          50% { transform: scale(1.2); opacity: 0.85; box-shadow: 0 0 0 8px rgba(16, 185, 129, 0); }
        }
        @keyframes rpShimmer {
          0% { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
        @keyframes rpBtnSweep {
          0% { transform: translateX(-140%) skewX(-22deg); }
          35%, 100% { transform: translateX(260%) skewX(-22deg); }
        }
        @keyframes rpMarquee {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        @keyframes rpGradientShift {
          0%, 100% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
        }
        @keyframes rpBorderSpin {
          0% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
        }
        @keyframes rpScanLine {
          0% { transform: translateY(-100%); opacity: 0; }
          20% { opacity: 0.7; }
          80% { opacity: 0.7; }
          100% { transform: translateY(420%); opacity: 0; }
        }
        .rp-glow-border {
          position: relative;
          padding: 2px;
          border-radius: 18px;
          background: linear-gradient(120deg, #10B981, #2563EB, #8B5CF6, #10B981);
          background-size: 300% 300%;
          animation: rpBorderSpin 6s ease infinite;
          box-shadow: 0 20px 50px -12px rgba(15, 23, 42, 0.14), 0 0 30px -6px rgba(16, 185, 129, 0.18);
        }
        .rp-scan-line {
          position: absolute;
          left: 0;
          right: 0;
          height: 54px;
          background: linear-gradient(180deg, transparent, rgba(16, 185, 129, 0.14), transparent);
          pointer-events: none;
          animation: rpScanLine 3.6s ease-in-out infinite;
        }
        .rp-sim-panel {
          transition: all 0.45s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .rp-check-bg {
          background-color: #FAFAFA;
          background-image: radial-gradient(rgba(15, 23, 42, 0.055) 1px, transparent 1px);
          background-size: 24px 24px;
        }
        .rp-aurora-1 {
          position: fixed;
          top: -140px;
          left: -120px;
          width: 520px;
          height: 520px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(16, 185, 129, 0.14) 0%, rgba(16, 185, 129, 0) 70%);
          pointer-events: none;
          z-index: 0;
          animation: rpAurora1 14s ease-in-out infinite;
        }
        .rp-aurora-2 {
          position: fixed;
          top: 80px;
          right: -140px;
          width: 560px;
          height: 560px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(37, 99, 235, 0.11) 0%, rgba(37, 99, 235, 0) 70%);
          pointer-events: none;
          z-index: 0;
          animation: rpAurora2 16s ease-in-out infinite;
        }
        .rp-fade-up { animation: rpFadeUp 0.55s cubic-bezier(0.16, 1, 0.3, 1) both; }
        .rp-pulse-dot { animation: rpPulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite; }
        .rp-btn {
          position: relative;
          overflow: hidden;
          transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s ease, background-color 0.2s ease;
        }
        .rp-btn::after {
          content: "";
          position: absolute;
          top: 0;
          left: 0;
          width: 42%;
          height: 100%;
          background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.26), transparent);
          animation: rpBtnSweep 3.8s ease-in-out infinite;
          pointer-events: none;
        }
        .rp-btn:hover:not(:disabled) {
          transform: translateY(-2px) scale(1.01);
          box-shadow: 0 12px 28px -6px rgba(15, 23, 42, 0.25), 0 0 0 3px rgba(16, 185, 129, 0.14);
        }
        .rp-btn:active:not(:disabled) { transform: translateY(0) scale(0.99); }
        .rp-card-hover {
          transition: transform 0.24s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.24s ease, box-shadow 0.24s ease;
          backdrop-filter: blur(8px);
        }
        .rp-card-hover:hover {
          transform: translateY(-4px);
          border-color: rgba(16, 185, 129, 0.45) !important;
          box-shadow: 0 18px 36px -10px rgba(15, 23, 42, 0.1), 0 0 0 1px rgba(16, 185, 129, 0.12);
        }
        .rp-chip { transition: all 0.18s cubic-bezier(0.16, 1, 0.3, 1); }
        .rp-chip:hover {
          background-color: #ECFDF5 !important;
          border-color: #10B981 !important;
          color: #047857 !important;
          transform: translateY(-1.5px);
          box-shadow: 0 4px 12px rgba(16, 185, 129, 0.14);
        }
        .rp-shimmer-bar {
          background: linear-gradient(90deg, #10B981 0%, #34D399 42%, #2563EB 50%, #34D399 58%, #10B981 100%);
          background-size: 200% 100%;
          animation: rpShimmer 1.6s linear infinite;
        }
        .rp-marquee-wrap {
          overflow: hidden;
          position: relative;
          mask-image: linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent);
          -webkit-mask-image: linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent);
          margin: 0 auto 28px;
        }
        .rp-marquee-track {
          display: flex;
          gap: 12px;
          width: max-content;
          animation: rpMarquee 26s linear infinite;
        }
        .rp-marquee-wrap:hover .rp-marquee-track { animation-play-state: paused; }
        .rp-marquee-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 14px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.9);
          border: 1px solid #E2E8F0;
          font-size: 12px;
          font-weight: 600;
          color: #334155;
          white-space: nowrap;
          box-shadow: 0 2px 6px rgba(15, 23, 42, 0.03);
        }
        .rp-gradient-text {
          background: linear-gradient(90deg, #0F172A 0%, #10B981 50%, #2563EB 100%);
          background-size: 200% auto;
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
          animation: rpGradientShift 6s ease infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .rp-aurora-1, .rp-aurora-2, .rp-fade-up, .rp-pulse-dot, .rp-btn::after, .rp-marquee-track, .rp-shimmer-bar, .rp-glow-border, .rp-scan-line, .rp-gradient-text {
            animation: none !important;
          }
          .rp-sim-panel, .rp-card-hover, .rp-btn, .rp-chip {
            transition: none !important;
          }
        }
      `}</style>
      <div className="rp-aurora-1" />
      <div className="rp-aurora-2" />
      <div style={{ maxWidth: 880, margin: "0 auto", position: "relative", zIndex: 1 }}>
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 48,
            paddingBottom: 18,
            borderBottom: "1px solid #E2E8F0",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                display: "inline-flex",
                width: 32,
                height: 32,
                borderRadius: 9,
                background: "#0F172A",
                color: "#FFFFFF",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 900,
                fontSize: 16,
              }}
            >
              R
            </span>
            <span style={{ fontWeight: 800, fontSize: 17, letterSpacing: "-0.02em", color: "#0F172A" }}>
              RankPulse{" "}
              <span style={{ color: "#10B981", fontWeight: 700, fontSize: 12, marginLeft: 4 }}>
                AI Search &amp; Price Guard
              </span>
            </span>
          </div>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              fontSize: 12,
              background: "#ECFDF5",
              border: "1px solid #A7F3D0",
              color: "#047857",
              padding: "5px 12px",
              borderRadius: 999,
              fontWeight: 700,
            }}
          >
            <span
              className="rp-pulse-dot"
              style={{ width: 7, height: 7, borderRadius: 999, background: "#10B981", display: "inline-block" }}
            />
            FREE · NO LOGIN · NO CREDIT CARD
          </span>
        </div>

        {/* Hero */}
        <div style={{ textAlign: "center", marginBottom: 34 }}>
          <div
            style={{
              display: "inline-block",
              fontSize: 12,
              fontWeight: 700,
              color: "#475569",
              background: "#FFFFFF",
              border: "1px solid #E2E8F0",
              padding: "4px 12px",
              borderRadius: 999,
              marginBottom: 14,
            }}
          >
            Built for Shopify Stores &amp; Agencies
          </div>
          <h1
            className="rp-fade-up"
            style={{
              fontSize: "clamp(30px, 5vw, 48px)",
              fontWeight: 900,
              lineHeight: 1.12,
              margin: "0 0 14px",
              letterSpacing: "-0.035em",
              color: "#0F172A",
            }}
          >
            Does AI recommend your Shopify store—or{" "}
            <span className="rp-gradient-text">your competitors?</span>
          </h1>
          <p className="rp-fade-up" style={{ fontSize: 16, color: "#475569", maxWidth: 650, margin: "0 auto", lineHeight: 1.65 }}>
            Enter your store domain for a free 15-second live audit. We crawl your{" "}
            <strong style={{ color: "#0F172A" }}>robots.txt, no-JS price markup &amp; JSON-LD</strong>, then run a live
            Perplexity search to show who takes the top 5 slots and which sources AI cites.
          </p>
        </div>

        {/* Live AI Engines & Signals Marquee */}
        <div className="rp-marquee-wrap" aria-hidden="true">
          <div className="rp-marquee-track">
            {[
              "⚡ ChatGPT Shopping",
              "🔍 Perplexity Sonar",
              "🛡️ Price Error Guard",
              "🤖 GPTBot & ClaudeBot",
              "🧩 Product JSON-LD",
              "📄 /agents.md Discovery",
              "✨ Google AI Overview",
              "🖼️ 2K AI Image Studio",
              "⚡ ChatGPT Shopping",
              "🔍 Perplexity Sonar",
              "🛡️ Price Error Guard",
              "🤖 GPTBot & ClaudeBot",
              "🧩 Product JSON-LD",
              "📄 /agents.md Discovery",
              "✨ Google AI Overview",
              "🖼️ 2K AI Image Studio",
            ].map((item, idx) => (
              <span key={idx} className="rp-marquee-pill">
                {item}
              </span>
            ))}
          </div>
        </div>

        {/* Input Card with Animated Conic/Gradient Glow Border */}
        <div className="rp-glow-border" style={{ marginBottom: 32 }}>
        <div
          style={{
            background: "#FFFFFF",
            borderRadius: 16,
            padding: 24,
          }}
        >
          <Form method="post" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
            <input type="hidden" name="intent" value="check_rank" />
            <input type="hidden" name="engine" value={engineInput} />
            <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "#334155" }}>AI Engine to Audit:</span>
              <div style={{ display: "inline-flex", background: "#F1F5F9", padding: 3, borderRadius: 10, border: "1px solid #E2E8F0" }}>
                {(["perplexity", "chatgpt"] as const).map((eng) => (
                  <button
                    key={eng}
                    type="button"
                    onClick={() => setEngineInput(eng)}
                    style={{
                      padding: "6px 14px",
                      borderRadius: 8,
                      border: "none",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                      background: engineInput === eng ? "#0F172A" : "transparent",
                      color: engineInput === eng ? "#FFFFFF" : "#475569",
                      transition: "all 0.18s ease",
                    }}
                  >
                    {eng === "perplexity" ? "Perplexity (Web Sonar)" : "ChatGPT (OpenAI Search)"}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
              <label style={{ display: "block", fontSize: 12, lineHeight: "18px", minHeight: 18, color: "#334155", marginBottom: 6, fontWeight: 700, whiteSpace: "nowrap" }}>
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
                  height: 44,
                  lineHeight: "20px",
                  boxSizing: "border-box",
                  padding: "11px 14px",
                  borderRadius: 10,
                  border: "1px solid #CBD5E1",
                  background: "#FFFFFF",
                  color: "#0F172A",
                  fontSize: 14,
                }}
              />
            </div>
            <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
              <label style={{ display: "block", fontSize: 12, lineHeight: "18px", minHeight: 18, color: "#334155", marginBottom: 6, fontWeight: 700, whiteSpace: "nowrap" }}>
                What Buyers Ask AI <span style={{ color: "#64748B", fontWeight: 400 }}>(Optional)</span>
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
                  height: 44,
                  lineHeight: "20px",
                  boxSizing: "border-box",
                  padding: "11px 14px",
                  borderRadius: 10,
                  border: "1px solid #CBD5E1",
                  background: "#FFFFFF",
                  color: "#0F172A",
                  fontSize: 14,
                }}
              />
            </div>
            <div style={{ gridColumn: "1 / -1", display: "flex", flexDirection: "column" }}>
              <label style={{ display: "block", fontSize: 12, lineHeight: "18px", color: "#334155", marginBottom: 6, fontWeight: 700 }}>
                🛡️ Optional Price Error Guard Check <span style={{ color: "#64748B", fontWeight: 400 }}>(Flagship product name + live USD price, e.g. Wool Runner $98)</span>
              </label>
              <input
                type="text"
                name="sampleProduct"
                maxLength={100}
                value={sampleProductInput}
                onChange={(e) => setSampleProductInput(e.target.value)}
                placeholder="e.g. Wool Runner $98 — check if AI quotes the wrong price"
                style={{
                  width: "100%",
                  height: 44,
                  lineHeight: "20px",
                  boxSizing: "border-box",
                  padding: "11px 14px",
                  borderRadius: 10,
                  border: "1px solid #CBD5E1",
                  background: "#FFFFFF",
                  color: "#0F172A",
                  fontSize: 14,
                }}
              />
            </div>
            <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginTop: 4 }}>
              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <span style={{ fontSize: 12, color: "#64748B", fontWeight: 500 }}>Try an example:</span>
                <button
                  type="button"
                  onClick={() => {
                    setDomainInput("allbirds.com");
                    setKeywordInput("best merino wool running shoes");
                  }}
                  style={{
                    fontSize: 12,
                    padding: "4px 10px",
                    borderRadius: 999,
                    border: "1px solid #CBD5E1",
                    background: "#F8FAFC",
                    color: "#0F172A",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  allbirds.com
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDomainInput("gymshark.com");
                    setKeywordInput("");
                  }}
                  style={{
                    fontSize: 12,
                    padding: "4px 10px",
                    borderRadius: 999,
                    border: "1px solid #CBD5E1",
                    background: "#F8FAFC",
                    color: "#0F172A",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  gymshark.com (auto-prompt)
                </button>
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="rp-btn"
                style={{
                  padding: "12px 24px",
                  borderRadius: 10,
                  border: "none",
                  background: isSubmitting ? "#64748B" : "#0F172A",
                  color: "#FFFFFF",
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: isSubmitting ? "wait" : "pointer",
                  boxShadow: "0 4px 12px rgba(15, 23, 42, 0.15)",
                }}
              >
                {isScanning
                  ? `Scanning (${scanElapsed.toFixed(1)}s)...`
                  : "Run Free AI Audit →"}
              </button>
            </div>
          </Form>

          {/* Live Multi-Step Scanning Progress Card (Vosaire/Kedra style) */}
          {isScanning && (
            <div
              className="rp-fade-up"
              style={{
                marginTop: 18,
                padding: "16px 18px",
                borderRadius: 12,
                background: "#F8FAFC",
                border: "1px solid #E2E8F0",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 800, color: "#0F172A", display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="rp-pulse-dot" style={{ width: 8, height: 8, borderRadius: 999, background: "#10B981", display: "inline-block" }} />
                  Live AI &amp; Storefront Audit in Progress
                </span>
                <span style={{ fontSize: 12, fontWeight: 700, color: "#047857", fontVariantNumeric: "tabular-nums" }}>
                  {scanElapsed.toFixed(1)}s
                </span>
              </div>
              <div style={{ height: 6, borderRadius: 999, background: "#E2E8F0", overflow: "hidden", marginBottom: 12 }}>
                <div
                  className="rp-shimmer-bar"
                  style={{
                    height: "100%",
                    width: `${Math.min(94, Math.max(12, scanElapsed * 9))}%`,
                    borderRadius: 999,
                    transition: "width 0.2s ease",
                  }}
                />
              </div>
              <div style={{ display: "grid", gap: 6, fontSize: 12 }}>
                <div style={{ color: scanElapsed >= 2.2 ? "#047857" : "#0F172A", fontWeight: scanElapsed >= 2.2 ? 700 : 600 }}>
                  {scanElapsed >= 2.2 ? "✓" : "●"} Reading robots.txt &amp; raw no-JS storefront HTML…
                </div>
                <div style={{ color: scanElapsed >= 4.5 ? "#047857" : scanElapsed >= 2.2 ? "#0F172A" : "#94A3B8", fontWeight: scanElapsed >= 4.5 ? 700 : 500 }}>
                  {scanElapsed >= 4.5 ? "✓" : scanElapsed >= 2.2 ? "●" : "○"} Inspecting JSON-LD price signals &amp; /agents.md…
                </div>
                <div style={{ color: scanElapsed >= 4.5 ? "#0F172A" : "#94A3B8", fontWeight: scanElapsed >= 4.5 ? 600 : 400 }}>
                  {scanElapsed >= 4.5 ? "●" : "○"} Querying live Perplexity web search &amp; extracting Top 5 competitors…
                </div>
              </div>
            </div>
          )}

          {actionData && !actionData.ok && actionData.step === "error" && (
            <div
              style={{
                marginTop: 14,
                padding: "10px 14px",
                borderRadius: 10,
                background: "#FEF2F2",
                border: "1px solid #FECACA",
                color: "#B91C1C",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              ⚠ {actionData.error}
            </div>
          )}
        </div>
        </div>

        {/* Interactive Live AI Shopping Simulator (Before vs After Auto-Animating Showcase) */}
        {!lastChecked && !isScanning && (
          <div
            className="rp-fade-up rp-sim-panel"
            onMouseEnter={() => setDemoPaused(true)}
            onMouseLeave={() => setDemoPaused(false)}
            style={{
              position: "relative",
              overflow: "hidden",
              background: demoAfter
                ? "linear-gradient(135deg, #064E3B 0%, #0F172A 55%, #0F172A 100%)"
                : "linear-gradient(135deg, #1E1B4B 0%, #0F172A 55%, #1F2937 100%)",
              borderRadius: 20,
              padding: 26,
              marginBottom: 32,
              color: "#F8FAFC",
              border: demoAfter ? "1px solid rgba(16, 185, 129, 0.45)" : "1px solid rgba(248, 113, 113, 0.35)",
              boxShadow: demoAfter
                ? "0 24px 60px -15px rgba(16, 185, 129, 0.25)"
                : "0 24px 60px -15px rgba(15, 23, 42, 0.35)",
            }}
          >
            <div className="rp-scan-line" />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 20, position: "relative", zIndex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span
                  className="rp-pulse-dot"
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: 999,
                    background: demoAfter ? "#10B981" : "#F87171",
                    display: "inline-block",
                  }}
                />
                <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: demoAfter ? "#6EE7B7" : "#FCA5A5" }}>
                  {demoAfter ? "ILLUSTRATIVE EXAMPLE · AFTER 1-CLICK FIX (SAMPLE DATA)" : "ILLUSTRATIVE EXAMPLE · SAMPLE SCENARIO (NOT LIVE DATA)"}
                </span>
              </div>
              <div style={{ display: "inline-flex", background: "rgba(255,255,255,0.08)", padding: 4, borderRadius: 999, border: "1px solid rgba(255,255,255,0.12)" }}>
                <button
                  type="button"
                  aria-pressed={!demoAfter}
                  onClick={() => { setDemoPaused(true); setDemoAfter(false); }}
                  style={{
                    padding: "5px 14px",
                    borderRadius: 999,
                    border: "none",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                    background: !demoAfter ? "#EF4444" : "transparent",
                    color: !demoAfter ? "#FFFFFF" : "#CBD5E1",
                    transition: "all 0.25s ease",
                  }}
                >
                  Before
                </button>
                <button
                  type="button"
                  aria-pressed={demoAfter}
                  onClick={() => { setDemoPaused(true); setDemoAfter(true); }}
                  style={{
                    padding: "5px 14px",
                    borderRadius: 999,
                    border: "none",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                    background: demoAfter ? "#10B981" : "transparent",
                    color: demoAfter ? "#FFFFFF" : "#CBD5E1",
                    transition: "all 0.25s ease",
                  }}
                >
                  After RankPulse ✨
                </button>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18, position: "relative", zIndex: 1 }}>
              {/* Left: Simulated AI Answer */}
              <div style={{ background: "rgba(255,255,255,0.06)", borderRadius: 14, padding: 18, border: "1px solid rgba(255,255,255,0.1)" }}>
                <div style={{ fontSize: 11, color: "#94A3B8", fontWeight: 600, marginBottom: 8 }}>
                  Perplexity / ChatGPT Shopping Answer
                </div>
                <div style={{ fontSize: 14, lineHeight: 1.6, color: "#F1F5F9", marginBottom: 12 }}>
                  {demoAfter ? (
                    <>
                      &ldquo;Top pick: <strong style={{ color: "#34D399" }}>Your Shopify Store</strong> — verified live price{" "}
                      <strong style={{ color: "#34D399" }}>$2,629.95 USD</strong> with full specs &amp; in-stock JSON-LD.&rdquo;
                    </>
                  ) : (
                    <>
                      &ldquo;Recommended: <strong style={{ color: "#FCA5A5" }}>Competitor Brand</strong>. Note: Your store is listed at{" "}
                      <strong style={{ color: "#F87171", textDecoration: "line-through" }}>$449.95</strong> (stale price hallucination).&rdquo;
                    </>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: "4px 10px", borderRadius: 999, background: demoAfter ? "rgba(16,185,129,0.2)" : "rgba(239,68,68,0.2)", color: demoAfter ? "#6EE7B7" : "#FCA5A5" }}>
                    {demoAfter ? "✓ Price Verified ($2,629.95)" : "⚠ Price Error: $449 vs $2,629"}
                  </span>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: "4px 10px", borderRadius: 999, background: demoAfter ? "rgba(59,130,246,0.22)" : "rgba(148,163,184,0.18)", color: demoAfter ? "#93C5FD" : "#CBD5E1" }}>
                    {demoAfter ? "★ Cited #1" : "Not in Top 5"}
                  </span>
                </div>
              </div>

              {/* Right: Animated Store GEO Score */}
              <div style={{ background: "rgba(255,255,255,0.06)", borderRadius: 14, padding: 18, border: "1px solid rgba(255,255,255,0.1)", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                  <span style={{ fontSize: 12, color: "#94A3B8", fontWeight: 600 }}>Store GEO Readiness</span>
                  <span style={{ fontSize: 32, fontWeight: 900, color: demoAfter ? "#34D399" : "#F87171", transition: "color 0.35s ease", fontVariantNumeric: "tabular-nums" }}>
                    {demoAfter ? "94" : "54"}
                    <span style={{ fontSize: 14, color: "#94A3B8", fontWeight: 500 }}> / 100</span>
                  </span>
                </div>
                <div style={{ height: 8, borderRadius: 999, background: "rgba(255,255,255,0.12)", overflow: "hidden", margin: "12px 0" }}>
                  <div
                    style={{
                      height: "100%",
                      width: demoAfter ? "94%" : "54%",
                      borderRadius: 999,
                      background: demoAfter ? "linear-gradient(90deg, #10B981, #34D399)" : "linear-gradient(90deg, #EF4444, #F97316)",
                      transition: "width 0.65s cubic-bezier(0.16, 1, 0.3, 1), background 0.35s ease",
                    }}
                  />
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#CBD5E1" }}>
                  <span>{demoAfter ? "✓ JSON-LD 100%" : "✕ Missing JSON-LD"}</span>
                  <span>{demoAfter ? "✓ /agents.md Active" : "✕ No /agents.md"}</span>
                  <span>{demoAfter ? "✓ 2K Studio Images" : "✕ Raw Photos"}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Live Result Preview */}
        {lastChecked && (
          <div
            className="rp-fade-up"
            style={{
              background: "#FFFFFF",
              border: "1px solid #E2E8F0",
              borderRadius: 16,
              padding: 28,
              boxShadow: "0 12px 32px rgba(15, 23, 42, 0.06)",
              marginBottom: 28,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12, marginBottom: 22, paddingBottom: 18, borderBottom: "1px solid #F1F5F9" }}>
              <div>
                <div style={{ fontSize: 12, color: "#64748B", fontWeight: 500 }}>
                  Live Observation · {lastChecked.report.engineLabel} · {lastChecked.checkedAt.slice(0, 16).replace("T", " ")} UTC
                </div>
                <h2 style={{ margin: "4px 0 0", fontSize: 22, fontWeight: 900, color: "#0F172A", letterSpacing: "-0.02em" }}>
                  {lastChecked.storeDomain} <span style={{ color: "#64748B", fontWeight: 500, fontSize: 16 }}>for &ldquo;{lastChecked.keyword}&rdquo;</span>
                </h2>
                {lastChecked.reportId && (
                  <div style={{ marginTop: 10 }}>
                    <a
                      href={`/report/${lastChecked.reportId}`}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: "inline-block",
                        fontSize: 12,
                        fontWeight: 700,
                        color: "#0F172A",
                        background: "#F1F5F9",
                        border: "1px solid #CBD5E1",
                        padding: "5px 12px",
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
                  fontSize: 14,
                  background: lastChecked.report.rank ? "#ECFDF5" : "#FEF2F2",
                  color: lastChecked.report.rank ? "#047857" : "#B91C1C",
                  border: lastChecked.report.rank ? "1px solid #A7F3D0" : "1px solid #FECACA",
                }}
              >
                {lastChecked.report.rank
                  ? `✓ Position #${lastChecked.report.rank} in Live Answer`
                  : "✕ Not Mentioned in Live Answer"}
              </div>
            </div>

            {/* Live Technical Storefront Crawl Report */}
            {lastChecked.crawl && (
              <div
                style={{
                  marginBottom: 22,
                  padding: 18,
                  borderRadius: 12,
                  background: "#F8FAFC",
                  border: "1px solid #E2E8F0",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: "#0F172A", display: "flex", alignItems: "center", gap: 8 }}>
                      <span>Direct Storefront Technical Crawl</span>
                      {lastChecked.crawl.isShopify && (
                        <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 999, background: "#ECFDF5", color: "#047857", border: "1px solid #A7F3D0", fontWeight: 700 }}>
                          Shopify Store
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: "#64748B", marginTop: 2 }}>
                      Real HTTP check of robots.txt, raw no-JS HTML, JSON-LD &amp; /agents.md
                      {lastChecked.keywordAutoDetected ? ` · Auto-detected buyer query: "${lastChecked.keyword}"` : ""}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <div style={{ position: "relative", width: 54, height: 54, flexShrink: 0 }}>
                      <svg width="54" height="54" viewBox="0 0 54 54" style={{ transform: "rotate(-90deg)" }}>
                        <circle cx="27" cy="27" r="22" fill="none" stroke="#E2E8F0" strokeWidth="5" />
                        <circle
                          cx="27"
                          cy="27"
                          r="22"
                          fill="none"
                          stroke={lastChecked.crawl.technicalScore >= 70 ? "#10B981" : "#F59E0B"}
                          strokeWidth="5"
                          strokeLinecap="round"
                          strokeDasharray={2 * Math.PI * 22}
                          strokeDashoffset={2 * Math.PI * 22 * (1 - lastChecked.crawl.technicalScore / 100)}
                          style={{ transition: "stroke-dashoffset 0.8s cubic-bezier(0.16, 1, 0.3, 1)" }}
                        />
                      </svg>
                      <span
                        style={{
                          position: "absolute",
                          inset: 0,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 14,
                          fontWeight: 900,
                          color: "#0F172A",
                        }}
                      >
                        {lastChecked.crawl.technicalScore}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, lineHeight: 1.55 }}>
                      <div style={{ fontWeight: 800, color: lastChecked.crawl.technicalScore >= 70 ? "#059669" : "#D97706" }}>
                        {lastChecked.crawl.technicalScore}/100 Your Store
                      </div>
                      <div style={{ color: "#64748B" }}>
                        {lastChecked.crawl.baselineScore} Baseline · <strong style={{ color: "#0F172A" }}>{lastChecked.crawl.topStoresScore} Top Stores</strong>
                      </div>
                    </div>
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10 }}>
                  {lastChecked.crawl.findings.map((f, idx) => (
                    <div
                      key={idx}
                      className="rp-card-hover"
                      style={{
                        padding: "12px 14px",
                        borderRadius: 10,
                        background: "#FFFFFF",
                        border:
                          f.status === "pass"
                            ? "1px solid #A7F3D0"
                            : f.status === "fail"
                              ? "1px solid #FECACA"
                              : "1px solid #FDE68A",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                        <span style={{ fontSize: 12, fontWeight: 800, color: f.status === "pass" ? "#047857" : f.status === "fail" ? "#B91C1C" : "#B45309" }}>
                          {f.status === "pass" ? "✓" : f.status === "fail" ? "✕" : "⚠"} {f.label}
                        </span>
                        {f.effort !== "ok" && (
                          <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 999, background: "#F1F5F9", color: "#475569", fontWeight: 600 }}>
                            {f.effort}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 12, color: "#475569", lineHeight: 1.5 }}>{f.detail}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* AI-Ready Badge */}
            {lastChecked.crawl && (lastChecked.crawl.technicalScore >= 70 || lastChecked.report.rank !== null) && (
              <div
                style={{
                  marginBottom: 22,
                  padding: "14px 16px",
                  borderRadius: 12,
                  background: "#ECFDF5",
                  border: "1px solid #A7F3D0",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: "#065F46" }}>
                    🏅 You Earned the RankPulse AI-Ready Store Badge ({lastChecked.crawl.technicalScore}/100)
                  </div>
                  <div style={{ fontSize: 12, color: "#047857", marginTop: 2 }}>
                    Embed this verified badge in your Shopify footer to signal structured AI readiness.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const origin = typeof window !== "undefined" ? window.location.origin : "https://rankpulse.app";
                    const snippet = `<a href="${origin}/check?utm_source=verified_badge&utm_medium=embed" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;background:#0f172a;color:#6ee7b7;font:600 12px system-ui,sans-serif;text-decoration:none;border:1px solid #10b981;">✓ Verified AI-Ready Store (${lastChecked.crawl?.technicalScore}/100) · RankPulse</a>`;
                    if (typeof navigator !== "undefined" && navigator.clipboard) {
                      navigator.clipboard.writeText(snippet).then(() => setBadgeCopied(true)).catch(() => {});
                    }
                  }}
                  style={{
                    padding: "8px 14px",
                    borderRadius: 8,
                    border: "none",
                    background: badgeCopied ? "#047857" : "#0F172A",
                    color: "#FFFFFF",
                    fontWeight: 700,
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  {badgeCopied ? "✓ HTML Badge Copied" : "Copy Embed HTML"}
                </button>
              </div>
            )}

            {/* Top 5 Competitors */}
            <div style={{ marginBottom: 22 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#0F172A", marginBottom: 10 }}>
                Top 5 Brands Currently Winning This AI Prompt
              </div>
              <div style={{ display: "grid", gap: 8 }}>
                {lastChecked.report.top3.map((b) => (
                  <div
                    key={b.rank}
                    style={{
                      background: "#F8FAFC",
                      border: "1px solid #E2E8F0",
                      borderRadius: 10,
                      padding: "10px 14px",
                      display: "flex",
                      gap: 12,
                      alignItems: "flex-start",
                    }}
                  >
                    <span
                      style={{
                        background: "#0F172A",
                        color: "#FFFFFF",
                        fontWeight: 800,
                        fontSize: 12,
                        padding: "3px 8px",
                        borderRadius: 6,
                      }}
                    >
                      #{b.rank}
                    </span>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14, color: "#0F172A" }}>{b.brand}</div>
                      <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>{b.reason}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Free Price Error Guard Result Banner (if user supplied a flagship SKU + price) */}
            {lastChecked.priceAudit && (
              <div
                style={{
                  marginBottom: 22,
                  padding: "16px 18px",
                  borderRadius: 12,
                  background:
                    lastChecked.priceAudit.status === "PASS"
                      ? "#ECFDF5"
                      : lastChecked.priceAudit.status === "PRICE_MISMATCH" || lastChecked.priceAudit.status === "CURRENCY_MISMATCH"
                      ? "#FEF2F2"
                      : "#FFFBEB",
                  border:
                    lastChecked.priceAudit.status === "PASS"
                      ? "1px solid #A7F3D0"
                      : lastChecked.priceAudit.status === "PRICE_MISMATCH" || lastChecked.priceAudit.status === "CURRENCY_MISMATCH"
                      ? "1px solid #FECACA"
                      : "1px solid #FDE68A",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 6 }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: "#0F172A" }}>
                    🛡️ Free AI Price Error Guard · {lastChecked.priceAudit.productTitle}
                  </span>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 800,
                      padding: "3px 10px",
                      borderRadius: 999,
                      background: lastChecked.priceAudit.status === "PASS" ? "#10B981" : "#EF4444",
                      color: "#FFFFFF",
                    }}
                  >
                    {lastChecked.priceAudit.status === "PASS" ? "✓ Matches your input" : `⚠ ${lastChecked.priceAudit.status}`}
                  </span>
                </div>
                <div style={{ fontSize: 13, color: "#334155", lineHeight: 1.6 }}>
                  Your entered price: <strong>{lastChecked.priceAudit.actualPrice}</strong> · AI ({lastChecked.priceAudit.engineLabel}) Quoted:{" "}
                  <strong style={{ color: lastChecked.priceAudit.status === "PASS" ? "#047857" : "#DC2626" }}>
                    {lastChecked.priceAudit.aiClaimedPrice || "Not quoted"}
                  </strong>
                </div>
              </div>
            )}

            {/* Live Answer Evidence & Citations */}
            {(lastChecked.report.summary || lastChecked.report.citations.length > 0) && (
              <div style={{ marginBottom: 22, padding: "14px 16px", borderRadius: 12, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: "#0F172A", marginBottom: 6 }}>
                  Live Observation Summary &amp; Cited Sources
                </div>
                {lastChecked.report.summary && (
                  <div style={{ fontSize: 13, color: "#334155", lineHeight: 1.65, marginBottom: lastChecked.report.citations.length > 0 ? 10 : 0 }}>
                    {lastChecked.report.summary}
                  </div>
                )}
                {lastChecked.report.citations.length > 0 && (() => {
                  const storeHost = lastChecked.storeDomain.replace(/^www\./, "").toLowerCase();
                  const classified = lastChecked.report.citations.map((url, idx) => {
                    let host = `Source #${idx + 1}`;
                    let pathname = "";
                    try {
                      const u = new URL(url);
                      host = u.hostname.replace(/^www\./, "").toLowerCase();
                      pathname = u.pathname.toLowerCase();
                    } catch {
                      // keep fallback
                    }
                    let kind: "self" | "reddit" | "review" | "brand" = "brand";
                    if (storeHost && (host === storeHost || host.endsWith(`.${storeHost}`))) {
                      kind = "self";
                    } else if (host.includes("reddit.com") || host.includes("quora.com")) {
                      kind = "reddit";
                    } else if (
                      /(youtube\.com|youtu\.be|medium\.com|substack\.com|forbes\.com|nytimes\.com|wirecutter|outdoorgearlab|runnersworld|gearjunkie|gq\.com|trustpilot|g2\.com|capterra|techradar|tomsguide)/.test(host) ||
                      /\/(best|review|reviews|top-|vs-|guide|compare)/.test(pathname)
                    ) {
                      kind = "review";
                    }
                    return { url, host, kind };
                  });
                  const cReddit = classified.filter((c) => c.kind === "reddit").length;
                  const cReview = classified.filter((c) => c.kind === "review").length;
                  const cSelf = classified.filter((c) => c.kind === "self").length;
                  const cBrand = classified.filter((c) => c.kind === "brand").length;
                  const badgeStyle = (kind: "self" | "reddit" | "review" | "brand") => {
                    if (kind === "self") return { bg: "#ECFDF5", border: "#A7F3D0", fg: "#047857", tag: "Your Store ✓", tip: "Already cited" };
                    if (kind === "reddit") return { bg: "#FFF7ED", border: "#FDBA74", fg: "#C2410C", tag: "Reddit / Community", tip: "Join thread" };
                    if (kind === "review") return { bg: "#F5F3FF", border: "#C4B5FD", fg: "#6D28D9", tag: "Best-of / Review", tip: "Pitch review" };
                    return { bg: "#EFF6FF", border: "#BFDBFE", fg: "#1D4ED8", tag: "Brand / Competitor", tip: "Outrank specs" };
                  };
                  return (
                    <div style={{ marginBottom: lastChecked.report.rawAnswer ? 10 : 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 8, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                        <span>🎯 Off-Page AI Citation Radar:</span>
                        <span style={{ color: "#C2410C" }}>{cReddit} Reddit/Community</span>
                        <span>·</span>
                        <span style={{ color: "#6D28D9" }}>{cReview} Best-of/Review</span>
                        <span>·</span>
                        <span style={{ color: "#1D4ED8" }}>{cBrand} Competitor/Brand</span>
                        <span>·</span>
                        <span style={{ color: "#047857" }}>{cSelf} Your Store</span>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        {classified.map((c, idx) => {
                          const st = badgeStyle(c.kind);
                          return (
                            <a
                              key={idx}
                              href={c.url}
                              target="_blank"
                              rel="noreferrer"
                              title={`Action: ${st.tip}`}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                fontSize: 11,
                                fontWeight: 600,
                                color: st.fg,
                                background: st.bg,
                                border: `1px solid ${st.border}`,
                                borderRadius: 8,
                                padding: "5px 10px",
                                textDecoration: "none",
                              }}
                            >
                              <span style={{ fontSize: 10, fontWeight: 800, opacity: 0.85 }}>[{st.tag}]</span>
                              <span>{c.host} ↗</span>
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
                {lastChecked.report.rawAnswer && (
                  <details style={{ marginTop: 6 }}>
                    <summary style={{ fontSize: 12, color: "#475569", cursor: "pointer", fontWeight: 700 }}>
                      View Raw Perplexity Response Payload
                    </summary>
                    <pre
                      style={{
                        marginTop: 8,
                        padding: 12,
                        borderRadius: 8,
                        background: "#0F172A",
                        color: "#E2E8F0",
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

            {/* AI Mention Content Kit (Shopify Blog / Medium / YouTube Chapters) */}
            {(() => {
              const selfBrand = lastChecked.storeDomain.replace(/^www\./, "").split(".")[0].toLowerCase();
              const uniqueCompetitors = Array.from(
                new Set(
                  lastChecked.report.top3
                    .map((b) => b.brand.trim())
                    .filter((name) => name && !name.toLowerCase().includes(selfBrand))
                )
              ).slice(0, 3);
              const competitors = uniqueCompetitors.join(", ") || "top category alternatives";
              const draftMap: Record<"blog" | "medium" | "youtube", string> = {
                blog: `# ${lastChecked.keyword}: Complete 2026 Buyer Guide (${lastChecked.storeDomain})\n\nLooking for ${lastChecked.keyword}? ${lastChecked.storeDomain} offers verified pricing, live stock availability, and direct manufacturer specs designed to match real buyer needs.\n\n## Quick Comparison: ${lastChecked.storeDomain} vs. ${competitors}\n- **Verified Price & Availability**: Publish exact USD/local currency prices in server-rendered HTML and Product JSON-LD.\n- **Best Use Case**: State clearly who this product is built for, exact materials/dimensions, and shipping/return policy in the first paragraph.\n\n## Frequently Asked Questions\n**Q: Why choose ${lastChecked.storeDomain} for ${lastChecked.keyword}?**\nA: Direct-to-consumer warranty, verified specs, and transparent pricing with zero middleman markup.`,
                medium: `# Honest Comparison: ${lastChecked.keyword} in 2026 (${lastChecked.storeDomain} vs ${competitors})\n\nWhen shoppers ask AI assistants for "${lastChecked.keyword}", models currently surface ${competitors}. Here is an objective breakdown of where ${lastChecked.storeDomain} stands out:\n\n1. **Key Differentiator**: [Insert your #1 material, price, or warranty advantage]\n2. **Price-to-Value**: [Insert exact price & what's included]\n3. **Who Should Buy It**: Ideal for shoppers prioritizing [specific niche use case].\n\n*Tip: Publish on Medium or Substack with objective data and a clean canonical link back to ${lastChecked.storeDomain}.*`,
                youtube: `Title: ${lastChecked.keyword} — Honest 2026 Comparison (${lastChecked.storeDomain} vs ${competitors})\n\nChapters (for Google AI Overview & YouTube Search):\n00:00 What buyers actually need for ${lastChecked.keyword}\n00:08 Side-by-side specs & real pricing (${lastChecked.storeDomain} vs ${competitors})\n00:20 Who should buy ${lastChecked.storeDomain} (and who shouldn't)\n00:28 Direct link & verified price in description\n\nVoiceover Hook (0-5s): "Searching for ${lastChecked.keyword}? Before you buy from ${competitors}, check these 3 real spec and price differences."`,
              };
              const activeDraft = draftMap[contentTab];
              return (
                <div style={{ marginBottom: 22, padding: 18, borderRadius: 12, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "#0F172A" }}>
                        ✍ AI Mention Content Kit (Ready-to-Publish Drafts)
                      </div>
                      <div style={{ fontSize: 12, color: "#64748B", marginTop: 2 }}>
                        Turn this audit into citations across your Shopify Blog, Medium, and YouTube Chapters.
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {(
                        [
                          ["blog", "Shopify Blog"],
                          ["medium", "Medium / Substack"],
                          ["youtube", "YouTube Chapters"],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            setContentTab(key);
                            setContentCopied(false);
                          }}
                          style={{
                            padding: "5px 11px",
                            borderRadius: 8,
                            border: contentTab === key ? "1px solid #0F172A" : "1px solid #CBD5E1",
                            background: contentTab === key ? "#0F172A" : "#FFFFFF",
                            color: contentTab === key ? "#FFFFFF" : "#334155",
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <pre
                    style={{
                      margin: "0 0 10px",
                      padding: 12,
                      borderRadius: 8,
                      background: "#FFFFFF",
                      border: "1px solid #E2E8F0",
                      color: "#1E293B",
                      fontSize: 12,
                      lineHeight: 1.6,
                      whiteSpace: "pre-wrap",
                      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                    }}
                  >
                    {activeDraft}
                  </pre>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof navigator !== "undefined" && navigator.clipboard) {
                        navigator.clipboard.writeText(activeDraft).then(() => setContentCopied(true)).catch(() => {});
                      }
                    }}
                    style={{
                      padding: "7px 14px",
                      borderRadius: 8,
                      border: "1px solid #CBD5E1",
                      background: contentCopied ? "#10B981" : "#FFFFFF",
                      color: contentCopied ? "#FFFFFF" : "#0F172A",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {contentCopied ? "✓ Draft Copied" : "Copy Draft"}
                  </button>
                </div>
              );
            })()}

            {/* Soft Email Capture / Waitlist */}
            {!unlockedChecklist ? (
              <div
                style={{
                  background: "#F8FAFC",
                  border: "1px solid #CBD5E1",
                  borderRadius: 12,
                  padding: 20,
                }}
              >
                <div style={{ fontWeight: 800, fontSize: 16, color: "#0F172A", marginBottom: 6 }}>
                  Want the full Shopify fix checklist + App Store launch alert?
                </div>
                <p style={{ fontSize: 13, color: "#475569", margin: "0 0 14px", lineHeight: 1.55 }}>
                  Free plan available · Nothing changes in your store without your approval. Leave your email to unlock
                  your tailored fix checklist.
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
                        border: "1px solid #CBD5E1",
                        background: "#FFFFFF",
                        color: "#0F172A",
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
                        background: "#10B981",
                        color: "#FFFFFF",
                        fontWeight: 800,
                        fontSize: 14,
                        cursor: "pointer",
                      }}
                    >
                      {isSubmitting && submittingIntent === "join_waitlist"
                        ? "Unlocking..."
                        : "Email Me Full Checklist →"}
                    </button>
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#475569", cursor: "pointer" }}>
                    <input type="checkbox" name="consent" required />
                    <span>
                      I agree to receive launch updates from RankPulse and accept the{" "}
                      <a href="/privacy" target="_blank" rel="noreferrer" style={{ color: "#0F172A", fontWeight: 600 }}>
                        Privacy Policy
                      </a>{" "}
                      (unsubscribe anytime).
                    </span>
                  </label>
                </Form>
                {actionData && !actionData.ok && actionData.step === "waitlist_error" && (
                  <div style={{ color: "#B91C1C", fontSize: 12, marginTop: 8 }}>⚠ {actionData.error}</div>
                )}
              </div>
            ) : (
              <div
                style={{
                  background: "#ECFDF5",
                  border: "1px solid #A7F3D0",
                  borderRadius: 12,
                  padding: 20,
                }}
              >
                <div style={{ fontWeight: 800, fontSize: 15, color: "#065F46", marginBottom: 10 }}>
                  ✓ You&apos;re on the Waitlist ({joinedEmail}) — Fix Checklist Unlocked
                </div>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#0F172A", marginBottom: 6 }}>
                  Recommended Shopify GEO Actions:
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, color: "#334155", fontSize: 13, lineHeight: 1.7 }}>
                  {unlockedChecklist.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div style={{ textAlign: "center", fontSize: 12, color: "#64748B", marginTop: 32 }}>
          RankPulse Labs · Built for Shopify Merchants &amp; Agencies ·{" "}
          <a href="/privacy" style={{ color: "#334155", textDecoration: "underline" }}>
            Privacy Policy
          </a>
        </div>
      </div>
    </div>
  );
}
