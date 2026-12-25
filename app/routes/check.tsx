import { rankLabel } from "../services/rank-insights";
import { DEFAULT_SITE_URL } from "../services/site-url";
import { PublicView, StoreLink } from "../components/PublicMetrics";
import { countPublic } from "../services/acquisition.server";
import { checkerPage } from "../services/checker-page.server";
import { samplePrice } from "../services/price-evidence";
import { useEffect, useState } from "react";
import type { ActionFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, Link, useLoaderData, useSearchParams, useActionData, useNavigation } from "@remix-run/react";
import prisma from "../db.server";
import discoveryStyles from "../styles/discovery.css?url";
import checkStyles from "../styles/public-check.css?url";
import { isCheckBypassAuthorized } from "../services/auth-tokens.server";
import { logError, logWarn } from "../services/logger.server";
import { publicPageHeaders } from "../services/security-headers.server";
import { TtlCache } from "../services/ttl-cache.server";
import {
  crawlStoreAiReadiness,
  getTrustedClientIp,
  hashIpForDay,
  type StoreCrawlReadiness,
} from "../services/check.server";
import { auditAiHallucination, checkLiveAiRank, type CitationEngine } from "../services/llm-optimizer.server";
import { sendCheckChecklistEmail, sendLeadNotificationEmail } from "../services/mailer.server";


export const links = () => [{ rel: "stylesheet", href: checkStyles }, { rel: "stylesheet", href: discoveryStyles }];

type LiveCheckResult = Awaited<ReturnType<typeof checkLiveAiRank>>;
type LivePriceAudit = Awaited<ReturnType<typeof auditAiHallucination>>;
const LIVE_CHECK_CACHE_TTL_MS = 30 * 60 * 1000;
const liveCheckCache = new TtlCache<{
  result: LiveCheckResult; priceAudit: LivePriceAudit | null; crawl: StoreCrawlReadiness;
  checkedAt: string; reportId: string; keyword: string;
}>(300);

export const loader = () => checkerPage();

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  const SITE_URL = data?.origin ?? DEFAULT_SITE_URL;
  const title = "Free AI Search Visibility Checker for Shopify Stores | RankPulse";
  const desc =
    "Check if Perplexity or ChatGPT recommends your Shopify store in live web answers. See your rank, top competing brands, the sources cited and what to fix. Free, no login.";
  const image = `${SITE_URL}/og-image`;
  return [
    { title },
    { name: "description", content: desc },
    { tagName: "link", rel: "canonical", href: `${SITE_URL}/check` },
    { property: "og:title", content: title },
    { property: "og:description", content: desc },
    { property: "og:type", content: "website" },
    { property: "og:url", content: `${SITE_URL}/check` },
    { property: "og:image", content: image },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: desc },
    { name: "twitter:image", content: image },
  ];
};

const checkJsonLd = (SITE_URL: string) => ({
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "RankPulse Free AI Visibility Checker",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  url: `${SITE_URL}/check`,
  description:
    "Free live audit that checks whether AI shopping answers mention a Shopify store, which competitors are recommended, and whether the storefront is readable by AI crawlers.",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
});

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
    const reportId = String(fd.get("reportId") || "").slice(0, 100);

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

    // DB-backed hourly limit per hashed IP (shared across Cloud Run instances).
    try {
      const wlNow = new Date().toISOString();
      const wlKey = `wl:${hashIpForDay(ip, wlNow.slice(0, 10))}:${wlNow.slice(0, 13)}`;
      await prisma.publicCheckDay.createMany({ data: [{ day: wlKey, count: 0 }], skipDuplicates: true });
      const wlClaimed = await prisma.publicCheckDay.updateMany({
        where: { day: wlKey, count: { lt: 5 } },
        data: { count: { increment: 1 } },
      });
      if (wlClaimed.count === 0) {
        return json(
          {
            ok: false,
            step: "waitlist_error" as const,
            error: "Too many submissions from this IP. Please try again later.",
          },
          { status: 429 }
        );
      }
    } catch (limitErr) {
      logWarn("[/check] waitlist DB rate limit unavailable, relying on memory limiter", {
        error: limitErr instanceof Error ? limitErr.message : String(limitErr),
      });
    }

    // Only persisted evidence can supply an engine name or a ranking.
    const observation = reportId ? await prisma.publicReport.findFirst({
      where: { id: reportId, storeDomain, keyword },
      select: { engineLabel: true, rank: true, createdAt: true },
    }) : null;
    const lastRank = observation?.rank ?? null;
    const lead = { email, storeDomain, keyword, lastRank };
    // Older installations can have duplicate rows if the unique-index migration was skipped.
    const isNew = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([email, storeDomain])}, 0))`;
      const updated = await tx.waitlistLead.updateMany({
        where: { email, storeDomain }, data: { keyword, lastRank },
      });
      if (updated.count) return false;
      const inserted = await tx.waitlistLead.createMany({ data: [lead], skipDuplicates: true });
      return inserted.count > 0;
    });

    // 5% 抽样清理超过 12 个月（365 天）的历史 Waitlist 线索，兑现隐私政策保留期承诺
    if (Math.random() < 0.05) {
      const cutoff365d = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
      prisma.waitlistLead
        .deleteMany({ where: { createdAt: { lt: cutoff365d } } })
        .catch(() => {});
    }

    const tailoredChecklist = [
      ...(observation ? [
        observation.engineLabel + " · " + observation.createdAt.toISOString() + " · " + storeDomain +
        (lastRank === null ? " had no confirmed position" : " appeared at #" + lastRank) +
        ' for "' + keyword + '".',
      ] : []),
      "Compare the public price, currency and stock status with the Product and Offer data on your product page.",
      "Answer common buyer questions with verified specifications and policies.",
      "Check that the canonical product URL is crawlable and images have descriptive alt text.",
      "After indexing, repeat the same search with the same engine and compare the sources.",
    ];
    if (isNew) await countPublic("lead", request);
    const [delivery, notification] = await Promise.allSettled([
      sendCheckChecklistEmail({ to: email, storeDomain, keyword: keyword || storeDomain, checklist: tailoredChecklist }),
      isNew ? sendLeadNotificationEmail({ ...lead, engineLabel: observation?.engineLabel, createdAt: new Date().toISOString() }) : null,
    ]);
    const emailSent = delivery.status === "fulfilled" && delivery.value?.sent === true;
    if (!emailSent) logWarn("check.checklist_not_sent", {});
    if (isNew && (notification.status === "rejected" || !notification.value?.sent))
      logWarn("check.lead_notification_not_sent", {});

    return json({
      ok: true,
      step: "waitlist_joined" as const,
      emailSent,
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

    const sampleProductRaw = String(fd.get("sampleProduct") || "").replace(/[\r\n\t]+/g, " ").trim();
    const sample = sampleProductRaw.length <= 100 ? samplePrice(sampleProductRaw) : null;
    if ((sampleProductRaw || fd.get("mode") === "price") && !sample) {
      return json({ ok: false, step: "error" as const,
        error: "Include one product name and one USD price, for example Studio headphones $129." }, 400);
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
      logError("check.ip_hash", saltErr);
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

    const bypassLimit = isCheckBypassAuthorized(request);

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

    const selectedEngineRaw = String(fd.get("engine") || "perplexity").toLowerCase();
    const selectedEngine: CitationEngine = selectedEngineRaw === "chatgpt" ? "chatgpt" : "perplexity";
    const keywordAutoDetected = !keyword;

    const parsedSampleTitle = sample?.title ?? "";
    const parsedSamplePrice = sample?.price ?? "";

    const liveCacheKey = JSON.stringify([
      selectedEngine,
      storeDomain.toLowerCase(),
      keyword.trim().toLowerCase(),
      parsedSampleTitle,
      parsedSamplePrice,
    ]);
    const cachedLive = liveCheckCache.get(liveCacheKey);
    // Keep the IP throttle on all requests. Only a cache miss buys a live observation.
    if (!cachedLive) {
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
        logError("check.daily_budget", dbErr);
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

    }
    try {
      const crawl = cachedLive?.crawl ?? await crawlStoreAiReadiness(storeDomain);
      const effectiveKeyword = cachedLive?.keyword ?? (keyword || crawl.suggestedKeyword);
      let result: LiveCheckResult;
      let priceAudit: LivePriceAudit | null;
      if (cachedLive) {
        result = cachedLive.result;
        priceAudit = cachedLive.priceAudit;
      } else {
        const [ranking, audit] = await Promise.all([
          checkLiveAiRank({
            query: effectiveKeyword,
            brandOrDomain: storeDomain,
            engine: selectedEngine,
          }).catch(async (primaryErr) => {
            if (selectedEngine === "chatgpt") {
              logWarn("[/check] chatgpt engine failed, falling back to perplexity", {
                error: primaryErr instanceof Error ? primaryErr.message : String(primaryErr),
              });
              return checkLiveAiRank({
                query: effectiveKeyword,
                brandOrDomain: storeDomain,
                engine: "perplexity",
              }).then(r => ({ ...r, engineLabel: r.engineLabel + " (fallback from ChatGPT)" }));
            }
            throw primaryErr;
          }).catch(() => null),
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
        if (!ranking) {
          if (audit) return json({ ok: true as const, step: "priceOnly" as const, audit, storeDomain });
          throw new Error("Ranking unavailable. Please retry.");
        }
        result = ranking;
        priceAudit = audit;
      }

      const top3 = result.topResults.slice(0, 5).map((b) => ({
        rank: b.rank,
        brand: b.brand,
        reason: b.reason,
      }));
      const gapPreview =
        result.competitorGaps[0] ||
        "Model-inferred gap: ensure Product JSON-LD and verified Offer price signals are clearly exposed.";

      // 持久化为可分享公开评分卡 (/report/:id)，支持用户主动分享裂变获客
      const checkedAt = cachedLive?.checkedAt ?? new Date().toISOString();
      let reportId = cachedLive?.reportId ?? "";
      if (!reportId) {
        try {
          const saved = await prisma.publicReport.create({
            data: {
              storeDomain,
              keyword: effectiveKeyword,
              createdAt: new Date(checkedAt),
              rank: result.yourRank,
              listedCount: result.topResults.length,
              priceJson: priceAudit ? JSON.stringify({
                product: priceAudit.productTitle, engine: priceAudit.engineLabel,
                input: priceAudit.actualPrice, quote: priceAudit.aiClaimedPrice, status: priceAudit.status,
                answer: priceAudit.rawAiAnswer.slice(0, 4000), sources: priceAudit.citations.slice(0, 8),
              }) : null,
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
          logError("check.report_save", saveErr);
        }
      }
      if (!cachedLive) {
        liveCheckCache.set(liveCacheKey, { result, priceAudit, crawl, checkedAt, reportId, keyword: effectiveKeyword }, LIVE_CHECK_CACHE_TTL_MS);
      } else if (reportId) {
        cachedLive.reportId = reportId;
      }

      await countPublic("completed", request);
      return json({
        ok: true,
        listing: checkerPage().listing,
        step: "checked" as const,
        storeDomain,
        keyword: effectiveKeyword,
        keywordAutoDetected,
        checkedAt,
        cached: Boolean(cachedLive),
        reportId,
        crawl,
        priceRequested: Boolean(sample),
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
      const refunds: Promise<unknown>[] = cachedLive ? [] : [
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
      logError("check.live_ai", err, { storeDomain });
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
  const page = useLoaderData<typeof loader>();
  return <LiveChecker {...page} />;
}

export function LiveChecker({ tool, origin, listing }: ReturnType<typeof checkerPage> & { tool?: { title: string; detail: string; mode: string; slug: string } }) {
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
  const [params, setParams] = useSearchParams();
  const priceMode = (params.get("mode") || tool?.mode) === "price";
  function switchMode(mode: string) {
    const next = new URLSearchParams(params);
    next.set("mode", mode);
    setParams(next, { preventScrollReset: true });
  }
  const [engineInput, setEngineInput] = useState<"perplexity" | "chatgpt">(tool?.mode === "chatgpt" ? "chatgpt" : "perplexity");
  const [sampleProductInput, setSampleProductInput] = useState("");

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
    cached: boolean;
    reportId?: string;
    crawl?: StoreCrawlReadiness;
    listing: string | null;
    priceRequested: boolean;
    priceAudit?: {
      productTitle: string;
      actualPrice: string;
      aiClaimedPrice: string;
      status: string;
      engineLabel: string;
      citations: string[];
      rawAiAnswer: string;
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
  const [emailSent, setEmailSent] = useState(false);
  const [joinedEmail, setJoinedEmail] = useState("");

  useEffect(() => {
    if (!actionData) return;
    if (actionData.ok && actionData.step === "priceOnly") {
      setLastChecked(null);
      setUnlockedChecklist(null);
    } else if (actionData.ok && actionData.step === "checked") {
      setLastChecked({
        storeDomain: actionData.storeDomain,
        keyword: actionData.keyword,
        keywordAutoDetected: actionData.keywordAutoDetected,
        checkedAt: actionData.checkedAt,
        cached: actionData.cached,
        reportId: actionData.reportId,
        crawl: actionData.crawl,
        listing: actionData.listing,
        priceRequested: actionData.priceRequested,
        priceAudit: actionData.priceAudit,
        report: actionData.report,
      });
      setDomainInput(actionData.storeDomain);
      setKeywordInput(actionData.keyword);
      setUnlockedChecklist(null);
      setBadgeCopied(false);
    } else if (actionData.ok && actionData.step === "waitlist_joined") {
      setUnlockedChecklist(actionData.actionChecklist);
      setJoinedEmail(actionData.email);
      setEmailSent(actionData.emailSent);
    }
  }, [actionData]);

  useEffect(() => {
    if (lastChecked) document.getElementById("audit-result")?.focus();
  }, [lastChecked]);

  return (
    <div
      className="audit-page"
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ ...checkJsonLd(origin), ...(tool ? { name: tool.title, description: tool.detail, url: origin + "/tools/" + tool.slug } : {}) }) }} />
      <PublicView event="checker" />
      <div className="audit-wrap">
        <header className="audit-nav">
          <Link to="/"><span>R</span>RankPulse</Link>
          <Link to="/sample-report">Sample report ↗</Link>
          <StoreLink url={listing} />
        </header>
        <div className="audit-intro">
          <div className="signal-kicker">Free Shopify check · No login</div>
          {tool && !params.has("mode") ? <><h1>{tool.title}</h1><p>{tool.detail}</p></> : <>
          <h1>{priceMode ? "Is AI quoting the right price?" : "Does AI recommend your store?"}</h1>
          <p>{priceMode ? "Compare a product’s USD price with the price AI gives shoppers." :
            "See which brands appear in a shopping answer and which sources it cites."}</p></>}
          <div style={{ marginTop: 14, padding: "14px 16px", background: "rgba(255,255,255,0.08)", borderLeft: "3px solid #F59E0B", borderRadius: 10, fontSize: 13, color: "#E2E8F0", lineHeight: 1.55 }}>
            <div>
              <strong style={{ color: "#FFFFFF" }}>Quick Answer:</strong>{" "}
              {priceMode
                ? "Enter your Shopify store URL, product name, and public USD price to catch whether ChatGPT or Perplexity quotes an outdated or wrong price."
                : "Enter your Shopify store domain and a real buyer question to see your live Perplexity/ChatGPT rank, robots.txt status, No-JS price readability, and missing JSON-LD."}
            </div>
            <div style={{ marginTop: 12, display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Link
                to="/tools/ai-brand-mention-checker"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "7px 14px",
                  borderRadius: 999,
                  background: "#FFFFFF",
                  color: "#0F172A",
                  fontSize: 12,
                  fontWeight: 700,
                  textDecoration: "none",
                }}
              >
                AI Brand Mention Checker →
              </Link>
              <Link
                to="/tools/shopify-knowledge-base-checker"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "7px 14px",
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.14)",
                  color: "#FFFFFF",
                  border: "1px solid rgba(255,255,255,0.28)",
                  fontSize: 12,
                  fontWeight: 700,
                  textDecoration: "none",
                }}
              >
                Return Policy Fact Checker →
              </Link>
            </div>
          </div>
        </div>
        <div className="audit-panel">
          <div className="audit-modes" role="group" aria-label="Choose a check">
            <button type="button" aria-pressed={!priceMode} onClick={() => switchMode("rank")}>AI ranking</button>
            <button type="button" aria-pressed={priceMode} onClick={() => switchMode("price")}>Price check</button>
          </div>
          <Form method="post" className="audit-form">
            <input type="hidden" name="intent" value="check_rank" />
            <input type="hidden" name="mode" value={priceMode ? "price" : "rank"} />
            <div className="audit-engines" role="group" aria-label="AI engine">
              <strong>AI engine</strong>
              {(["perplexity", "chatgpt"] as const).map(eng => (
                <label key={eng}>
                  <input type="radio" name="engine" value={eng} checked={engineInput === eng} onChange={() => setEngineInput(eng)} />
                  {eng === "perplexity" ? "Perplexity" : "ChatGPT"}
                </label>
              ))}
            </div>
            <label>Shopify store domain
              <input type="text" required name="storeDomain" maxLength={100} autoCapitalize="none" spellCheck={false}
                value={domainInput} onChange={e => setDomainInput(e.target.value)} placeholder="yourstore.com" />
            </label>
            {priceMode && <label>Product name and price in USD
              <input type="text" required name="sampleProduct" maxLength={100}
                value={sampleProductInput} onChange={e => setSampleProductInput(e.target.value)} placeholder="Studio headphones $129" />
            </label>}
            <label>Buyer question <small>Optional</small>
              <input type="text" name="keyword" minLength={3} maxLength={80} placeholder="Leave blank to auto-detect"
                value={keywordInput} onChange={e => setKeywordInput(e.target.value)} />
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: -4, marginBottom: 4 }}>
              {[
                { label: "Best under $100", q: "best products under $100" },
                { label: "Price & shipping check", q: "price and shipping policy" },
                { label: "Top alternatives", q: "best alternatives and reviews" },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setKeywordInput(p.q)}
                  style={{ fontSize: 11, fontWeight: 600, padding: "4px 10px", borderRadius: 999, border: "1px solid #CBD5E1", background: "#F8FAFC", color: "#334155", cursor: "pointer" }}
                >
                  + {p.label}
                </button>
              ))}
            </div>
            {!priceMode && <button type="button" className="audit-example" onClick={() => {
              setDomainInput("allbirds.com"); setKeywordInput("best merino wool running shoes");
            }}>Try an example · allbirds.com ↗</button>}
            <button type="submit" className="audit-go" disabled={isSubmitting}>
              {isScanning ? "Checking…" : priceMode ? "Check price and ranking →" : "Check my AI ranking →"}
            </button>
            <p>Results may be reused for 30 minutes. Reports are accessible by link. Only enter public product details.</p>
          </Form>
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
                  Checking your storefront and AI results
                </span>
                <span style={{ fontSize: 12, fontWeight: 700, color: "#047857", fontVariantNumeric: "tabular-nums" }}>
                  {scanElapsed.toFixed(1)}s
                </span>
              </div>
              <p role="status" style={{ fontSize: 13, color: "#475569" }}>
                Looking for a recent observation or running a new check. Results will show the engine and time.
              </p>
            </div>
          )}

          {actionData && !actionData.ok && actionData.step === "error" && (
            <div role="alert"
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

        {!lastChecked && !isScanning && <div className="audit-included">
          <strong>Included in every check</strong>
          <span>Brand positions</span><span>Cited sources</span><span>Storefront markup</span>
        </div>}

        {/* Live Result Preview */}
        {actionData?.ok && actionData.step === "priceOnly" && <section className="audit-price" data-status={actionData.audit.status}>
          <h2>{actionData.audit.productTitle} · {actionData.storeDomain}</h2>
          <p>Price check · {actionData.audit.engineLabel} · {actionData.audit.status}</p>
          <p>Your price {actionData.audit.actualPrice} · AI quote {actionData.audit.aiClaimedPrice || "Unavailable"}</p>
          <details><summary>View answer</summary>{actionData.audit.rawAiAnswer}</details>
          <p>The shortlist was unavailable. No ranking was recorded.</p>
        </section>}
        {lastChecked && (
          <div id="audit-result" tabIndex={-1} aria-label="Your check results" role="region"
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
                  Shortlist · {lastChecked.cached ? "Cached observation (up to 30 min)" : "Live observation"} · {lastChecked.report.engineLabel} · {lastChecked.checkedAt.slice(0, 16).replace("T", " ")} UTC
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
                      Open shareable ranking report ↗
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
                {rankLabel(lastChecked.report.rank, lastChecked.report.totalListed, lastChecked.report.rawAnswer, lastChecked.storeDomain)}
              </div>
            </div>

            {lastChecked.priceRequested && !lastChecked.priceAudit &&
              <p role="status" className="audit-unavailable">No price result was returned. The ranking alone does not verify the product price.</p>}
            {lastChecked.priceAudit && (
              <section className="audit-price" data-status={lastChecked.priceAudit.status}>
                {lastChecked.reportId && <Link to={"/price-report/" + lastChecked.reportId} target="_blank" rel="noreferrer">Open shareable price report ↗</Link>}
                <strong>{lastChecked.priceAudit.productTitle}</strong>
                <p>{lastChecked.priceAudit.engineLabel}</p>
                <div>
                  <span>Your price (USD)<b>{lastChecked.priceAudit.actualPrice}</b></span>
                  <span>AI quote<b>{lastChecked.priceAudit.aiClaimedPrice || "Not quoted"}</b></span>
                </div>
                <strong>{lastChecked.priceAudit.status === "PASS" ? "Matches your input" :
                  lastChecked.priceAudit.status === "PRICE_MISMATCH" ? "Price mismatch" :
                  lastChecked.priceAudit.status === "CURRENCY_MISMATCH" ? "Currency mismatch" :
                  "Price not verified"}</strong>
                <p>Compared with your input. Confirm the same product, variant and market before editing your store.</p>
                <details>
                  <summary>View price answer and sources ({lastChecked.priceAudit.citations.length})</summary>
                  <p>{lastChecked.priceAudit.rawAiAnswer || "No answer text returned."}</p>
                  {lastChecked.priceAudit.citations.map(url => (
                    <a key={url} href={url} target="_blank" rel="noopener noreferrer">{url} ↗</a>
                  ))}
                </details>
              </section>
            )}

            {lastChecked.listing && <div className="audit-unavailable">
              <p>Connect Shopify to check catalog prices, schedule rechecks and receive alerts.</p>
              <StoreLink url={lastChecked.listing} />
            </div>}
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
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(260px, 100%), 1fr))", gap: 10 }}>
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

            {/* Live Answer Evidence & Citations */}
            {(lastChecked.report.summary || lastChecked.report.citations.length > 0) && (
              <div style={{ marginBottom: 22, padding: "14px 16px", borderRadius: 12, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: "#0F172A", marginBottom: 6 }}>
                  Ranking answer and cited sources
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
                      View original AI response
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
                <div style={{ fontWeight: 800, fontSize: 17, color: "#0F172A", marginBottom: 6 }}>
                  Fix these Shopify AI &amp; price gaps in 1 click
                </div>
                <p style={{ fontSize: 13, color: "#475569", margin: "0 0 14px", lineHeight: 1.55 }}>
                  Free plan available · Nothing changes in your store without your approval. Install RankPulse on the
                  Shopify App Store to publish verified Product + Offer + FAQPage JSON-LD and monitor AI price drift.
                </p>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
                  <a
                    href="https://apps.shopify.com/ai-search-optimizer-geo?utm_source=check_result&utm_medium=cta"
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: "12px 22px",
                      borderRadius: 10,
                      background: "#0F172A",
                      color: "#FFFFFF",
                      fontWeight: 800,
                      fontSize: 14,
                      textDecoration: "none",
                    }}
                  >
                    Install Free on Shopify App Store ↗
                  </a>
                </div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#334155", marginBottom: 8 }}>
                  Or leave your email to unlock your tailored fix checklist:
                </div>
                <Form method="post" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <input type="hidden" name="intent" value="join_waitlist" />
                  <input type="hidden" name="storeDomain" value={lastChecked.storeDomain} />
                  <input type="hidden" name="keyword" value={lastChecked.keyword} />
                  <input type="hidden" name="reportId" value={lastChecked.reportId} />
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
                  {!emailSent && <p role="status">Email could not be sent. Save your checklist below.</p>}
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

export const headers = () => publicPageHeaders({ "Cache-Control": "no-store, max-age=0" });
