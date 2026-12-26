import { createHash } from "node:crypto";
import prisma from "../db.server";
import { channel, publicTotals } from "./acquisition";
import { getTrustedClientIp } from "./check.server";

function hashVisitorIp(request: Request): string {
  const ip = getTrustedClientIp(request) || "unknown";
  return createHash("sha256").update(`rp-uv:${ip}`).digest("hex").slice(0, 16);
}

/**
 * Record a unique visitor IP for /check (1 IP = 1 count, never duplicated).
 * Reuses PublicCheckDay primary key with zero schema migrations.
 */
export async function recordUniqueCheckVisitor(request: Request) {
  const ipHash = hashVisitorIp(request);
  const today = new Date().toISOString().slice(0, 10);
  const keys = [`uv:check:${ipHash}`, `uv:check-day:${today}:${ipHash}`];
  for (const day of keys) {
    try {
      await prisma.publicCheckDay.create({ data: { day, count: 1 } });
    } catch {
      // Unique key already exists (repeat IP) or DB unavailable — safe to ignore.
    }
  }
}

export async function getUniqueCheckStats() {
  const today = new Date().toISOString().slice(0, 10);
  const [totalUniqueIps, todayUniqueIps] = await Promise.all([
    prisma.publicCheckDay.count({ where: { day: { startsWith: "uv:check:" } } }),
    prisma.publicCheckDay.count({ where: { day: { startsWith: `uv:check-day:${today}:` } } }),
  ]);
  return { totalUniqueIps, todayUniqueIps, date: today };
}

export async function countPublic(event: "landing" | "checker" | "report" | "completed" | "lead" | "store",
  request: Request) {
  if (event === "checker") {
    await recordUniqueCheckVisitor(request);
  }
  const source = channel(new URL(request.url).searchParams.get("utm_source"));
  const day = ["acq", new Date().toISOString().slice(0, 10), source, event].join(":");
  try {
    await prisma.publicCheckDay.upsert({ where: { day }, create: { day, count: 1 }, update: { count: { increment: 1 } } });
  } catch { console.warn("Acquisition counter unavailable", event); }
}

export async function recentPublicTotals() {
  const start = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const rows = await prisma.publicCheckDay.findMany({ where: { day: { startsWith: "acq:", gte: "acq:" + start } } });
  return publicTotals(rows);
}
