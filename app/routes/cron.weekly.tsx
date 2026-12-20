import { RANK_HISTORY_LIMITS } from "../shopify.server";
import { weeklyOutcomes, weeklyInsights, type WeeklyCheck } from "../services/rank-insights";
import { json, type ActionFunctionArgs } from "@remix-run/node";
import prisma from "../db.server";
import { isAuthorized } from "../services/cron-auth.server";
import { sendTransactionalEmail } from "../services/mailer.server";

const week = 7 * 86400000;

export async function action({ request }: ActionFunctionArgs) {
  const denied = isAuthorized(request);
  if (denied) return denied;
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (!process.env.RESEND_API_KEY?.trim()) return json({ ok: false }, 503);
  const now = new Date();
  const available = [{ digestRetryAt: null }, { digestRetryAt: { lte: now } }];
  const due = await prisma.shopSettings.findMany({
    where: { digestEmail: { not: "" }, digestNextAt: { lte: now }, OR: available },
    select: { shop: true, digestEmail: true, digestNextAt: true },
    orderBy: { digestNextAt: "asc" },
    take: 10,
  });
  let sent = 0, failed = 0;
  for (const row of due) {
    const { shop, digestEmail, digestNextAt } = row;
    if (!digestNextAt) continue;
    const lease = new Date(Date.now() + 15 * 60000);
    const claim = await prisma.shopSettings.updateMany({
      where: { ...row, OR: available },
      data: { digestRetryAt: lease },
    });
    if (!claim.count) continue;
    try {
      // Skip missed weeks after downtime. Keep each window aligned with opt-in.
      const end = new Date(digestNextAt.getTime() + Math.floor((+now - +digestNextAt) / week) * week);
      const start = new Date(+end - week);
      const createdAt = { gte: start, lt: end };
      const latest = (from: Date, until: Date) => prisma.$queryRaw<WeeklyCheck[]>`
        SELECT DISTINCT ON ("keyword", "brandOrDomain", "engine")
          "keyword", "brandOrDomain", "engine", "rank", "topCompetitor"
        FROM "RankHistory"
        WHERE "shop" = ${shop} AND "createdAt" >= (${from}::timestamptz AT TIME ZONE 'UTC')
          AND "createdAt" < (${until}::timestamptz AT TIME ZONE 'UTC')
        ORDER BY "keyword", "brandOrDomain", "engine", "createdAt" DESC, "id" DESC`;
      const [checks, alerts, open, current, prior] = await Promise.all([
        prisma.rankHistory.count({ where: { shop, createdAt } }),
        prisma.hallucinationAlert.count({ where: { shop, createdAt } }),
        prisma.hallucinationAlert.count({ where: { shop, fixed: false } }),
        latest(start, end),
        latest(new Date(+start - week), start),
      ]);
      const settings = await prisma.shopSettings.findUniqueOrThrow({ where: { shop }, select: { plan: true } });
      const history = await prisma.rankHistory.findMany({
        where: { shop, createdAt: { lt: end } }, take: RANK_HISTORY_LIMITS[settings.plan] ?? 3,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, keyword: true, brandOrDomain: true, engine: true, rank: true, topCompetitor: true, createdAt: true },
      });
      const updates = history.length ? await prisma.productGeoRecord.findMany({
        where: { shop, isOptimized: true, rankBaselineId: { in: history.map(h => h.id) }, lastOptimizedAt: { lt: end } },
        orderBy: { lastOptimizedAt: "desc" }, take: 5,
        select: { title: true, productId: true, rankBaselineId: true, lastOptimizedAt: true },
      }) : [];
      const text = [
        "RankPulse weekly report for " + shop,
        start.toISOString() + " to " + end.toISOString() + " (UTC, end excluded)",
        "Rank history entries recorded: " + checks,
        ...weeklyInsights(current, prior),
        ...weeklyOutcomes(history, updates, start, end),
        "New price alerts: " + alerts,
        "Open price alerts at report time: " + open,
        open ? "Review open alerts and check the cited offers in Price Guard." :
          "No open alerts. This does not confirm that every offer was checked.",
        "To unsubscribe, turn off Weekly report on the RankPulse dashboard.",
      ].join("\n\n");
      const result = await sendTransactionalEmail({
        to: digestEmail, subject: "RankPulse weekly report • " + end.toISOString().slice(0, 10),
        text, html: "<pre>" + text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") + "</pre>",
        deliveryKey: "weekly/" + shop + "/" + end.getTime(),
      });
      if (!result.sent) { failed++; continue; }
      await prisma.shopSettings.updateMany({
        where: { ...row, digestRetryAt: lease },
        data: { digestRetryAt: null, digestNextAt: new Date(+end + week) },
      });
      sent++;
    } catch {
      failed++;
    }
  }
  return json({ ok: !failed, sent, failed }, failed ? 503 : 200);
}
