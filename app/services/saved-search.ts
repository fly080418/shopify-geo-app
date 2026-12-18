import type { PrismaClient } from "@prisma/client";

export async function saveQuery(prisma: PrismaClient, shop: string, keyword: string, brandOrDomain: string, engine: string, intervalHours?: number) {
  const key = { shop, keyword, brandOrDomain, engine };
  return prisma.$transaction(async tx => {
    const owner = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "ShopSettings" WHERE shop = ${shop} FOR UPDATE`;
    if (!owner.length) return false;
    const existing = await tx.rankWatch.findUnique({ where: { shop_keyword_brandOrDomain_engine: key } });
    if (existing && (!intervalHours || existing.nextCheckAt)) return true;
    if (!existing && await tx.rankWatch.count({ where: { shop } }) >= 50) return false;
    const latest = await tx.rankHistory.findFirst({ where: key, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    const scheduled = intervalHours ? {
      nextCheckAt: new Date(Math.max(Date.now(), (latest?.createdAt.getTime() ?? 0) + intervalHours * 3600000)),
      status: "SCHEDULED",
    } : {};
    if (existing) {
      await tx.rankWatch.updateMany({ where: { id: existing.id, shop, nextCheckAt: null }, data: scheduled });
    } else {
      await tx.rankWatch.create({ data: { ...key, rank: latest?.rank, checkedAt: latest?.createdAt, ...scheduled } });
    }
    return true;
  });
}
