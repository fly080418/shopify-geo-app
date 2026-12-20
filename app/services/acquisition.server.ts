import prisma from "../db.server";
import { channel, publicTotals } from "./acquisition";

export async function countPublic(event: "landing" | "checker" | "report" | "completed" | "lead" | "store",
  request: Request) {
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
