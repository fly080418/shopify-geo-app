import { createHash, timingSafeEqual } from "node:crypto";
import { json } from "@remix-run/node";
import prisma from "../db.server";
import { checkLiveAiRank, type CitationEngine } from "../services/llm-optimizer.server";

/**
 * Scheduled AI rank monitor.
 * Cloud Scheduler (or any cron) calls GET/POST /cron/monitor with header `x-cron-secret`
 * (or ?secret=) matching CRON_SECRET. For every (shop, keyword, engine) pair seen in the
 * last 30 days whose latest check is older than CRON_MIN_INTERVAL_HOURS, re-runs the live
 * web rank check, appends a RankHistory row and returns a compact summary.
 */

const ALLOWED_ENGINES: CitationEngine[] = ["perplexity", "chatgpt", "gemini", "claude", "google_aio"];

function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

function isAuthorized(request: Request): Response | null {
  const expected = process.env.CRON_SECRET || "";
  if (expected.trim().length < 8) {
    return json({ ok: false, error: "CRON_SECRET is not configured on the server." }, { status: 503 });
  }
  const url = new URL(request.url);
  const provided = request.headers.get("x-cron-secret") || url.searchParams.get("secret") || "";
  if (!provided || !safeEqual(provided, expected)) {
    return json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  return null;
}

async function runMonitor(): Promise<Response> {
  const maxChecksRaw = Number.parseInt(process.env.CRON_MAX_CHECKS || "10", 10);
  const maxChecks = Number.isFinite(maxChecksRaw) && maxChecksRaw > 0 ? Math.min(maxChecksRaw, 50) : 10;
  const intervalRaw = Number.parseFloat(process.env.CRON_MIN_INTERVAL_HOURS || "24");
  const intervalHours = Number.isFinite(intervalRaw) && intervalRaw > 0 ? intervalRaw : 24;
  const intervalMs = intervalHours * 60 * 60 * 1000;
  const now = Date.now();

  // Pull recent history and keep only the newest row per (shop, keyword, engine).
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

  const due = Array.from(latest.values()).filter(
    (item) => now - item.createdAt.getTime() >= intervalMs
  );

  const results: Array<{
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
      results.push({
        shop: item.shop,
        keyword: item.keyword,
        engine: item.engine,
        rank: liveRank.yourRank,
        topCompetitor,
        ok: true,
      });
    } catch (err) {
      results.push({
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

  return json({
    ok: true,
    ranAt: new Date(now).toISOString(),
    trackedPairs: latest.size,
    duePairs: due.length,
    checked: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  });
}

async function handle(request: Request): Promise<Response> {
  const denied = isAuthorized(request);
  if (denied) return denied;
  try {
    return await runMonitor();
  } catch (err) {
    console.error("[/cron/monitor] failed:", err);
    return json(
      { ok: false, error: (err instanceof Error ? err.message : "Monitor run failed").slice(0, 200) },
      { status: 500 }
    );
  }
}

export const loader = async ({ request }: { request: Request }) => handle(request);
export const action = async ({ request }: { request: Request }) => handle(request);
