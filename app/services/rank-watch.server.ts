import { storeCitation } from "./visibility";
import { captureBrands } from "./recommendation-share";
import type { RankWatch } from "@prisma/client";
import prisma from "../db.server";
import { AI_QUERY_LIMITS, existingMonthlySettings } from "../shopify.server";
import { checkLiveAiRank, type CitationEngine } from "./llm-optimizer.server";
import { sendTransactionalEmail } from "./mailer.server";

export const rankEngines: CitationEngine[] = ["perplexity", "chatgpt", "gemini", "claude", "google_aio"];

export function rankIntervalHours() {
  const hours = Number(process.env.CRON_MIN_INTERVAL_HOURS || "24");
  return Number.isFinite(hours) && hours > 0 ? hours : 24;
}

async function notifyDrop(item: RankWatch, rank: number, at: Date) {
  if (!item.notifyEmail || item.rank === null || rank <= item.rank) return false;
  const fresh = await prisma.rankWatch.findFirst({
    where: { id: item.id, shop: item.shop, notifyEmail: item.notifyEmail, nextCheckAt: { not: null }, checkedAt: at },
  });
  if (!fresh) return false;
  const text = [
    "RankPulse · " + item.shop, item.keyword + " · " + item.brandOrDomain + " · " + item.engine,
    "Observed position changed from #" + item.rank + " to #" + rank + ".",
    "Review the answer and its sources in AI Shopping Monitor. Turn off email in Saved searches to unsubscribe.",
  ].join("\n\n");
  const result = await sendTransactionalEmail({
    to: item.notifyEmail, subject: "RankPulse search position dropped", text,
    html: "<pre>" + text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") + "</pre>",
    deliveryKey: "rank/" + item.id + "/" + at.getTime(),
  });
  return result.sent;
}

export async function monitorRanks(limit: number, now: Date) {
  const rows = await prisma.$queryRaw<(RankWatch & { total: number })[]>`
    SELECT w.*, count(*) OVER ()::integer AS total FROM "RankWatch" w JOIN "ShopSettings" s ON s.shop = w.shop
    WHERE w."nextCheckAt" <= (${now}::timestamptz AT TIME ZONE 'UTC')
      AND s.plan IN ('STARTER','PRO','SCALE')
    ORDER BY w."nextCheckAt", w.id LIMIT ${limit}`;
  const results = [];
  for (const item of rows) {
    const { id, shop, keyword, brandOrDomain, engine } = item;
    const key = { shop, keyword, brandOrDomain, engine };
    const claimedUntil = new Date(Date.now() + 15 * 60000);
    const claim = await prisma.rankWatch.updateMany({
      where: { id, shop, nextCheckAt: item.nextCheckAt }, data: { nextCheckAt: claimedUntil, status: "RUNNING" },
    });
    if (!claim.count) continue;
    const owned = { id, shop, nextCheckAt: claimedUntil, status: "RUNNING" };
    let reserved: Date | null = null;
    try {
      const settings = await existingMonthlySettings(shop);
      const allowance = settings.plan === "FREE" ? 0 : AI_QUERY_LIMITS[settings.plan] ?? 0;
      const quota = await prisma.shopSettings.updateMany({
        where: { shop, plan: settings.plan, quotaResetAt: settings.quotaResetAt, aiQueryCount: { lt: allowance } },
        data: { aiQueryCount: { increment: 1 } },
      });
      if (!quota.count) {
        await prisma.rankWatch.updateMany({ where: owned, data: { status: "QUOTA", nextCheckAt: new Date(+now + 3600000) } });
        continue;
      }
      reserved = settings.quotaResetAt;
      if (!rankEngines.includes(engine as CitationEngine)) throw Error("Unsupported engine");
      const answer = await checkLiveAiRank({ usageShop: shop, query: keyword, brandOrDomain, engine: engine as CitationEngine });
      const rank = answer.yourRank;
      const topCompetitor = answer.topResults[0]?.brand || "";
      const checkedAt = new Date();
      const status = rank === null ? "UNCONFIRMED" : item.rank !== null && rank > item.rank ? "DROPPED" : "CHECKED";
      await prisma.$transaction(async tx => {
        const saved = await tx.rankWatch.updateMany({ where: owned, data: {
          checkedAt, status, previousRank: item.rank, rank,
          nextCheckAt: new Date(+checkedAt + rankIntervalHours() * 3600000),
        } });
        if (!saved.count) throw Error("Watch cancelled");
        await tx.rankHistory.create({ data: { ...key, rank, topCompetitor, createdAt: checkedAt,
          sourcesJson: JSON.stringify(answer.citations), evidence: JSON.stringify(answer.evidence),
          storeCited: storeCitation(answer.evidence?.links ?? answer.citations, settings.primaryDomain || shop),
          recommendationsJson: captureBrands(engine, brandOrDomain, answer.topResults) } });
      });
      reserved = null;
      const emailed = rank !== null && await notifyDrop(item, rank, checkedAt).catch(() => false);
      results.push({ ...key, rank, topCompetitor, ok: true, emailed });
    } catch {
      if (reserved) await prisma.shopSettings.updateMany({
        where: { shop, quotaResetAt: reserved, aiQueryCount: { gt: 0 } }, data: { aiQueryCount: { decrement: 1 } },
      });
      await prisma.rankWatch.updateMany({ where: owned, data: { status: "FAILED" } });
      results.push({ ...key, rank: null, topCompetitor: "", ok: false });
    }
  }
  return { rankResults: results, rankDueTotal: rows[0]?.total ?? 0 };
}
