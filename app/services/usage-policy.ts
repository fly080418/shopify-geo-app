import type { PrismaClient } from "@prisma/client";

export function priceCall(reported: unknown, configured: string | undefined) {
  const price = typeof reported === "number" ? reported : configured?.trim() ? Number(configured) : NaN;
  if (!Number.isFinite(price) || price < 0 || !Number.isSafeInteger(Math.round(price * 1e6)))
    return { costMicros: 0n, unpriced: 1 };
  return { costMicros: BigInt(Math.round(price * 1e6)), unpriced: 0 };
}

export function dailyLimit(raw: string | undefined) {
  const value = raw?.trim();
  if (!value) return null;
  if (!/^[1-9][0-9]*$/.test(value) || Number(value) > 2147483647)
    throw new Error("RP_DAILY_AI_REQUESTS must be a positive integer or blank");
  return Number(value);
}

type UsageKey = { shop: string; day: string; operation: string; model: string };

export async function reserveRequest(db: PrismaClient, key: UsageKey, limit: number) {
  // Serialize this shop only. Never hold a database lock during a provider call.
  return db.$transaction(async tx => {
    const rows = await tx.$queryRaw<{ shop: string }[]>`
      SELECT "shop" FROM "ShopSettings" WHERE "shop" = ${key.shop} FOR UPDATE`;
    if (!rows.length) return false;
    const usage = await tx.apiUsage.aggregate({
      where: { shop: key.shop, day: key.day }, _sum: { calls: true },
    });
    if ((usage._sum.calls ?? 0) >= limit) return false;
    // Unknown cost until settlement, including interrupted requests.
    await tx.apiUsage.upsert({
      where: { shop_day_operation_model: key },
      create: { ...key, calls: 1, unpriced: 1 },
      update: { calls: { increment: 1 }, unpriced: { increment: 1 } },
    });
    return true;
  }, { isolationLevel: "ReadCommitted" });
}
