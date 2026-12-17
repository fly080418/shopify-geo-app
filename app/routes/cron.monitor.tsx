import { unauthenticated } from "../shopify.server";
import { fetchShopifyProductById } from "../services/shopify-sync.server";
import { recordPriceAudit } from "../services/price-alert.server";
import { createHash, timingSafeEqual } from "node:crypto";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import prisma from "../db.server";
import {
  auditAiHallucination,
  checkLiveAiRank,
  type CitationEngine,
} from "../services/llm-optimizer.server";
import { sendPriceAlertEmail } from "../services/mailer.server";

/**
 * Scheduled AI Rank & Price Error Guard Monitor.
 * Cloud Scheduler calls GET/POST /cron/monitor with header `x-cron-secret`, `Authorization: Bearer`,
 * or `?secret=` matching CRON_SECRET.
 * 1) Re-runs due live web rank checks from RankHistory;
 * 2) Automatically runs blind Price Error Guard audits on top optimized SKUs for paid/alert-enabled shops,
 *    recording HallucinationAlert rows and sending real email alerts via Resend when discrepancies are detected.
 */

const ALLOWED_ENGINES: CitationEngine[] = ["perplexity", "chatgpt", "gemini", "claude", "google_aio"];

function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

function isAuthorized(request: Request): Response | null {
  const expected = (process.env.CRON_SECRET || "").trim();
  if (expected.length < 8) {
    return json({ ok: false, error: "CRON_SECRET is not configured on the server." }, { status: 503 });
  }
  const url = new URL(request.url);
  const auth = request.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const provided = request.headers.get("x-cron-secret") || bearer || url.searchParams.get("secret") || "";
  if (!provided || !safeEqual(provided, expected)) {
    return json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  return null;
}


async function runMonitor(request: Request): Promise<Response> {
  const maxChecksRaw = Number.parseInt(process.env.CRON_MAX_CHECKS || "10", 10);
  const maxChecks = Number.isFinite(maxChecksRaw) && maxChecksRaw > 0 ? Math.min(maxChecksRaw, 50) : 10;
  const intervalRaw = Number.parseFloat(process.env.CRON_MIN_INTERVAL_HOURS || "24");
  const intervalHours = Number.isFinite(intervalRaw) && intervalRaw > 0 ? intervalRaw : 24;
  const intervalMs = intervalHours * 60 * 60 * 1000;
  const now = Date.now();

  // 1) Automated AI Rank Monitoring
  const rows = await prisma.rankHistory.findMany({
    orderBy: { createdAt: "desc" },
    take: 2000,
    select: { shop: true, keyword: true, brandOrDomain: true, engine: true, createdAt: true },
  });

  const latest = new Map<
    string,
    { shop: string; keyword: string; brandOrDomain: string; engine: CitationEngine; createdAt: Date }
  >();
  for (const row of rows) {
    const engine = (ALLOWED_ENGINES as string[]).includes(row.engine)
      ? (row.engine as CitationEngine)
      : "perplexity";
    const key = `${row.shop}||${row.keyword.toLowerCase()}||${engine}`;
    if (!latest.has(key)) {
      latest.set(key, { ...row, engine });
    }
  }

  const paid = await prisma.shopSettings.findMany({
    where: { shop: { in: [...new Set(rows.map(r => r.shop))] }, plan: { not: "FREE" } },
    select: { shop: true },
  });
  const active = new Set(paid.map(s => s.shop));
  const due = Array.from(latest.values())
    .filter(item => active.has(item.shop) && now - item.createdAt.getTime() >= intervalMs)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const rankResults: Array<{
    shop: string;
    keyword: string;
    engine: CitationEngine;
    rank: number | null;
    topCompetitor: string;
    ok: boolean;
    error?: string;
  }> = [];

  for (const item of due.slice(0, maxChecks)) {
    try {
      const liveRank = await checkLiveAiRank({
        query: item.keyword,
        brandOrDomain: item.brandOrDomain || item.shop,
        engine: item.engine,
      });
      const topCompetitor = liveRank.topResults[0]?.brand || "";
      await prisma.rankHistory.create({
        data: {
          shop: item.shop,
          keyword: item.keyword,
          brandOrDomain: item.brandOrDomain || item.shop,
          engine: item.engine,
          rank: liveRank.yourRank,
          topCompetitor,
        },
      });
      rankResults.push({
        shop: item.shop,
        keyword: item.keyword,
        engine: item.engine,
        rank: liveRank.yourRank,
        topCompetitor,
        ok: true,
      });
    } catch (err) {
      rankResults.push({
        shop: item.shop,
        keyword: item.keyword,
        engine: item.engine,
        rank: null,
        topCompetitor: "",
        ok: false,
        error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
      });
    }
  }

  // 2) Automated Price Error Guard Monitoring + Email Alerts
  const url = new URL(request.url);
  const maxPriceAudits = Math.min(15, Math.max(1, Math.floor(Number(url.searchParams.get("priceLimit")) || 5)));
  const targetShops = await prisma.shopSettings.findMany({
    where: { plan: { not: "FREE" }, OR: [
      { lastPriceCheckAt: null }, { lastPriceCheckAt: { lte: new Date(now - intervalMs) } },
    ] },
    orderBy: [{ lastPriceCheckAt: { sort: "asc", nulls: "first" } }, { shop: "asc" }],
    take: maxPriceAudits,
  });

  const priceResults: Array<{ shop: string; product: string; status: string; emailed: boolean }> = [];
  for (const s of targetShops) {
    const selection = { shop: s.shop, isOptimized: true };
    const orderBy = { productId: "asc" } as const;
    const record = await prisma.productGeoRecord.findFirst({
      where: { ...selection, productId: { gt: s.monitorCursor } }, orderBy,
    }) ?? await prisma.productGeoRecord.findFirst({ where: selection, orderBy });
    // Claim one interval atomically before any external calls, even for an empty shop.
    const claim = await prisma.shopSettings.updateMany({
      where: { shop: s.shop, plan: s.plan, lastPriceCheckAt: s.lastPriceCheckAt },
      data: { lastPriceCheckAt: new Date(now), monitorCursor: record?.productId ?? "" },
    });
    if (!claim.count || !record) continue;
    try {
      const { admin } = await unauthenticated.admin(s.shop);
      const product = await fetchShopifyProductById(admin, record.productId);
      if (!product) continue;
      const audit = await auditAiHallucination({
        shopDomain: s.primaryDomain || s.shop, engine: "perplexity", product,
      });
      const event = await recordPriceAudit(s.shop, record.productId, "perplexity", audit);
      let emailed = false;
      if (event === "opened") {
        if (s.weeklyReportEnabled && s.weeklyReportEmail) {
          const mailRes = await sendPriceAlertEmail({
            to: s.weeklyReportEmail,
            shop: s.shop,
            productTitle: product.title,
            shopifyPrice: audit.actualPrice,
            aiQuotedPrice: audit.aiClaimedPrice || audit.status,
            engine: audit.engineLabel || "Perplexity Sonar",
          });
          emailed = mailRes.sent;
        }
      }

      priceResults.push({ shop: s.shop, product: product.title, status: audit.status, emailed });
    } catch (err) {
      console.error(`[cron/monitor] price audit failed for ${s.shop}:`, err);
    }
  }

  return json({
    ok: true,
    checkedAt: new Date().toISOString(),
    rankChecked: rankResults.length,
    rankDueTotal: due.length,
    priceAudited: priceResults.length,
    priceAlertsTriggered: priceResults.filter(
      (r) => r.status === "PRICE_MISMATCH" || r.status === "CURRENCY_MISMATCH"
    ).length,
    rankResults,
    priceResults,
  });
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const denied = isAuthorized(request);
  if (denied) return denied;
  return runMonitor(request);
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const denied = isAuthorized(request);
  if (denied) return denied;
  return runMonitor(request);
};
