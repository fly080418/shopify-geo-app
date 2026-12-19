import { monitorRanks, rankIntervalHours, rankEngines } from "../services/rank-watch.server";
import { readOffer } from "../services/variant-pricing.server";
import { unauthenticated } from "../shopify.server";
import { fetchShopifyProductById } from "../services/shopify-sync.server";
import { recordPriceAudit } from "../services/price-alert.server";
import { isAuthorized } from "../services/cron-auth.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import prisma from "../db.server";
import {
  auditAiHallucination,
  type CitationEngine,
} from "../services/llm-optimizer.server";
import { sendPriceAlertEmail } from "../services/mailer.server";

/**
 * Scheduled AI Rank & Price Error Guard Monitor.
 * Cloud Scheduler calls GET/POST /cron/monitor with header `x-cron-secret`, `Authorization: Bearer`,
 * or `?secret=` matching CRON_SECRET.
 * 1) Rechecks explicitly enabled saved searches;
 * 2) Checks one watched offer or one optimized product per due paid shop,
 *    recording HallucinationAlert rows and sending real email alerts via Resend when discrepancies are detected.
 */

async function runMonitor(request: Request): Promise<Response> {
  const maxChecksRaw = Number.parseInt(process.env.CRON_MAX_CHECKS || "10", 10);
  const maxChecks = Number.isFinite(maxChecksRaw) && maxChecksRaw > 0 ? Math.min(maxChecksRaw, 50) : 10;
  const intervalHours = rankIntervalHours();
  const intervalMs = intervalHours * 3600000;
  const now = Date.now();
  const { rankResults, rankDueTotal } = await monitorRanks(maxChecks, new Date(now));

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
    const due = await prisma.hallucinationAlert.findFirst({
      where: { shop: s.shop, fixed: false, recheckAt: { lte: new Date(now) }, productId: { not: "" } },
      orderBy: { recheckAt: "asc" },
    });
    const watched = due ? null : await prisma.watchTarget.findFirst({
      where: { shop: s.shop, enabled: true },
      orderBy: [{ lastCheckAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }, { id: "asc" }],
    });
    const paused = !due && !watched && await prisma.watchTarget.count({ where: { shop: s.shop } }) > 0;
    const selection = { shop: s.shop, isOptimized: true };
    const orderBy = { productId: "asc" } as const;
    const record = due ? { productId: due.productId, title: due.productTitle } : watched ?? (paused ? null : (
      await prisma.productGeoRecord.findFirst({
        where: { ...selection, productId: { gt: s.monitorCursor } }, orderBy,
      }) ?? await prisma.productGeoRecord.findFirst({ where: selection, orderBy })
    ));
    const checkedAt = new Date(now);
    const claim = await prisma.shopSettings.updateMany({
      where: { shop: s.shop, plan: s.plan, lastPriceCheckAt: s.lastPriceCheckAt },
      data: { lastPriceCheckAt: checkedAt, ...(!due && !watched && !paused ? { monitorCursor: record?.productId ?? "" } : {}) },
    });
    if (!claim.count || !record) continue;
    if (due) {
      // Move the job out of the due window. A failed run becomes eligible again after 24h.
      const lease = await prisma.hallucinationAlert.updateMany({
        where: { id: due.id, shop: s.shop, fixed: false, recheckAt: due.recheckAt },
        data: { recheckAt: new Date(now + 86400000) },
      });
      if (!lease.count) continue;
    }
    const target = due ?? watched;
    const engine = (target?.engine ?? "perplexity") as CitationEngine;
    if (watched) {
      const started = await prisma.watchTarget.updateMany({
        where: { id: watched.id, shop: s.shop, enabled: true, lastCheckAt: watched.lastCheckAt },
        data: { lastCheckAt: checkedAt, lastStatus: "RUNNING" },
      });
      if (!started.count) continue;
    }
    const finish = async (lastStatus: string) => {
      if (!watched) return true;
      const updated = await prisma.watchTarget.updateMany({
        where: { id: watched.id, shop: s.shop, lastCheckAt: checkedAt, enabled: true },
        data: { lastStatus },
      });
      return updated.count === 1;
    };
    try {
      if (!rankEngines.includes(engine)) throw new Error("Unsupported engine");
      const { admin } = await unauthenticated.admin(s.shop);
      const product = await fetchShopifyProductById(admin, record.productId);
      if (!product) {
        await finish("PRODUCT_UNAVAILABLE");
        continue;
      }
      const offer = target?.variantId
        ? await readOffer(admin, record.productId, target.variantId, target.country) : null;
      const audit = await auditAiHallucination({
        usageShop: s.shop,
        shopDomain: s.primaryDomain || s.shop, engine, product: offer ? { ...product, ...offer } : product,
      });
      if (!await finish(audit.status)) continue;
      const event = await recordPriceAudit(s.shop, record.productId, engine, audit);
      if (due && event === "unverified") {
        await prisma.hallucinationAlert.updateMany({
          where: { shop: s.shop, id: due.id, fixed: false },
          data: { recheckAt: null, checkedAt: checkedAt },
        });
      }
      const label = [product.title, offer?.variantLabel, offer?.country].filter(Boolean).join(" · ");
      let emailed = false;
      if (event === "opened") {
        if (s.weeklyReportEnabled && s.weeklyReportEmail) {
          const mailRes = await sendPriceAlertEmail({
            to: s.weeklyReportEmail,
            shop: s.shop,
            productTitle: label,
            shopifyPrice: audit.actualPrice,
            aiQuotedPrice: audit.aiClaimedPrice || audit.status,
            engine: audit.engineLabel || "Perplexity Sonar",
          });
          emailed = mailRes.sent;
        }
      }

      priceResults.push({ shop: s.shop, product: label, status: audit.status, emailed });
    } catch (err) {
      await finish("CHECK_FAILED");
      priceResults.push({ shop: s.shop, product: record.title, status: "CHECK_FAILED", emailed: false });
      console.error(`[cron/monitor] price audit failed for ${s.shop}:`, err);
    }
  }

  return json({
    ok: true,
    checkedAt: new Date().toISOString(),
    rankChecked: rankResults.length,
    rankDueTotal,
    priceAudited: priceResults.filter(r => r.status !== "CHECK_FAILED").length,
    priceFailed: priceResults.filter(r => r.status === "CHECK_FAILED").length,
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
